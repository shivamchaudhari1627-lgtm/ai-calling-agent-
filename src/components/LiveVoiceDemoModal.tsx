import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mic, MicOff, PhoneOff, Send, Volume2, X } from 'lucide-react';
import type {
  CallDirection,
  CallHistoryEntry,
  CallTranscriptTurn,
  ConversationLanguage,
  InboundBookingRecord,
  SheetCustomer,
} from '../types/calling';
import {
  base64ToBytes,
  bytesToBase64,
  computeRmsLevel,
  float32ToPcm16Bytes,
  pcm16BytesToFloat32,
} from '../utils/browserAudio';
import { pollServerCallStatus } from '../services/googleSheetsClient';

export interface ActiveVoiceDemoSession {
  callSid: string;
  ticket: string;
  callDirection?: CallDirection;
  customer: SheetCustomer | null;
  callerName?: string;
  callerPhone?: string;
  sheetTitle: string;
  sheetTab: string;
  language: ConversationLanguage;
  voiceName: string;
  initialEntry: CallHistoryEntry;
}

interface LiveVoiceDemoModalProps {
  session: ActiveVoiceDemoSession | null;
  onFinished: (finalEntry: CallHistoryEntry, customer: SheetCustomer | null) => Promise<void>;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const LiveVoiceDemoModal: React.FC<LiveVoiceDemoModalProps> = ({
  session,
  onFinished,
}) => {
  const [connectionState, setConnectionState] = useState<
    'connecting' | 'live' | 'ending' | 'error'
  >('connecting');
  const [statusNote, setStatusNote] = useState<string>('Connecting to AI voice...');
  const [micAvailable, setMicAvailable] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [agentSpeaking, setAgentSpeaking] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [transcript, setTranscript] = useState<CallTranscriptTurn[]>([]);
  const [savedBooking, setSavedBooking] = useState<InboundBookingRecord | null>(null);
  const [typedReply, setTypedReply] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const isMutedRef = useRef<boolean>(false);
  const endingRef = useRef<boolean>(false);
  const finishedCalledRef = useRef<boolean>(false);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, savedBooking]);

  const stopAllPlayback = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    setAgentSpeaking(false);
  };

  const stopMicInput = () => {
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    setMicLevel(0);
  };

  const cleanupAudioHardware = () => {
    stopAllPlayback();
    stopMicInput();
    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
  };

  useEffect(() => {
    if (!session) return;

    const isInbound = session.callDirection === 'inbound';
    endingRef.current = false;
    finishedCalledRef.current = false;
    setConnectionState('connecting');
    setStatusNote(
      isInbound
        ? 'Connecting to Inbound Booking AI voice...'
        : 'Connecting to Gemini AI voice...'
    );
    setMicAvailable(true);
    setIsMuted(false);
    isMutedRef.current = false;
    setMicLevel(0);
    setAgentSpeaking(false);
    setElapsedSeconds(0);
    setTranscript([]);
    setSavedBooking(null);
    setTypedReply('');
    setErrorMessage(null);

    const startedAt = Date.now();
    startedAtRef.current = startedAt;
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    const completeSession = async (entryFromServer?: CallHistoryEntry) => {
      if (finishedCalledRef.current) return;
      finishedCalledRef.current = true;
      window.clearInterval(timer);
      cleanupAudioHardware();

      let finalEntry = entryFromServer;
      if (!finalEntry) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const polled = await pollServerCallStatus(session.callSid);
          if (polled?.historyEntry) {
            finalEntry = polled.historyEntry;
            if (polled.terminal) break;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
        }
      }
      const fallbackEntry: CallHistoryEntry = finalEntry || {
        ...session.initialEntry,
        status: 'Completed',
        durationSeconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
        summary: isInbound ? 'Inbound booking demo completed.' : 'Live voice demo completed.',
      };

      await onFinished(fallbackEntry, session.customer);
    };

    const scheduleOutputChunk = (base64Pcm24k: string) => {
      try {
        if (!outputAudioCtxRef.current) {
          outputAudioCtxRef.current = new AudioContext({ sampleRate: 24000 });
        }
        const ctx = outputAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const bytes = base64ToBytes(base64Pcm24k);
        const samples = pcm16BytesToFloat32(bytes);
        if (samples.length === 0) return;

        const buffer = ctx.createBuffer(1, samples.length, 24000);
        buffer.copyToChannel(samples, 0);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
        nextStartTimeRef.current = startAt + buffer.duration;

        activeSourcesRef.current.add(source);
        setAgentSpeaking(true);

        source.onended = () => {
          activeSourcesRef.current.delete(source);
          if (activeSourcesRef.current.size === 0) {
            setAgentSpeaking(false);
          }
        };
        source.start(startAt);
      } catch {
        // non-fatal audio decode error
      }
    };

    const startMicCapture = async (ws: WebSocket) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicAvailable(false);
        setStatusNote('Live voice active (speaker on — type replies below)');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        mediaStreamRef.current = stream;
        const inputCtx = new AudioContext({ sampleRate: 16000 });
        inputAudioCtxRef.current = inputCtx;
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume();
        }
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (event) => {
          if (isMutedRef.current || ws.readyState !== WebSocket.OPEN) {
            setMicLevel(0);
            return;
          }
          const channelData = event.inputBuffer.getChannelData(0);
          setMicLevel(computeRmsLevel(channelData));
          const pcm16k = float32ToPcm16Bytes(channelData, inputCtx.sampleRate, 16000);
          if (pcm16k.byteLength > 0) {
            ws.send(JSON.stringify({ type: 'audio', data: bytesToBase64(pcm16k) }));
          }
        };

        source.connect(processor);
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);
      } catch {
        setMicAvailable(false);
        setStatusNote('Microphone unavailable — hear the AI speak & type replies below');
      }
    };

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws/voice-demo?ticket=${encodeURIComponent(
      session.ticket
    )}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatusNote('Connected — waiting for AI agent greeting...');
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          data?: string;
          text?: string;
          language?: string;
          message?: string;
          transcript?: CallTranscriptTurn[];
          booking?: InboundBookingRecord;
          historyEntry?: CallHistoryEntry;
        };
        if (msg.type === 'ready') {
          setConnectionState('live');
          setStatusNote(
            isInbound
              ? 'Inbound booking desk live — speak naturally as the calling customer'
              : 'Live AI voice connected — speak naturally'
          );
          void startMicCapture(ws);
        } else if (msg.type === 'audio' && typeof msg.data === 'string') {
          setErrorMessage(null);
          scheduleOutputChunk(msg.data);
        } else if (msg.type === 'tts_fallback' && typeof msg.text === 'string' && msg.text.trim()) {
          setErrorMessage(null);
          try {
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
              const utterance = new SpeechSynthesisUtterance(msg.text.trim());
              utterance.lang = msg.language === 'English' ? 'en-IN' : 'hi-IN';
              utterance.rate = 1.02;
              utterance.onstart = () => setAgentSpeaking(true);
              utterance.onend = () => {
                if (activeSourcesRef.current.size === 0) setAgentSpeaking(false);
              };
              utterance.onerror = () => {
                if (activeSourcesRef.current.size === 0) setAgentSpeaking(false);
              };
              setAgentSpeaking(true);
              window.speechSynthesis.speak(utterance);
            }
          } catch {
            // ignore
          }
        } else if (msg.type === 'interrupted') {
          stopAllPlayback();
        } else if (msg.type === 'transcript' && Array.isArray(msg.transcript)) {
          setErrorMessage(null);
          setTranscript(msg.transcript);
        } else if (msg.type === 'booking_saved' && msg.booking) {
          setErrorMessage(null);
          setSavedBooking(msg.booking);
          setStatusNote('Booking confirmed & saved — AI speaking confirmation...');
        } else if (msg.type === 'ending') {
          if (!endingRef.current) {
            endingRef.current = true;
            setConnectionState('ending');
            setStatusNote('Conversation complete — finishing closing audio...');
            stopMicInput();
            const notifyPlaybackDone = () => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'playback_complete' }));
              }
            };
            const ctx = outputAudioCtxRef.current;
            const remainingSec =
              ctx && nextStartTimeRef.current > ctx.currentTime
                ? nextStartTimeRef.current - ctx.currentTime
                : 0;
            const waitMs = Math.max(400, Math.min(8000, Math.round(remainingSec * 1000) + 350));
            window.setTimeout(notifyPlaybackDone, waitMs);
          }
        } else if (msg.type === 'error') {
          setErrorMessage(msg.message || 'Voice stream encountered an error.');
          if (ws.readyState !== WebSocket.OPEN) {
            setConnectionState('error');
          } else {
            setConnectionState((prev) => (prev === 'connecting' ? 'error' : prev));
          }
        } else if (msg.type === 'finalized') {
          void completeSession(msg.historyEntry);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      if (!endingRef.current) {
        setErrorMessage('Lost connection to the live voice server.');
        setConnectionState('error');
      }
    };

    ws.onclose = (evt) => {
      cleanupAudioHardware();
      if ((endingRef.current || evt.code === 1000) && !finishedCalledRef.current) {
        void completeSession();
      }
    };

    return () => {
      window.clearInterval(timer);
      cleanupAudioHardware();
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
      wsRef.current = null;
    };
  }, [session, onFinished]);

  if (!session) return null;

  const isInbound = session.callDirection === 'inbound';
  const callerDisplayName =
    savedBooking?.customerName ||
    session.customer?.name ||
    session.callerName ||
    (isInbound ? 'Inbound Caller' : 'Customer');
  const callerDisplayPhone =
    session.customer?.normalizedPhone || session.callerPhone || session.initialEntry.phone;

  const handleEndCall = () => {
    if (endingRef.current) return;
    endingRef.current = true;
    setConnectionState('ending');
    setStatusNote(
      isInbound
        ? 'Saving booking details & call summary...'
        : 'Summarizing call & updating Google Sheet...'
    );
    cleanupAudioHardware();

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'end' }));
      window.setTimeout(() => {
        if (!finishedCalledRef.current && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      }, 42000);
    } else if (!finishedCalledRef.current) {
      finishedCalledRef.current = true;
      void pollServerCallStatus(session.callSid).then((polled) =>
        onFinished(
          polled?.historyEntry || {
            ...session.initialEntry,
            status: 'Completed',
            durationSeconds: elapsedSeconds,
            summary: isInbound ? 'Inbound booking demo completed.' : 'Live voice demo completed.',
          },
          session.customer
        )
      );
    }
  };

  const handleCloseModal = () => {
    endingRef.current = true;
    cleanupAudioHardware();

    const ws = wsRef.current;
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'end' }));
        } catch {
          // ignore
        }
      }
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }

    if (!finishedCalledRef.current) {
      finishedCalledRef.current = true;
      const fallbackEntry: CallHistoryEntry = {
        ...session.initialEntry,
        status: 'Completed',
        durationSeconds: Math.max(
          1,
          Math.round((Date.now() - startedAtRef.current) / 1000) || elapsedSeconds
        ),
        summary: isInbound ? 'Inbound booking demo closed.' : 'Live voice demo closed.',
      };
      void onFinished(fallbackEntry, session.customer);
    }
  };

  const handleSendTypedReply = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = typedReply.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    setTypedReply('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-voice-demo-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-2xl rounded-[20px] border border-black/8 dark:border-white/10 bg-white dark:bg-[#151517] shadow-[0_24px_70px_rgba(0,0,0,0.25)] flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-black/6 dark:border-white/8 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2 w-2 rounded-full shrink-0 ${
                  connectionState === 'live'
                    ? 'bg-emerald-500'
                    : connectionState === 'error'
                      ? 'bg-red-500'
                      : 'bg-[#F2511F] animate-pulse'
                }`}
              />
              <h2
                id="live-voice-demo-title"
                className="font-display text-base font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] truncate"
              >
                {isInbound
                  ? `Inbound Booking Demo · ${callerDisplayName}`
                  : `Live AI Voice Call · ${callerDisplayName}`}
              </h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#8A8A8E]">
              <span className="font-mono text-[#3A3A3C] dark:text-[#C7C7CC] tabular-nums">
                {isInbound
                  ? `Caller ${callerDisplayPhone}`
                  : `Row #${session.customer?.rowNumber ?? 0} · ${callerDisplayPhone}`}
              </span>
              <span>
                {session.language} · {session.voiceName}
              </span>
              {session.sheetTitle && (
                <span className="truncate">
                  {session.sheetTitle} ({session.sheetTab})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-mono text-sm font-semibold text-[#0B0B0C] dark:text-[#F5F5F7] tabular-nums">
              {formatTimer(elapsedSeconds)}
            </span>
            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Close voice dialog"
              title="Close"
              className="rounded-full p-1.5 text-[#8A8A8E] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0B0C] dark:hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Audio Activity Bar */}
        <div className="border-b border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#1D1D20] px-6 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-[#3A3A3C] dark:text-[#C7C7CC] min-w-0">
            {connectionState === 'connecting' || connectionState === 'ending' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F2511F] shrink-0" />
            ) : (
              <Volume2
                className={`h-3.5 w-3.5 shrink-0 ${
                  agentSpeaking ? 'text-[#F2511F]' : 'text-[#8A8A8E]'
                }`}
              />
            )}
            <span className="truncate">
              {agentSpeaking ? 'AI Agent speaking...' : statusNote}
            </span>
          </div>

          {micAvailable && connectionState === 'live' && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-[#8A8A8E]">
                {isMuted ? 'Mic muted' : 'Mic input'}
              </span>
              <div className="h-1.5 w-24 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#F2511F] transition-[width] duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Instant Booking Confirmation Strip */}
        {savedBooking && (
          <div className="border-b border-emerald-500/20 bg-emerald-500/10 px-6 py-3 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Booking Saved ({savedBooking.bookingStatus})</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 opacity-90">
              <div>
                <span className="font-medium">Customer:</span> {savedBooking.customerName}
              </div>
              <div>
                <span className="font-medium">Item:</span> {savedBooking.equipmentItem}
              </div>
              <div>
                <span className="font-medium">Details:</span> {savedBooking.detailsQuantity}
              </div>
              <div>
                <span className="font-medium">Preferred Slot:</span>{' '}
                {savedBooking.preferredDateTime}
              </div>
            </div>
          </div>
        )}

        {/* Live Transcript */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3 min-h-[220px] max-h-[340px]">
          {errorMessage && (
            <div className="rounded-[12px] border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          {transcript.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-1.5">
              <div className="text-xs font-medium text-[#0B0B0C] dark:text-[#F5F5F7]">
                {connectionState === 'connecting'
                  ? 'Starting live AI voice session...'
                  : 'Listening for live conversation...'}
              </div>
              <p className="text-xs text-[#8A8A8E] max-w-sm">
                {isInbound
                  ? `The AI booking desk greets you first in ${session.language}. Share your name, equipment/service, quantity/details, and preferred date & time—once confirmed, the booking saves automatically.`
                  : `The AI agent greets the customer first in ${session.language}. Speak into your microphone as the customer—or type a reply below—and the final summary will update your Google Sheet when you end the call.`}
              </p>
            </div>
          ) : (
            transcript.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col gap-0.5 ${
                  turn.speaker === 'agent' ? 'items-start' : 'items-end'
                }`}
              >
                <div className="flex items-center gap-2 text-[11px] text-[#8A8A8E]">
                  <span className="font-medium text-[#3A3A3C] dark:text-[#C7C7CC]">
                    {turn.speaker === 'agent' ? 'AI Agent' : callerDisplayName}
                  </span>
                  <span className="font-mono tabular-nums">{turn.timestamp}</span>
                </div>
                <div
                  className={`max-w-[85%] rounded-[16px] px-4 py-2.5 text-sm leading-relaxed ${
                    turn.speaker === 'agent'
                      ? 'border border-black/8 dark:border-white/10 bg-[#FAF9F7] dark:bg-[#1D1D20] text-[#0B0B0C] dark:text-[#F5F5F7]'
                      : 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
                  }`}
                >
                  {turn.text}
                </div>
              </div>
            ))
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Optional Customer Text Reply Bar */}
        <form
          onSubmit={handleSendTypedReply}
          className="border-t border-black/6 dark:border-white/8 px-6 py-3 flex items-center gap-2.5 bg-white dark:bg-[#151517]"
        >
          <input
            type="text"
            value={typedReply}
            onChange={(e) => setTypedReply(e.target.value)}
            disabled={connectionState !== 'live'}
            placeholder={
              isInbound
                ? 'Optional: type as the inbound caller...'
                : 'Optional: type a customer reply to test without microphone...'
            }
            className="vd-input flex-1 h-11 text-xs disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={connectionState !== 'live' || !typedReply.trim()}
            className="vd-btn-secondary h-11 px-4 text-xs"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Send</span>
          </button>
        </form>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-3 border-t border-black/6 dark:border-white/8 bg-[#FAF9F7] dark:bg-[#111113] px-6 py-4">
          <button
            type="button"
            onClick={() => setIsMuted((prev) => !prev)}
            disabled={!micAvailable || connectionState !== 'live'}
            className="vd-btn-secondary h-10 px-4 text-xs"
          >
            {isMuted ? (
              <MicOff className="h-3.5 w-3.5 text-[#F2511F]" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
            <span>{isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
          </button>

          <button
            type="button"
            onClick={handleEndCall}
            disabled={connectionState === 'ending'}
            className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-red-600 text-white text-xs font-medium hover:bg-red-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {connectionState === 'ending' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <PhoneOff className="h-3.5 w-3.5" />
            )}
            <span>
              {connectionState === 'ending'
                ? isInbound
                  ? 'Saving Booking...'
                  : 'Saving to Sheet...'
                : isInbound
                  ? 'End Call & Save Booking'
                  : 'End Call & Update Sheet'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

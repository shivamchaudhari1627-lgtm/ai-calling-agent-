/**
 * Real-Time Turnkey Voice Session Engine:
 *   Incoming PCM Audio -> VAD Endpointing -> STT (`gemini-3.5-transcribe` / custom)
 *   -> Gemma 4 Multi-Turn LLM + Tool Calling (`gemma-4-26b-a4b-it` / Ollama / vLLM)
 *   -> Sentence-Streamed TTS (`gemini-3.8-flash-lite-tts` / custom, 24 kHz PCM16)
 *
 * Powers both Plivo Audio Streaming (`/ws/telephony-stream`) and Browser Voice Demo (`/ws/voice-demo`)
 * with barge-in interruption, tool execution (`save_inbound_booking`, `end_call`),
 * graceful degradation on capacity spikes, and playback-synchronized call termination.
 */

import type { Content, FunctionDeclaration } from '@google/genai';
import type { ConversationLanguage } from '../types/calling.ts';
import {
  splitTextForCoalescedTts,
  UtteranceEndpointDetector,
} from '../utils/gemmaVoicePipeline.ts';
import { cleanVoiceModelOutputText } from '../utils/counsellingPrompt.ts';
import {
  streamGemmaVoiceTurn,
  streamTtsAudio24k,
  transcribeCustomerAudio16k,
} from './gemmaClient.ts';
import type { GemmaToolExecutionResult } from './gemmaClient.ts';

export interface GemmaVoiceSessionCallbacks {
  onCustomerTranscript: (text: string) => void;
  onAgentTranscriptDelta: (delta: string) => void;
  onAudio24kChunk: (pcm24kChunk: Uint8Array) => void;
  onInterrupted: () => void;
  onSpeechActivity: () => void;
  onToolCall: (
    name: string,
    args: Record<string, unknown>,
    callId: string
  ) => Promise<GemmaToolExecutionResult> | GemmaToolExecutionResult;
  onTurnComplete: (summary: {
    customerText: string;
    agentText: string;
    agentAudioSent: boolean;
    toolCallsExecuted: string[];
  }) => void;
  onWarning?: (warningMsg: string) => void;
  onError: (errMsg: string) => void;
  isPlaybackActive?: () => boolean;
}

export interface GemmaVoiceSessionOptions {
  language: ConversationLanguage;
  voiceName: string;
  systemInstruction: string;
  tools: FunctionDeclaration[];
  callbacks: GemmaVoiceSessionCallbacks;
}

function buildTransientRecoveryLine(language: ConversationLanguage): string {
  if (language === 'Hindi') {
    return 'माफ़ कीजिए, आवाज़ साफ़ नहीं आ पाई। कृपया एक बार फिर से बताइए?';
  }
  if (language === 'Hinglish') {
    return 'Sorry, network hiccup ki wajah se aapki baat clear nahi sun paaya. Please ek baar phir se bolein?';
  }
  return 'Sorry, I missed that briefly due to a connection hiccup. Could you please repeat?';
}

export class GemmaVoiceSession {
  private readonly language: ConversationLanguage;
  private readonly voiceName: string;
  private readonly systemInstruction: string;
  private readonly tools: FunctionDeclaration[];
  private readonly callbacks: GemmaVoiceSessionCallbacks;
  private readonly vad: UtteranceEndpointDetector;

  private contents: Content[] = [];
  private turnQueue: Promise<void> = Promise.resolve();
  private activeTurnAbort: AbortController | null = null;
  private closed = false;
  private isSpeakingTts = false;
  private allowBargeIn = true;

  constructor(options: GemmaVoiceSessionOptions) {
    this.language = options.language;
    this.voiceName = options.voiceName || 'Kore';
    this.systemInstruction = options.systemInstruction;
    this.tools = options.tools;
    this.callbacks = options.callbacks;
    this.vad = new UtteranceEndpointDetector({
      sampleRate: 16000,
      minSpeechRms: 0.022,
      bargeInSpeechRms: 0.055,
      speechOnsetMs: 80,
      silenceHangoverMs: 680,
      maxUtteranceMs: 12_000,
    });
  }

  /**
   * Starts the call by having Gemma 4 generate and speak the opening greeting
   * (with an optional spoken fallback greeting if capacity spikes delay the opening LLM turn).
   */
  start(openingInstruction: string, fallbackGreetingText?: string): void {
    if (this.closed) return;
    this.enqueueTurn(async () => {
      await this.executeGemmaAndTtsTurn({
        userPrompt: openingInstruction,
        customerTranscript: '',
        includeTools: false,
        fallbackSpokenText: fallbackGreetingText,
      });
    });
  }

  /**
   * Pushes 16 kHz mono Int16 PCM microphone / telephony audio into the VAD -> STT -> Gemma 4 -> TTS loop.
   */
  pushAudio16k(pcm16k: Uint8Array): void {
    if (this.closed || !pcm16k || pcm16k.byteLength < 2) return;

    const currentlySpeaking =
      this.isSpeakingTts || Boolean(this.callbacks.isPlaybackActive?.());
    const vadResult = this.vad.feed(pcm16k, { agentSpeaking: currentlySpeaking });

    if (vadResult.speechStarted) {
      this.callbacks.onSpeechActivity();
    }

    if (vadResult.bargeInTriggered && this.allowBargeIn) {
      this.interruptActiveTurn();
    }

    if (vadResult.utterance) {
      const utteranceAudio = vadResult.utterance;
      this.enqueueTurn(async () => {
        if (this.closed) return;
        const sttController = new AbortController();
        this.activeTurnAbort = sttController;
        let transcript = '';
        try {
          transcript = await transcribeCustomerAudio16k({
            pcm16k: utteranceAudio,
            language: this.language,
            signal: sttController.signal,
          });
        } catch (sttErr) {
          if (!sttController.signal.aborted && !this.closed) {
            const msg = sttErr instanceof Error ? sttErr.message : String(sttErr);
            this.notifyWarning(`STT warning: ${msg}`);
          }
          return;
        } finally {
          if (this.activeTurnAbort === sttController) {
            this.activeTurnAbort = null;
          }
        }
        if (!transcript || sttController.signal.aborted || this.closed) return;

        this.callbacks.onCustomerTranscript(transcript);
        await this.executeGemmaAndTtsTurn({
          userPrompt: transcript,
          customerTranscript: transcript,
          includeTools: true,
        });
      });
    }
  }

  /**
   * Sends a typed customer message directly into Gemma 4 -> TTS (bypasses STT).
   */
  pushTextTurn(text: string): void {
    const clean = String(text || '').trim();
    if (this.closed || !clean) return;
    if (this.allowBargeIn) {
      this.interruptActiveTurn();
    }
    this.enqueueTurn(async () => {
      if (this.closed) return;
      await this.executeGemmaAndTtsTurn({
        userPrompt: clean,
        customerTranscript: clean,
        includeTools: true,
      });
    });
  }

  /**
   * Instructs Gemma 4 to speak one polite inactivity closing sentence and disables barge-in.
   */
  requestInactivityClosing(closingInstruction: string): void {
    if (this.closed) return;
    this.allowBargeIn = false;
    this.interruptActiveTurn();
    this.enqueueTurn(async () => {
      if (this.closed) return;
      await this.executeGemmaAndTtsTurn({
        userPrompt: closingInstruction,
        customerTranscript: '',
        includeTools: false,
      });
    });
  }

  /**
   * Cancels any in-flight STT, Gemma 4, or TTS turn (e.g. when the caller barges in).
   */
  interruptActiveTurn(): void {
    if (this.activeTurnAbort && !this.activeTurnAbort.signal.aborted) {
      this.activeTurnAbort.abort();
      this.isSpeakingTts = false;
      this.callbacks.onInterrupted();
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.allowBargeIn = false;
    this.vad.reset();
    if (this.activeTurnAbort && !this.activeTurnAbort.signal.aborted) {
      this.activeTurnAbort.abort();
    }
    this.activeTurnAbort = null;
    this.isSpeakingTts = false;
  }

  private enqueueTurn(task: () => Promise<void>): void {
    this.turnQueue = this.turnQueue
      .then(async () => {
        if (!this.closed) {
          await task();
        }
      })
      .catch((err) => {
        if (!this.closed) {
          const msg = err instanceof Error ? err.message : String(err);
          this.callbacks.onError(msg);
        }
      });
  }

  private notifyWarning(msg: string): void {
    if (this.closed) return;
    if (this.callbacks.onWarning) {
      this.callbacks.onWarning(msg);
    } else {
      console.warn('[GemmaVoiceSession] Warning:', msg);
    }
  }

  private async executeGemmaAndTtsTurn(params: {
    userPrompt: string;
    customerTranscript: string;
    includeTools: boolean;
    fallbackSpokenText?: string;
  }): Promise<void> {
    if (this.closed) return;

    const controller = new AbortController();
    this.activeTurnAbort = controller;
    const signal = controller.signal;

    const nextContents: Content[] = [
      ...this.contents,
      { role: 'user', parts: [{ text: params.userPrompt }] },
    ];

    let agentAudioSent = false;
    let agentText = '';

    try {
      const result = await streamGemmaVoiceTurn({
        contents: nextContents,
        systemInstruction: this.systemInstruction,
        tools: params.includeTools ? this.tools : undefined,
        language: this.language,
        signal,
        onTextDelta: (delta) => {
          if (signal.aborted || this.closed) return;
          agentText += delta;
          this.callbacks.onAgentTranscriptDelta(delta);
        },
        onToolCall: async (name, args, callId) => {
          if (name === 'end_call') {
            this.allowBargeIn = false;
          }
          return await this.callbacks.onToolCall(name, args, callId);
        },
      });

      const rawSpokenText = (result.fullText || agentText).trim();
      const finalSpokenText = cleanVoiceModelOutputText(rawSpokenText) || rawSpokenText;
      const ttsChunks = splitTextForCoalescedTts(finalSpokenText, 420);

      for (const ttsChunk of ttsChunks) {
        if (signal.aborted || this.closed) break;
        this.isSpeakingTts = true;
        try {
          const bytesSent = await streamTtsAudio24k({
            text: ttsChunk,
            voiceName: this.voiceName,
            language: this.language,
            signal,
            onPcm24kChunk: (chunk24k) => {
              if (signal.aborted || this.closed) return;
              agentAudioSent = true;
              this.callbacks.onAudio24kChunk(chunk24k);
            },
          });
          if (bytesSent > 0) {
            agentAudioSent = true;
          }
        } catch (ttsErr) {
          if (!signal.aborted && !this.closed) {
            const msg = ttsErr instanceof Error ? ttsErr.message : String(ttsErr);
            this.notifyWarning(`TTS warning: ${msg}`);
          }
          break;
        }
      }
      this.isSpeakingTts = false;

      if (!signal.aborted && !this.closed) {
        // Keep full call history up to 48 items so Gemma 4 remembers every earlier answer and never repeats questions
        this.contents =
          result.updatedContents.length > 48
            ? result.updatedContents.slice(-48)
            : result.updatedContents;
        this.callbacks.onTurnComplete({
          customerText: params.customerTranscript,
          agentText: finalSpokenText,
          agentAudioSent,
          toolCallsExecuted: result.toolCallsExecuted,
        });
      }
    } catch (err) {
      this.isSpeakingTts = false;
      if (!signal.aborted && !this.closed) {
        const msg = err instanceof Error ? err.message : String(err);

        // Graceful voice recovery: speak deterministic fallback greeting or repeat-prompt so the call never goes dead
        if (!agentAudioSent) {
          this.notifyWarning(`LLM turn recovered with fallback speech: ${msg}`);
          const fallbackLine = (
            params.fallbackSpokenText?.trim() || buildTransientRecoveryLine(this.language)
          ).slice(0, 320);
          try {
            this.callbacks.onAgentTranscriptDelta(fallbackLine);
            this.isSpeakingTts = true;
            const recoveryBytes = await streamTtsAudio24k({
              text: fallbackLine,
              voiceName: this.voiceName,
              language: this.language,
              signal,
              onPcm24kChunk: (chunk24k) => {
                if (signal.aborted || this.closed) return;
                agentAudioSent = true;
                this.callbacks.onAudio24kChunk(chunk24k);
              },
            });
            if (recoveryBytes > 0) agentAudioSent = true;
            this.isSpeakingTts = false;
            if (!signal.aborted && !this.closed) {
              // Keep conversation history uncorrupted if customer turn failed, or seed greeting if opening failed
              if (params.fallbackSpokenText) {
                this.contents = [
                  { role: 'user', parts: [{ text: params.userPrompt }] },
                  { role: 'model', parts: [{ text: fallbackLine }] },
                ];
              }
              this.callbacks.onTurnComplete({
                customerText: params.customerTranscript,
                agentText: fallbackLine,
                agentAudioSent,
                toolCallsExecuted: [],
              });
            }
          } catch (fallbackTtsErr) {
            this.isSpeakingTts = false;
            if (!signal.aborted && !this.closed) {
              const ttsMsg =
                fallbackTtsErr instanceof Error ? fallbackTtsErr.message : String(fallbackTtsErr);
              this.notifyWarning(`TTS warning: ${ttsMsg}`);
              if (params.fallbackSpokenText) {
                this.contents = [
                  { role: 'user', parts: [{ text: params.userPrompt }] },
                  { role: 'model', parts: [{ text: fallbackLine }] },
                ];
              }
              this.callbacks.onTurnComplete({
                customerText: params.customerTranscript,
                agentText: fallbackLine,
                agentAudioSent: false,
                toolCallsExecuted: [],
              });
            }
          }
        } else {
          this.callbacks.onError(msg);
        }
      }
    } finally {
      if (this.activeTurnAbort === controller) {
        this.activeTurnAbort = null;
      }
    }
  }
}

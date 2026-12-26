import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  Check,
  Clock,
  FileSpreadsheet,
  Hand,
  History,
  Mail,
  MessageCircle,
  Mic,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { EDITORIAL_EASE } from './MotionPrimitives';
import { CursiveDraw, MaskedLine } from './FlowMotion';
import {
  INBOUND_SIM_PRESETS,
  INITIAL_BOOKINGS,
  INITIAL_HISTORY,
  INITIAL_ROWS,
  VOICE_PRESETS,
  buildScript,
  computeDemoRoi,
  getClockIst,
  makeCallSid,
  validateIndianPhone,
  type BookingStatus,
  type CheckState,
  type DemoBooking,
  type DemoCallRecord,
  type DemoLang,
  type DemoRow,
  type DemoView,
  type LeadTier,
  type Phase,
  type QueueOrder,
  type Sentiment,
  type TranscriptTurn,
  type VoicePresetId,
} from './demoData';

type RowFilter = 'All' | 'Pending' | 'Hot' | 'Completed' | 'Skipped';
type OutcomeTab = 'whatsapp' | 'email' | 'score';

const LiveVoiceDashes: React.FC<{ active: boolean; listening: boolean }> = ({
  active,
  listening,
}) => {
  const prefersReduced = useReducedMotion();
  const heights = [28, 54, 84, 60, 96, 70, 44, 86, 58, 40, 72, 50, 26];

  return (
    <div aria-hidden="true" className="flex h-6 items-center gap-[2.5px]">
      {heights.map((base, i) => (
        <motion.span
          key={i}
          animate={
            !active || prefersReduced
              ? { scaleY: 0.22, opacity: 0.28 }
              : listening
                ? { scaleY: [0.24, 0.56, 0.3], opacity: [0.45, 0.85, 0.45] }
                : { scaleY: [0.26, base / 100, 0.32], opacity: [0.55, 0.96, 0.55] }
          }
          transition={
            active && !prefersReduced
              ? {
                  duration: listening ? 0.95 : 0.66 + (i % 4) * 0.13,
                  repeat: Infinity,
                  repeatType: 'reverse',
                  delay: i * 0.04,
                  ease: 'easeInOut',
                }
              : { duration: 0.25 }
          }
          className={`h-full w-[2px] origin-center rounded-full ${
            listening ? 'bg-[#D9A782]' : 'bg-[#F5EFE8]'
          }`}
        />
      ))}
    </div>
  );
};

function formatInr(val: number): string {
  return `₹${val < 10 ? val.toFixed(2) : Math.round(val).toLocaleString('en-IN')}`;
}

/**
 * Full-featured miniature VaaniDial product workspace embedded on the landing page.
 * Five interconnected live views sharing one reactive client-side state store:
 *   Outbound (Sheet + Search/Filters + Smart Queue + Barge-in Call + Scoring)
 *   Inbound  (24/7 Reception Bookings + Live Caller Simulation)
 *   Analytics (Live INR ROI Funnel + Cost Calculator + Objections + Interests)
 *   History  (Searchable Plivo CallSids + Full Transcript Drawer)
 *   Voice & Guards (Real Voice Presets, Languages, DND/IST Rules, Cost Rates)
 */
export const InteractiveProductDemo: React.FC = () => {
  const [view, setView] = useState<DemoView>('outbound');

  // Shared live workspace state
  const [rows, setRows] = useState<DemoRow[]>(INITIAL_ROWS);
  const [bookings, setBookings] = useState<DemoBooking[]>(INITIAL_BOOKINGS);
  const [history, setHistory] = useState<DemoCallRecord[]>(INITIAL_HISTORY);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_ROWS[0].id);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string>(INITIAL_HISTORY[0].id);

  // Settings mirrored from real VaaniDial VoiceSettingsView / WorkspaceSettings
  const [lang, setLang] = useState<DemoLang>('Hinglish');
  const [voice, setVoice] = useState<VoicePresetId>('Kore');
  const [queueOrder, setQueueOrder] = useState<QueueOrder>('smart');
  const [respectDnd, setRespectDnd] = useState<boolean>(true);
  const [windowOpen, setWindowOpen] = useState<boolean>(true);
  const [telephonyRate, setTelephonyRate] = useState<number>(1.2);
  const [geminiRate, setGeminiRate] = useState<number>(0.5);
  const [humanRate, setHumanRate] = useState<number>(150);

  // Outbound & inbound filters
  const [search, setSearch] = useState('');
  const [rowFilter, setRowFilter] = useState<RowFilter>('All');
  const [bookingFilter, setBookingFilter] = useState<'All' | BookingStatus>('All');
  const [historySearch, setHistorySearch] = useState('');

  // Call runner state
  const [phase, setPhase] = useState<Phase>('idle');
  const [checks, setChecks] = useState<[CheckState, CheckState, CheckState, CheckState]>([
    'idle',
    'idle',
    'idle',
    'idle',
  ]);
  const [transcript, setTranscript] = useState<TranscriptTurn[]>([]);
  const [canInterrupt, setCanInterrupt] = useState(false);
  const [wasInterrupted, setWasInterrupted] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isQueueMode, setIsQueueMode] = useState(false);
  const [outcomeTab, setOutcomeTab] = useState<OutcomeTab>('score');
  const [previewPayload, setPreviewPayload] = useState<{
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
    slot: string;
    score: number;
    tier: LeadTier;
    sentiment: Sentiment;
    objections: string[];
    nextBestAction: string;
    rowName: string;
    rowNum: number;
  } | null>(null);

  // Add-row inline form
  const [addingRow, setAddingRow] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newIntent, setNewIntent] = useState('B.Tech demo call');
  const [newCategory, setNewCategory] = useState<DemoRow['category']>('EdTech');
  const [newDnd, setNewDnd] = useState(false);

  // Refs for race-free timers
  const timersRef = useRef<number[]>([]);
  const activeRunRowRef = useRef<DemoRow | null>(null);
  const queueRef = useRef<string[]>([]);
  const inboundCursorRef = useRef<number>(0);
  const langRef = useRef<DemoLang>(lang);
  const voiceRef = useRef<VoicePresetId>(voice);
  const respectDndRef = useRef<boolean>(respectDnd);
  const windowOpenRef = useRef<boolean>(windowOpen);
  const rowsRef = useRef<DemoRow[]>(rows);
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);

  langRef.current = lang;
  voiceRef.current = voice;
  respectDndRef.current = respectDnd;
  windowOpenRef.current = windowOpen;
  rowsRef.current = rows;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (transcriptBoxRef.current) {
      transcriptBoxRef.current.scrollTop = transcriptBoxRef.current.scrollHeight;
    }
  }, [transcript]);

  const roi = useMemo(
    () =>
      computeDemoRoi({
        history,
        bookings,
        telephonyRatePerMinInr: telephonyRate,
        geminiCostPerMinInr: geminiRate,
        humanHourlyCostInr: humanRate,
      }),
    [bookings, geminiRate, history, humanRate, telephonyRate]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (rowFilter === 'Pending' && r.status !== 'Pending') return false;
      if (rowFilter === 'Hot' && r.tier !== 'hot' && r.priorityScore < 85) return false;
      if (rowFilter === 'Completed' && r.status !== 'Completed') return false;
      if (rowFilter === 'Skipped' && r.status !== 'Skipped') return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        r.intent.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q)
      );
    });
    if (queueOrder === 'smart') {
      return [...filtered].sort((a, b) => (b.score ?? b.priorityScore) - (a.score ?? a.priorityScore));
    }
    return [...filtered].sort((a, b) => a.rowNum - b.rowNum);
  }, [queueOrder, rowFilter, rows, search]);

  const visibleBookings = useMemo(
    () => bookings.filter((b) => bookingFilter === 'All' || b.status === bookingFilter),
    [bookingFilter, bookings]
  );

  const visibleHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.callSid.toLowerCase().includes(q) ||
        h.intent.toLowerCase().includes(q) ||
        h.direction.toLowerCase().includes(q)
    );
  }, [history, historySearch]);

  const activeHistory = useMemo(
    () => history.find((h) => h.id === selectedHistoryId) ?? history[0],
    [history, selectedHistoryId]
  );

  const selectedRow = useMemo(
    () => rows.find((r) => r.id === selectedId) ?? rows[0],
    [rows, selectedId]
  );

  const stats = useMemo(() => {
    const pending = rows.filter((r) => r.status === 'Pending' || r.status === 'Checking' || r.status === 'Calling').length;
    const completed = rows.filter((r) => r.status === 'Completed').length;
    const skipped = rows.filter((r) => r.status === 'Skipped').length;
    return { pending, completed, skipped, booked: bookings.length };
  }, [bookings.length, rows]);

  const updateRow = useCallback((id: string, patch: Partial<DemoRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const recordOutboundOutcome = useCallback(
    (
      row: DemoRow,
      interrupted: boolean,
      turnsSoFar: TranscriptTurn[],
      continueQueue: () => void
    ) => {
      const script = buildScript(row, langRef.current, interrupted);
      const callSid = makeCallSid();
      const ts = getClockIst();
      setCanInterrupt(false);
      setPhase('sync');

      const syncTurn: TranscriptTurn = {
        id: `sys-${Date.now()}`,
        speaker: 'System',
        text: `Sheet row #${row.rowNum} updated · ${script.score} (${script.tier.toUpperCase()}) · ${script.slot} · ${callSid}`,
        time: '00:15',
      };
      const fullTranscript = [...turnsSoFar, syncTurn];
      setTranscript(fullTranscript);

      updateRow(row.id, {
        status: 'Completed',
        score: script.score,
        tier: script.tier,
        sentiment: script.sentiment,
        outcome: script.outcome,
        slot: script.slot,
        objections: script.objections,
        nextBestAction: script.nextBestAction,
      });

      setPreviewPayload({
        whatsapp: script.whatsapp,
        emailSubject: script.emailSubject,
        emailBody: script.emailBody,
        slot: script.slot,
        score: script.score,
        tier: script.tier,
        sentiment: script.sentiment,
        objections: script.objections,
        nextBestAction: script.nextBestAction,
        rowName: row.name,
        rowNum: row.rowNum,
      });

      const histRec: DemoCallRecord = {
        id: `h-${Date.now()}`,
        callSid,
        direction: 'Outbound',
        name: row.name,
        phone: row.phone,
        intent: row.intent,
        category: row.category,
        language: langRef.current,
        voice: voiceRef.current,
        durationSec: script.durationSec,
        timestamp: ts,
        status: 'Completed',
        score: script.score,
        tier: script.tier,
        sentiment: script.sentiment,
        objections: script.objections,
        nextBestAction: script.nextBestAction,
        slot: script.slot,
        summary: `${script.outcome}. ${script.nextBestAction}.`,
        transcript: fullTranscript,
      };
      setHistory((prev) => [histRec, ...prev]);
      setSelectedHistoryId(histRec.id);

      const newBooking: DemoBooking = {
        id: `bk-${Date.now()}`,
        callSid,
        callerName: row.name,
        phone: row.phone,
        requestType: row.category === 'Hospitality' ? 'Reservation' : 'Booking',
        details: row.intent,
        slot: script.slot,
        status: 'Confirmed',
        syncedToSheet: true,
        timestamp: ts,
      };
      setBookings((prev) => [newBooking, ...prev]);

      schedule(() => {
        if (queueRef.current.length > 0) continueQueue();
        else {
          setIsRunning(false);
          setIsQueueMode(false);
        }
      }, 950);
    },
    [schedule, updateRow]
  );

  const pushBlockedHistory = useCallback((row: DemoRow, reason: string) => {
    const rec: DemoCallRecord = {
      id: `blk-${Date.now()}`,
      callSid: makeCallSid(),
      direction: 'Outbound',
      name: row.name,
      phone: row.phone,
      intent: row.intent,
      category: row.category,
      language: langRef.current,
      voice: voiceRef.current,
      durationSec: 0,
      timestamp: getClockIst(),
      status: 'Blocked',
      score: 0,
      tier: 'cold',
      sentiment: 'neutral',
      objections: [],
      nextBestAction: reason,
      summary: `Blocked server-side before ringing: ${reason}.`,
      transcript: [
        {
          id: `bturn-${Date.now()}`,
          speaker: 'System',
          text: `Pre-flight block: ${reason}. Zero call sent to Plivo.`,
          time: '00:00',
        },
      ],
    };
    setHistory((prev) => [rec, ...prev]);
    setSelectedHistoryId(rec.id);
  }, []);

  const runSingleRow = useCallback(
    (targetRow: DemoRow, continueQueue: () => void) => {
      clearTimers();
      activeRunRowRef.current = targetRow;
      setSelectedId(targetRow.id);
      setIsRunning(true);
      setWasInterrupted(false);
      setCanInterrupt(false);
      setPreviewPayload(null);
      setTranscript([]);
      setPhase('sheet');
      setChecks(['idle', 'idle', 'idle', 'idle']);
      updateRow(targetRow.id, { status: 'Checking', blockReason: undefined });

      const phoneCheck = validateIndianPhone(targetRow.phone);

      schedule(() => {
        setPhase('checks');
        setChecks(['checking', 'idle', 'idle', 'idle']);
      }, 280);

      schedule(() => {
        if (respectDndRef.current && targetRow.dnd) {
          setChecks(['fail', 'idle', 'idle', 'idle']);
          setPhase('blocked');
          const reason = 'DND opt-out flag active';
          updateRow(targetRow.id, { status: 'Skipped', blockReason: reason });
          setTranscript([
            {
              id: `blk-dnd-${Date.now()}`,
              speaker: 'System',
              text: `Stopped at Gate 01 — ${reason} on ${targetRow.phone}. Zero ring sent.`,
              time: '00:00',
            },
          ]);
          pushBlockedHistory(targetRow, reason);
          schedule(() => {
            if (queueRef.current.length > 0) continueQueue();
            else {
              setIsRunning(false);
              setIsQueueMode(false);
            }
          }, 950);
          return;
        }
        setChecks(['pass', 'checking', 'idle', 'idle']);

        schedule(() => {
          if (!windowOpenRef.current) {
            setChecks(['pass', 'fail', 'idle', 'idle']);
            setPhase('blocked');
            const reason = 'Outside 09:00–21:00 IST window';
            updateRow(targetRow.id, { status: 'Skipped', blockReason: reason });
            setTranscript([
              {
                id: `blk-ist-${Date.now()}`,
                speaker: 'System',
                text: 'Stopped at Gate 02 — Simulated clock is 22:15 IST. Auto-queued for 09:00 IST.',
                time: '00:00',
              },
            ]);
            pushBlockedHistory(targetRow, reason);
            schedule(() => {
              if (queueRef.current.length > 0) continueQueue();
              else {
                setIsRunning(false);
                setIsQueueMode(false);
              }
            }, 950);
            return;
          }
          setChecks(['pass', 'pass', 'checking', 'idle']);

          schedule(() => {
            setChecks(['pass', 'pass', 'pass', 'checking']);

            schedule(() => {
              if (!phoneCheck.ok) {
                setChecks(['pass', 'pass', 'pass', 'fail']);
                setPhase('blocked');
                const reason = 'Invalid +91 E.164 format';
                updateRow(targetRow.id, { status: 'Skipped', blockReason: reason });
                setTranscript([
                  {
                    id: `blk-e164-${Date.now()}`,
                    speaker: 'System',
                    text: `Stopped at Gate 04 — "${targetRow.phone}" failed strict +91 normalization.`,
                    time: '00:00',
                  },
                ]);
                pushBlockedHistory(targetRow, reason);
                schedule(() => {
                  if (queueRef.current.length > 0) continueQueue();
                  else {
                    setIsRunning(false);
                    setIsQueueMode(false);
                  }
                }, 950);
                return;
              }

              setChecks(['pass', 'pass', 'pass', 'pass']);
              const normalizedRow = { ...targetRow, phone: phoneCheck.normalized };
              activeRunRowRef.current = normalizedRow;
              updateRow(targetRow.id, { status: 'Calling', phone: phoneCheck.normalized });
              setPhase('voice');

              const script = buildScript(normalizedRow, langRef.current, false);
              const t1: TranscriptTurn = {
                id: `t1-${Date.now()}`,
                speaker: 'VaaniDial',
                text: script.turns[0].text,
                time: script.turns[0].time,
              };
              const t2: TranscriptTurn = {
                id: `t2-${Date.now()}`,
                speaker: 'Lead',
                text: script.turns[1].text,
                time: script.turns[1].time,
              };
              const t3: TranscriptTurn = {
                id: `t3-${Date.now()}`,
                speaker: 'VaaniDial',
                text: script.turns[2].text,
                time: script.turns[2].time,
              };

              setCanInterrupt(true);
              setTranscript([t1]);

              schedule(() => {
                setCanInterrupt(false);
                setTranscript([t1, t2]);

                schedule(() => {
                  setTranscript([t1, t2, t3]);
                  schedule(
                    () => recordOutboundOutcome(normalizedRow, false, [t1, t2, t3], continueQueue),
                    680
                  );
                }, 860);
              }, 1550);
            }, 280);
          }, 260);
        }, 280);
      }, 520);
    },
    [clearTimers, pushBlockedHistory, recordOutboundOutcome, schedule, updateRow]
  );

  const stepQueue = useCallback(() => {
    const nextId = queueRef.current.shift();
    if (!nextId) {
      setIsRunning(false);
      setIsQueueMode(false);
      return;
    }
    const row = rowsRef.current.find((r) => r.id === nextId);
    if (!row) {
      stepQueue();
      return;
    }
    runSingleRow(row, stepQueue);
  }, [runSingleRow]);

  const handleDialSelected = () => {
    if (!selectedRow || isRunning) return;
    queueRef.current = [];
    setIsQueueMode(false);
    runSingleRow(selectedRow, stepQueue);
  };

  const handleRunQueue = () => {
    if (isRunning) return;
    setView('outbound');
    let pool = rows.filter((r) => r.status === 'Pending');
    if (pool.length === 0) {
      const resetRows = rows.map((r) => ({
        ...r,
        status: 'Pending' as const,
        score: undefined,
        tier: undefined,
        sentiment: undefined,
        outcome: undefined,
        slot: undefined,
        blockReason: undefined,
        objections: undefined,
        nextBestAction: undefined,
      }));
      rowsRef.current = resetRows;
      setRows(resetRows);
      pool = resetRows;
    }
    const ordered =
      queueOrder === 'smart'
        ? [...pool].sort((a, b) => b.priorityScore - a.priorityScore)
        : [...pool].sort((a, b) => a.rowNum - b.rowNum);
    queueRef.current = ordered.map((r) => r.id);
    setIsQueueMode(true);
    stepQueue();
  };

  const handleStopQueue = () => {
    clearTimers();
    queueRef.current = [];
    setIsRunning(false);
    setIsQueueMode(false);
    setCanInterrupt(false);
    setPhase('idle');
    setRows((prev) =>
      prev.map((r) => (r.status === 'Checking' || r.status === 'Calling' ? { ...r, status: 'Pending' } : r))
    );
  };

  const handleInterrupt = () => {
    const row = activeRunRowRef.current;
    if (!canInterrupt || !row) return;
    clearTimers();
    setCanInterrupt(false);
    setWasInterrupted(true);

    const alt = buildScript(row, langRef.current, true);
    const t1: TranscriptTurn = {
      id: `cut-${Date.now()}`,
      speaker: 'VaaniDial',
      text: alt.turns[0].text,
      time: alt.turns[0].time,
      interrupted: true,
    };
    const t2: TranscriptTurn = {
      id: `int-${Date.now()}`,
      speaker: 'Lead',
      text: alt.turns[1].text,
      time: alt.turns[1].time,
    };
    const t3: TranscriptTurn = {
      id: `res-${Date.now()}`,
      speaker: 'VaaniDial',
      text: alt.turns[2].text,
      time: alt.turns[2].time,
    };

    setTranscript([t1, t2]);
    schedule(() => {
      setTranscript([t1, t2, t3]);
      schedule(() => recordOutboundOutcome(row, true, [t1, t2, t3], stepQueue), 680);
    }, 820);
  };

  const handleSimulateInbound = () => {
    const preset = INBOUND_SIM_PRESETS[inboundCursorRef.current % INBOUND_SIM_PRESETS.length];
    inboundCursorRef.current += 1;
    const callSid = makeCallSid();
    const ts = getClockIst();
    const fullTurns: TranscriptTurn[] = [
      ...preset.lines.map((l, i) => ({
        id: `in-${Date.now()}-${i}`,
        speaker: l.speaker,
        text: l.text,
        time: l.time,
      })),
      {
        id: `in-sys-${Date.now()}`,
        speaker: 'System',
        text: `Inbound ${preset.requestType} logged to Customer Bookings · ${preset.slot} · ${callSid}`,
        time: '00:16',
      },
    ];

    const newBooking: DemoBooking = {
      id: `bk-in-${Date.now()}`,
      callSid,
      callerName: preset.callerName,
      phone: preset.phone,
      requestType: preset.requestType,
      details: preset.details,
      slot: preset.slot,
      status: 'Confirmed',
      syncedToSheet: true,
      timestamp: ts,
    };
    const newHist: DemoCallRecord = {
      id: `h-in-${Date.now()}`,
      callSid,
      direction: 'Inbound',
      name: preset.callerName,
      phone: preset.phone,
      intent: preset.details,
      category: preset.category,
      language: langRef.current,
      voice: voiceRef.current,
      durationSec: 49,
      timestamp: ts,
      status: 'Completed',
      score: 91,
      tier: 'hot',
      sentiment: 'positive',
      objections: ['Slot availability check'],
      nextBestAction: 'WhatsApp confirmation & pass sent',
      slot: preset.slot,
      summary: `${preset.requestType} confirmed for ${preset.slot}. Synced straight to Customer Bookings.`,
      transcript: fullTurns,
    };

    setBookings((prev) => [newBooking, ...prev]);
    setHistory((prev) => [newHist, ...prev]);
    setSelectedHistoryId(newHist.id);
    setView('inbound');
  };

  const handleReset = () => {
    clearTimers();
    queueRef.current = [];
    activeRunRowRef.current = null;
    setRows(INITIAL_ROWS);
    setBookings(INITIAL_BOOKINGS);
    setHistory(INITIAL_HISTORY);
    setSelectedId(INITIAL_ROWS[0].id);
    setSelectedHistoryId(INITIAL_HISTORY[0].id);
    setPhase('idle');
    setChecks(['idle', 'idle', 'idle', 'idle']);
    setTranscript([]);
    setPreviewPayload(null);
    setCanInterrupt(false);
    setWasInterrupted(false);
    setIsRunning(false);
    setIsQueueMode(false);
    setWindowOpen(true);
    setRespectDnd(true);
    setQueueOrder('smart');
    setLang('Hinglish');
    setVoice('Kore');
    setTelephonyRate(1.2);
    setGeminiRate(0.5);
    setHumanRate(150);
    setSearch('');
    setRowFilter('All');
    setAddingRow(false);
  };

  const handleAddRow = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim() || 'New Lead';
    const nextNum = rows.reduce((m, r) => Math.max(m, r.rowNum), 17) + 1;
    const created: DemoRow = {
      id: `custom-${Date.now()}`,
      rowNum: nextNum,
      name: cleanName,
      company: 'Manual Entry',
      location: 'India',
      phone: newPhone.trim() || '+91 98200 11223',
      intent: newIntent.trim() || 'Demo inquiry',
      category: newCategory,
      dnd: newDnd,
      priorityScore: newDnd ? 45 : 87,
      status: 'Pending',
    };
    setRows((prev) => [...prev, created]);
    setSelectedId(created.id);
    setAddingRow(false);
    setNewName('');
    setNewPhone('');
    setNewDnd(false);
  };

  const navItems: Array<{ id: DemoView; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'outbound', label: 'Outbound', icon: PhoneOutgoing, badge: stats.pending },
    { id: 'inbound', label: 'Inbound', icon: PhoneIncoming, badge: bookings.length },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'history', label: 'History', icon: History, badge: history.length },
    { id: 'settings', label: 'Voice & Guards', icon: SlidersHorizontal },
  ];

  const checkLabels = [
    { name: 'DND opt-out flag', note: !respectDnd ? 'Override off' : selectedRow?.dnd ? 'Flagged' : 'Clear' },
    { name: 'IST calling window', note: windowOpen ? '14:30 IST · Open' : '22:15 IST · Paused' },
    { name: 'Concurrency cap', note: '2 / 10 lines' },
    { name: '+91 E.164 format', note: validateIndianPhone(selectedRow?.phone || '').ok ? 'Normalized' : 'Malformed' },
  ];

  const phaseSteps: Array<{ key: Phase[]; label: string }> = [
    { key: ['sheet', 'checks', 'voice', 'sync', 'blocked'], label: '01 Sheet' },
    { key: ['checks', 'voice', 'sync', 'blocked'], label: '02 Checks' },
    { key: ['voice', 'sync'], label: '03 Voice' },
    { key: ['sync'], label: '04 Sync' },
  ];

  return (
    <section
      id="demo"
      aria-labelledby="demo-heading"
      className="relative z-10 mx-auto max-w-[1320px] px-6 sm:px-10 lg:px-12 py-24 sm:py-32 space-y-10"
    >
      {/* Header row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="max-w-[650px] space-y-3.5">
          <h2
            id="demo-heading"
            className="font-display text-[36px] sm:text-[50px] font-medium tracking-[-0.036em] leading-[1.06] text-[#F5EFE8]"
          >
            <MaskedLine>
              Try the workspace <CursiveDraw className="text-[0.96em]">live.</CursiveDraw>
            </MaskedLine>
          </h2>
          <p className="text-[15px] leading-[1.62] text-[#C8BEB3]/68 max-w-[56ch]">
            A working miniature of VaaniDial&apos;s real dashboard — Smart AI queue, server guards, voice presets, live barge-in, 24/7 inbound bookings, call transcripts, and live INR ROI math.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isRunning ? (
            <button
              type="button"
              onClick={handleStopQueue}
              className="inline-flex h-9 items-center gap-2 rounded-full border border-[#C2866C]/55 bg-[#C2866C]/15 px-4 text-[12.5px] font-medium text-[#F5E0D6] transition-colors hover:bg-[#C2866C]/25 cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop queue</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunQueue}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[#F5EFE8] px-4 text-[12.5px] font-medium text-[#090807] transition-colors hover:bg-[#E7D8C8] cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{stats.pending === 0 ? 'Replay queue' : `Run ${queueOrder === 'smart' ? 'smart' : 'sheet'} queue`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSimulateInbound}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D8C9BA]/22 px-3.5 text-[12.5px] text-[#F0E5D8] transition-colors hover:border-[#DEC0A4]/55 cursor-pointer"
          >
            <PhoneIncoming className="h-3.5 w-3.5 text-[#D9A782]" />
            <span>Simulate inbound</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset sandbox"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D8C9BA]/16 px-3.5 text-[12.5px] text-[#C8BEB3]/74 transition-colors hover:border-[#D8C9BA]/40 hover:text-[#F5EFE8] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Main miniature VaaniDial application shell */}
      <div className="rounded-[24px] border border-[#D8C9BA]/[0.14] bg-[#0B0A09]/84 backdrop-blur-xl overflow-hidden shadow-[0_32px_96px_rgba(0,0,0,0.62)]">
        {/* Top app navigation strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D8C9BA]/[0.1] px-5 sm:px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            {navItems.map(({ id, label, icon: Icon, badge }) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`relative inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12.5px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D8C9BA]/[0.12] text-[#F5EFE8] font-medium'
                      : 'text-[#C8BEB3]/54 hover:text-[#F0E6DC]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#DEC0A4]' : 'text-[#C8BEB3]/42'}`} />
                  <span>{label}</span>
                  {typeof badge === 'number' && (
                    <span className="vd-num text-[10.5px] text-[#C8BEB3]/45">{badge}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 vd-num text-[11px] text-[#C8BEB3]/56">
            <span className="inline-flex items-center gap-1.5">
              <Mic className="h-3 w-3 text-[#D9A782]" />
              {voice} · {lang}
            </span>
            <button
              type="button"
              onClick={() => setWindowOpen((w) => !w)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8C9BA]/16 px-2.5 py-1 transition-colors hover:border-[#D8C9BA]/38 cursor-pointer"
            >
              <Clock className={`h-3 w-3 ${windowOpen ? 'text-[#DEC0A4]' : 'text-[#C2866C]'}`} />
              <span className={windowOpen ? 'text-[#EFE2D4]' : 'text-[#C2866C]'}>
                {windowOpen ? '14:30 IST · Open' : '22:15 IST · Paused'}
              </span>
            </button>
          </div>
        </div>

        {/* Live View Body */}
        <AnimatePresence mode="wait">
          {view === 'outbound' && (
            <motion.div
              key="view-outbound"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
              className="grid grid-cols-1 lg:grid-cols-12"
            >
              {/* Left 7 cols — Outbound Sheet Ledger */}
              <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-[#D8C9BA]/[0.1] flex flex-col">
                {/* Search, Filter & Queue Order toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D8C9BA]/[0.08] px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#C8BEB3]/36" />
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search leads…"
                        className="h-8 w-[160px] sm:w-[190px] rounded-full border border-[#D8C9BA]/14 bg-[#070605] pl-8 pr-3 text-[12px] text-[#F5EFE8] placeholder:text-[#C8BEB3]/32 focus:border-[#D9A782]/50 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      {(['All', 'Pending', 'Hot', 'Completed', 'Skipped'] as RowFilter[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setRowFilter(f)}
                          className={`rounded-full px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                            rowFilter === f
                              ? 'bg-[#D8C9BA]/14 text-[#F5EFE8]'
                              : 'text-[#C8BEB3]/46 hover:text-[#EFE4D8]'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQueueOrder((o) => (o === 'smart' ? 'sheet' : 'smart'))}
                      title="Toggle Smart AI priority vs Google Sheet order"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D8C9BA]/16 px-2.5 text-[11px] text-[#DEC0A4] transition-colors hover:border-[#DEC0A4]/45 cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{queueOrder === 'smart' ? 'Smart AI' : 'Sheet order'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingRow((v) => !v)}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-[#D8C9BA]/16 px-2.5 text-[11px] text-[#F5EFE8]/85 transition-colors hover:border-[#D8C9BA]/40 cursor-pointer"
                    >
                      {addingRow ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      <span>{addingRow ? 'Close' : 'Row'}</span>
                    </button>
                  </div>
                </div>

                {/* Inline Add Row drawer */}
                <AnimatePresence initial={false}>
                  {addingRow && (
                    <motion.form
                      onSubmit={handleAddRow}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                      className="overflow-hidden border-b border-[#D8C9BA]/[0.1] bg-[#12100E]/92"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 px-5 py-3.5 items-end">
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[10px] uppercase tracking-[0.08em] text-[#C8BEB3]/50">Name</span>
                          <input
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            placeholder="Aarav Sharma"
                            className="h-8 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2.5 text-[12px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                          />
                        </label>
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[10px] uppercase tracking-[0.08em] text-[#C8BEB3]/50">Phone (+91)</span>
                          <input
                            value={newPhone}
                            onChange={(e) => setNewPhone(e.target.value)}
                            placeholder="+91 98200 11223"
                            className="h-8 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2.5 vd-num text-[12px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                          />
                        </label>
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[10px] uppercase tracking-[0.08em] text-[#C8BEB3]/50">Intent</span>
                          <input
                            value={newIntent}
                            onChange={(e) => setNewIntent(e.target.value)}
                            className="h-8 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2.5 text-[12px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                          />
                        </label>
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[10px] uppercase tracking-[0.08em] text-[#C8BEB3]/50">Category</span>
                          <select
                            value={newCategory}
                            onChange={(e) => setNewCategory(e.target.value as DemoRow['category'])}
                            className="h-8 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2 text-[12px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                          >
                            <option value="EdTech">EdTech</option>
                            <option value="Clinic">Clinic</option>
                            <option value="Real Estate">Real Estate</option>
                            <option value="Hospitality">Hospitality</option>
                          </select>
                        </label>
                        <div className="sm:col-span-12 flex items-center justify-between pt-1">
                          <label className="inline-flex items-center gap-2 text-[11.5px] text-[#C8BEB3]/74 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newDnd}
                              onChange={(e) => setNewDnd(e.target.checked)}
                              className="accent-[#C2866C]"
                            />
                            Flag row as DND (tests Gate 01 block)
                          </label>
                          <button
                            type="submit"
                            className="h-8 rounded-full bg-[#F5EFE8] px-4 text-[11.5px] font-medium text-[#090807] hover:bg-[#E7D8C8] cursor-pointer"
                          >
                            Insert row
                          </button>
                        </div>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>

                {/* Sheet table */}
                <div className="overflow-x-auto vd-demo-scroll flex-1 max-h-[370px] overflow-y-auto" data-lenis-prevent>
                  <table className="w-full min-w-[560px] text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#0D0C0B]/95 backdrop-blur-md">
                      <tr className="border-b border-[#D8C9BA]/[0.08] vd-num text-[10px] uppercase tracking-[0.12em] text-[#C8BEB3]/42">
                        <th className="py-2.5 pl-5 pr-2 font-normal w-10">#</th>
                        <th className="py-2.5 px-2 font-normal">Lead</th>
                        <th className="py-2.5 px-2 font-normal">Phone</th>
                        <th className="py-2.5 px-2 font-normal">Score</th>
                        <th className="py-2.5 px-2 font-normal">Status</th>
                        <th className="py-2.5 pl-2 pr-5 font-normal">Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D8C9BA]/[0.07]">
                      {visibleRows.map((row) => {
                        const isSelected = selectedRow?.id === row.id;
                        const dispScore = row.score ?? row.priorityScore;
                        return (
                          <tr
                            key={row.id}
                            onClick={() => {
                              if (!isRunning) setSelectedId(row.id);
                            }}
                            className={`transition-colors ${
                              isRunning ? 'cursor-default' : 'cursor-pointer'
                            } ${isSelected ? 'bg-[#D8C9BA]/[0.07]' : 'hover:bg-[#D8C9BA]/[0.03]'}`}
                          >
                            <td className="py-3 pl-5 pr-2 vd-num text-[11.5px] text-[#C8BEB3]/34">{row.rowNum}</td>
                            <td className="py-3 px-2">
                              <div className="text-[13px] font-medium text-[#F5EFE8]">
                                {row.name}
                                {row.dnd && (
                                  <span className="ml-2 vd-num text-[9.5px] uppercase tracking-[0.08em] text-[#C2866C]">
                                    DND
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#C8BEB3]/46">
                                {row.intent} · {row.location}
                              </div>
                            </td>
                            <td className="py-3 px-2 vd-num text-[11.5px] text-[#C8BEB3]/70 whitespace-nowrap">
                              {row.phone}
                            </td>
                            <td className="py-3 px-2 vd-num text-[11.5px] whitespace-nowrap">
                              <span
                                className={
                                  dispScore >= 85
                                    ? 'text-[#DEC0A4]'
                                    : dispScore >= 65
                                      ? 'text-[#C8BEB3]/76'
                                      : 'text-[#C8BEB3]/40'
                                }
                              >
                                {row.status === 'Skipped' ? '—' : dispScore}
                              </span>
                            </td>
                            <td className="py-3 px-2 whitespace-nowrap">
                              <span
                                className={`vd-num text-[10.5px] tracking-[0.08em] uppercase ${
                                  row.status === 'Completed'
                                    ? 'text-[#F5EFE8]'
                                    : row.status === 'Calling'
                                      ? 'text-[#E5C1A0]'
                                      : row.status === 'Skipped'
                                        ? 'text-[#C2866C]'
                                        : row.status === 'Checking'
                                          ? 'text-[#D8C9BA]'
                                          : 'text-[#C8BEB3]/42'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                            <td className="py-3 pl-2 pr-5 text-[11.5px] text-[#C8BEB3]/58">
                              {row.status === 'Completed' ? (
                                <span className="text-[#EDE0D1]">{row.outcome}</span>
                              ) : row.status === 'Skipped' ? (
                                <span className="text-[#C2866C]/92">{row.blockReason}</span>
                              ) : row.status === 'Calling' ? (
                                <span className="text-[#E5C1A0]">Live {lang} call…</span>
                              ) : row.status === 'Checking' ? (
                                <span>Checking gates…</span>
                              ) : (
                                <span className="text-[#C8BEB3]/32">{row.category}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Bottom row action bar */}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[#D8C9BA]/[0.08] px-5 py-3.5">
                  <div className="text-[12px] text-[#C8BEB3]/56">
                    Selected: <span className="font-medium text-[#F5EFE8]">{selectedRow?.name}</span>{' '}
                    <span className="vd-num text-[#C8BEB3]/40">({selectedRow?.company})</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDialSelected}
                    disabled={isRunning || !selectedRow}
                    className="inline-flex h-8.5 items-center gap-2 rounded-full border border-[#D8C9BA]/28 bg-[#D8C9BA]/[0.09] px-4 text-[12px] font-medium text-[#F5EFE8] transition-colors hover:border-[#F5EFE8]/55 hover:bg-[#D8C9BA]/[0.15] disabled:opacity-45 cursor-pointer"
                  >
                    <PhoneCall className="h-3.5 w-3.5 text-[#D9A782]" />
                    <span>{isRunning ? (isQueueMode ? 'Queue running…' : 'Calling…') : 'Dial selected row'}</span>
                    {!isRunning && <ArrowRight className="h-3.5 w-3.5 text-[#C8BEB3]/56" />}
                  </button>
                </div>
              </div>

              {/* Right 5 cols — Live Engine Inspector */}
              <div className="lg:col-span-5 flex flex-col justify-between p-5 space-y-4 bg-[#080706]/58">
                {/* Phase rail */}
                <div className="flex items-center justify-between gap-2 border-b border-[#D8C9BA]/[0.08] pb-3">
                  {phaseSteps.map((step) => (
                    <span
                      key={step.label}
                      className={`vd-num text-[10px] tracking-[0.1em] uppercase transition-colors ${
                        step.key.includes(phase) ? 'text-[#F5EFE8]' : 'text-[#C8BEB3]/28'
                      }`}
                    >
                      {step.label}
                    </span>
                  ))}
                </div>

                {/* 4 Server checks */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {checkLabels.map((item, i) => {
                    const st = checks[i];
                    return (
                      <div key={item.name} className="flex items-start justify-between gap-2 border-t border-[#D8C9BA]/[0.08] pt-2">
                        <div className="min-w-0">
                          <div className="text-[11.5px] text-[#E6DDD3]/86 truncate">{item.name}</div>
                          <div
                            className={`vd-num text-[10px] ${
                              st === 'fail' ? 'text-[#C2866C]' : st === 'pass' ? 'text-[#DEC0A4]' : 'text-[#C8BEB3]/42'
                            }`}
                          >
                            {st === 'pass' ? 'Passed' : st === 'fail' ? 'Blocked' : st === 'checking' ? 'Checking…' : item.note}
                          </div>
                        </div>
                        {st === 'pass' ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#DEC0A4]" />
                        ) : st === 'fail' ? (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#C2866C]" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#C8BEB3]/24" />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Live Transcript & Barge-in */}
                <div className="rounded-xl border border-[#D8C9BA]/[0.1] bg-[#050506]/92 p-3.5 flex flex-col gap-2.5 min-h-[192px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <LiveVoiceDashes
                        active={phase === 'voice'}
                        listening={wasInterrupted && phase === 'voice' && transcript.length === 2}
                      />
                      <span className="vd-num text-[10px] uppercase tracking-[0.12em] text-[#C8BEB3]/52">
                        {phase === 'voice'
                          ? canInterrupt
                            ? `${voice} · Speaking`
                            : 'Listening'
                          : phase === 'blocked'
                            ? 'Gate blocked'
                            : phase === 'sync'
                              ? 'Synced'
                              : phase === 'checks'
                                ? 'Checking'
                                : 'Ready'}
                      </span>
                    </div>
                    {canInterrupt && (
                      <button
                        type="button"
                        onClick={handleInterrupt}
                        className="inline-flex items-center gap-1 rounded-full border border-[#D9A782]/55 bg-[#D9A782]/14 px-2.5 py-1 text-[10.5px] font-medium text-[#F5E6D6] hover:bg-[#D9A782]/24 cursor-pointer"
                      >
                        <Hand className="h-3 w-3" />
                        <span>Interrupt</span>
                      </button>
                    )}
                  </div>

                  <div
                    ref={transcriptBoxRef}
                    data-lenis-prevent
                    className="vd-demo-scroll flex-1 max-h-[168px] overflow-y-auto space-y-2 pr-1"
                  >
                    {transcript.length === 0 ? (
                      <p className="text-[12px] leading-[1.58] text-[#C8BEB3]/38 pt-2">
                        Click <strong className="font-medium text-[#E5D7C8]">Dial selected row</strong> or <strong className="font-medium text-[#E5D7C8]">Run smart queue</strong> to watch lead scoring, server guards, live barge-in, and Sheet/WhatsApp sync update across every tab.
                      </p>
                    ) : (
                      transcript.map((turn) => (
                        <div key={turn.id} className="space-y-0.5">
                          <div className="flex items-baseline gap-2 vd-num text-[9.5px] uppercase tracking-[0.1em]">
                            <span
                              className={
                                turn.speaker === 'VaaniDial'
                                  ? 'text-[#DEC0A4]'
                                  : turn.speaker === 'Lead'
                                    ? 'text-[#F5EFE8]'
                                    : 'text-[#C2866C]'
                              }
                            >
                              {turn.speaker}
                              {turn.interrupted ? ' · barge-in' : ''}
                            </span>
                            <span className="text-[#C8BEB3]/28">{turn.time}</span>
                          </div>
                          <p className="text-[12px] leading-[1.48] text-[#E9E0D6]/88">{turn.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Post-call Score / WhatsApp / Email Preview */}
                {previewPayload ? (
                  <div className="border-t border-[#D8C9BA]/[0.12] pt-3 space-y-2">
                    <div className="flex items-center gap-4 vd-num text-[10px] uppercase tracking-[0.1em]">
                      {(
                        [
                          { id: 'score', label: 'AI Score', icon: Sparkles },
                          { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
                          { id: 'email', label: 'Email', icon: Mail },
                        ] as const
                      ).map(({ id, label, icon: Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setOutcomeTab(id)}
                          className={`inline-flex items-center gap-1 pb-1 border-b transition-colors cursor-pointer ${
                            outcomeTab === id
                              ? 'border-[#DEC0A4] text-[#F5EFE8]'
                              : 'border-transparent text-[#C8BEB3]/42 hover:text-[#E5D7C8]'
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          {label}
                        </button>
                      ))}
                    </div>

                    {outcomeTab === 'score' && (
                      <div className="space-y-1.5 text-[11.5px]">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[#F5EFE8] font-medium">
                            <span className="vd-num text-[#DEC0A4] mr-1.5">{previewPayload.score}/100</span>
                            {previewPayload.tier.toUpperCase()} · {previewPayload.sentiment}
                          </span>
                          <span className="vd-num text-[#C8BEB3]/52">{previewPayload.slot}</span>
                        </div>
                        <p className="text-[#C8BEB3]/68">
                          Objection: <span className="text-[#E9E0D6]">{previewPayload.objections.join(', ')}</span>
                        </p>
                        <p className="text-[#C8BEB3]/68">
                          Next action: <span className="text-[#DEC0A4]">{previewPayload.nextBestAction}</span>
                        </p>
                      </div>
                    )}
                    {outcomeTab === 'whatsapp' && (
                      <p className="text-[11.5px] leading-[1.54] text-[#DFD5CA]/82">{previewPayload.whatsapp}</p>
                    )}
                    {outcomeTab === 'email' && (
                      <div className="space-y-0.5 text-[11.5px]">
                        <div className="font-medium text-[#F5EFE8]">{previewPayload.emailSubject}</div>
                        <p className="text-[#C8BEB3]/68">{previewPayload.emailBody}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="border-t border-[#D8C9BA]/[0.08] pt-2.5 text-[11px] text-[#C8BEB3]/38">
                    Tip: Try switching to <strong className="font-medium text-[#E5D7C8]">Inbound</strong>, <strong className="font-medium text-[#E5D7C8]">Analytics</strong>, <strong className="font-medium text-[#E5D7C8]">History</strong>, or <strong className="font-medium text-[#E5D7C8]">Voice &amp; Guards</strong> above.
                  </p>
                )}
              </div>
            </motion.div>
          )}

          {view === 'inbound' && (
            <motion.div
              key="view-inbound"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
              className="p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="font-display text-[20px] font-medium text-[#F5EFE8] inline-flex items-center gap-2">
                    <CalendarCheck className="h-4 w-4 text-[#DEC0A4]" />
                    24/7 Inbound Bookings
                  </h3>
                  <p className="text-[12.5px] text-[#C8BEB3]/58">
                    Every answered inbound Plivo call writes straight to your Customer Bookings tab with WhatsApp confirmation.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(['All', 'Confirmed', 'Follow-up'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setBookingFilter(f)}
                      className={`rounded-full px-3 py-1 text-[11.5px] cursor-pointer transition-colors ${
                        bookingFilter === f
                          ? 'bg-[#D8C9BA]/16 text-[#F5EFE8]'
                          : 'text-[#C8BEB3]/48 hover:text-[#EFE4D8]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleSimulateInbound}
                    className="ml-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-[#F5EFE8] px-3.5 text-[11.5px] font-medium text-[#090807] hover:bg-[#E7D8C8] cursor-pointer"
                  >
                    <PhoneIncoming className="h-3.5 w-3.5" />
                    Answer simulated caller
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border-t border-[#D8C9BA]/[0.1]">
                <table className="w-full min-w-[660px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#D8C9BA]/[0.08] vd-num text-[10px] uppercase tracking-[0.12em] text-[#C8BEB3]/42">
                      <th className="py-3 pr-3 font-normal">CallSid</th>
                      <th className="py-3 px-3 font-normal">Caller</th>
                      <th className="py-3 px-3 font-normal">Type</th>
                      <th className="py-3 px-3 font-normal">Details</th>
                      <th className="py-3 px-3 font-normal">Slot</th>
                      <th className="py-3 px-3 font-normal">Status</th>
                      <th className="py-3 pl-3 font-normal text-right">Sheet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D8C9BA]/[0.07]">
                    {visibleBookings.map((bk) => (
                      <tr key={bk.id} className="hover:bg-[#D8C9BA]/[0.03] transition-colors">
                        <td className="py-3.5 pr-3 vd-num text-[11.5px] text-[#DEC0A4]/88">{bk.callSid}</td>
                        <td className="py-3.5 px-3">
                          <div className="text-[13px] font-medium text-[#F5EFE8]">{bk.callerName}</div>
                          <div className="vd-num text-[11px] text-[#C8BEB3]/44">{bk.phone}</div>
                        </td>
                        <td className="py-3.5 px-3 vd-num text-[11px] text-[#C8BEB3]/76">{bk.requestType}</td>
                        <td className="py-3.5 px-3 text-[12.5px] text-[#E6DDD3]/82">{bk.details}</td>
                        <td className="py-3.5 px-3 vd-num text-[12px] text-[#F5EFE8]">{bk.slot}</td>
                        <td className="py-3.5 px-3 vd-num text-[11px] uppercase tracking-[0.08em]">
                          <span className={bk.status === 'Confirmed' ? 'text-[#DEC0A4]' : 'text-[#C2866C]'}>
                            {bk.status}
                          </span>
                        </td>
                        <td className="py-3.5 pl-3 text-right vd-num text-[11px] text-[#C8BEB3]/62">
                          <span className="inline-flex items-center gap-1">
                            <FileSpreadsheet className="h-3 w-3 text-[#D9A782]" />
                            Synced · {bk.timestamp}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}

          {view === 'analytics' && (
            <motion.div
              key="view-analytics"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
              className="p-6 space-y-8"
            >
              {/* Live INR KPI strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-b border-[#D8C9BA]/[0.1] pb-6">
                {[
                  { label: 'AI Voice + Plivo Cost', val: formatInr(roi.aiCostInr), note: `${roi.totalMin.toFixed(1)} min total` },
                  { label: 'Human Baseline Savings', val: formatInr(roi.savingsInr), note: `vs ₹${humanRate}/hr rep` },
                  { label: 'Cost per Booking', val: roi.costPerBookingInr !== null ? formatInr(roi.costPerBookingInr) : '—', note: `${roi.booked} confirmed slots` },
                  { label: 'Avg Answered Call', val: `${roi.avgDurationSec}s`, note: `${roi.hot} hot leads scored` },
                ].map((kpi) => (
                  <div key={kpi.label} className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-[0.1em] text-[#C8BEB3]/48">{kpi.label}</div>
                    <div className="font-display text-[32px] font-light tracking-[-0.03em] text-[#F5EFE8] vd-num">
                      {kpi.val}
                    </div>
                    <div className="vd-num text-[11.5px] text-[#DEC0A4]/82">{kpi.note}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Conversion funnel */}
                <div className="lg:col-span-5 space-y-4">
                  <h3 className="font-display text-[17px] font-medium text-[#F5EFE8]">Live Conversion Funnel</h3>
                  <div className="space-y-3.5">
                    {[
                      { stage: 'Dialed', count: roi.dialed },
                      { stage: 'Answered', count: roi.answered },
                      { stage: 'Interested (70+)', count: roi.interested },
                      { stage: 'Booked', count: roi.booked },
                    ].map((s) => {
                      const pct = Math.min(100, Math.round((s.count / Math.max(1, Math.max(roi.dialed, roi.booked))) * 100));
                      return (
                        <div key={s.stage} className="space-y-1.5">
                          <div className="flex items-baseline justify-between text-[12.5px]">
                            <span className="text-[#E6DDD3]/82">{s.stage}</span>
                            <span className="vd-num text-[#F5EFE8]">{s.count}</span>
                          </div>
                          <div className="h-[3px] w-full bg-[#D8C9BA]/[0.1] overflow-hidden">
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: pct / 100 }}
                              transition={{ duration: 0.55, ease: EDITORIAL_EASE }}
                              className="h-full w-full origin-left bg-gradient-to-r from-[#C9A07E] to-[#F5EFE8]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Top Objections */}
                <div className="lg:col-span-4 space-y-4">
                  <h3 className="font-display text-[17px] font-medium text-[#F5EFE8]">Objections Surfaced</h3>
                  <div className="divide-y divide-[#D8C9BA]/[0.08] border-t border-[#D8C9BA]/[0.08]">
                    {roi.topObjections.length === 0 ? (
                      <p className="py-4 text-[12.5px] text-[#C8BEB3]/45">Complete calls to surface live objections.</p>
                    ) : (
                      roi.topObjections.map((o) => (
                        <div key={o.label} className="flex items-center justify-between gap-3 py-3 text-[12.5px]">
                          <span className="text-[#E6DDD3]/82">{o.label}</span>
                          <span className="vd-num text-[#DEC0A4]">
                            {o.count} · {o.pct}%
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Category share */}
                <div className="lg:col-span-3 space-y-4">
                  <h3 className="font-display text-[17px] font-medium text-[#F5EFE8]">Interest Mix</h3>
                  <div className="space-y-3">
                    {roi.categories.map((c) => (
                      <div key={c.category} className="space-y-1">
                        <div className="flex items-baseline justify-between text-[12px]">
                          <span className="text-[#E6DDD3]/80">{c.category}</span>
                          <span className="vd-num text-[#C8BEB3]/68">{c.pct}%</span>
                        </div>
                        <div className="h-[2px] w-full bg-[#D8C9BA]/[0.1]">
                          <div style={{ width: `${c.pct}%` }} className="h-full bg-[#D9A782]/80" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {view === 'history' && (
            <motion.div
              key="view-history"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
              className="grid grid-cols-1 lg:grid-cols-12"
            >
              <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-[#D8C9BA]/[0.1]">
                <div className="border-b border-[#D8C9BA]/[0.08] px-5 py-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#C8BEB3]/36" />
                    <input
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Filter by CallSid, lead, or direction…"
                      className="h-8 w-full rounded-full border border-[#D8C9BA]/14 bg-[#070605] pl-8 pr-3 text-[12px] text-[#F5EFE8] placeholder:text-[#C8BEB3]/32 focus:border-[#D9A782]/50 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="divide-y divide-[#D8C9BA]/[0.07] max-h-[380px] overflow-y-auto vd-demo-scroll" data-lenis-prevent>
                  {visibleHistory.map((h) => {
                    const active = activeHistory?.id === h.id;
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setSelectedHistoryId(h.id)}
                        className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                          active ? 'bg-[#D8C9BA]/[0.07]' : 'hover:bg-[#D8C9BA]/[0.03]'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[13px] font-medium text-[#F5EFE8]">{h.name}</span>
                          <span className="vd-num text-[10.5px] text-[#DEC0A4]/82">{h.callSid}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 vd-num text-[10.5px] text-[#C8BEB3]/52">
                          <span>{h.direction}</span>
                          <span>{h.language} · {h.voice}</span>
                          <span>{h.durationSec}s</span>
                          <span className={h.status === 'Blocked' ? 'text-[#C2866C]' : 'text-[#EFE1D2]'}>
                            {h.status === 'Blocked' ? 'Blocked' : `Score ${h.score}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6 p-5 space-y-4 bg-[#080706]/55">
                {activeHistory ? (
                  <>
                    <div className="flex items-start justify-between gap-4 border-b border-[#D8C9BA]/[0.08] pb-3.5">
                      <div className="space-y-1">
                        <h3 className="font-display text-[19px] font-medium text-[#F5EFE8]">{activeHistory.name}</h3>
                        <p className="vd-num text-[11px] text-[#C8BEB3]/54">
                          {activeHistory.callSid} · {activeHistory.direction} · {activeHistory.timestamp} · {activeHistory.voice}
                        </p>
                      </div>
                      <span
                        className={`vd-num text-[11px] uppercase tracking-[0.1em] ${
                          activeHistory.status === 'Blocked' ? 'text-[#C2866C]' : 'text-[#DEC0A4]'
                        }`}
                      >
                        {activeHistory.status === 'Blocked' ? 'Blocked' : `${activeHistory.score} · ${activeHistory.tier}`}
                      </span>
                    </div>

                    <p className="text-[12.5px] leading-[1.58] text-[#E6DDD3]/82">{activeHistory.summary}</p>

                    <div className="rounded-xl border border-[#D8C9BA]/[0.1] bg-[#050506]/90 p-3.5 space-y-2.5 max-h-[210px] overflow-y-auto vd-demo-scroll" data-lenis-prevent>
                      {activeHistory.transcript.map((turn) => (
                        <div key={turn.id} className="space-y-0.5">
                          <div className="vd-num text-[9.5px] uppercase tracking-[0.1em] text-[#C8BEB3]/40">
                            <span className={turn.speaker === 'VaaniDial' ? 'text-[#DEC0A4]' : turn.speaker === 'System' ? 'text-[#C2866C]' : 'text-[#F5EFE8]'}>
                              {turn.speaker}
                            </span>{' '}
                            · {turn.time}
                          </div>
                          <p className="text-[12px] leading-[1.5] text-[#E9E0D6]/86">{turn.text}</p>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-4 pt-1 text-[11.5px]">
                      <div>
                        <span className="text-[#C8BEB3]/46 block">Sentiment</span>
                        <span className="capitalize text-[#F5EFE8]">{activeHistory.sentiment}</span>
                      </div>
                      <div>
                        <span className="text-[#C8BEB3]/46 block">Next Best Action</span>
                        <span className="text-[#DEC0A4]">{activeHistory.nextBestAction}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-[13px] text-[#C8BEB3]/46">Select a call record to inspect its transcript and scoring.</p>
                )}
              </div>
            </motion.div>
          )}

          {view === 'settings' && (
            <motion.div
              key="view-settings"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
              className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              {/* Voice presets & language */}
              <div className="lg:col-span-6 space-y-5">
                <div className="space-y-1">
                  <h3 className="font-display text-[18px] font-medium text-[#F5EFE8]">Voice Preset &amp; Language</h3>
                  <p className="text-[12.5px] text-[#C8BEB3]/54">Changes apply immediately to every Outbound and Inbound sandbox call.</p>
                </div>

                <div className="inline-flex rounded-full border border-[#D8C9BA]/16 bg-[#070605] p-1">
                  {(['Hinglish', 'Hindi', 'English'] as DemoLang[]).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLang(l)}
                      className={`rounded-full px-4 py-1.5 text-[12px] cursor-pointer transition-colors ${
                        lang === l ? 'bg-[#F5EFE8] text-[#090807] font-medium' : 'text-[#C8BEB3]/62 hover:text-[#F5EFE8]'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-[#D8C9BA]/[0.08] border-t border-[#D8C9BA]/[0.08]">
                  {VOICE_PRESETS.map((vp) => {
                    const active = voice === vp.id;
                    return (
                      <button
                        key={vp.id}
                        type="button"
                        onClick={() => setVoice(vp.id)}
                        className="w-full flex items-center justify-between py-3 text-left cursor-pointer group"
                      >
                        <div>
                          <div className={`text-[13.5px] font-medium ${active ? 'text-[#F5EFE8]' : 'text-[#C8BEB3]/68 group-hover:text-[#F5EFE8]'}`}>
                            {vp.id}
                          </div>
                          <div className="text-[11.5px] text-[#C8BEB3]/44">{vp.tone} · {vp.gender}</div>
                        </div>
                        <span className={`vd-num text-[11px] uppercase tracking-[0.1em] ${active ? 'text-[#DEC0A4]' : 'text-transparent'}`}>
                          Selected
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Guardrails & INR cost modeling */}
              <div className="lg:col-span-6 space-y-6">
                <div className="space-y-4">
                  <h3 className="font-display text-[18px] font-medium text-[#F5EFE8]">Server Guardrails &amp; Queue</h3>
                  <div className="space-y-3 border-t border-[#D8C9BA]/[0.08] pt-4">
                    <label className="flex items-center justify-between gap-4 cursor-pointer">
                      <span>
                        <span className="block text-[13px] text-[#F5EFE8]">Respect DND column &amp; spoken opt-outs</span>
                        <span className="block text-[11.5px] text-[#C8BEB3]/48">Blocks Karan Verma (Row #14) at Gate 01</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={respectDnd}
                        onChange={(e) => setRespectDnd(e.target.checked)}
                        className="h-4 w-4 accent-[#DEC0A4]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-4 cursor-pointer">
                      <span>
                        <span className="block text-[13px] text-[#F5EFE8]">Permitted IST calling window open</span>
                        <span className="block text-[11.5px] text-[#C8BEB3]/48">Toggle off to simulate 22:15 IST hold</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={windowOpen}
                        onChange={(e) => setWindowOpen(e.target.checked)}
                        className="h-4 w-4 accent-[#DEC0A4]"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-4 pt-1">
                      <span className="text-[13px] text-[#F5EFE8]">Bulk queue order</span>
                      <div className="inline-flex rounded-full border border-[#D8C9BA]/16 p-0.5 text-[11.5px]">
                        {(['smart', 'sheet'] as QueueOrder[]).map((ord) => (
                          <button
                            key={ord}
                            type="button"
                            onClick={() => setQueueOrder(ord)}
                            className={`rounded-full px-3 py-1 cursor-pointer ${
                              queueOrder === ord ? 'bg-[#D8C9BA]/18 text-[#F5EFE8]' : 'text-[#C8BEB3]/52'
                            }`}
                          >
                            {ord === 'smart' ? 'Smart AI' : 'Sheet'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-[#D8C9BA]/[0.08] pt-5">
                  <h3 className="font-display text-[17px] font-medium text-[#F5EFE8]">Live ROI Cost Assumptions (INR)</h3>
                  <div className="grid grid-cols-3 gap-3">
                    <label className="space-y-1">
                      <span className="text-[10.5px] uppercase tracking-[0.08em] text-[#C8BEB3]/48">Plivo ₹/min</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={telephonyRate}
                        onChange={(e) => setTelephonyRate(Math.max(0, Number(e.target.value) || 0))}
                        className="h-9 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2.5 vd-num text-[13px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10.5px] uppercase tracking-[0.08em] text-[#C8BEB3]/48">Gemini ₹/min</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={geminiRate}
                        onChange={(e) => setGeminiRate(Math.max(0, Number(e.target.value) || 0))}
                        className="h-9 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2.5 vd-num text-[13px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10.5px] uppercase tracking-[0.08em] text-[#C8BEB3]/48">Human ₹/hr</span>
                      <input
                        type="number"
                        step="10"
                        min="0"
                        value={humanRate}
                        onChange={(e) => setHumanRate(Math.max(0, Number(e.target.value) || 0))}
                        className="h-9 w-full rounded-lg border border-[#D8C9BA]/18 bg-[#070605] px-2.5 vd-num text-[13px] text-[#F5EFE8] focus:border-[#D9A782]/60 focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};

/**
 * Unified Server-Side Gemini AI Client + Speech-to-Text (STT) + Text-to-Speech (TTS) Engine.
 *
 * - LLM Reasoning (Free-Tier Best Gemini via Interactions API `ai.interactions.create`):
 *     * Live Voice Dialogue: `gemini-3.5-flash-lite` primary (~1s latency, high free-tier quota)
 *       with automatic failover & quota-cooldown routing across `gemini-4-hydrogen` (Gemini 4 Flash)
 *       and `gemini-3.8-flash`, OR optional custom OpenAI-compatible GEMMA_API_URL.
 *     * Post-Call Analysis & Sheet Backfill: `gemini-3.5-flash-lite` primary (~1s latency, high free-tier quota)
 *       with automatic failover & quota-cooldown routing across `gemini-3.8-flash` and `gemini-4-hydrogen`.
 * - STT: `gemini-3.5-transcribe` via Interactions API (v1beta), or custom Whisper STT_API_URL.
 * - TTS: `gemini-3.8-flash-tts` / `gemini-3.1-flash-tts-preview` / `gemini-2.5-flash-preview-tts`
 *   / `gemini-3.8-flash-lite-tts` (24kHz PCM16), or custom TTS_API_URL.
 */

import { GoogleGenAI } from '@google/genai';
import type { Content, FunctionDeclaration, Part } from '@google/genai';
import { cleanEnvValue, resamplePcm16 } from '../utils/telephonyAudio.ts';
import {
  computeExponentialJitterDelayMs,
  extractJsonObjectFromText,
  formatReadableGemmaError,
  isQuotaExhaustedError,
  isTransientOrCapacityError,
  pcm16ToWavBuffer,
  sanitizeSpokenTextForTts,
  sanitizeSttTranscript,
  stripWavHeaderIfPresent,
} from '../utils/gemmaVoicePipeline.ts';
import type { ConversationLanguage } from '../types/calling.ts';

const JSON_REQUEST_TIMEOUT_MS = 28_000;
const VOICE_FIRST_CHUNK_TIMEOUT_MS = 12_000;
const VOICE_FALLBACK_FIRST_CHUNK_TIMEOUT_MS = 16_000;
const VOICE_TOTAL_REQUEST_TIMEOUT_MS = 32_000;
const STT_REQUEST_TIMEOUT_MS = 15_000;
const TTS_FIRST_CHUNK_TIMEOUT_MS = 10_000;
const TTS_TOTAL_REQUEST_TIMEOUT_MS = 28_000;
const TTS_QUOTA_COOLDOWN_MS = 65_000;
const LLM_RPM_COOLDOWN_MS = 90_000;
const LLM_RPD_COOLDOWN_MS = 60 * 60_000;
const ttsQuotaCooldownUntil = new Map<string, number>();
const llmQuotaCooldownUntil = new Map<string, number>();

// Dedicated server-side Gemini Interactions API client (default v1) with telemetry User-Agent
const geminiAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

export interface GemmaRuntimeConfig {
  provider: 'hosted-gemini' | 'openai-compatible';
  configured: boolean;
  llmConfigured: boolean;
  voiceConfigured: boolean;
  gemmaApiUrl: string;
  analysisModel: string;
  voiceModel: string;
  sttProvider: 'gemini-transcribe' | 'custom-http';
  sttModel: string;
  sttApiUrl: string;
  ttsProvider: 'gemini-tts' | 'custom-http';
  ttsModel: string;
  ttsApiUrl: string;
}

export function getGemmaRuntimeConfig(): GemmaRuntimeConfig {
  const gemmaApiUrl = cleanEnvValue(process.env.GEMMA_API_URL).replace(/\/+$/, '');
  const gemmaApiKey = cleanEnvValue(process.env.GEMMA_API_KEY);
  const geminiKey = cleanEnvValue(process.env.GEMINI_API_KEY);
  const defaultModelOverride = cleanEnvValue(process.env.GEMINI_MODEL) || cleanEnvValue(process.env.GEMMA_MODEL);

  const sttApiUrl = cleanEnvValue(process.env.STT_API_URL).replace(/\/+$/, '');
  const ttsApiUrl = cleanEnvValue(process.env.TTS_API_URL).replace(/\/+$/, '');

  const isExternalGemma = Boolean(gemmaApiUrl);
  const analysisModel =
    cleanEnvValue(process.env.GEMINI_ANALYSIS_MODEL) ||
    cleanEnvValue(process.env.GEMMA_ANALYSIS_MODEL) ||
    defaultModelOverride ||
    (isExternalGemma ? 'gemma4:31b' : 'gemini-3.5-flash-lite');
  const voiceModel =
    cleanEnvValue(process.env.GEMINI_VOICE_MODEL) ||
    cleanEnvValue(process.env.GEMMA_VOICE_MODEL) ||
    defaultModelOverride ||
    (isExternalGemma ? 'gemma4:26b' : 'gemini-3.5-flash-lite');

  const sttModel =
    cleanEnvValue(process.env.STT_MODEL) ||
    (sttApiUrl ? 'whisper-large-v3-turbo' : 'gemini-3.5-transcribe');
  const ttsModel =
    cleanEnvValue(process.env.TTS_MODEL) ||
    (ttsApiUrl ? 'tts-1' : 'gemini-3.8-flash-tts');

  const llmConfigured = isExternalGemma ? Boolean(gemmaApiUrl || gemmaApiKey) : Boolean(geminiKey);
  const sttReady = Boolean(sttApiUrl || geminiKey);
  const ttsReady = Boolean(ttsApiUrl || geminiKey);
  const voiceConfigured = llmConfigured && sttReady && ttsReady;

  return {
    provider: isExternalGemma ? 'openai-compatible' : 'hosted-gemini',
    configured: llmConfigured,
    llmConfigured,
    voiceConfigured,
    gemmaApiUrl,
    analysisModel,
    voiceModel,
    sttProvider: sttApiUrl ? 'custom-http' : 'gemini-transcribe',
    sttModel,
    sttApiUrl,
    ttsProvider: ttsApiUrl ? 'custom-http' : 'gemini-tts',
    ttsModel,
    ttsApiUrl,
  };
}

function getGemmaBearerKey(): string {
  return cleanEnvValue(process.env.GEMMA_API_KEY) || cleanEnvValue(process.env.GEMINI_API_KEY);
}

function getFallbackGemmaUrl(): string {
  return cleanEnvValue(process.env.GEMMA_FALLBACK_API_URL).replace(/\/+$/, '');
}

function getFallbackSttUrl(): string {
  return cleanEnvValue(process.env.STT_FALLBACK_API_URL).replace(/\/+$/, '');
}

function getFallbackTtsUrl(): string {
  return cleanEnvValue(process.env.TTS_FALLBACK_API_URL).replace(/\/+$/, '');
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function markLlmCooldownIfQuotaOrCongested(model: string, err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (isQuotaExhaustedError(err)) {
    const isDaily = /per day|daily limit|12h|retry in \d+h/i.test(msg);
    llmQuotaCooldownUntil.set(model, Date.now() + (isDaily ? LLM_RPD_COOLDOWN_MS : LLM_RPM_COOLDOWN_MS));
    return true;
  }
  if (/high demand|DEADLINE_EXCEEDED|first-chunk timeout|503 UNAVAILABLE/i.test(msg)) {
    llmQuotaCooldownUntil.set(model, Date.now() + 45_000);
  }
  return false;
}

function getHostedGeminiCandidateModels(primaryModel: string, mode: 'voice' | 'json'): string[] {
  const ordered: string[] = [];
  const pushUnique = (model: string) => {
    if (model && !ordered.includes(model)) ordered.push(model);
  };
  if (primaryModel && (primaryModel.startsWith('gemini-') || primaryModel.startsWith('gemma-'))) {
    pushUnique(primaryModel);
  }
  if (mode === 'voice') {
    // Ultra-fast free tier primary -> Gemini 3.8 Flash -> Gemini 4 Hydrogen
    pushUnique('gemini-3.5-flash-lite');
    pushUnique('gemini-3.8-flash');
    pushUnique('gemini-4-hydrogen');
  } else {
    // Fast high-quota JSON analysis primary -> Gemini 3.8 Flash -> Gemini 4 Hydrogen
    pushUnique('gemini-3.5-flash-lite');
    pushUnique('gemini-3.8-flash');
    pushUnique('gemini-4-hydrogen');
  }
  const now = Date.now();
  const active = ordered.filter((m) => (llmQuotaCooldownUntil.get(m) ?? 0) <= now);
  return active.length > 0 ? active : ordered;
}

function getThinkingLevelForGeminiModel(model: string): 'minimal' | 'low' {
  // gemini-3.5-flash-lite uses "minimal"; gemini-4-hydrogen & gemini-3.8-flash require "low" (minimal returns 400 on gemini-4-hydrogen)
  return model.includes('flash-lite') ? 'minimal' : 'low';
}

interface TimedAbortState {
  controller: AbortController;
  didTimeout: () => boolean;
  getTimeoutReason: () => string;
  clearFirstChunkTimer: () => void;
  dispose: () => void;
}

function createTimedAbortController(options: {
  totalTimeoutMs: number;
  firstChunkTimeoutMs?: number;
  parentSignal?: AbortSignal;
  label: string;
}): TimedAbortState {
  const controller = new AbortController();
  let timedOut = false;
  let timeoutReason = '';
  let firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
  let totalTimer: ReturnType<typeof setTimeout> | null = null;

  const onParentAbort = () => {
    controller.abort();
  };

  if (options.parentSignal?.aborted) {
    controller.abort();
  } else {
    options.parentSignal?.addEventListener('abort', onParentAbort, { once: true });
    if (options.firstChunkTimeoutMs && options.firstChunkTimeoutMs > 0) {
      firstChunkTimer = setTimeout(() => {
        timedOut = true;
        timeoutReason = `503 UNAVAILABLE: ${options.label} first-chunk timeout after ${options.firstChunkTimeoutMs}ms.`;
        controller.abort();
      }, options.firstChunkTimeoutMs);
    }
    if (options.totalTimeoutMs > 0) {
      totalTimer = setTimeout(() => {
        timedOut = true;
        timeoutReason = `504 DEADLINE_EXCEEDED: ${options.label} request timeout after ${options.totalTimeoutMs}ms.`;
        controller.abort();
      }, options.totalTimeoutMs);
    }
  }

  return {
    controller,
    didTimeout: () => timedOut,
    getTimeoutReason: () => timeoutReason,
    clearFirstChunkTimer: () => {
      if (firstChunkTimer) {
        clearTimeout(firstChunkTimer);
        firstChunkTimer = null;
      }
    },
    dispose: () => {
      if (firstChunkTimer) {
        clearTimeout(firstChunkTimer);
        firstChunkTimer = null;
      }
      if (totalTimer) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
      options.parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

/**
 * Strips empty thought helper (kept for backwards compatibility when reading custom endpoints).
 */
function buildInteractionInputFromContents(contents: Content[]): Array<Record<string, unknown>> {
  const turns: Array<Record<string, unknown>> = [];
  for (const item of contents) {
    const parts = item.parts ?? [];
    if (item.role === 'user') {
      const fnResponses = parts.filter((p) => Boolean(p.functionResponse));
      for (const frPart of fnResponses) {
        const fr = frPart.functionResponse!;
        turns.push({
          type: 'function_result',
          call_id: fr.id || fr.name || 'tool_call',
          name: fr.name || '',
          result: JSON.stringify(fr.response ?? {}),
        });
      }
      const userTexts = parts
        .map((p) => (typeof p.text === 'string' && !p.thought ? p.text : ''))
        .filter(Boolean)
        .join(' ')
        .trim();
      if (userTexts) {
        turns.push({
          type: 'user_input',
          content: [{ type: 'text', text: userTexts }],
        });
      }
    } else if (item.role === 'model') {
      for (const p of parts) {
        if (p.thoughtSignature && !p.functionCall && !p.text) {
          turns.push({
            type: 'thought',
            signature: p.thoughtSignature,
          });
        }
      }
      const fnCalls = parts.filter((p) => Boolean(p.functionCall));
      if (fnCalls.length > 0) {
        const sigPart = parts.find((p) => Boolean(p.thoughtSignature));
        if (sigPart?.thoughtSignature && !parts.some((p) => p.thoughtSignature && !p.functionCall && !p.text)) {
          turns.push({
            type: 'thought',
            signature: sigPart.thoughtSignature,
          });
        }
        for (const fcPart of fnCalls) {
          const fc = fcPart.functionCall!;
          turns.push({
            type: 'function_call',
            id: fc.id || `call_${Date.now()}`,
            name: fc.name || '',
            arguments: (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<string, unknown>,
          });
        }
      }
      const modelTexts = parts
        .map((p) => (typeof p.text === 'string' && !p.thought ? p.text : ''))
        .filter(Boolean)
        .join(' ')
        .trim();
      if (modelTexts) {
        turns.push({
          type: 'model_output',
          content: [{ type: 'text', text: modelTexts }],
        });
      }
    }
  }
  return turns;
}

/**
 * Converts a @google/genai Type enum schema object into standard JSON Schema
 * so Gemma 4 JSON prompts and OpenAI-compatible tool declarations stay exact.
 */
function toPlainJsonSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map((item) => toPlainJsonSchema(item));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else {
      out[k] = toPlainJsonSchema(v);
    }
  }
  return out;
}

async function callOpenAiCompatibleGemmaJson<T>(params: {
  endpointUrl: string;
  model: string;
  fullPrompt: string;
  systemInstruction?: string;
  temperature: number;
  timeoutMs: number;
  contextLabel: string;
  fallbackTriggered: boolean;
}): Promise<T> {
  const endpoint = params.endpointUrl.endsWith('/chat/completions')
    ? params.endpointUrl
    : `${params.endpointUrl}/chat/completions`;
  const apiKey = getGemmaBearerKey();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({ role: 'user', content: params.fullPrompt });

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const startMs = Date.now();
    const timed = createTimedAbortController({
      totalTimeoutMs: params.timeoutMs,
      label: `OpenAI-compatible Gemma JSON (${params.model})`,
    });
    try {
      let res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: timed.controller.signal,
        body: JSON.stringify({
          model: params.model,
          messages,
          temperature: params.temperature,
          response_format: { type: 'json_object' },
        }),
      });

      if (res.status === 400 || res.status === 422) {
        res = await fetch(endpoint, {
          method: 'POST',
          headers,
          signal: timed.controller.signal,
          body: JSON.stringify({
            model: params.model,
            messages,
            temperature: params.temperature,
          }),
        });
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Gemma endpoint HTTP ${res.status}: ${errBody.slice(0, 220)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = (data.choices?.[0]?.message?.content || '').trim();
      if (!content) {
        throw new Error('Gemma endpoint returned empty response.');
      }
      const parsed = extractJsonObjectFromText<T>(content);
      console.log(
        `[Gemma 4 JSON] tag=${params.contextLabel} provider=openai-compatible model=${params.model} attempt=${attempt + 1}/2 latencyMs=${Date.now() - startMs} fallback=${params.fallbackTriggered} status=ok`
      );
      return parsed;
    } catch (err) {
      lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
      const latencyMs = Date.now() - startMs;
      const willRetry = attempt === 0 && isTransientOrCapacityError(lastErr) && !timed.didTimeout();
      console.log(
        `[Gemma 4 JSON] tag=${params.contextLabel} provider=openai-compatible model=${params.model} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=${willRetry ? 'retrying' : 'exhausted'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
      );
      if (willRetry) {
        const delayMs = computeExponentialJitterDelayMs(attempt, { baseDelayMs: 450, maxDelayMs: 2000 });
        await sleepWithAbort(delayMs);
        continue;
      }
      throw lastErr;
    } finally {
      timed.dispose();
    }
  }
  throw lastErr;
}

/**
 * Generates structured JSON output using free-tier Gemini models via Interactions API
 * (`gemini-3.5-flash-lite` primary -> automatic quota-cooldown failover to `gemini-3.8-flash`
 * and `gemini-4-hydrogen`, plus optional custom GEMMA_API_URL).
 */
export async function generateGemmaJson<T = Record<string, unknown>>(params: {
  prompt: string;
  systemInstruction?: string;
  schema?: unknown;
  model?: string;
  temperature?: number;
  timeoutMs?: number;
  contextLabel?: string;
}): Promise<T> {
  const cfg = getGemmaRuntimeConfig();
  const targetModel = params.model || cfg.analysisModel;
  const temperature = params.temperature ?? 0.15;
  const timeoutMs = Math.max(5_000, params.timeoutMs ?? JSON_REQUEST_TIMEOUT_MS);
  const contextLabel = params.contextLabel || 'analysis';

  const schemaDescription = params.schema
    ? `\n\nOutput MUST be valid JSON matching this JSON Schema (no markdown fences, no commentary):\n${JSON.stringify(
        toPlainJsonSchema(params.schema),
        null,
        2
      )}`
    : '\n\nReturn ONLY a valid JSON object (no markdown fences, no extra text).';

  const fullPrompt = `${params.prompt}${schemaDescription}`;
  const hasGeminiKey = Boolean(cleanEnvValue(process.env.GEMINI_API_KEY));

  // If custom GEMMA_API_URL is configured as primary, run with retry + timeout and fall back to hosted Gemini if GEMINI_API_KEY exists
  if (cfg.provider === 'openai-compatible' && cfg.gemmaApiUrl) {
    try {
      return await callOpenAiCompatibleGemmaJson<T>({
        endpointUrl: cfg.gemmaApiUrl,
        model: targetModel,
        fullPrompt,
        systemInstruction: params.systemInstruction,
        temperature,
        timeoutMs,
        contextLabel,
        fallbackTriggered: false,
      });
    } catch (customErr) {
      if (!hasGeminiKey || !isTransientOrCapacityError(customErr)) {
        throw new Error(formatReadableGemmaError(customErr));
      }
      console.warn(
        `[Gemini JSON] tag=${contextLabel} custom GEMMA_API_URL failed, falling back to hosted Gemini...`
      );
    }
  }

  if (!hasGeminiKey) {
    throw new Error('GEMINI_API_KEY is missing on the server for Gemini API.');
  }

  const candidateModels = getHostedGeminiCandidateModels(targetModel, 'json');
  const plainSchema = params.schema ? (toPlainJsonSchema(params.schema) as Record<string, unknown>) : undefined;
  let lastErr: unknown = null;

  for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx += 1) {
    const candidateModel = candidateModels[modelIdx];
    const isModelFallback = modelIdx > 0 || cfg.provider === 'openai-compatible';
    const maxAttempts = candidateModel === 'gemini-4-hydrogen' ? 1 : 2;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const startMs = Date.now();
      const timed = createTimedAbortController({
        totalTimeoutMs: timeoutMs,
        label: `Hosted Gemini JSON (${candidateModel})`,
      });

      try {
        const interactionPromise = geminiAi.interactions.create({
          model: candidateModel,
          input: params.prompt,
          ...(params.systemInstruction ? { system_instruction: params.systemInstruction } : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            ...(plainSchema ? { schema: plainSchema } : {}),
          },
          generation_config: {
            thinking_level: getThinkingLevelForGeminiModel(candidateModel),
          },
          store: false,
        });

        const interaction = await Promise.race([
          interactionPromise,
          new Promise<never>((_, reject) => {
            timed.controller.signal.addEventListener(
              'abort',
              () => {
                reject(
                  new Error(
                    timed.didTimeout()
                      ? timed.getTimeoutReason()
                      : 'Gemini JSON request aborted.'
                  )
                );
              },
              { once: true }
            );
          }),
        ]);

        const rawText = (interaction.output_text || '').trim();
        if (!rawText) {
          throw new Error(`503 UNAVAILABLE: ${candidateModel} returned empty response.`);
        }

        const parsed = extractJsonObjectFromText<T>(rawText);
        console.log(
          `[Gemini JSON] tag=${contextLabel} provider=hosted-gemini model=${candidateModel} attempt=${attempt + 1}/${maxAttempts} latencyMs=${Date.now() - startMs} fallback=${isModelFallback} status=ok`
        );
        return parsed;
      } catch (err) {
        lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
        const latencyMs = Date.now() - startMs;
        const quotaHit = markLlmCooldownIfQuotaOrCongested(candidateModel, lastErr);
        const transient = isTransientOrCapacityError(lastErr);
        const hasMoreAttemptsOrModels =
          transient &&
          ((!quotaHit && attempt + 1 < maxAttempts && !timed.didTimeout() && latencyMs < 10_000) ||
            modelIdx + 1 < candidateModels.length ||
            Boolean(getFallbackGemmaUrl()));

        const logFn = hasMoreAttemptsOrModels ? console.log : console.warn;
        logFn(
          `[Gemini JSON] tag=${contextLabel} provider=hosted-gemini model=${candidateModel} attempt=${attempt + 1}/${maxAttempts} latencyMs=${latencyMs} fallback=${isModelFallback} status=${hasMoreAttemptsOrModels ? 'failing_over' : 'exhausted'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
        );

        if (!transient) {
          throw new Error(formatReadableGemmaError(lastErr));
        }

        if (quotaHit || timed.didTimeout() || latencyMs >= 10_000) {
          break;
        }

        if (attempt + 1 < maxAttempts) {
          const delayMs = computeExponentialJitterDelayMs(attempt, {
            baseDelayMs: 400,
            maxDelayMs: 2000,
          });
          await sleepWithAbort(delayMs);
        }
      } finally {
        timed.dispose();
      }
    }
  }

  // Optional GEMMA_FALLBACK_API_URL rescue if hosted models are down
  const fallbackGemmaUrl = getFallbackGemmaUrl();
  if (fallbackGemmaUrl) {
    try {
      return await callOpenAiCompatibleGemmaJson<T>({
        endpointUrl: fallbackGemmaUrl,
        model: cleanEnvValue(process.env.GEMMA_FALLBACK_MODEL) || 'gemma4:31b',
        fullPrompt,
        systemInstruction: params.systemInstruction,
        temperature,
        timeoutMs,
        contextLabel,
        fallbackTriggered: true,
      });
    } catch (fallbackErr) {
      lastErr = fallbackErr;
    }
  }

  throw new Error(formatReadableGemmaError(lastErr));
}

export interface GemmaToolExecutionResult {
  response: Record<string, unknown>;
}

export interface GemmaVoiceTurnParams {
  contents: Content[];
  systemInstruction: string;
  tools?: FunctionDeclaration[];
  model?: string;
  language?: ConversationLanguage;
  signal?: AbortSignal;
  onTextDelta?: (chunk: string) => void;
  onToolCall?: (
    name: string,
    args: Record<string, unknown>,
    callId: string
  ) => Promise<GemmaToolExecutionResult> | GemmaToolExecutionResult;
}

export interface GemmaVoiceTurnOutput {
  fullText: string;
  updatedContents: Content[];
  toolCallsExecuted: string[];
}

function buildOpenAiMessagesFromContents(
  systemInstruction: string,
  contents: Content[]
): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  if (systemInstruction.trim()) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  for (const turn of contents) {
    const parts = turn.parts ?? [];
    const textJoined = parts
      .map((p) => (typeof p.text === 'string' && !p.thought ? p.text : ''))
      .filter(Boolean)
      .join(' ')
      .trim();

    if (turn.role === 'user') {
      const fnResponses = parts.filter((p) => Boolean(p.functionResponse));
      if (fnResponses.length > 0) {
        for (const frPart of fnResponses) {
          const fr = frPart.functionResponse!;
          messages.push({
            role: 'tool',
            tool_call_id: fr.id || fr.name || 'tool_call',
            name: fr.name,
            content: JSON.stringify(fr.response ?? {}),
          });
        }
      }
      if (textJoined) {
        messages.push({ role: 'user', content: textJoined });
      }
    } else if (turn.role === 'model') {
      const fnCalls = parts.filter((p) => Boolean(p.functionCall));
      if (fnCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: textJoined || null,
          tool_calls: fnCalls.map((fcPart, idx) => ({
            id: fcPart.functionCall!.id || `call_${idx}`,
            type: 'function',
            function: {
              name: fcPart.functionCall!.name,
              arguments: JSON.stringify(fcPart.functionCall!.args ?? {}),
            },
          })),
        });
      } else if (textJoined) {
        messages.push({ role: 'assistant', content: textJoined });
      }
    }
  }
  return messages;
}

function buildPostToolFallbackAck(
  toolCallsExecuted: string[],
  language?: ConversationLanguage
): string {
  const booked = toolCallsExecuted.includes('save_inbound_booking');
  if (language === 'Hindi') {
    return booked
      ? 'आपकी बुकिंग की जानकारी सेव कर ली गई है। कॉल करने के लिए धन्यवाद, आपका दिन शुभ हो!'
      : 'आपके समय के लिए धन्यवाद। आपका दिन शुभ हो!';
  }
  if (language === 'Hinglish') {
    return booked
      ? 'Aapki booking details note kar li gayi hain. Call karne ke liye thank you, have a great day!'
      : 'Aapke time ke liye thank you. Have a great day!';
  }
  return booked
    ? 'Your booking details have been noted. Thank you for calling, have a great day!'
    : 'Thank you for your time. Have a great day!';
}

async function runOpenAiVoiceHop(params: {
  endpointUrl: string;
  model: string;
  systemInstruction: string;
  workingContents: Content[];
  tools?: FunctionDeclaration[];
  hop: number;
  fallbackTriggered: boolean;
  signal?: AbortSignal;
  onTextDelta?: (chunk: string) => void;
}): Promise<{ turnText: string; collectedCallParts: Part[] }> {
  const endpoint = params.endpointUrl.endsWith('/chat/completions')
    ? params.endpointUrl
    : `${params.endpointUrl}/chat/completions`;
  const apiKey = getGemmaBearerKey();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const openAiTools = (params.tools ?? []).map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description || '',
      parameters: toPlainJsonSchema(t.parameters),
    },
  }));

  const messages = buildOpenAiMessagesFromContents(params.systemInstruction, params.workingContents);

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const startMs = Date.now();
    const timed = createTimedAbortController({
      firstChunkTimeoutMs: VOICE_FIRST_CHUNK_TIMEOUT_MS,
      totalTimeoutMs: VOICE_TOTAL_REQUEST_TIMEOUT_MS,
      parentSignal: params.signal,
      label: `OpenAI-compatible Gemma Voice (${params.model})`,
    });

    let emittedInAttempt = false;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: timed.controller.signal,
        body: JSON.stringify({
          model: params.model,
          messages,
          ...(openAiTools.length > 0 ? { tools: openAiTools } : {}),
          temperature: 0.35,
          top_p: 0.85,
          stream: true,
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Gemma voice HTTP ${res.status}: ${errBody.slice(0, 220)}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let turnText = '';
      const toolAccum = new Map<number, { id: string; name: string; argsRaw: string }>();

      while (true) {
        if (params.signal?.aborted) {
          await reader.cancel().catch(() => {});
          break;
        }
        const { value, done } = await reader.read();
        if (done) break;
        timed.clearFirstChunkTimer();
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{
                delta?: {
                  content?: string;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
              }>;
            };
            const delta = parsed.choices?.[0]?.delta;
            if (delta?.content) {
              emittedInAttempt = true;
              turnText += delta.content;
              params.onTextDelta?.(delta.content);
            }
            for (const tc of delta?.tool_calls ?? []) {
              const idx = tc.index ?? 0;
              const existing = toolAccum.get(idx) ?? {
                id: tc.id || `call_${Date.now()}_${idx}`,
                name: '',
                argsRaw: '',
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) {
                emittedInAttempt = true;
                existing.name += tc.function.name;
              }
              if (tc.function?.arguments) existing.argsRaw += tc.function.arguments;
              toolAccum.set(idx, existing);
            }
          } catch {
            // ignore partial SSE JSON frame
          }
        }
      }

      const collectedCallParts: Part[] = [];
      for (const tc of Array.from(toolAccum.values()).filter((c) => Boolean(c.name))) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = tc.argsRaw ? JSON.parse(tc.argsRaw) : {};
        } catch {
          parsedArgs = {};
        }
        collectedCallParts.push({
          functionCall: {
            id: tc.id,
            name: tc.name,
            args: parsedArgs,
          },
        });
      }

      if (!params.signal?.aborted && !turnText.trim() && collectedCallParts.length === 0) {
        throw new Error('503 UNAVAILABLE: Gemma voice endpoint returned empty stream response.');
      }

      const toolsLabel = collectedCallParts.map((p) => p.functionCall?.name).filter(Boolean).join(',') || 'none';
      console.log(
        `[Gemma 4 Voice] hop=${params.hop + 1} provider=openai-compatible model=${params.model} attempt=${attempt + 1}/2 latencyMs=${Date.now() - startMs} fallback=${params.fallbackTriggered} chars=${turnText.length} tools=${toolsLabel} status=ok`
      );
      return { turnText, collectedCallParts };
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      if (params.signal?.aborted && !timed.didTimeout()) {
        console.log(
          `[Gemma 4 Voice] hop=${params.hop + 1} provider=openai-compatible model=${params.model} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=cancelled reason=caller_aborted`
        );
        return { turnText: '', collectedCallParts: [] };
      }
      lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
      const willRetry =
        !emittedInAttempt &&
        !timed.didTimeout() &&
        attempt === 0 &&
        isTransientOrCapacityError(lastErr);
      console.log(
        `[Gemma 4 Voice] hop=${params.hop + 1} provider=openai-compatible model=${params.model} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=${willRetry ? 'retrying' : 'failing_over'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
      );
      if (willRetry) {
        const delayMs = computeExponentialJitterDelayMs(attempt, { baseDelayMs: 320, maxDelayMs: 1200 });
        await sleepWithAbort(delayMs, params.signal);
        continue;
      }
      throw lastErr;
    } finally {
      timed.dispose();
    }
  }
  throw lastErr;
}

/**
 * Executes one multi-turn conversational step using free-tier Gemini via Interactions API
 * (`gemini-3.5-flash-lite` primary for ~1s live voice latency with `gemini-4-hydrogen` &
 * `gemini-3.8-flash` failover + quota-cooldown tracking, or optional custom GEMMA_API_URL),
 * supporting streaming deltas and iterative tool calling (`save_inbound_booking`, `end_call`).
 */
export async function streamGemmaVoiceTurn(
  params: GemmaVoiceTurnParams
): Promise<GemmaVoiceTurnOutput> {
  const cfg = getGemmaRuntimeConfig();
  const targetModel = params.model || cfg.voiceModel;
  const workingContents: Content[] = params.contents.map((c) => ({
    role: c.role,
    parts: [...(c.parts ?? [])],
  }));
  const toolCallsExecuted: string[] = [];
  let combinedSpokenText = '';

  const hasGeminiKey = Boolean(cleanEnvValue(process.env.GEMINI_API_KEY));
  const hostedCandidates = getHostedGeminiCandidateModels(targetModel, 'voice');
  const interactionTools = (params.tools ?? []).map((t) => ({
    type: 'function' as const,
    name: t.name || '',
    description: t.description || '',
    parameters: (toPlainJsonSchema(t.parameters) as Record<string, unknown>) || {
      type: 'object',
      properties: {},
    },
  }));

  for (let hop = 0; hop < 3; hop += 1) {
    if (params.signal?.aborted) break;

    let turnText = '';
    let collectedCallParts: Part[] = [];
    let capturedThoughtSignature = '';
    let hopSucceeded = false;
    let hopLastErr: unknown = null;

    // 1. Primary custom GEMMA_API_URL if configured
    if (cfg.provider === 'openai-compatible' && cfg.gemmaApiUrl) {
      try {
        let streamedChars = 0;
        const openAiOut = await runOpenAiVoiceHop({
          endpointUrl: cfg.gemmaApiUrl,
          model: targetModel,
          systemInstruction: params.systemInstruction,
          workingContents,
          tools: params.tools,
          hop,
          fallbackTriggered: false,
          signal: params.signal,
          onTextDelta: (chunk) => {
            streamedChars += chunk.length;
            combinedSpokenText += chunk;
            params.onTextDelta?.(chunk);
          },
        });
        turnText = openAiOut.turnText;
        collectedCallParts = openAiOut.collectedCallParts;
        hopSucceeded = streamedChars > 0 || collectedCallParts.length > 0 || Boolean(params.signal?.aborted);
      } catch (err) {
        hopLastErr = err;
        if (!hasGeminiKey || !isTransientOrCapacityError(err)) {
          if (hop > 0 && toolCallsExecuted.length > 0 && isTransientOrCapacityError(err)) {
            if (!combinedSpokenText.trim()) {
              const ack = buildPostToolFallbackAck(toolCallsExecuted, params.language);
              combinedSpokenText = ack;
              params.onTextDelta?.(ack);
            }
            break;
          }
          throw new Error(formatReadableGemmaError(err));
        }
        console.warn(
          `[Gemini Voice] hop=${hop + 1} custom GEMMA_API_URL failed, falling back to hosted Gemini...`
        );
      }
    }

    // 2. Hosted Free-Tier Gemini via Interactions API (`gemini-3.5-flash-lite` -> `gemini-4-hydrogen` -> `gemini-3.8-flash`)
    if (!hopSucceeded && !params.signal?.aborted) {
      if (!hasGeminiKey) {
        throw new Error('GEMINI_API_KEY is missing on the server for Gemini voice engine.');
      }

      const interactionInput = buildInteractionInputFromContents(workingContents);

      for (let modelIdx = 0; modelIdx < hostedCandidates.length; modelIdx += 1) {
        if (params.signal?.aborted || hopSucceeded) break;
        const candidateModel = hostedCandidates[modelIdx];
        const isFallbackModel = modelIdx > 0 || cfg.provider === 'openai-compatible';
        const attemptsForModel = candidateModel === 'gemini-4-hydrogen' ? 1 : 2;
        const firstChunkBudgetMs =
          candidateModel === 'gemini-3.5-flash-lite'
            ? VOICE_FIRST_CHUNK_TIMEOUT_MS
            : VOICE_FALLBACK_FIRST_CHUNK_TIMEOUT_MS;

        for (let attempt = 0; attempt < attemptsForModel; attempt += 1) {
          if (params.signal?.aborted) break;

          const startMs = Date.now();
          let emittedInAttempt = false;
          const timed = createTimedAbortController({
            firstChunkTimeoutMs: firstChunkBudgetMs,
            totalTimeoutMs: VOICE_TOTAL_REQUEST_TIMEOUT_MS,
            parentSignal: params.signal,
            label: `Hosted Gemini Voice (${candidateModel})`,
          });

          try {
            const streamPromise = geminiAi.interactions.create({
              model: candidateModel,
              input: interactionInput as never,
              ...(params.systemInstruction ? { system_instruction: params.systemInstruction } : {}),
              ...(interactionTools.length > 0 ? { tools: interactionTools } : {}),
              generation_config: {
                thinking_level: getThinkingLevelForGeminiModel(candidateModel),
              },
              stream: true,
              store: false,
            });

            const streamResp = await Promise.race([
              streamPromise,
              new Promise<never>((_, reject) => {
                timed.controller.signal.addEventListener(
                  'abort',
                  () => {
                    reject(
                      new Error(
                        timed.didTimeout()
                          ? timed.getTimeoutReason()
                          : 'Gemini voice request aborted.'
                      )
                    );
                  },
                  { once: true }
                );
              }),
            ]);

            let attemptText = '';
            let attemptSig = '';
            const callAccum = new Map<
              number,
              { id: string; name: string; argsRaw: string; argsObj?: Record<string, unknown> }
            >();

            for await (const ev of streamResp) {
              if (params.signal?.aborted || timed.controller.signal.aborted) {
                if (timed.didTimeout()) {
                  throw new Error(timed.getTimeoutReason());
                }
                break;
              }
              if (ev.event_type === 'step.start' && ev.step?.type === 'function_call') {
                timed.clearFirstChunkTimer();
                emittedInAttempt = true;
                const stepAny = ev.step as {
                  id?: string;
                  name?: string;
                  arguments?: Record<string, unknown>;
                };
                const existingArgs =
                  stepAny.arguments &&
                  typeof stepAny.arguments === 'object' &&
                  Object.keys(stepAny.arguments).length > 0
                    ? stepAny.arguments
                    : undefined;
                callAccum.set(ev.index ?? callAccum.size, {
                  id: stepAny.id || `call_${Date.now()}_${callAccum.size}`,
                  name: stepAny.name || '',
                  argsRaw: '',
                  argsObj: existingArgs,
                });
              } else if (ev.event_type === 'step.delta' && ev.delta) {
                const deltaAny = ev.delta as {
                  type?: string;
                  text?: string;
                  signature?: string;
                  arguments?: unknown;
                  id?: string;
                  name?: string;
                };
                if (deltaAny.type === 'thought_signature' && deltaAny.signature) {
                  attemptSig = deltaAny.signature;
                } else if (deltaAny.type === 'text' && typeof deltaAny.text === 'string' && deltaAny.text.length > 0) {
                  timed.clearFirstChunkTimer();
                  emittedInAttempt = true;
                  attemptText += deltaAny.text;
                  combinedSpokenText += deltaAny.text;
                  params.onTextDelta?.(deltaAny.text);
                } else if (deltaAny.type === 'arguments_delta' && typeof deltaAny.arguments === 'string') {
                  timed.clearFirstChunkTimer();
                  emittedInAttempt = true;
                  const idx = ev.index ?? 0;
                  const entry = callAccum.get(idx);
                  if (entry) {
                    entry.argsRaw += deltaAny.arguments;
                  }
                } else if (deltaAny.type === 'function_call' && deltaAny.name) {
                  timed.clearFirstChunkTimer();
                  emittedInAttempt = true;
                  const idx = ev.index ?? callAccum.size;
                  callAccum.set(idx, {
                    id: deltaAny.id || `call_${Date.now()}_${idx}`,
                    name: deltaAny.name,
                    argsRaw: typeof deltaAny.arguments === 'string' ? deltaAny.arguments : '',
                    argsObj:
                      deltaAny.arguments && typeof deltaAny.arguments === 'object'
                        ? (deltaAny.arguments as Record<string, unknown>)
                        : undefined,
                  });
                }
              }
            }

            if (params.signal?.aborted) {
              console.log(
                `[Gemini Voice] hop=${hop + 1} provider=hosted-gemini model=${candidateModel} attempt=${attempt + 1}/${attemptsForModel} latencyMs=${Date.now() - startMs} fallback=${isFallbackModel} status=cancelled reason=caller_aborted`
              );
              break;
            }

            const attemptCallParts: Part[] = [];
            for (const entry of callAccum.values()) {
              if (!entry.name) continue;
              let parsedArgs: Record<string, unknown> = entry.argsObj ?? {};
              if (!entry.argsObj && entry.argsRaw.trim()) {
                try {
                  parsedArgs = JSON.parse(entry.argsRaw) as Record<string, unknown>;
                } catch {
                  parsedArgs = {};
                }
              }
              attemptCallParts.push({
                functionCall: {
                  id: entry.id,
                  name: entry.name,
                  args: parsedArgs,
                },
              });
            }

            if (!attemptText.trim() && attemptCallParts.length === 0) {
              throw new Error(`503 UNAVAILABLE: ${candidateModel} returned empty stream response.`);
            }

            turnText = attemptText;
            collectedCallParts = attemptCallParts;
            capturedThoughtSignature = attemptSig;
            hopSucceeded = true;
            const toolsLabel = attemptCallParts.map((p) => p.functionCall?.name).filter(Boolean).join(',') || 'none';
            console.log(
              `[Gemini Voice] hop=${hop + 1} provider=hosted-gemini model=${candidateModel} attempt=${attempt + 1}/${attemptsForModel} latencyMs=${Date.now() - startMs} fallback=${isFallbackModel} chars=${attemptText.length} tools=${toolsLabel} status=ok`
            );
            break;
          } catch (err) {
            const latencyMs = Date.now() - startMs;
            if (params.signal?.aborted && !timed.didTimeout()) {
              console.log(
                `[Gemini Voice] hop=${hop + 1} provider=hosted-gemini model=${candidateModel} attempt=${attempt + 1}/${attemptsForModel} latencyMs=${latencyMs} fallback=${isFallbackModel} status=cancelled reason=caller_aborted`
              );
              break;
            }

            hopLastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
            const quotaHit = markLlmCooldownIfQuotaOrCongested(candidateModel, hopLastErr);
            const transient = isTransientOrCapacityError(hopLastErr);
            const hasMoreRetriesOrModels =
              !emittedInAttempt &&
              transient &&
              ((!quotaHit && attempt + 1 < attemptsForModel && !timed.didTimeout() && latencyMs < 5000) ||
                modelIdx + 1 < hostedCandidates.length ||
                Boolean(getFallbackGemmaUrl()));

            const logFn = hasMoreRetriesOrModels ? console.log : console.warn;
            logFn(
              `[Gemini Voice] hop=${hop + 1} provider=hosted-gemini model=${candidateModel} attempt=${attempt + 1}/${attemptsForModel} latencyMs=${latencyMs} fallback=${isFallbackModel} status=${hasMoreRetriesOrModels ? 'failing_over' : 'exhausted'} detail=${JSON.stringify(formatReadableGemmaError(hopLastErr))}`
            );

            if (emittedInAttempt || !transient) {
              break;
            }
            if (quotaHit || timed.didTimeout() || latencyMs >= 5000) {
              break;
            }
            if (attempt + 1 < attemptsForModel) {
              const delayMs = computeExponentialJitterDelayMs(attempt, {
                baseDelayMs: 320,
                maxDelayMs: 1000,
              });
              await sleepWithAbort(delayMs, params.signal);
            }
          } finally {
            timed.dispose();
          }
        }

        if (hopSucceeded || params.signal?.aborted) break;
        if (!isTransientOrCapacityError(hopLastErr)) break;
      }
    }

    // 3. Optional GEMMA_FALLBACK_API_URL rescue if hosted models failed
    const fallbackUrl = getFallbackGemmaUrl();
    if (!hopSucceeded && !params.signal?.aborted && fallbackUrl && isTransientOrCapacityError(hopLastErr)) {
      try {
        const rescueOut = await runOpenAiVoiceHop({
          endpointUrl: fallbackUrl,
          model: cleanEnvValue(process.env.GEMMA_FALLBACK_MODEL) || 'gemma4:26b',
          systemInstruction: params.systemInstruction,
          workingContents,
          tools: params.tools,
          hop,
          fallbackTriggered: true,
          signal: params.signal,
          onTextDelta: (chunk) => {
            combinedSpokenText += chunk;
            params.onTextDelta?.(chunk);
          },
        });
        turnText = rescueOut.turnText;
        collectedCallParts = rescueOut.collectedCallParts;
        hopSucceeded = true;
      } catch (fallbackErr) {
        hopLastErr = fallbackErr;
      }
    }

    if (!hopSucceeded) {
      if (params.signal?.aborted) break;
      if (hop > 0 && toolCallsExecuted.length > 0 && isTransientOrCapacityError(hopLastErr)) {
        if (!combinedSpokenText.trim()) {
          const fallbackAck = buildPostToolFallbackAck(toolCallsExecuted, params.language);
          combinedSpokenText = fallbackAck;
          params.onTextDelta?.(fallbackAck);
        }
        break;
      }
      throw new Error(formatReadableGemmaError(hopLastErr));
    }

    const modelParts: Part[] = [];
    if (capturedThoughtSignature) {
      modelParts.push({ thoughtSignature: capturedThoughtSignature });
    }
    if (turnText.trim()) modelParts.push({ text: turnText });
    for (const fcPart of collectedCallParts) {
      modelParts.push(fcPart);
    }
    if (modelParts.length > 0) {
      workingContents.push({ role: 'model', parts: modelParts });
    }

    if (collectedCallParts.length === 0 || !params.onToolCall || params.signal?.aborted) {
      break;
    }

    const responseParts: Part[] = [];
    let stopAfterTool = false;
    for (const fcPart of collectedCallParts) {
      const fc = fcPart.functionCall!;
      const callName = fc.name || '';
      const callId = fc.id || `call_${Date.now()}`;
      const callArgs = (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<
        string,
        unknown
      >;
      toolCallsExecuted.push(callName);
      const outcome = await params.onToolCall(callName, callArgs, callId);
      if (outcome.response?.status === 'closing_after_audio') {
        stopAfterTool = true;
      }
      responseParts.push({
        functionResponse: {
          id: callId,
          name: callName,
          response: outcome.response,
        },
      });
    }
    workingContents.push({ role: 'user', parts: responseParts });
    if (stopAfterTool) break;
  }

  return {
    fullText: combinedSpokenText.trim(),
    updatedContents: workingContents,
    toolCallsExecuted,
  };
}

async function runHttpSttRequest(params: {
  apiUrl: string;
  model: string;
  wavBuffer: Uint8Array;
  language: ConversationLanguage;
  signal?: AbortSignal;
  fallbackTriggered: boolean;
}): Promise<string> {
  const endpoint = params.apiUrl.endsWith('/transcriptions')
    ? params.apiUrl
    : `${params.apiUrl}/audio/transcriptions`;
  const headers: Record<string, string> = {};
  const sttKey = cleanEnvValue(process.env.STT_API_KEY) || getGemmaBearerKey();
  if (sttKey) headers.Authorization = `Bearer ${sttKey}`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const startMs = Date.now();
    const timed = createTimedAbortController({
      totalTimeoutMs: STT_REQUEST_TIMEOUT_MS,
      parentSignal: params.signal,
      label: `Custom STT (${params.model})`,
    });

    try {
      const form = new FormData();
      const blob = new Blob([Buffer.from(params.wavBuffer)], { type: 'audio/wav' });
      form.append('file', blob, 'speech.wav');
      form.append('model', params.model);
      if (params.language === 'English') form.append('language', 'en');
      else if (params.language === 'Hindi') form.append('language', 'hi');

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: form,
        signal: timed.controller.signal,
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`STT HTTP ${res.status}: ${errText.slice(0, 180)}`);
      }
      const json = (await res.json()) as { text?: string };
      const transcript = sanitizeSttTranscript(json.text || '');
      console.log(
        `[Gemma 4 STT] provider=custom-http model=${params.model} attempt=${attempt + 1}/2 latencyMs=${Date.now() - startMs} bytes=${params.wavBuffer.byteLength} fallback=${params.fallbackTriggered} status=ok`
      );
      return transcript;
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      if (params.signal?.aborted && !timed.didTimeout()) {
        console.log(
          `[Gemma 4 STT] provider=custom-http model=${params.model} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=cancelled`
        );
        return '';
      }
      lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
      const willRetry =
        attempt === 0 &&
        !timed.didTimeout() &&
        isTransientOrCapacityError(lastErr);
      console.log(
        `[Gemma 4 STT] provider=custom-http model=${params.model} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=${willRetry ? 'retrying' : 'failing_over'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
      );
      if (willRetry) {
        await sleepWithAbort(
          computeExponentialJitterDelayMs(attempt, { baseDelayMs: 300, maxDelayMs: 1200 }),
          params.signal
        );
        continue;
      }
      throw lastErr;
    } finally {
      timed.dispose();
    }
  }
  throw lastErr;
}

/**
 * Transcribes 16 kHz mono PCM16 customer speech via STT (`gemini-3.5-transcribe`
 * over Interactions API v1beta, or external OpenAI Whisper-compatible STT_API_URL)
 * with strict timeouts, exponential jitter retries, and cross-provider fallback.
 */
export async function transcribeCustomerAudio16k(params: {
  pcm16k: Uint8Array;
  language: ConversationLanguage;
  signal?: AbortSignal;
}): Promise<string> {
  if (!params.pcm16k || params.pcm16k.byteLength < 320 || params.signal?.aborted) {
    return '';
  }

  const cfg = getGemmaRuntimeConfig();
  const wavBuffer = pcm16ToWavBuffer(params.pcm16k, 16000, 1);
  const hasGeminiKey = Boolean(cleanEnvValue(process.env.GEMINI_API_KEY));

  if (cfg.sttProvider === 'custom-http' && cfg.sttApiUrl) {
    try {
      return await runHttpSttRequest({
        apiUrl: cfg.sttApiUrl,
        model: cfg.sttModel,
        wavBuffer,
        language: params.language,
        signal: params.signal,
        fallbackTriggered: false,
      });
    } catch (customSttErr) {
      if (!hasGeminiKey || params.signal?.aborted || !isTransientOrCapacityError(customSttErr)) {
        throw new Error(formatReadableGemmaError(customSttErr));
      }
      console.warn('[Gemma 4 STT] Custom STT_API_URL failed, falling back to gemini-3.5-transcribe...');
    }
  }

  if (!hasGeminiKey) {
    throw new Error('GEMINI_API_KEY is missing on the server for STT.');
  }

  const wavBase64 = Buffer.from(wavBuffer).toString('base64');
  const langHint =
    params.language === 'Hindi'
      ? 'Hindi or Hinglish'
      : params.language === 'English'
        ? 'English (Indian accent aware)'
        : 'Hinglish (Hindi + English)';
  const hostedSttModel =
    cfg.sttProvider === 'gemini-transcribe' ? cfg.sttModel : 'gemini-3.5-transcribe';
  const isFallbackFromCustom = cfg.sttProvider === 'custom-http';

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (params.signal?.aborted) return '';
    const startMs = Date.now();
    const timed = createTimedAbortController({
      totalTimeoutMs: STT_REQUEST_TIMEOUT_MS,
      parentSignal: params.signal,
      label: `Hosted STT (${hostedSttModel})`,
    });

    try {
      const interaction = await Promise.race([
        audioAi.interactions.create({
          model: hostedSttModel,
          input: [
            {
              type: 'audio',
              data: wavBase64,
              mime_type: 'audio/wav',
            },
            {
              type: 'text',
              text: `Transcribe the spoken phone audio verbatim in its original words (${langHint}). Output ONLY the exact spoken transcript, or empty string if there is only background noise/silence.`,
            },
          ],
          store: false,
        }),
        new Promise<never>((_, reject) => {
          timed.controller.signal.addEventListener(
            'abort',
            () => {
              reject(
                new Error(
                  timed.didTimeout()
                    ? timed.getTimeoutReason()
                    : 'STT request aborted.'
                )
              );
            },
            { once: true }
          );
        }),
      ]);

      if (params.signal?.aborted) return '';
      const transcript = sanitizeSttTranscript(interaction.output_text || '');
      console.log(
        `[Gemma 4 STT] provider=gemini-transcribe model=${hostedSttModel} attempt=${attempt + 1}/2 latencyMs=${Date.now() - startMs} bytes=${wavBuffer.byteLength} fallback=${isFallbackFromCustom} status=ok`
      );
      return transcript;
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      if (params.signal?.aborted && !timed.didTimeout()) {
        console.log(
          `[Gemma 4 STT] provider=gemini-transcribe model=${hostedSttModel} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${isFallbackFromCustom} status=cancelled`
        );
        return '';
      }
      lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
      const willRetry =
        attempt === 0 &&
        !timed.didTimeout() &&
        isTransientOrCapacityError(lastErr);
      const logFn = willRetry || Boolean(getFallbackSttUrl()) ? console.log : console.warn;
      logFn(
        `[Gemma 4 STT] provider=gemini-transcribe model=${hostedSttModel} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${isFallbackFromCustom} status=${willRetry ? 'retrying' : 'exhausted'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
      );
      if (willRetry) {
        await sleepWithAbort(
          computeExponentialJitterDelayMs(attempt, { baseDelayMs: 320, maxDelayMs: 1200 }),
          params.signal
        );
        continue;
      }
      break;
    } finally {
      timed.dispose();
    }
  }

  const fallbackSttUrl = getFallbackSttUrl();
  if (fallbackSttUrl && !params.signal?.aborted && isTransientOrCapacityError(lastErr)) {
    return await runHttpSttRequest({
      apiUrl: fallbackSttUrl,
      model: cleanEnvValue(process.env.STT_FALLBACK_MODEL) || 'whisper-large-v3-turbo',
      wavBuffer,
      language: params.language,
      signal: params.signal,
      fallbackTriggered: true,
    });
  }

  throw new Error(formatReadableGemmaError(lastErr));
}

const TTS_LANGUAGE_MAP: Record<ConversationLanguage, string> = {
  English: 'en-IN',
  Hindi: 'hi-IN',
  Hinglish: 'hi-IN',
};

async function runHttpTtsRequest(params: {
  apiUrl: string;
  model: string;
  spokenText: string;
  voiceName: string;
  signal?: AbortSignal;
  onPcm24kChunk: (pcm24kChunk: Uint8Array) => void;
  fallbackTriggered: boolean;
}): Promise<number> {
  const endpoint = params.apiUrl.endsWith('/speech')
    ? params.apiUrl
    : `${params.apiUrl}/audio/speech`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const ttsKey = cleanEnvValue(process.env.TTS_API_KEY) || getGemmaBearerKey();
  if (ttsKey) headers.Authorization = `Bearer ${ttsKey}`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const startMs = Date.now();
    const timed = createTimedAbortController({
      totalTimeoutMs: TTS_TOTAL_REQUEST_TIMEOUT_MS,
      parentSignal: params.signal,
      label: `Custom TTS (${params.model})`,
    });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: timed.controller.signal,
        body: JSON.stringify({
          model: params.model,
          input: params.spokenText,
          voice: params.voiceName.toLowerCase(),
          response_format: 'wav',
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`TTS HTTP ${res.status}: ${errText.slice(0, 180)}`);
      }
      const rawBuf = new Uint8Array(await res.arrayBuffer());
      if (params.signal?.aborted) return 0;
      const { pcmBytes, sampleRate } = stripWavHeaderIfPresent(rawBuf);
      const pcm24k =
        sampleRate && sampleRate !== 24000 ? resamplePcm16(pcmBytes, sampleRate, 24000) : pcmBytes;
      if (pcm24k.byteLength < 2) {
        throw new Error('503 UNAVAILABLE: Custom TTS returned empty audio buffer.');
      }
      params.onPcm24kChunk(pcm24k);
      console.log(
        `[Gemma 4 TTS] provider=custom-http model=${params.model} voice=${params.voiceName} attempt=${attempt + 1}/2 latencyMs=${Date.now() - startMs} bytes=${pcm24k.byteLength} fallback=${params.fallbackTriggered} status=ok`
      );
      return pcm24k.byteLength;
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      if (params.signal?.aborted && !timed.didTimeout()) {
        console.log(
          `[Gemma 4 TTS] provider=custom-http model=${params.model} voice=${params.voiceName} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=cancelled`
        );
        return 0;
      }
      lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
      const willRetry =
        attempt === 0 &&
        !timed.didTimeout() &&
        isTransientOrCapacityError(lastErr);
      console.log(
        `[Gemma 4 TTS] provider=custom-http model=${params.model} voice=${params.voiceName} attempt=${attempt + 1}/2 latencyMs=${latencyMs} fallback=${params.fallbackTriggered} status=${willRetry ? 'retrying' : 'failing_over'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
      );
      if (willRetry) {
        await sleepWithAbort(
          computeExponentialJitterDelayMs(attempt, { baseDelayMs: 300, maxDelayMs: 1200 }),
          params.signal
        );
        continue;
      }
      throw lastErr;
    } finally {
      timed.dispose();
    }
  }
  throw lastErr;
}

function getHostedTtsCandidateModels(primaryModel: string): string[] {
  const ordered: string[] = [];
  const pushUnique = (model: string) => {
    if (model && !ordered.includes(model)) ordered.push(model);
  };
  pushUnique(primaryModel);
  pushUnique('gemini-3.8-flash-tts');
  pushUnique('gemini-3.1-flash-tts-preview');
  pushUnique('gemini-2.5-flash-preview-tts');
  pushUnique('gemini-3.8-flash-lite-tts');

  const now = Date.now();
  const active = ordered.filter((m) => (ttsQuotaCooldownUntil.get(m) ?? 0) <= now);
  return active.length > 0 ? active : ordered;
}

function parseSampleRateFromMime(mimeType: string | undefined, fallbackRate = 24000): number {
  const match = String(mimeType || '').match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 48000) {
      return parsed;
    }
  }
  return fallbackRate;
}

/**
 * Streams 24 kHz mono Int16 PCM speech chunks via TTS (`gemini-3.8-flash-tts` primary with
 * automatic failover across `gemini-3.1-flash-tts-preview`, `gemini-2.5-flash-preview-tts`,
 * `gemini-3.8-flash-lite-tts`, and optional HTTP TTS_API_URL / TTS_FALLBACK_API_URL).
 */
export async function streamTtsAudio24k(params: {
  text: string;
  voiceName?: string;
  language?: ConversationLanguage;
  signal?: AbortSignal;
  onPcm24kChunk: (pcm24kChunk: Uint8Array) => void;
}): Promise<number> {
  const spokenText = sanitizeSpokenTextForTts(params.text);
  if (!spokenText || params.signal?.aborted) return 0;

  const cfg = getGemmaRuntimeConfig();
  const resolvedVoice = params.voiceName || 'Kore';
  const ttsLang = TTS_LANGUAGE_MAP[params.language || 'Hinglish'] || 'hi-IN';
  const hasGeminiKey = Boolean(cleanEnvValue(process.env.GEMINI_API_KEY));

  if (cfg.ttsProvider === 'custom-http' && cfg.ttsApiUrl) {
    try {
      return await runHttpTtsRequest({
        apiUrl: cfg.ttsApiUrl,
        model: cfg.ttsModel,
        spokenText,
        voiceName: resolvedVoice,
        signal: params.signal,
        onPcm24kChunk: params.onPcm24kChunk,
        fallbackTriggered: false,
      });
    } catch (customTtsErr) {
      if (!hasGeminiKey || params.signal?.aborted || !isTransientOrCapacityError(customTtsErr)) {
        throw new Error(formatReadableGemmaError(customTtsErr));
      }
      console.warn('[Gemma 4 TTS] Custom TTS_API_URL failed, falling back to hosted TTS...');
    }
  }

  if (!hasGeminiKey) {
    throw new Error('GEMINI_API_KEY is missing on the server for TTS.');
  }

  const primaryHostedModel =
    cfg.ttsProvider === 'gemini-tts' ? cfg.ttsModel : 'gemini-3.8-flash-tts';
  const candidateModels = getHostedTtsCandidateModels(primaryHostedModel);
  const isFallbackFromCustom = cfg.ttsProvider === 'custom-http';

  const runSingleTtsModel = async (
    candidateModel: string,
    voiceToUse: string,
    isFallbackModel: boolean
  ): Promise<number> => {
    const usesGenerateContent = candidateModel.includes('gemini-2.5-');
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (params.signal?.aborted) return 0;
      const startMs = Date.now();
      let totalBytes = 0;
      const timed = createTimedAbortController({
        firstChunkTimeoutMs: usesGenerateContent ? undefined : TTS_FIRST_CHUNK_TIMEOUT_MS,
        totalTimeoutMs: TTS_TOTAL_REQUEST_TIMEOUT_MS,
        parentSignal: params.signal,
        label: `Hosted TTS (${candidateModel})`,
      });

      try {
        if (usesGenerateContent) {
          const response = await audioAi.models.generateContent({
            model: candidateModel,
            contents: `Read aloud naturally in a warm conversational phone voice: ${spokenText}`,
            config: {
              abortSignal: timed.controller.signal,
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: voiceToUse },
                },
              },
            },
          });
          if (params.signal?.aborted) return 0;
          const parts = response.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            const inline = part.inlineData;
            if (inline?.data && typeof inline.data === 'string') {
              const rawBytes = Buffer.from(inline.data, 'base64');
              const { pcmBytes, sampleRate: wavRate } = stripWavHeaderIfPresent(rawBytes);
              const srcRate = wavRate || parseSampleRateFromMime(inline.mimeType, 24000);
              const pcm24k =
                srcRate !== 24000 ? resamplePcm16(pcmBytes, srcRate, 24000) : pcmBytes;
              if (pcm24k.byteLength >= 2) {
                totalBytes += pcm24k.byteLength;
                params.onPcm24kChunk(pcm24k);
              }
            }
          }
        } else {
          const stream = await Promise.race([
            audioAi.interactions.create({
              model: candidateModel,
              input: [
                {
                  type: 'text',
                  text: spokenText,
                },
              ],
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [
                  {
                    language: ttsLang,
                    voice: voiceToUse,
                  },
                ],
              },
              stream: true,
              store: false,
            }),
            new Promise<never>((_, reject) => {
              timed.controller.signal.addEventListener(
                'abort',
                () => {
                  reject(
                    new Error(
                      timed.didTimeout()
                        ? timed.getTimeoutReason()
                        : 'TTS request aborted.'
                    )
                  );
                },
                { once: true }
              );
            }),
          ]);

          for await (const event of stream) {
            if (params.signal?.aborted || timed.controller.signal.aborted) {
              if (timed.didTimeout()) {
                throw new Error(timed.getTimeoutReason());
              }
              break;
            }
            if (
              event.event_type === 'step.delta' &&
              event.delta?.type === 'audio' &&
              event.delta.data
            ) {
              timed.clearFirstChunkTimer();
              const pcmChunk = Buffer.from(event.delta.data, 'base64');
              if (pcmChunk.byteLength >= 2) {
                totalBytes += pcmChunk.byteLength;
                params.onPcm24kChunk(pcmChunk);
              }
            }
          }
        }

        if (!params.signal?.aborted && totalBytes === 0) {
          throw new Error(`503 UNAVAILABLE: Hosted TTS (${candidateModel}) returned empty audio stream.`);
        }

        console.log(
          `[Gemma 4 TTS] provider=gemini-tts model=${candidateModel} voice=${voiceToUse} attempt=${attempt + 1}/2 latencyMs=${Date.now() - startMs} bytes=${totalBytes} fallback=${isFallbackModel || isFallbackFromCustom || voiceToUse !== resolvedVoice} status=ok`
        );
        return totalBytes;
      } catch (err) {
        const latencyMs = Date.now() - startMs;
        if (params.signal?.aborted && !timed.didTimeout()) {
          console.log(
            `[Gemma 4 TTS] provider=gemini-tts model=${candidateModel} voice=${voiceToUse} attempt=${attempt + 1}/2 latencyMs=${latencyMs} bytes=${totalBytes} fallback=${isFallbackModel || isFallbackFromCustom || voiceToUse !== resolvedVoice} status=cancelled`
          );
          return totalBytes;
        }
        lastErr = timed.didTimeout() ? new Error(timed.getTimeoutReason()) : err;
        const quotaExhausted = isQuotaExhaustedError(lastErr);
        if (quotaExhausted) {
          ttsQuotaCooldownUntil.set(candidateModel, Date.now() + TTS_QUOTA_COOLDOWN_MS);
        }
        const transient = isTransientOrCapacityError(lastErr);
        const willRetrySameModel =
          totalBytes === 0 &&
          attempt === 0 &&
          !timed.didTimeout() &&
          !quotaExhausted &&
          transient &&
          latencyMs < 5000;

        console.log(
          `[Gemma 4 TTS] provider=gemini-tts model=${candidateModel} voice=${voiceToUse} attempt=${attempt + 1}/2 latencyMs=${latencyMs} bytes=${totalBytes} fallback=${isFallbackModel || isFallbackFromCustom || voiceToUse !== resolvedVoice} status=${willRetrySameModel ? 'retrying' : quotaExhausted ? 'quota_cooldown' : 'failing_over'} detail=${JSON.stringify(formatReadableGemmaError(lastErr))}`
        );

        if (willRetrySameModel) {
          await sleepWithAbort(
            computeExponentialJitterDelayMs(attempt, { baseDelayMs: 300, maxDelayMs: 900 }),
            params.signal
          );
          continue;
        }
        throw lastErr;
      } finally {
        timed.dispose();
      }
    }
    throw lastErr;
  };

  let lastTtsErr: unknown = null;
  for (let i = 0; i < candidateModels.length; i += 1) {
    if (params.signal?.aborted) return 0;
    const candidateModel = candidateModels[i];
    const isFallbackModel = i > 0;
    try {
      return await runSingleTtsModel(candidateModel, resolvedVoice, isFallbackModel);
    } catch (err) {
      if (params.signal?.aborted) return 0;
      const msg = err instanceof Error ? err.message : String(err);
      if (resolvedVoice !== 'Kore' && /voice|400|INVALID_ARGUMENT/i.test(msg)) {
        try {
          return await runSingleTtsModel(candidateModel, 'Kore', isFallbackModel);
        } catch (voiceFallbackErr) {
          lastTtsErr = voiceFallbackErr;
        }
      } else {
        lastTtsErr = err;
      }
      if (!isTransientOrCapacityError(lastTtsErr)) {
        break;
      }
    }
  }

  const fallbackTtsUrl = getFallbackTtsUrl();
  if (fallbackTtsUrl && !params.signal?.aborted && isTransientOrCapacityError(lastTtsErr)) {
    return await runHttpTtsRequest({
      apiUrl: fallbackTtsUrl,
      model: cleanEnvValue(process.env.TTS_FALLBACK_MODEL) || 'tts-1',
      spokenText,
      voiceName: resolvedVoice,
      signal: params.signal,
      onPcm24kChunk: params.onPcm24kChunk,
      fallbackTriggered: true,
    });
  }

  throw new Error(formatReadableGemmaError(lastTtsErr));
}

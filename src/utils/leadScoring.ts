import type {
  CallHistoryEntry,
  LeadScoringResult,
  LeadSentiment,
  LeadTier,
  SheetCustomer,
} from '../types/calling';

const TIER_RANK: Record<LeadTier, number> = {
  hot: 3,
  warm: 2,
  cold: 1,
};

export function normalizeLeadTier(raw: unknown): LeadTier | undefined {
  const clean = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (clean === 'hot') return 'hot';
  if (clean === 'warm') return 'warm';
  if (clean === 'cold') return 'cold';
  return undefined;
}

export function normalizeLeadScore(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(100, Math.round(raw)));
  }
  const str = String(raw ?? '').trim();
  if (!str || !/^-?\d+(?:\.\d+)?$/.test(str)) return undefined;
  const num = Number(str);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function formatLeadTierLabel(tier: LeadTier): string {
  if (tier === 'hot') return 'Hot';
  if (tier === 'warm') return 'Warm';
  return 'Cold';
}

export function buildFallbackLeadScoring(language: string = 'Hinglish'): LeadScoringResult {
  return {
    score: 50,
    tier: 'warm',
    reasons: ['analysis unavailable'],
    nextBestAction: 'Follow up politely with the customer',
    sentiment: 'neutral',
    objections: [],
    language: String(language || 'Hinglish').trim() || 'Hinglish',
    usedFallback: true,
  };
}

export function validateLeadScoringPayload(
  raw: unknown,
  fallbackLanguage: string = 'Hinglish'
): { valid: true; value: LeadScoringResult } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Lead scoring response is not a JSON object.' };
  }

  const obj = raw as Record<string, unknown>;
  const rawScore = Number(obj.score);
  if (!Number.isFinite(rawScore)) {
    return { valid: false, error: 'Lead score must be a finite number between 0 and 100.' };
  }
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  const tier = normalizeLeadTier(obj.tier);
  if (!tier) {
    return { valid: false, error: 'Lead tier must be one of "hot", "warm", or "cold".' };
  }

  if (!Array.isArray(obj.reasons)) {
    return { valid: false, error: 'Lead reasons must be an array of strings.' };
  }
  const reasons = obj.reasons
    .map((item) => String(item ?? '').trim().slice(0, 140))
    .filter(Boolean)
    .slice(0, 3);
  if (reasons.length === 0) {
    return { valid: false, error: 'Lead reasons must contain at least 1 short reason.' };
  }

  const nextBestAction = String(obj.nextBestAction ?? '').trim().slice(0, 220);
  if (!nextBestAction) {
    return { valid: false, error: 'nextBestAction must be a non-empty string.' };
  }

  const rawSentiment = String(obj.sentiment ?? '')
    .trim()
    .toLowerCase();
  let sentiment: LeadSentiment | null = null;
  if (rawSentiment === 'positive') sentiment = 'positive';
  else if (rawSentiment === 'neutral') sentiment = 'neutral';
  else if (rawSentiment === 'negative') sentiment = 'negative';

  if (!sentiment) {
    return { valid: false, error: 'sentiment must be "positive", "neutral", or "negative".' };
  }

  if (!Array.isArray(obj.objections)) {
    return { valid: false, error: 'objections must be an array of strings.' };
  }
  const objections = obj.objections
    .map((item) => String(item ?? '').trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 6);

  const language = String(obj.language ?? fallbackLanguage ?? 'Hinglish').trim().slice(0, 40);
  if (!language) {
    return { valid: false, error: 'language must be a non-empty string.' };
  }

  return {
    valid: true,
    value: {
      score,
      tier,
      reasons,
      nextBestAction,
      sentiment,
      objections,
      language,
      usedFallback: false,
    },
  };
}

export function resolveCustomerLeadInfo(
  customer: SheetCustomer,
  latestCallByPhone?: Map<string, CallHistoryEntry>
): { tier?: LeadTier; score?: number } {
  const fromSheetTier = customer.leadTier;
  const fromSheetScore = customer.leadScore;
  if (fromSheetTier || typeof fromSheetScore === 'number') {
    const inferredTier: LeadTier | undefined =
      fromSheetTier ||
      (typeof fromSheetScore === 'number'
        ? fromSheetScore >= 70
          ? 'hot'
          : fromSheetScore >= 40
            ? 'warm'
            : 'cold'
        : undefined);
    return { tier: inferredTier, score: fromSheetScore };
  }

  if (latestCallByPhone) {
    const digits = (customer.normalizedPhone || customer.phone || '').replace(/\D+/g, '').slice(-10);
    const call = digits ? latestCallByPhone.get(digits) : undefined;
    if (call?.leadScoring) {
      return {
        tier: call.leadScoring.tier,
        score: call.leadScoring.score,
      };
    }
  }

  return {};
}

export function buildLatestCallByPhoneMap(callHistory: CallHistoryEntry[]): Map<string, CallHistoryEntry> {
  const map = new Map<string, CallHistoryEntry>();
  for (const call of callHistory) {
    const digits = (call.phone || '').replace(/\D+/g, '').slice(-10);
    if (!digits) continue;
    if (!map.has(digits)) {
      map.set(digits, call);
    } else {
      const existing = map.get(digits)!;
      if (!existing.leadScoring && call.leadScoring) {
        map.set(digits, call);
      }
    }
  }
  return map;
}

/**
 * Orders customers for Smart Queue mode: Hot -> Warm -> Cold -> Unscored,
 * breaking ties by descending lead score and ascending sheet rowNumber.
 */
export function sortCustomersSmartOrder(
  customers: SheetCustomer[],
  callHistory: CallHistoryEntry[] = []
): SheetCustomer[] {
  const latestByPhone = buildLatestCallByPhoneMap(callHistory);
  return [...customers].sort((a, b) => {
    const infoA = resolveCustomerLeadInfo(a, latestByPhone);
    const infoB = resolveCustomerLeadInfo(b, latestByPhone);
    const rankA = infoA.tier ? TIER_RANK[infoA.tier] : 0;
    const rankB = infoB.tier ? TIER_RANK[infoB.tier] : 0;
    if (rankA !== rankB) return rankB - rankA;

    const scoreA = typeof infoA.score === 'number' ? infoA.score : -1;
    const scoreB = typeof infoB.score === 'number' ? infoB.score : -1;
    if (scoreA !== scoreB) return scoreB - scoreA;

    return a.rowNumber - b.rowNumber;
  });
}

// Safe Web Speech API Text-to-Speech Controller for Active Lecture Audio Mode
// Supports play / pause / resume / stop, Japanese voice prioritization,
// playback speed (0.8x / 1.0x / 1.25x / 1.5x / 1.75x), and continuous queue callbacks.

import { stripHtmlToPlainText } from '../domain/sanitize';
export {
  formatKpiCount,
  formatStudyDuration,
  formatStudyDurationParts,
} from '../domain/gamification';

export const TTS_RATES = [0.8, 1.0, 1.25, 1.5, 1.75] as const;
export type TtsRate = (typeof TTS_RATES)[number];

export type TtsPlaybackStatus = 'idle' | 'speaking' | 'paused';

export interface TtsState {
  supported: boolean;
  status: TtsPlaybackStatus;
  rate: TtsRate;
  currentIndex: number;
  totalItems: number;
  voiceName: string | null;
}

export interface TtsSpeakOptions {
  rate?: number;
  lang?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}

export interface TtsQueueOptions {
  rate?: number;
  lang?: string;
  startIndex?: number;
  onItemStart?: (index: number) => void;
  onItemEnd?: (index: number) => void;
  onQueueEnd?: () => void;
  onError?: (reason: string) => void;
}

type TtsListener = (state: TtsState) => void;

const listeners = new Set<TtsListener>();
let currentStatus: TtsPlaybackStatus = 'idle';
let currentRate: TtsRate = 1.0;
let currentIndex = -1;
let totalItems = 0;
let preferredVoiceName: string | null = null;
let sessionToken = 0;

let activeQueue: string[] = [];
let activeQueueOptions: TtsQueueOptions | null = null;

export function isTtsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export function normalizeTtsRate(rate: number): TtsRate {
  if (!Number.isFinite(rate)) return 1.0;
  let closest: TtsRate = 1.0;
  let minDiff = Infinity;
  for (const candidate of TTS_RATES) {
    const diff = Math.abs(candidate - rate);
    if (diff < minDiff) {
      minDiff = diff;
      closest = candidate;
    }
  }
  return closest;
}

/**
 * Formats a TTS playback rate with consistent decimal precision (e.g. 1 -> "1.0x", 0.8 -> "0.8x", 1.25 -> "1.25x").
 */
export function formatTtsRate(rate: number): string {
  const normalized = normalizeTtsRate(rate);
  return Number.isInteger(normalized) ? `${normalized.toFixed(1)}x` : `${normalized}x`;
}

/**
 * Converts HTML + LaTeX math markup into natural, readable Japanese/English speech text.
 */
export function prepareTtsText(rawHtml: string): string {
  if (!rawHtml) return '';
  const withoutTags = stripHtmlToPlainText(rawHtml);
  return withoutTags
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$2 分の $1')
    .replace(/\\Delta/g, 'デルタ ')
    .replace(/\\ln/g, 'エルエヌ ')
    .replace(/\\exp/g, 'エクスポネンシャル ')
    .replace(/\\rightleftharpoons/g, ' 可逆 ')
    .replace(/\\rightarrow|\\to/g, ' 矢印 ')
    .replace(/\\cdot/g, ' かける ')
    .replace(/\\circ/g, ' 標準 ')
    .replace(/\\left|\\right/g, '')
    .replace(/[\\{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function selectPreferredJapaneseVoice(): SpeechSynthesisVoice | null {
  if (!isTtsSupported()) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;

    const jaVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ja'));
    if (jaVoices.length === 0) return null;

    // Prefer high-clarity natural Japanese voices when available
    const preferredKeywords = ['nanami', 'google', 'kyoko', 'haruka', 'o-ren', 'natural', 'siri'];
    for (const kw of preferredKeywords) {
      const matched = jaVoices.find((v) => v.name.toLowerCase().includes(kw));
      if (matched) {
        preferredVoiceName = matched.name;
        return matched;
      }
    }

    const fallback = jaVoices.find((v) => v.localService) ?? jaVoices[0] ?? null;
    preferredVoiceName = fallback?.name ?? null;
    return fallback;
  } catch {
    return null;
  }
}

function emitState(): void {
  const snapshot = getTtsState();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getTtsState(): TtsState {
  return {
    supported: isTtsSupported(),
    status: currentStatus,
    rate: currentRate,
    currentIndex,
    totalItems,
    voiceName: preferredVoiceName,
  };
}

export function subscribeTts(listener: TtsListener): () => void {
  listeners.add(listener);
  listener(getTtsState());
  return () => {
    listeners.delete(listener);
  };
}

export function setTtsRate(rate: number): TtsRate {
  currentRate = normalizeTtsRate(rate);
  emitState();
  return currentRate;
}

export function stopTts(): void {
  sessionToken += 1;
  activeQueue = [];
  activeQueueOptions = null;
  currentStatus = 'idle';
  currentIndex = -1;
  totalItems = 0;

  if (isTtsSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser errors
    }
  }
  emitState();
}

export function pauseTts(): void {
  if (!isTtsSupported() || currentStatus !== 'speaking') return;
  try {
    window.speechSynthesis.pause();
    currentStatus = 'paused';
    emitState();
  } catch {
    // Ignore
  }
}

export function resumeTts(): void {
  if (!isTtsSupported() || currentStatus !== 'paused') return;
  try {
    window.speechSynthesis.resume();
    currentStatus = 'speaking';
    emitState();
  } catch {
    // Ignore
  }
}

export function speakText(rawTextOrHtml: string, options: TtsSpeakOptions = {}): boolean {
  if (!isTtsSupported()) {
    options.onError?.('unsupported');
    return false;
  }

  const text = prepareTtsText(rawTextOrHtml);
  if (!text) {
    options.onEnd?.();
    return false;
  }

  stopTts();
  const token = ++sessionToken;
  const rate = options.rate !== undefined ? normalizeTtsRate(options.rate) : currentRate;
  currentRate = rate;
  currentIndex = 0;
  totalItems = 1;

  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = options.lang ?? 'ja-JP';
    utterance.rate = rate;
    const voice = selectPreferredJapaneseVoice();
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onstart = () => {
      if (token !== sessionToken) return;
      currentStatus = 'speaking';
      emitState();
      options.onStart?.();
    };

    utterance.onend = () => {
      if (token !== sessionToken) return;
      currentStatus = 'idle';
      currentIndex = -1;
      totalItems = 0;
      emitState();
      options.onEnd?.();
    };

    utterance.onerror = (ev) => {
      if (token !== sessionToken) return;
      const errCode = (ev as { error?: string }).error ?? 'error';
      if (errCode === 'canceled' || errCode === 'interrupted') return;
      currentStatus = 'idle';
      emitState();
      options.onError?.(errCode);
    };

    currentStatus = 'speaking';
    emitState();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    currentStatus = 'idle';
    emitState();
    options.onError?.('exception');
    return false;
  }
}

function speakQueueStep(index: number, token: number): void {
  if (token !== sessionToken) return;
  if (index >= activeQueue.length) {
    const opts = activeQueueOptions;
    activeQueue = [];
    activeQueueOptions = null;
    currentStatus = 'idle';
    currentIndex = -1;
    totalItems = 0;
    emitState();
    opts?.onQueueEnd?.();
    return;
  }

  const rawItem = activeQueue[index] ?? '';
  const text = prepareTtsText(rawItem);
  if (!text) {
    speakQueueStep(index + 1, token);
    return;
  }

  currentIndex = index;
  const opts = activeQueueOptions;
  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = opts?.lang ?? 'ja-JP';
    utterance.rate = currentRate;
    const voice = selectPreferredJapaneseVoice();
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onstart = () => {
      if (token !== sessionToken) return;
      currentStatus = 'speaking';
      emitState();
      opts?.onItemStart?.(index);
    };

    utterance.onend = () => {
      if (token !== sessionToken) return;
      opts?.onItemEnd?.(index);
      speakQueueStep(index + 1, token);
    };

    utterance.onerror = (ev) => {
      if (token !== sessionToken) return;
      const errCode = (ev as { error?: string }).error ?? 'error';
      if (errCode === 'canceled' || errCode === 'interrupted') return;
      currentStatus = 'idle';
      emitState();
      opts?.onError?.(errCode);
    };

    currentStatus = 'speaking';
    emitState();
    window.speechSynthesis.speak(utterance);
  } catch {
    currentStatus = 'idle';
    emitState();
    opts?.onError?.('exception');
  }
}

/**
 * Continuously reads an array of lecture cards / text segments with per-item callbacks.
 */
export function speakQueue(
  items: ReadonlyArray<string>,
  options: TtsQueueOptions = {},
): boolean {
  if (!isTtsSupported()) {
    options.onError?.('unsupported');
    return false;
  }
  if (items.length === 0) {
    options.onQueueEnd?.();
    return false;
  }

  stopTts();
  const token = ++sessionToken;
  if (options.rate !== undefined) {
    currentRate = normalizeTtsRate(options.rate);
  }
  activeQueue = [...items];
  activeQueueOptions = options;
  totalItems = items.length;
  const startIndex = Math.max(0, Math.min(items.length - 1, options.startIndex ?? 0));

  speakQueueStep(startIndex, token);
  return true;
}

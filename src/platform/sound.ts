// Refined Web Audio API Sound Engine (Marimba / Bell tones)
// Lazy AudioContext initialization on user gesture; zero exceptions in unsupported/headless environments.

export interface SoundConfig {
  enabled: boolean;
  volume: number; // 0..1
}

let soundConfig: SoundConfig = {
  enabled: true,
  volume: 0.6,
};

let audioCtx: AudioContext | null = null;

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0.6;
  return Math.min(1, Math.max(0, v));
}

export function configureSound(patch: Partial<SoundConfig>): void {
  if (typeof patch.enabled === 'boolean') {
    soundConfig.enabled = patch.enabled;
  }
  if (typeof patch.volume === 'number') {
    soundConfig.volume = clampVolume(patch.volume);
  }
}

export function getSoundConfig(): SoundConfig {
  return { ...soundConfig };
}

function getAudioContext(): AudioContext | null {
  if (!soundConfig.enabled || soundConfig.volume <= 0) return null;
  if (typeof window === 'undefined') return null;

  try {
    if (!audioCtx) {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return null;
      audioCtx = new AudioContextCtor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {
        // Ignore autoplay restriction errors
      });
    }
    return audioCtx;
  } catch {
    return null;
  }
}

interface ToneNote {
  freq: number;
  startOffsetSec: number;
  durationSec: number;
  gainPeak: number;
  type?: OscillatorType;
}

function playNotes(notes: ReadonlyArray<ToneNote>): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const masterScale = clampVolume(soundConfig.volume) * 0.28;

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = note.type ?? 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.startOffsetSec);

      const start = now + note.startOffsetSec;
      const peak = Math.max(0.0001, note.gainPeak * masterScale);
      const end = start + Math.max(0.03, note.durationSec);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(end + 0.015);
    }
  } catch {
    // Never propagate audio errors to UI or console
  }
}

/** Crisp uplifting marimba chime for correct answers */
export function playCorrectSound(): void {
  playNotes([
    { freq: 523.25, startOffsetSec: 0, durationSec: 0.16, gainPeak: 0.75, type: 'triangle' }, // C5
    { freq: 659.25, startOffsetSec: 0.07, durationSec: 0.18, gainPeak: 0.85, type: 'triangle' }, // E5
    { freq: 783.99, startOffsetSec: 0.14, durationSec: 0.24, gainPeak: 0.65, type: 'sine' }, // G5
  ]);
}

/** Soft, non-punitive muted tone for wrong answers */
export function playWrongSound(): void {
  playNotes([
    { freq: 246.94, startOffsetSec: 0, durationSec: 0.14, gainPeak: 0.55, type: 'sine' }, // B3
    { freq: 196.0, startOffsetSec: 0.09, durationSec: 0.2, gainPeak: 0.5, type: 'sine' }, // G3
  ]);
}

/** Subtle tactile tick for button taps / choice selection */
export function playTapSound(): void {
  playNotes([
    { freq: 620, startOffsetSec: 0, durationSec: 0.045, gainPeak: 0.28, type: 'sine' },
  ]);
}

/** Airy soft bell for cloze mask flip or card transition */
export function playFlipSound(): void {
  playNotes([
    { freq: 587.33, startOffsetSec: 0, durationSec: 0.09, gainPeak: 0.38, type: 'sine' }, // D5
    { freq: 880.0, startOffsetSec: 0.04, durationSec: 0.12, gainPeak: 0.3, type: 'sine' }, // A5
  ]);
}

/** Celebratory bell arpeggio for daily goal, unit clear, or tier promotion */
export function playCelebrateSound(): void {
  playNotes([
    { freq: 523.25, startOffsetSec: 0, durationSec: 0.18, gainPeak: 0.7, type: 'triangle' }, // C5
    { freq: 659.25, startOffsetSec: 0.08, durationSec: 0.18, gainPeak: 0.75, type: 'triangle' }, // E5
    { freq: 783.99, startOffsetSec: 0.16, durationSec: 0.2, gainPeak: 0.8, type: 'triangle' }, // G5
    { freq: 1046.5, startOffsetSec: 0.24, durationSec: 0.38, gainPeak: 0.85, type: 'sine' }, // C6
  ]);
}

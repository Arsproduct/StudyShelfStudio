// Safe Haptic Feedback Wrapper (PWA / Capacitor-ready)
// Silently no-ops on environments without navigator.vibrate (iOS Safari, desktop, headless Chromium).

let hapticsEnabled = true;

export function configureHaptics(config: { enabled: boolean }): void {
  hapticsEnabled = Boolean(config.enabled);
}

export function isHapticsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  );
}

function vibrateSafe(pattern: number | number[]): void {
  if (!hapticsEnabled) return;
  if (!isHapticsSupported()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore permission or browser intervention errors
  }
}

export function hapticTap(): void {
  vibrateSafe(10);
}

export function hapticSuccess(): void {
  vibrateSafe([12, 22, 18]);
}

export function hapticWarning(): void {
  vibrateSafe([18, 28, 18]);
}

export function hapticError(): void {
  vibrateSafe([28, 32, 28]);
}

export function hapticCelebrate(): void {
  vibrateSafe([14, 24, 14, 24, 34]);
}

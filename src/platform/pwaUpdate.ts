// PWA Service Worker Auto-Update Listener & Safe Cache-Only Refresh Utility
// Never touches IndexedDB (Dexie learning data) or localStorage (sync configuration).

declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD_TIME__: string | undefined;
declare const __APP_VERSION_LABEL__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '3.1.0';

export const APP_BUILD_TIME: string =
  typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : 'dev';

export const APP_VERSION_LABEL: string =
  typeof __APP_VERSION_LABEL__ !== 'undefined'
    ? __APP_VERSION_LABEL__
    : `v3.1 (${APP_BUILD_TIME})`;

const UPDATE_CHECK_MIN_INTERVAL_MS = 30_000;

/**
 * Triggers `registration.update()` on active Service Workers without interrupting the UI.
 */
export async function checkForServiceWorkerUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  if (typeof navigator.onLine === 'boolean' && !navigator.onLine) {
    return false;
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    if (registrations.length === 0) return false;
    await Promise.all(
      registrations.map(async (reg) => {
        try {
          await reg.update();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        } catch {
          // Ignore transient offline/network update failures
        }
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Registers startup, foreground (visibilitychange), and online Service Worker update checks,
 * and auto-reloads when a new Service Worker replaces an already-active controller.
 */
export function setupAutoPwaUpdateListener(): () => void {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return () => {};
  }

  let lastCheckAt = 0;
  let isReloading = false;
  const hadInitialController = Boolean(navigator.serviceWorker.controller);

  const runCheck = () => {
    const now = Date.now();
    if (now - lastCheckAt < UPDATE_CHECK_MIN_INTERVAL_MS) return;
    lastCheckAt = now;
    void checkForServiceWorkerUpdate();
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      runCheck();
    }
  };

  const handleOnline = () => {
    runCheck();
  };

  const handleControllerChange = () => {
    // Only reload when replacing an existing SW controller (not on first-ever SW claim)
    if (!hadInitialController || isReloading) return;
    isReloading = true;
    window.location.reload();
  };

  // Run immediate startup check
  runCheck();

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('online', handleOnline);
  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('online', handleOnline);
    navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
  };
}

export interface SafePwaRefreshResult {
  ok: boolean;
  reason?: 'offline' | 'error';
  clearedCaches: number;
}

/**
 * Safely clears ONLY Service Worker & Cache Storage (never IndexedDB or localStorage)
 * and reloads the app to fetch the latest deployed version.
 */
export async function forceRefreshAppCacheSafely(): Promise<SafePwaRefreshResult> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { ok: false, reason: 'error', clearedCaches: 0 };
  }

  if (typeof navigator.onLine === 'boolean' && !navigator.onLine) {
    return { ok: false, reason: 'offline', clearedCaches: 0 };
  }

  let clearedCaches = 0;
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          try {
            await reg.update();
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            await reg.unregister();
          } catch {
            // Best-effort unregister so next navigation fetches fresh index.html
          }
        }),
      );
    }

    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
      clearedCaches = keys.length;
    }

    window.location.reload();
    return { ok: true, clearedCaches };
  } catch {
    return { ok: false, reason: 'error', clearedCaches };
  }
}

import { describe, expect, it } from 'vitest';
import { renderSafeMathHtml } from '../src/ui/components/MathText';
import {
  configureSound,
  playCelebrateSound,
  playCorrectSound,
  playFlipSound,
  playTapSound,
  playWrongSound,
} from '../src/platform/sound';
import {
  configureHaptics,
  hapticCelebrate,
  hapticError,
  hapticSuccess,
  hapticTap,
  hapticWarning,
  isHapticsSupported,
} from '../src/platform/haptics';
import {
  formatKpiCount,
  formatStudyDuration,
  formatStudyDurationParts,
  formatTtsRate,
  getTtsState,
  isTtsSupported,
  normalizeTtsRate,
  pauseTts,
  prepareTtsText,
  resumeTts,
  setTtsRate,
  speakQueue,
  speakText,
  stopTts,
} from '../src/platform/tts';
import {
  getTabForRoute,
  isFullScreenRoute,
  useAppStore,
} from '../src/store/useAppStore';

describe('Phase 7: MathText 3-stage pipeline', () => {
  it('renders KaTeX math with inequalities intact while stripping XSS', () => {
    const raw =
      '<p><mark>活性化エネルギー</mark> $E_a$ で $x < y > z$ を満たす。</p><script>alert(1)</script><img src=x onerror="alert(2)">$$\\Delta G^\\circ = -RT\\ln K$$';
    const html = renderSafeMathHtml(raw);

    expect(html).toContain('<mark>活性化エネルギー</mark>');
    expect(html).toContain('katex');
    expect(html).toContain('katex-display');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('alert(');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<img');
  });

  it('handles malformed KaTeX gracefully without throwing', () => {
    const html = renderSafeMathHtml('数式 $\\unknowncmd{abc$ テスト');
    expect(html).toContain('数式');
    expect(html).toContain('テスト');
  });
});

describe('Phase 7: Platform layer safety in headless / Node environments', () => {
  it('sound.ts never throws when AudioContext is unavailable', () => {
    configureSound({ enabled: true, volume: 0.7 });
    expect(() => playCorrectSound()).not.toThrow();
    expect(() => playWrongSound()).not.toThrow();
    expect(() => playTapSound()).not.toThrow();
    expect(() => playFlipSound()).not.toThrow();
    expect(() => playCelebrateSound()).not.toThrow();
  });

  it('haptics.ts safely no-ops when navigator.vibrate is unavailable', () => {
    configureHaptics({ enabled: true });
    expect(isHapticsSupported()).toBe(false);
    expect(() => hapticTap()).not.toThrow();
    expect(() => hapticSuccess()).not.toThrow();
    expect(() => hapticWarning()).not.toThrow();
    expect(() => hapticError()).not.toThrow();
    expect(() => hapticCelebrate()).not.toThrow();
  });

  it('tts.ts degrades safely and cleans HTML + LaTeX for natural speech', () => {
    expect(isTtsSupported()).toBe(false);
    expect(normalizeTtsRate(1.3)).toBe(1.25);
    expect(normalizeTtsRate(0.5)).toBe(0.8);
    expect(normalizeTtsRate(2.0)).toBe(1.75);
    expect(formatTtsRate(0.8)).toBe('0.8x');
    expect(formatTtsRate(1)).toBe('1.0x');
    expect(formatTtsRate(1.0)).toBe('1.0x');
    expect(formatTtsRate(1.02)).toBe('1.0x');
    expect(formatTtsRate(1.25)).toBe('1.25x');
    expect(formatTtsRate(1.5)).toBe('1.5x');
    expect(formatTtsRate(1.75)).toBe('1.75x');
    expect(setTtsRate(1.5)).toBe(1.5);
    expect(getTtsState().rate).toBe(1.5);

    // Sub-minute & multi-digit study duration formatter boundaries
    const MIN = 60_000;
    const HOUR = 60 * MIN;
    expect(formatStudyDuration(0)).toBe('0分');
    expect(formatStudyDuration(-1000)).toBe('0分');
    expect(formatStudyDuration(Number.NaN)).toBe('0分');
    expect(formatStudyDuration(Number.POSITIVE_INFINITY)).toBe('0分');
    expect(formatStudyDuration(1)).toBe('1秒');
    expect(formatStudyDuration(500)).toBe('1秒');
    expect(formatStudyDuration(25_000)).toBe('25秒');
    expect(formatStudyDuration(25_000)).not.toBe('0分');
    expect(formatStudyDuration(59_400)).toBe('59秒');
    expect(formatStudyDuration(59_500)).toBe('1分');
    expect(formatStudyDuration(60_000)).toBe('1分');
    expect(formatStudyDuration(59 * MIN)).toBe('59分');
    expect(formatStudyDuration(59 * MIN + 30_000)).toBe('1時間');
    expect(formatStudyDuration(HOUR)).toBe('1時間');
    expect(formatStudyDuration(HOUR + 30 * MIN)).toBe('1時間30分');
    expect(formatStudyDuration(12 * HOUR + 35 * MIN)).toBe('12時間35分');
    expect(formatStudyDuration(99 * HOUR + 59 * MIN)).toBe('99時間59分');
    // >= 100 hours omits minutes so 360px KPI cards never wrap
    expect(formatStudyDuration(99 * HOUR + 59 * MIN + 30_000)).toBe('100時間');
    expect(formatStudyDuration(100 * HOUR)).toBe('100時間');
    expect(formatStudyDuration(100 * HOUR + 1 * MIN)).toBe('100時間');
    expect(formatStudyDuration(125 * HOUR + 40 * MIN)).toBe('125時間');
    expect(formatStudyDuration(999 * HOUR + 59 * MIN)).toBe('999時間');
    expect(formatStudyDuration(1000 * HOUR)).toBe('1,000時間');
    expect(formatStudyDuration(12345 * HOUR + 40 * MIN)).toBe('12,345時間');

    expect(formatStudyDurationParts(12 * HOUR + 35 * MIN)).toEqual([
      { value: '12', unit: '時間' },
      { value: '35', unit: '分' },
    ]);
    expect(formatStudyDurationParts(125 * HOUR + 40 * MIN)).toEqual([
      { value: '125', unit: '時間' },
    ]);
    expect(formatStudyDurationParts(1000 * HOUR + 15 * MIN)).toEqual([
      { value: '1,000', unit: '時間' },
    ]);

    // Multi-digit KPI count formatting boundaries
    expect(formatKpiCount(0)).toBe('0');
    expect(formatKpiCount(-42)).toBe('0');
    expect(formatKpiCount(Number.NaN)).toBe('0');
    expect(formatKpiCount(999)).toBe('999');
    expect(formatKpiCount(1000)).toBe('1,000');
    expect(formatKpiCount(12345)).toBe('12,345');
    expect(formatKpiCount(125400)).toBe('125,400');
    expect(formatKpiCount(999999.9)).toBe('999,999');

    const cleaned = prepareTtsText(
      '<p><mark>アレニウスの式</mark> $k = A\\exp(-\\frac{E_a}{RT})$ により $\\Delta G^\\circ$ を求める。</p>',
    );
    expect(cleaned).toContain('アレニウスの式');
    expect(cleaned).not.toContain('<p>');
    expect(cleaned).not.toContain('$');
    expect(cleaned).toContain('デルタ');

    let errReason = '';
    expect(speakText('テスト', { onError: (r) => { errReason = r; } })).toBe(false);
    expect(errReason).toBe('unsupported');
    expect(speakQueue(['1枚目', '2枚目'])).toBe(false);
    expect(() => pauseTts()).not.toThrow();
    expect(() => resumeTts()).not.toThrow();
    expect(() => stopTts()).not.toThrow();
  });
});

describe('Phase 7: useAppStore volatile navigation & toast state', () => {
  it('tracks tabs, history stack, full-screen routes, and toasts', () => {
    const store = useAppStore.getState();
    store.selectTab('home');
    expect(useAppStore.getState().route).toEqual({ name: 'home' });
    expect(useAppStore.getState().activeTab).toBe('home');

    store.openBook('sample_kinetics_01');
    expect(useAppStore.getState().route).toEqual({
      name: 'book_detail',
      bookId: 'sample_kinetics_01',
    });
    expect(useAppStore.getState().activeTab).toBe('library');

    store.openLecture('sample_kinetics_01', 'sample-ch01-u01');
    expect(isFullScreenRoute(useAppStore.getState().route)).toBe(true);

    store.goBack();
    expect(useAppStore.getState().route).toEqual({
      name: 'book_detail',
      bookId: 'sample_kinetics_01',
    });

    store.goBack();
    expect(useAppStore.getState().route).toEqual({ name: 'home' });

    expect(getTabForRoute({ name: 'workflow', initialTab: 'import' })).toBe('studio');
    expect(getTabForRoute({ name: 'guide', chapter: 'materials' })).toBe('studio');
    expect(getTabForRoute({ name: 'settings', initialTab: 'sync' })).toBe('studio');
    expect(getTabForRoute({ name: 'review' })).toBe('review');

    store.openGuide('sync');
    expect(useAppStore.getState().route).toEqual({ name: 'guide', chapter: 'sync' });
    store.openSettings('materials');
    expect(useAppStore.getState().route).toEqual({ name: 'settings', initialTab: 'materials' });
    store.goBack();
    expect(useAppStore.getState().route).toEqual({ name: 'guide', chapter: 'sync' });

    const toastId = store.pushToast('保存しました', 'success', 0);
    expect(useAppStore.getState().toasts.some((t) => t.id === toastId)).toBe(true);
    store.dismissToast(toastId);
    expect(useAppStore.getState().toasts.some((t) => t.id === toastId)).toBe(false);

    // Analytics -> ReviewHub one-shot theme filter handoff
    store.openReviewWithFilter({
      bookId: 'sample_kinetics_01',
      conceptTags: ['反応速度式'],
      autoSelectTabIfDueEmpty: true,
    });
    expect(useAppStore.getState().route).toEqual({ name: 'review' });
    expect(useAppStore.getState().activeTab).toBe('review');
    expect(useAppStore.getState().reviewFilterPreset).toMatchObject({
      bookId: 'sample_kinetics_01',
      conceptTags: ['反応速度式'],
      autoSelectTabIfDueEmpty: true,
    });
    store.clearReviewFilterPreset();
    expect(useAppStore.getState().reviewFilterPreset).toBeNull();
  });
});

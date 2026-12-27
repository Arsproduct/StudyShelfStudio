// Pure Review Theme Aggregation, Weakness Sorting & Multi-Select Filtering
// Pure TypeScript — zero DOM / React dependencies.

export interface ReviewThemeEntryInput {
  conceptTag: string;
  hasHistory: boolean;
  retrievability: number; // 0..1
  totalAttempts: number;
  totalCorrect: number;
}

export interface ReviewThemeSummary {
  tag: string;
  totalQuestions: number;
  attemptedCount: number;
  avgRetentionPct: number | null;
  accuracyPct: number | null;
}

export const THEME_SEARCH_MIN_COUNT = 9;

/**
 * Aggregates questions by theme (`concept_tag`) and sorts strictly in weakness order:
 * 1. Attempted themes before unattempted themes
 * 2. Lower average retention (%) first
 * 3. Tie-breaker: lower accuracy (%) first
 * 4. Tie-breaker: higher question count first, then Japanese locale order
 */
export function buildReviewThemeSummaries(
  entries: ReadonlyArray<ReviewThemeEntryInput>,
): ReviewThemeSummary[] {
  const accMap = new Map<
    string,
    {
      totalQuestions: number;
      attemptedCount: number;
      retentionSum: number;
      retentionCount: number;
      attemptsSum: number;
      correctSum: number;
    }
  >();

  for (const entry of entries) {
    const tag = entry.conceptTag.trim();
    if (!tag) continue;

    const acc = accMap.get(tag) ?? {
      totalQuestions: 0,
      attemptedCount: 0,
      retentionSum: 0,
      retentionCount: 0,
      attemptsSum: 0,
      correctSum: 0,
    };

    acc.totalQuestions += 1;

    const attempts = Math.max(0, Math.floor(entry.totalAttempts));
    const correct = Math.min(attempts, Math.max(0, Math.floor(entry.totalCorrect)));

    if (entry.hasHistory) {
      acc.attemptedCount += 1;
      acc.retentionSum += Math.min(1, Math.max(0, entry.retrievability));
      acc.retentionCount += 1;
    } else if (attempts > 0) {
      acc.attemptedCount += 1;
    }

    if (attempts > 0) {
      acc.attemptsSum += attempts;
      acc.correctSum += correct;
    }

    accMap.set(tag, acc);
  }

  const summaries: ReviewThemeSummary[] = Array.from(accMap.entries()).map(
    ([tag, acc]) => ({
      tag,
      totalQuestions: acc.totalQuestions,
      attemptedCount: acc.attemptedCount,
      avgRetentionPct:
        acc.retentionCount > 0
          ? Math.round((acc.retentionSum / acc.retentionCount) * 100)
          : null,
      accuracyPct:
        acc.attemptsSum > 0
          ? Math.round((acc.correctSum / acc.attemptsSum) * 100)
          : null,
    }),
  );

  summaries.sort((a, b) => {
    const aAttempted = a.avgRetentionPct !== null;
    const bAttempted = b.avgRetentionPct !== null;
    if (aAttempted !== bAttempted) {
      return aAttempted ? -1 : 1;
    }
    if (aAttempted && bAttempted) {
      if (a.avgRetentionPct! !== b.avgRetentionPct!) {
        return a.avgRetentionPct! - b.avgRetentionPct!;
      }
      const aAcc = a.accuracyPct ?? 101;
      const bAcc = b.accuracyPct ?? 101;
      if (aAcc !== bAcc) {
        return aAcc - bAcc;
      }
    }
    if (b.totalQuestions !== a.totalQuestions) {
      return b.totalQuestions - a.totalQuestions;
    }
    return a.tag.localeCompare(b.tag, 'ja');
  });

  return summaries;
}

/**
 * Reconciles selected theme tags against the currently available themes of the active book scope.
 * Removes themes that no longer exist (e.g., after switching books) while keeping valid unique selections.
 */
export function reconcileSelectedThemes(
  selectedThemes: readonly string[],
  availableThemes: ReadonlyArray<string | Pick<ReviewThemeSummary, 'tag'>>,
): string[] {
  if (selectedThemes.length === 0) return [];
  const availableSet = new Set<string>(
    availableThemes.map((item) =>
      typeof item === 'string' ? item.trim() : item.tag.trim(),
    ),
  );
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of selectedThemes) {
    const tag = raw.trim();
    if (!tag || seen.has(tag) || !availableSet.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
}

/**
 * Returns true if `conceptTag` matches the selected themes (OR union).
 * Empty selection means "all themes".
 */
export function matchesSelectedThemes(
  conceptTag: string,
  selectedThemes: readonly string[],
): boolean {
  if (selectedThemes.length === 0) return true;
  const trimmed = conceptTag.trim();
  return selectedThemes.includes(trimmed);
}

/**
 * Formats the single-line summary shown inside the collapsed ReviewHub theme trigger.
 */
export function formatSelectedThemesSummary(
  selectedThemes: readonly string[],
  totalThemeCount: number,
): string {
  if (selectedThemes.length === 0) {
    return `すべてのテーマ (${totalThemeCount})`;
  }
  if (selectedThemes.length === 1) {
    return selectedThemes[0]!;
  }
  return `${selectedThemes.length}テーマ選択中`;
}

/**
 * Formats a concise single-line QuizScreen title for single or multi-theme review launches.
 */
export function formatReviewThemesQuizTitle(
  selectedThemes: readonly string[],
  fallbackLabel: string,
  questionCount: number,
): string {
  if (selectedThemes.length === 0) {
    return `${fallbackLabel}（${questionCount}問）`;
  }
  if (selectedThemes.length === 1) {
    return `${selectedThemes[0]}（${questionCount}問）`;
  }
  return `テーマ復習 (${selectedThemes.length}テーマ)`;
}

/**
 * Conditional search bar visibility inside the theme selector sheet:
 * visible only when there are 9 or more themes.
 */
export function shouldShowThemeSearch(totalThemeCount: number): boolean {
  return totalThemeCount >= THEME_SEARCH_MIN_COUNT;
}

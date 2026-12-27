// Pinpoint Repair Prompt Generator & Patch JSON Auto-Replacer
// Pure TypeScript — depends ONLY on src/domain/ and src/workflow/jsonCleaner.ts.

import {
  QuestionV3Schema,
  UnitV3Schema,
  computeSourceMetrics,
  type QuestionV3,
  type UnitV3,
} from '../domain/schema';
import {
  autoFixUnit,
  lintUnit,
  type AutoFixResult,
  type LintIssue,
  type LintReport,
} from '../domain/questionLinter';
import { cleanAndParseJson } from './jsonCleaner';

export { autoFixUnit };

export interface QuestionIssueGroup {
  questionId: string;
  question: QuestionV3;
  issues: LintIssue[];
}

export interface RepairPromptOptions {
  /** Exclude auto-fixable issues by default so the prompt targets only remaining NG items */
  includeAutoFixable?: boolean;
  /** Exclude 'info' severity hints by default (set true to include raw_sub_sup_overuse etc.) */
  includeInfo?: boolean;
}

export interface RepairPromptResult {
  prompt: string;
  targetQuestionIds: string[];
  questionGroups: QuestionIssueGroup[];
  cardIssues: LintIssue[];
  unitIssues: LintIssue[];
  remainingIssueCount: number;
  autoFixableCount: number;
  needsManualRepair: boolean;
}

export type ApplyQuestionPatchResult =
  | {
      ok: true;
      unit: UnitV3;
      replacedQuestionIds: string[];
      patchFormat: 'array' | 'object';
      lintReport: LintReport;
      cleanerFixes: string[];
    }
  | {
      ok: false;
      error: string;
      unknownQuestionIds?: string[];
      validationErrors?: string[];
    };

// ============================================================================
// Step 1: One-Tap Auto-Fix Wrapper
// ============================================================================

export function runOneTapAutoFix(unit: UnitV3): AutoFixResult {
  return autoFixUnit(unit);
}

// ============================================================================
// Step 2: Pinpoint Repair Prompt Generator (Remaining NG Questions Only)
// ============================================================================

export function generateRepairPrompt(
  unit: UnitV3,
  existingReport?: LintReport,
  options?: RepairPromptOptions,
): RepairPromptResult {
  const report = existingReport ?? lintUnit(unit);
  const includeAutoFixable = options?.includeAutoFixable ?? false;
  const includeInfo = options?.includeInfo ?? false;

  const relevantIssues = report.issues.filter((issue) => {
    if (!includeAutoFixable && issue.autoFixable) return false;
    if (!includeInfo && issue.severity === 'info') return false;
    return true;
  });

  const questionMap = new Map<string, QuestionV3>();
  for (const q of unit.questions) {
    if (!questionMap.has(q.question_id)) {
      questionMap.set(q.question_id, q);
    }
  }

  const groupedByQuestionId = new Map<string, LintIssue[]>();
  const cardIssues: LintIssue[] = [];
  const unitIssues: LintIssue[] = [];

  for (const issue of relevantIssues) {
    if (issue.questionId) {
      const list = groupedByQuestionId.get(issue.questionId) ?? [];
      list.push(issue);
      groupedByQuestionId.set(issue.questionId, list);
    } else if (issue.cardId) {
      cardIssues.push(issue);
    } else {
      unitIssues.push(issue);
    }
  }

  const questionGroups: QuestionIssueGroup[] = [];
  for (const [questionId, issues] of groupedByQuestionId.entries()) {
    const q = questionMap.get(questionId);
    if (q) {
      questionGroups.push({ questionId, question: q, issues });
    }
  }

  const targetQuestionIds = questionGroups.map((g) => g.questionId);
  const needsManualRepair =
    questionGroups.length > 0 || cardIssues.length > 0 || unitIssues.length > 0;

  if (!needsManualRepair) {
    return {
      prompt: '',
      targetQuestionIds: [],
      questionGroups: [],
      cardIssues: [],
      unitIssues: [],
      remainingIssueCount: 0,
      autoFixableCount: report.autoFixableCount,
      needsManualRepair: false,
    };
  }

  const lines: string[] = [];
  lines.push(
    `以下の StudyShelf Studio v3.0.0 単元「${unit.unit.title}」（unit_id: ${unit.unit.unit_id}）の品質検品で検出されたNG問題のみを修正してください。`,
  );
  lines.push('');
  lines.push('## 厳守事項（修正パッチ出力ルール）');
  lines.push(
    '1. 出力は **修正済みの対象問題のみ** を格納した有効な JSON（`{ "questions": [ ... ] }` 形式、または問題配列 `[ ... ]` 形式）の1コードブロックのみにしてください。',
  );
  lines.push(
    '2. 対象外の正常な問題や講義カードは出力しないでください。各問題の `question_id` は一字一句変更しないでください。',
  );
  lines.push(
    '3. 図表の位置参照は必ず「下図」「下表」「下のグラフ」とし、「上図」「上表」や外部資料参照（図3.2参照・p.45参照・本書では 等）を一切含めないでください。',
  );
  lines.push(
    '4. 選択肢の文字数は正解・誤答で極端な長短の偏りがないよう揃え、否定反転・悲観語尾・留保/断定の非対称・3対1多数決収束・二重否定を避け、`explanation` の3項目（`core`, `distractor_analysis`, `takeaway`）をすべて充実させてください。新規作問では `short_recall` を使用せず、自動採点6形式のみで作成してください。',
  );
  lines.push(
    '5. KaTeX 数式（`$...$` / `$$...$$`）は必ず対で閉じ、JSON文字列内では `\\\\text{...}`, `\\\\Delta`, `\\\\frac{...}{...}` のようにバックスラッシュを二重エスケープしてください。',
  );
  lines.push(
    '6. `difficulty`（1〜100）は単元内の相対評価ではなく書籍共通の絶対難易度基準で設定し、`difficulty_band` を `0〜39: "basic"`, `40〜70: "standard"`, `71〜100: "advanced"` に厳密一致させてください。',
  );
  lines.push(
    '7. `concept_tag`（UI表示：テーマ）は16文字以内の簡潔な名詞句とし、1単元あたり2〜5種類・原則1テーマ2問以上に集約してください。',
  );
  lines.push(
    '8. `source_page` には `p.` や `ページ` を付けず、半角数字・範囲のみ（例 `"12"`, `"12-14"`）を記載してください。',
  );
  lines.push('');

  if (questionGroups.length > 0) {
    lines.push(`## 修正対象の問題一覧（計 ${questionGroups.length} 問）`);
    for (const group of questionGroups) {
      lines.push('');
      lines.push(`### question_id: \`${group.questionId}\``);
      lines.push('**検出された違反理由:**');
      for (const iss of group.issues) {
        const fieldSuffix = iss.field ? ` [${iss.field}]` : '';
        lines.push(`- (${iss.severity}/${iss.ruleId})${fieldSuffix}: ${iss.message}`);
      }
      lines.push('');
      lines.push('**現在の問題JSON:**');
      lines.push('```json');
      lines.push(JSON.stringify(group.question, null, 2));
      lines.push('```');
    }
  }

  if (cardIssues.length > 0) {
    lines.push('');
    lines.push('## 参考：講義カード側の検出事項（アプリ内の編集機能または元JSONで修正）');
    for (const ci of cardIssues) {
      lines.push(`- [${ci.cardId ?? 'card'}.${ci.field ?? ''}] (${ci.ruleId}): ${ci.message}`);
    }
  }

  if (unitIssues.length > 0) {
    lines.push('');
    lines.push('## 参考：単元レベルの検出事項');
    for (const ui of unitIssues) {
      lines.push(`- (${ui.ruleId}): ${ui.message}`);
    }
  }

  return {
    prompt: lines.join('\n'),
    targetQuestionIds,
    questionGroups,
    cardIssues,
    unitIssues,
    remainingIssueCount: relevantIssues.length,
    autoFixableCount: report.autoFixableCount,
    needsManualRepair,
  };
}

// ============================================================================
// Step 3: Safe Patch JSON Auto-Replacer (Non-Destructive Merge + Re-Lint)
// ============================================================================

/**
 * Parses a repair patch (either raw `[...]` array or `{ "questions": [...] }` object,
 * optionally wrapped in Gemini chat prose / code fences), validates every patched
 * question against `QuestionV3Schema` and checks that all `question_id`s exist in
 * `originalUnit`, then non-destructively replaces ONLY matching questions,
 * recomputes `source_metrics`, and runs `lintUnit`.
 */
export function applyQuestionPatch(
  originalUnit: UnitV3,
  rawPatchInput: string | unknown,
): ApplyQuestionPatchResult {
  let parsedData: unknown;
  let cleanerFixes: string[] = [];

  if (typeof rawPatchInput === 'string') {
    const cleaned = cleanAndParseJson(rawPatchInput, { target: 'patch' });
    if (!cleaned.ok) {
      return {
        ok: false,
        error: `修正パッチJSONの読み込みに失敗しました: ${cleaned.error}`,
      };
    }
    parsedData = cleaned.data;
    cleanerFixes = cleaned.appliedFixes;
  } else {
    parsedData = rawPatchInput;
  }

  let patchFormat: 'array' | 'object';
  let rawItems: unknown[];

  if (Array.isArray(parsedData)) {
    patchFormat = 'array';
    rawItems = parsedData;
  } else if (
    parsedData &&
    typeof parsedData === 'object' &&
    Array.isArray((parsedData as Record<string, unknown>)['questions'])
  ) {
    patchFormat = 'object';
    rawItems = (parsedData as Record<string, unknown>)['questions'] as unknown[];
  } else {
    return {
      ok: false,
      error:
        '修正パッチJSONは問題配列 `[...]` または `{ "questions": [...] }` 形式で指定してください。',
    };
  }

  if (rawItems.length === 0) {
    return {
      ok: false,
      error: '修正パッチ内に問題データが含まれていません。',
    };
  }

  // Validate all patch items before mutating anything
  const validatedQuestions: QuestionV3[] = [];
  const validationErrors: string[] = [];
  const seenPatchIds = new Set<string>();

  rawItems.forEach((item, idx) => {
    const check = QuestionV3Schema.safeParse(item);
    if (!check.success) {
      const details = check.error.issues
        .slice(0, 5)
        .map((iss) => `${iss.path.join('.') || '(item)'}: ${iss.message}`)
        .join('; ');
      validationErrors.push(`questions[${idx}]: ${details}`);
      return;
    }

    const q = check.data;
    if (seenPatchIds.has(q.question_id)) {
      validationErrors.push(
        `questions[${idx}]: パッチ内で question_id "${q.question_id}" が重複しています。`,
      );
      return;
    }
    seenPatchIds.add(q.question_id);
    validatedQuestions.push(q);
  });

  if (validationErrors.length > 0) {
    return {
      ok: false,
      error: '修正パッチにスキーマ違反の問題が含まれているため差し替えを中止しました（元単元は変更されていません）。',
      validationErrors,
    };
  }

  // Verify every patched question_id exists in originalUnit
  const existingIds = new Set(originalUnit.questions.map((q) => q.question_id));
  const unknownQuestionIds = validatedQuestions
    .map((q) => q.question_id)
    .filter((id) => !existingIds.has(id));

  if (unknownQuestionIds.length > 0) {
    return {
      ok: false,
      error: `元の単元に存在しない未知の question_id が含まれているため差し替えを中止しました: ${unknownQuestionIds.join(', ')}`,
      unknownQuestionIds,
    };
  }

  // Non-destructive clone & targeted replacement preserving question order
  const patchById = new Map<string, QuestionV3>();
  for (const q of validatedQuestions) {
    patchById.set(q.question_id, structuredClone(q));
  }

  const nextUnit: UnitV3 = structuredClone(originalUnit);
  const replacedQuestionIds: string[] = [];

  nextUnit.questions = nextUnit.questions.map((existingQ) => {
    const replacement = patchById.get(existingQ.question_id);
    if (replacement) {
      replacedQuestionIds.push(existingQ.question_id);
      return replacement;
    }
    return existingQ;
  });

  nextUnit.source_metrics = computeSourceMetrics(
    nextUnit.lecture_cards,
    nextUnit.questions,
    nextUnit.source_metrics,
  );

  const unitCheck = UnitV3Schema.safeParse(nextUnit);
  if (!unitCheck.success) {
    return {
      ok: false,
      error: '差し替え後の単元JSONがスキーマ検証に失敗しました（元単元は変更されていません）。',
      validationErrors: unitCheck.error.issues.map(
        (iss) => `${iss.path.join('.')}: ${iss.message}`,
      ),
    };
  }

  const finalUnit = unitCheck.data;
  const lintReport = lintUnit(finalUnit);

  return {
    ok: true,
    unit: finalUnit,
    replacedQuestionIds,
    patchFormat,
    lintReport,
    cleanerFixes,
  };
}

import {
  computeDifficultyBand,
  computeSourceMetrics,
  type QualityAudit,
  type QualityAuditChecks,
  type QuestionV3,
  type UnitV3,
} from './schema';
import { stripHtmlToPlainText } from './sanitize';
import { needsPageRefNormalization, normalizePageRefValue } from './pageRef';

export const MAX_CONCEPT_TAG_LENGTH = 16;

export type LintSeverity = 'error' | 'warning' | 'info';

export type LintRuleId =
  | 'top_reference_mismatch'
  | 'difficulty_band_mismatch'
  | 'source_metrics_mismatch'
  | 'page_ref_format'
  | 'concept_tag_missing'
  | 'concept_tag_too_long'
  | 'concept_tag_proliferation'
  | 'external_reference'
  | 'choice_length_bias'
  | 'correct_choice_length_bias'
  | 'double_negation'
  | 'explanation_missing'
  | 'unclosed_katex'
  | 'raw_sub_sup_overuse'
  | 'answer_integrity'
  | 'duplicate_question_id'
  | 'choice_duplicate_text'
  | 'missing_stimulus_for_ref'
  | 'absolute_word_tell'
  | 'prompt_answer_leak'
  | 'quality_audit_incomplete'
  | 'disallowed_short_recall'
  | 'meta_negation_distractor'
  | 'negation_asymmetry'
  | 'hedge_asymmetry'
  | 'choice_convergence_bias'
  | 'true_false_polarity_bias'
  | 'ordering_linguistic_cue'
  | 'card_verbatim_overlap';

export interface QualityAuditCheckItem {
  key: keyof QualityAuditChecks;
  label: string;
  passed: boolean;
}

export interface QualityAuditStatus {
  present: boolean;
  isIndependentBlind: boolean;
  passedAll5: boolean;
  passedCount: number;
  totalChecks: 5;
  items: QualityAuditCheckItem[];
  failedLabels: string[];
  audit: QualityAudit | null;
}

export const QUALITY_AUDIT_CHECK_LABELS: ReadonlyArray<{
  key: keyof QualityAuditChecks;
  label: string;
}> = [
  { key: 'blind_solve_passed', label: '独立ブラインド解答テスト' },
  { key: 'source_fact_verified', label: '元ソース事実・数式照合' },
  { key: 'premise_attack_passed', label: '前提条件・例外チェック' },
  { key: 'cognitive_level_passed', label: '認知レベル審査（丸暗記排除）' },
  { key: 'difficulty_calibrated', label: '難易度・誤答バランス校正' },
];

export function evaluateQualityAudit(unit: UnitV3): QualityAuditStatus {
  const audit = unit.quality_audit ?? null;
  if (!audit) {
    return {
      present: false,
      isIndependentBlind: false,
      passedAll5: false,
      passedCount: 0,
      totalChecks: 5,
      items: QUALITY_AUDIT_CHECK_LABELS.map((c) => ({
        key: c.key,
        label: c.label,
        passed: false,
      })),
      failedLabels: QUALITY_AUDIT_CHECK_LABELS.map((c) => c.label),
      audit: null,
    };
  }

  const items: QualityAuditCheckItem[] = QUALITY_AUDIT_CHECK_LABELS.map((c) => ({
    key: c.key,
    label: c.label,
    passed: Boolean(audit.checks[c.key]),
  }));
  const passedCount = items.filter((i) => i.passed).length;
  const failedLabels = items.filter((i) => !i.passed).map((i) => i.label);
  const isIndependentBlind = audit.auditor_mode === 'independent_blind';
  const hasSummary = audit.summary.trim().length >= 10;

  return {
    present: true,
    isIndependentBlind,
    passedAll5: passedCount === 5 && hasSummary,
    passedCount,
    totalChecks: 5,
    items,
    failedLabels,
    audit,
  };
}

export interface LintIssue {
  ruleId: LintRuleId;
  severity: LintSeverity;
  message: string;
  questionId?: string;
  cardId?: string;
  field?: string;
  autoFixable: boolean;
}

export interface LintReport {
  score: number; // 0..100
  issues: LintIssue[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  autoFixableCount: number;
  affectedQuestionIds: string[];
}

export interface AutoFixAction {
  ruleId: LintRuleId;
  target: string;
  description: string;
}

export interface AutoFixResult {
  fixedUnit: UnitV3;
  appliedFixes: AutoFixAction[];
  beforeReport: LintReport;
  afterReport: LintReport;
}

// ============================================================================
// Pattern Rules
// ============================================================================

const TOP_REF_REPLACEMENTS: Array<{ pattern: RegExp; replacement: string; label: string }> = [
  { pattern: /上記の図/g, replacement: '下図', label: '上記の図→下図' },
  { pattern: /上の図/g, replacement: '下図', label: '上の図→下図' },
  { pattern: /上図/g, replacement: '下図', label: '上図→下図' },
  { pattern: /上記の表/g, replacement: '下表', label: '上記の表→下表' },
  { pattern: /上の表/g, replacement: '下表', label: '上の表→下表' },
  { pattern: /上表/g, replacement: '下表', label: '上表→下表' },
  { pattern: /上記のグラフ/g, replacement: '下のグラフ', label: '上記のグラフ→下のグラフ' },
  { pattern: /上記グラフ/g, replacement: '下のグラフ', label: '上記グラフ→下のグラフ' },
  { pattern: /上のグラフ/g, replacement: '下のグラフ', label: '上のグラフ→下のグラフ' },
  { pattern: /上グラフ/g, replacement: '下のグラフ', label: '上グラフ→下のグラフ' },
];

const TOP_REF_DETECT_RE =
  /(?:上記の図|上の図|上図|上記の表|上の表|上表|上記のグラフ|上記グラフ|上のグラフ|上グラフ)/;

const EXTERNAL_REF_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /図\s*\d+(?:\.\d+)+/, label: '外部図番号参照' },
  { re: /図\s*\d+\s*(?:を?参照|に示|より)/, label: '外部図参照' },
  { re: /表\s*\d+(?:\.\d+)+/, label: '外部表番号参照' },
  { re: /表\s*\d+\s*(?:を?参照|に示|より)/, label: '外部表参照' },
  { re: /(?:p|P)\.\s*\d+/, label: 'ページ番号参照' },
  { re: /\d+\s*ページ(?:を?参照|に記載|の)/, label: 'ページ番号参照' },
  { re: /(?:本書では|本書に|本文では|本文参照|テキスト参照|テキストでは)/, label: '外部本文参照' },
  { re: /(?:前節|次節|前章|次章|第\d+章)(?:で述べ|を参照|に示|の通り)/, label: '他章節参照' },
];

const DOUBLE_NEGATION_PATTERNS: RegExp[] = [
  /正しくない[^\n。]*ではない/,
  /誤っている[^\n。]*ではない/,
  /誤り[^\n。]*でない/,
  /不適切[^\n。]*でない/,
  /適切でない[^\n。]*ではない/,
  /ないとは(?:いえない|言えない)/,
  /ないわけではない/,
  /含まれない[^\n。]*(?:ではない|以外)/,
  /該当しない[^\n。]*(?:ではない|以外)/,
  /できない[^\n。]*ではない/,
];

const STIMULUS_REF_RE =
  /(?:下図|下の図|下表|下の表|下のグラフ|次の図|次の表|次のグラフ|この図|この表|このグラフ|上図|上の図|上記の図|上表|上の表|上記の表|上のグラフ|上記のグラフ|上記グラフ|上グラフ)/;

const ABSOLUTE_TELL_RE =
  /(?:絶対に(?:ない|起こらない|変わらない|等しい)|いかなる場合も必ず|例外なくすべて|100%必ず)/;

const META_NEGATION_RE =
  /(?:報告されていない|知られていない|確認されていない|認められていない|見出されていない|観測されていない|解明されている|存在しない|必須であ(?:り|る)|難しい|困難であ(?:り|る)|できない|不可能であ(?:り|る))/;

const DISTRACTOR_NEGATION_CUE_RE =
  /(?:起こらない|生じない|関与しない|経由せず|経由しない|不要であ(?:り|る)|不要とな(?:り|る)|不要(?:。|$)|形成されず|形成されない|生成せず|生成されない|報告されていない|知られていない|確認されていない|認められていない|見出されていない|観測されていない|存在しない|規則性がなく|規則性がない|交換できない|機能しない|働かない|進行しない|進まない)/;

const EPISTEMIC_HEDGE_RE =
  /(?:一般に|一般的に|比較的|場合もある|場合がある|ことが多い|ことが多く|傾向がある|傾向にあり|必ずしも|通常は|おおむね|概ね|とは限らない|限らない|しやすい|されやすい)/;

const STRONG_ASSERTIVE_RE =
  /(?:(?<!必ずしも)必ず|常に|単一の|同時に最大化|すべて(?:同じ|同一|一定|単一|非晶質)|一切|完全に(?:同じ|同一|一致|固定|遮断|消失)|のみに限られる|1対1で対応|例外なく|いかなる場合も)/;

const ORDERING_LINGUISTIC_CUE_RE =
  /(?:存在する(?:。|$)|へ至る|に至る|最終的に|最初に|まず(?:、|は)?|その後(?:、)?|次に(?:、)?|次いで(?:、)?|最後に(?:、)?|その内部で|その結果(?:、)?)/;

const CONVERGENCE_TOKEN_STOPWORDS = new Set<string>([
  'ため',
  'こと',
  'もの',
  'など',
  '以下',
  '以上',
  '程度',
  '場合',
  '状態',
  '説明',
  '記述',
  '変化',
  '影響',
  '関係',
  '比較',
  '特徴',
  '性質',
  '構造',
  '材料',
  '物質',
  '反応',
  '方法',
  '条件',
  '結果',
  '理由',
  '意味',
  '存在',
  '必要',
  '可能',
  '適切',
  '一般',
  'すべて',
  '同じ',
  '同一',
  '異なる',
  '大きい',
  '小さい',
  '高い',
  '低い',
  '多い',
  '少ない',
  '強い',
  '弱い',
  '増加',
  '減少',
  '上昇',
  '低下',
]);

const CARD_VERBATIM_MIN_LCS = 22;

function normalizeForComparison(html: string): string {
  return stripHtmlToPlainText(html).replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeForOverlap(html: string): string {
  return stripHtmlToPlainText(html)
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[$^{}\\\s]/g, '')
    .toLowerCase();
}

function longestCommonSubstringLength(a: string, b: string): number {
  if (!a || !b) return 0;
  // Keep DP buffer sized to the shorter string
  const [shortStr, longStr] = a.length <= b.length ? [a, b] : [b, a];
  const m = shortStr.length;
  const n = longStr.length;
  let prev = new Uint16Array(m + 1);
  let curr = new Uint16Array(m + 1);
  let maxLen = 0;

  for (let i = 1; i <= n; i += 1) {
    const lc = longStr.charCodeAt(i - 1);
    curr.fill(0);
    for (let j = 1; j <= m; j += 1) {
      if (lc === shortStr.charCodeAt(j - 1)) {
        const len = prev[j - 1]! + 1;
        curr[j] = len;
        if (len > maxLen) maxLen = len;
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return maxLen;
}

function splitAttributeSlots(plain: string): string[] {
  const slots: string[] = [];
  let buf = '';
  let parenDepth = 0;

  for (let i = 0; i < plain.length; i += 1) {
    const ch = plain[i]!;
    if (ch === '(' || ch === '（' || ch === '[' || ch === '{') {
      parenDepth += 1;
      buf += ch;
      continue;
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '}') {
      parenDepth = Math.max(0, parenDepth - 1);
      buf += ch;
      continue;
    }
    if (parenDepth === 0 && (ch === '、' || ch === '／' || ch === '；' || ch === ';')) {
      const cleaned = buf.trim();
      if (cleaned) slots.push(cleaned);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) slots.push(tail);

  return slots.map((s) =>
    s
      .replace(/^(?:[（(][ァ-ヶア-ン0-9a-zA-Z]+[)）]|[①-⑳]|\d+[.)．、])\s*/, '')
      .replace(/\s+/g, '')
      .toLowerCase(),
  );
}

function extractConvergenceTokens(html: string): Set<string> {
  const plain = stripHtmlToPlainText(html)
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[$^{}\\]/g, ' ');
  const tokens = new Set<string>();
  const matches = plain.match(/[ァ-ヶー]{2,}|[一-龥々]{2,}|[a-zA-Z0-9][a-zA-Z0-9_+-]{1,}/g) ?? [];
  for (const raw of matches) {
    const tok = raw.toLowerCase();
    if (tok.length < 2) continue;
    if (/^\d+$/.test(tok)) continue;
    if (CONVERGENCE_TOKEN_STOPWORDS.has(tok)) continue;
    tokens.add(tok);
  }
  return tokens;
}

function checkDisallowedShortRecall(q: QuestionV3): LintIssue | null {
  if (q.type !== 'short_recall') return null;
  return {
    ruleId: 'disallowed_short_recall',
    severity: 'warning',
    questionId: q.question_id,
    field: 'type',
    message:
      '新規教材では自己採点記述形式（short_recall）の作成は廃止されています。完全自動採点の6形式（single_choice / multi_select / true_false / cloze_choice / ordering / matching）へ変更してください。',
    autoFixable: false,
  };
}

function checkMetaNegationDistractor(q: QuestionV3): LintIssue | null {
  if (q.type === 'true_false') {
    const plain = stripHtmlToPlainText(q.payload.statement_html);
    const match = plain.match(META_NEGATION_RE);
    if (match) {
      return {
        ruleId: 'meta_negation_distractor',
        severity: 'warning',
        questionId: q.question_id,
        field: 'payload.statement_html',
        message: `正誤文にテスト勘フラグ語尾・絶対語「${match[0]}」が含まれています。メタ否定や絶対語ではなく、実在する別の条件・数値・機構への具体的なすり替えで設計してください。`,
        autoFixable: false,
      };
    }
    return null;
  }

  if (q.type !== 'single_choice' && q.type !== 'multi_select') return null;
  const correctSet = new Set(q.type === 'single_choice' ? [q.answer] : q.answer);
  const correctPlains = q.payload.choices
    .filter((c) => correctSet.has(c.id))
    .map((c) => stripHtmlToPlainText(c.text_html));

  const hits: string[] = [];
  for (const ch of q.payload.choices) {
    if (correctSet.has(ch.id)) continue;
    const plain = stripHtmlToPlainText(ch.text_html);
    const match = plain.match(META_NEGATION_RE);
    if (!match) continue;
    // Allow "存在しない" only when mirrored symmetrically in a correct choice
    if (match[0] === '存在しない' && correctPlains.some((cp) => cp.includes('存在しない'))) {
      continue;
    }
    hits.push(`${ch.id}（「${match[0]}」）`);
  }

  if (hits.length > 0) {
    return {
      ruleId: 'meta_negation_distractor',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message: `誤答選択肢に否定反転・悲観語尾・絶対語（${hits.join(', ')}）が含まれており、専門知識なしで消去できてしまいます。`,
      autoFixable: false,
    };
  }
  return null;
}

function checkNegationAsymmetry(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice' && q.type !== 'multi_select') return null;
  const correctSet = new Set(q.type === 'single_choice' ? [q.answer] : q.answer);
  const correctChoices = q.payload.choices.filter((c) => correctSet.has(c.id));
  const distractors = q.payload.choices.filter((c) => !correctSet.has(c.id));
  if (correctChoices.length === 0 || distractors.length === 0) return null;

  const correctHasNeg = correctChoices.some((c) =>
    DISTRACTOR_NEGATION_CUE_RE.test(stripHtmlToPlainText(c.text_html)),
  );
  if (correctHasNeg) return null;

  const negDistractorIds = distractors
    .filter((d) => DISTRACTOR_NEGATION_CUE_RE.test(stripHtmlToPlainText(d.text_html)))
    .map((d) => d.id);

  if (negDistractorIds.length >= 2 || (distractors.length <= 2 && negDistractorIds.length >= 1)) {
    return {
      ruleId: 'negation_asymmetry',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message: `正答が肯定文である一方、誤答（${negDistractorIds.join(', ')}）に否定語尾・否定句が偏っています。全選択肢を肯定形の具体的仮説で揃えてください。`,
      autoFixable: false,
    };
  }
  return null;
}

function checkHedgeAsymmetry(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice' && q.type !== 'multi_select') return null;
  const correctSet = new Set(q.type === 'single_choice' ? [q.answer] : q.answer);
  const correctChoices = q.payload.choices.filter((c) => correctSet.has(c.id));
  const distractors = q.payload.choices.filter((c) => !correctSet.has(c.id));
  if (correctChoices.length === 0 || distractors.length === 0) return null;

  const correctHasHedge = correctChoices.some((c) =>
    EPISTEMIC_HEDGE_RE.test(stripHtmlToPlainText(c.text_html)),
  );
  const distractorHasHedge = distractors.some((d) =>
    EPISTEMIC_HEDGE_RE.test(stripHtmlToPlainText(d.text_html)),
  );
  const correctHasAssertive = correctChoices.some((c) =>
    STRONG_ASSERTIVE_RE.test(stripHtmlToPlainText(c.text_html)),
  );
  const distractorAssertiveIds = distractors
    .filter((d) => STRONG_ASSERTIVE_RE.test(stripHtmlToPlainText(d.text_html)))
    .map((d) => d.id);

  const classicHedgeMismatch =
    correctHasHedge &&
    !distractorHasHedge &&
    distractorAssertiveIds.length >= 1 &&
    !correctHasAssertive;
  const multiAssertiveSkew = !correctHasAssertive && distractorAssertiveIds.length >= 2;

  if (classicHedgeMismatch || multiAssertiveSkew) {
    return {
      ruleId: 'hedge_asymmetry',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message: `正答の留保表現と誤答（${distractorAssertiveIds.join(', ')}）の強い断定語が非対称になっています。全選択肢の断定度・文体を均一に揃えてください。`,
      autoFixable: false,
    };
  }
  return null;
}

function checkChoiceConvergenceBias(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice') return null;
  const choices = q.payload.choices;
  if (choices.length !== 4) return null;

  const correctIdx = choices.findIndex((c) => c.id === q.answer);
  if (correctIdx < 0) return null;

  const plains = choices.map((c) => stripHtmlToPlainText(c.text_html));

  // Path A: Slot-structured multi-attribute 4-choice convergence
  const slotted = plains.map((p) => splitAttributeSlots(p));
  const slotCount = slotted[0]!.length;
  if (slotCount >= 2 && slotted.every((s) => s.length === slotCount)) {
    const slotFreqs: Array<Map<string, number>> = [];
    let majority3Slots = 0;
    let shared2PlusSlots = 0;
    let correctMatchesAll3Slots = true;

    for (let s = 0; s < slotCount; s += 1) {
      const freq = new Map<string, number>();
      for (let i = 0; i < 4; i += 1) {
        const val = slotted[i]![s]!;
        freq.set(val, (freq.get(val) ?? 0) + 1);
      }
      slotFreqs.push(freq);
      let maxF = 0;
      let maxVal = '';
      for (const [val, cnt] of freq.entries()) {
        if (cnt > maxF) {
          maxF = cnt;
          maxVal = val;
        }
      }
      if (maxF >= 2) shared2PlusSlots += 1;
      if (maxF === 3) {
        majority3Slots += 1;
        if (slotted[correctIdx]![s] !== maxVal) {
          correctMatchesAll3Slots = false;
        }
      }
    }

    if (majority3Slots >= 1 && shared2PlusSlots >= 2 && correctMatchesAll3Slots) {
      const voteSums = [0, 1, 2, 3].map((i) =>
        slotFreqs.reduce((sum, freq, s) => sum + (freq.get(slotted[i]![s]!) ?? 0), 0),
      );
      const correctSum = voteSums[correctIdx]!;
      const maxDistractorSum = Math.max(...voteSums.filter((_, i) => i !== correctIdx));
      if (correctSum > maxDistractorSum) {
        return {
          ruleId: 'choice_convergence_bias',
          severity: 'warning',
          questionId: q.question_id,
          field: 'payload.choices',
          message:
            '4択の各属性で多数派（3/4出現）を集めると正答が単独最高一致となる「3対1多数決収束（Convergence Bias）」が検出されました。2×2対称マトリクスまたは独立した4仮説で再設計してください。',
          autoFixable: false,
        };
      }
    }
  }

  // Path B: Sentence-level content-token 3-vs-1 subset convergence
  const tokenSets = choices.map((c) => extractConvergenceTokens(c.text_html));
  const tokenDocIndices = new Map<string, number[]>();
  tokenSets.forEach((set, idx) => {
    for (const tok of set) {
      const list = tokenDocIndices.get(tok) ?? [];
      list.push(idx);
      tokenDocIndices.set(tok, list);
    }
  });

  const excludedAxisCounts = [0, 0, 0, 0];
  for (const indices of tokenDocIndices.values()) {
    if (indices.length !== 3) continue;
    for (let i = 0; i < 4; i += 1) {
      if (!indices.includes(i)) {
        excludedAxisCounts[i] = (excludedAxisCounts[i] ?? 0) + 1;
        break;
      }
    }
  }

  const allDistractorsDeviate = [0, 1, 2, 3].every(
    (i) => i === correctIdx || (excludedAxisCounts[i] ?? 0) >= 1,
  );
  if (excludedAxisCounts[correctIdx] === 0 && allDistractorsDeviate) {
    return {
      ruleId: 'choice_convergence_bias',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message:
        '4択の主要語句で多数派（3/4出現）を集めると正答が単独最高一致となる「3対1多数決収束（Convergence Bias）」が検出されました。2×2対称マトリクスまたは独立した4仮説で再設計してください。',
      autoFixable: false,
    };
  }

  return null;
}

function checkCorrectChoiceLengthBias(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice') return null;
  const choices = q.payload.choices;
  if (choices.length < 3) return null;

  const correctChoice = choices.find((c) => c.id === q.answer);
  if (!correctChoice) return null;

  const correctLen = stripHtmlToPlainText(correctChoice.text_html).length;
  const distractorLens = choices
    .filter((c) => c.id !== q.answer)
    .map((c) => stripHtmlToPlainText(c.text_html).length);
  if (distractorLens.length === 0) return null;

  const avgDistractor = distractorLens.reduce((a, b) => a + b, 0) / distractorLens.length;
  if (avgDistractor > 0 && correctLen >= avgDistractor * 1.45 && correctLen - avgDistractor >= 20) {
    return {
      ruleId: 'correct_choice_length_bias',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message: `正答選択肢の文字数（${correctLen}字）が誤答平均（${Math.round(avgDistractor)}字）の1.45倍以上かつ20文字以上の差があり、文量差で正答を推測できてしまいます。`,
      autoFixable: false,
    };
  }

  return null;
}

function checkOrderingLinguisticCue(q: QuestionV3): LintIssue | null {
  if (q.type !== 'ordering') return null;
  const hits: string[] = [];
  for (const item of q.payload.items) {
    const plain = stripHtmlToPlainText(item.text_html);
    const match = plain.match(ORDERING_LINGUISTIC_CUE_RE);
    if (match) {
      hits.push(`${item.id}（「${match[0]}」）`);
    }
  }
  if (hits.length > 0) {
    return {
      ruleId: 'ordering_linguistic_cue',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.items',
      message: `並べ替え項目に順序を暴露する接続・時系列語（${hits.join(', ')}）が含まれています。各項目を独立した観測イベント・現象表現へ書き換えてください。`,
      autoFixable: false,
    };
  }
  return null;
}

function checkCardVerbatimOverlap(
  q: QuestionV3,
  normalizedCardBodies: ReadonlyArray<{ cardId: string; norm: string }>,
): LintIssue | null {
  if (q.difficulty < 40 || normalizedCardBodies.length === 0) return null;

  const answerHtmls: string[] = [];
  if (q.type === 'single_choice') {
    const correct = q.payload.choices.find((c) => c.id === q.answer);
    if (correct) answerHtmls.push(correct.text_html);
  } else if (q.type === 'multi_select') {
    const correctSet = new Set(q.answer);
    for (const c of q.payload.choices) {
      if (correctSet.has(c.id)) answerHtmls.push(c.text_html);
    }
  } else if (q.type === 'true_false' && q.answer === true) {
    answerHtmls.push(q.payload.statement_html);
  }

  let bestLen = 0;
  let bestCardId = '';

  for (const html of answerHtmls) {
    const normAns = normalizeForOverlap(html);
    if (normAns.length < CARD_VERBATIM_MIN_LCS) continue;
    for (const card of normalizedCardBodies) {
      if (card.norm.length < CARD_VERBATIM_MIN_LCS) continue;
      const lcs = longestCommonSubstringLength(normAns, card.norm);
      if (lcs > bestLen) {
        bestLen = lcs;
        bestCardId = card.cardId;
      }
    }
  }

  if (bestLen >= CARD_VERBATIM_MIN_LCS) {
    return {
      ruleId: 'card_verbatim_overlap',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload',
      message: `標準以上（Lv.${q.difficulty}）の問題の正答文が講義カード ${bestCardId} の本文と連続 ${bestLen} 文字一致しており、丸写し照合で解けてしまいます。表現を言い換えるか条件適用・比較へ切り口を変えてください。`,
      autoFixable: false,
    };
  }
  return null;
}

function checkChoiceDuplicates(q: QuestionV3): LintIssue[] {
  const issues: LintIssue[] = [];
  if (q.type === 'single_choice' || q.type === 'multi_select') {
    const seen = new Map<string, string>();
    for (const c of q.payload.choices) {
      const norm = normalizeForComparison(c.text_html);
      if (!norm) continue;
      const existing = seen.get(norm);
      if (existing) {
        issues.push({
          ruleId: 'choice_duplicate_text',
          severity: 'error',
          questionId: q.question_id,
          field: 'payload.choices',
          message: `選択肢 ${existing} と ${c.id} の文面が重複しています。`,
          autoFixable: false,
        });
      } else {
        seen.set(norm, c.id);
      }
    }
  } else if (q.type === 'cloze_choice') {
    for (const b of q.payload.blanks) {
      const seen = new Set<string>();
      for (const opt of b.options) {
        const norm = normalizeForComparison(opt);
        if (norm && seen.has(norm)) {
          issues.push({
            ruleId: 'choice_duplicate_text',
            severity: 'error',
            questionId: q.question_id,
            field: `payload.blanks[${b.index}]`,
            message: `空欄 [[${b.index}]] に重複した選択肢があります。`,
            autoFixable: false,
          });
          break;
        }
        seen.add(norm);
      }
    }
  } else if (q.type === 'ordering') {
    const seen = new Set<string>();
    for (const it of q.payload.items) {
      const norm = normalizeForComparison(it.text_html);
      if (norm && seen.has(norm)) {
        issues.push({
          ruleId: 'choice_duplicate_text',
          severity: 'error',
          questionId: q.question_id,
          field: 'payload.items',
          message: '並べ替え要素に重複した文面があります。',
          autoFixable: false,
        });
        break;
      }
      seen.add(norm);
    }
  }
  return issues;
}

function checkAbsoluteWordTell(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice' && q.type !== 'multi_select') return null;
  const correctSet = new Set(q.type === 'single_choice' ? [q.answer] : q.answer);
  let correctHas = false;
  let distractorHasCount = 0;

  for (const ch of q.payload.choices) {
    const plain = stripHtmlToPlainText(ch.text_html);
    if (ABSOLUTE_TELL_RE.test(plain)) {
      if (correctSet.has(ch.id)) correctHas = true;
      else distractorHasCount += 1;
    }
  }

  if (!correctHas && distractorHasCount >= 2) {
    return {
      ruleId: 'absolute_word_tell',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message:
        '誤答のみに「絶対に〜ない」「例外なくすべて」等の極端な断定語が集中しており、知識なしで誤答を除外できてしまいます。',
      autoFixable: false,
    };
  }
  return null;
}

function checkPromptAnswerLeak(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice') return null;
  const correctChoice = q.payload.choices.find((c) => c.id === q.answer);
  if (!correctChoice) return null;

  const promptNorm = normalizeForComparison(q.prompt_html);
  const answerNorm = normalizeForComparison(correctChoice.text_html);
  // Only flag substantial verbatim answer phrases (>= 12 chars) copied directly into the prompt
  if (answerNorm.length >= 12 && promptNorm.includes(answerNorm)) {
    return {
      ruleId: 'prompt_answer_leak',
      severity: 'warning',
      questionId: q.question_id,
      field: 'prompt_html',
      message: '正解選択肢の文面がそのまま問題文中に含まれており、正解が推測しやすくなっています。',
      autoFixable: false,
    };
  }
  return null;
}

// ============================================================================
// Unclosed KaTeX Detector
// ============================================================================

export function hasUnclosedKatex(text: string): boolean {
  if (!text || !text.includes('$')) return false;

  let i = 0;
  const n = text.length;
  let inBlock = false;
  let inInline = false;

  while (i < n) {
    // Skip escaped dollar sign
    if (text[i] === '\\' && i + 1 < n && text[i + 1] === '$') {
      i += 2;
      continue;
    }

    if (text[i] === '$') {
      const isDouble = i + 1 < n && text[i + 1] === '$';
      if (inBlock) {
        if (isDouble) {
          inBlock = false;
          i += 2;
          continue;
        }
        i += 1;
        continue;
      }
      if (inInline) {
        if (isDouble) {
          // Inline math interrupted by $$ -> malformed
          return true;
        }
        inInline = false;
        i += 1;
        continue;
      }
      // Currently outside math
      if (isDouble) {
        inBlock = true;
        i += 2;
        continue;
      }
      inInline = true;
      i += 1;
      continue;
    }

    if (inInline && (text[i] === '\n' || text[i] === '\r')) {
      // Unclosed inline math crossed a line break
      return true;
    }

    i += 1;
  }

  return inBlock || inInline;
}

// ============================================================================
// Raw <sub>/<sup> Overuse Detector
// ============================================================================

function countRawSubSup(text: string): number {
  const matches = text.match(/<(?:sub|sup)\b[^>]*>/gi);
  return matches ? matches.length : 0;
}

// ============================================================================
// Choice Length Bias Detector
// ============================================================================

function checkChoiceLengthBias(q: QuestionV3): LintIssue | null {
  if (q.type !== 'single_choice' && q.type !== 'multi_select') return null;
  const choices = q.payload.choices;
  if (choices.length < 3) return null;

  const correctSet = new Set(q.type === 'single_choice' ? [q.answer] : q.answer);
  const correctLens: number[] = [];
  const distractorLens: number[] = [];

  for (const ch of choices) {
    const len = stripHtmlToPlainText(ch.text_html).length;
    if (correctSet.has(ch.id)) {
      correctLens.push(len);
    } else {
      distractorLens.push(len);
    }
  }

  if (correctLens.length === 0 || distractorLens.length === 0) return null;

  const avgCorrect = correctLens.reduce((a, b) => a + b, 0) / correctLens.length;
  const avgDistractor = distractorLens.reduce((a, b) => a + b, 0) / distractorLens.length;
  const maxDistractor = Math.max(...distractorLens);

  if (
    avgDistractor > 0 &&
    ((avgCorrect >= avgDistractor * 1.65 && avgCorrect - maxDistractor >= 12) ||
      (avgCorrect >= avgDistractor * 2.0 && avgCorrect >= 20))
  ) {
    return {
      ruleId: 'choice_length_bias',
      severity: 'warning',
      questionId: q.question_id,
      field: 'payload.choices',
      message: `正解選択肢の平均文字数（${Math.round(avgCorrect)}字）が誤答平均（${Math.round(avgDistractor)}字）より極端に長く、長さで正解が推測できてしまいます。`,
      autoFixable: false,
    };
  }

  return null;
}

// ============================================================================
// Answer Integrity Checker
// ============================================================================

function checkAnswerIntegrity(q: QuestionV3): LintIssue[] {
  const issues: LintIssue[] = [];

  switch (q.type) {
    case 'single_choice': {
      const ids = new Set(q.payload.choices.map((c) => c.id));
      if (!ids.has(q.answer)) {
        issues.push({
          ruleId: 'answer_integrity',
          severity: 'error',
          questionId: q.question_id,
          field: 'answer',
          message: `正解ID "${q.answer}" が選択肢に存在しません。`,
          autoFixable: false,
        });
      }
      break;
    }
    case 'multi_select': {
      const ids = new Set(q.payload.choices.map((c) => c.id));
      if (q.answer.length !== q.payload.select_count) {
        issues.push({
          ruleId: 'answer_integrity',
          severity: 'error',
          questionId: q.question_id,
          field: 'answer',
          message: `select_count(${q.payload.select_count}) と正解配列数(${q.answer.length}) が一致しません。`,
          autoFixable: false,
        });
      }
      for (const ans of q.answer) {
        if (!ids.has(ans)) {
          issues.push({
            ruleId: 'answer_integrity',
            severity: 'error',
            questionId: q.question_id,
            field: 'answer',
            message: `正解ID "${ans}" が選択肢に存在しません。`,
            autoFixable: false,
          });
        }
      }
      break;
    }
    case 'cloze_choice': {
      if (q.answer.length !== q.payload.blanks.length) {
        issues.push({
          ruleId: 'answer_integrity',
          severity: 'error',
          questionId: q.question_id,
          field: 'answer',
          message: `空欄数(${q.payload.blanks.length}) と正解配列数(${q.answer.length}) が一致しません。`,
          autoFixable: false,
        });
      }
      q.payload.blanks.forEach((blank, idx) => {
        if (!q.payload.template_html.includes(`[[${blank.index}]]`)) {
          issues.push({
            ruleId: 'answer_integrity',
            severity: 'error',
            questionId: q.question_id,
            field: 'payload.template_html',
            message: `テンプレート内に空欄プレースホルダ [[${blank.index}]] が見つかりません。`,
            autoFixable: false,
          });
        }
        const ans = q.answer[idx];
        if (ans !== undefined && !blank.options.includes(ans)) {
          issues.push({
            ruleId: 'answer_integrity',
            severity: 'error',
            questionId: q.question_id,
            field: 'answer',
            message: `空欄[[${blank.index}]] の正解 "${ans}" が選択肢に含まれていません。`,
            autoFixable: false,
          });
        }
      });
      break;
    }
    case 'ordering': {
      const itemIds = new Set(q.payload.items.map((it) => it.id));
      if (q.answer.length !== q.payload.items.length) {
        issues.push({
          ruleId: 'answer_integrity',
          severity: 'error',
          questionId: q.question_id,
          field: 'answer',
          message: `並び替え要素数(${q.payload.items.length}) と正解配列数(${q.answer.length}) が一致しません。`,
          autoFixable: false,
        });
      }
      for (const ans of q.answer) {
        if (!itemIds.has(ans)) {
          issues.push({
            ruleId: 'answer_integrity',
            severity: 'error',
            questionId: q.question_id,
            field: 'answer',
            message: `並び替え正解ID "${ans}" が items に存在しません。`,
            autoFixable: false,
          });
        }
      }
      break;
    }
    case 'matching': {
      const leftIds = new Set(q.payload.pairs.map((p) => p.left_id));
      const rightIds = new Set(q.payload.pairs.map((p) => p.right_id));
      for (const leftId of leftIds) {
        const mapped = q.answer[leftId];
        if (!mapped || !rightIds.has(mapped)) {
          issues.push({
            ruleId: 'answer_integrity',
            severity: 'error',
            questionId: q.question_id,
            field: 'answer',
            message: `マッチング左ID "${leftId}" の正解対応が不正です。`,
            autoFixable: false,
          });
        }
      }
      break;
    }
    case 'true_false':
    case 'short_recall':
      break;
  }

  return issues;
}

// ============================================================================
// Collect All Text Fields of a Question
// ============================================================================

function collectQuestionTextFields(q: QuestionV3): Array<{ field: string; text: string }> {
  const fields: Array<{ field: string; text: string }> = [
    { field: 'prompt_html', text: q.prompt_html },
    { field: 'explanation.core', text: q.explanation.core },
    { field: 'explanation.distractor_analysis', text: q.explanation.distractor_analysis ?? '' },
    { field: 'explanation.takeaway', text: q.explanation.takeaway ?? '' },
  ];

  switch (q.type) {
    case 'single_choice':
    case 'multi_select':
      q.payload.choices.forEach((c, idx) =>
        fields.push({ field: `payload.choices[${idx}]`, text: c.text_html }),
      );
      break;
    case 'true_false':
      fields.push({ field: 'payload.statement_html', text: q.payload.statement_html });
      if (q.payload.correction_html) {
        fields.push({ field: 'payload.correction_html', text: q.payload.correction_html });
      }
      break;
    case 'cloze_choice':
      fields.push({ field: 'payload.template_html', text: q.payload.template_html });
      q.payload.blanks.forEach((b, bIdx) =>
        b.options.forEach((opt, oIdx) =>
          fields.push({ field: `payload.blanks[${bIdx}].options[${oIdx}]`, text: opt }),
        ),
      );
      break;
    case 'ordering':
      q.payload.items.forEach((it, idx) =>
        fields.push({ field: `payload.items[${idx}]`, text: it.text_html }),
      );
      break;
    case 'matching':
      q.payload.pairs.forEach((p, idx) => {
        fields.push({ field: `payload.pairs[${idx}].left_html`, text: p.left_html });
        fields.push({ field: `payload.pairs[${idx}].right_html`, text: p.right_html });
      });
      break;
    case 'short_recall':
      fields.push({ field: 'payload.model_answer_html', text: q.payload.model_answer_html });
      if (q.payload.prompt_hint) {
        fields.push({ field: 'payload.prompt_hint', text: q.payload.prompt_hint });
      }
      break;
  }

  return fields;
}

// ============================================================================
// Main Unit Linter
// ============================================================================

export function lintUnit(unit: UnitV3): LintReport {
  const issues: LintIssue[] = [];
  const seenQuestionIds = new Set<string>();

  // 0. Check unit-level page_range format (auto-fixable)
  if (needsPageRefNormalization(unit.unit.page_range)) {
    const normalized = normalizePageRefValue(unit.unit.page_range);
    issues.push({
      ruleId: 'page_ref_format',
      severity: 'warning',
      field: 'unit.page_range',
      message: `unit.page_range "${unit.unit.page_range}" に不要な接頭辞（p./pp.）や全角記号・接尾辞が含まれています。"${normalized}" へ正規化してください（自動修復可能）。`,
      autoFixable: true,
    });
  }

  // 1. Check lecture cards for unclosed KaTeX & raw sub/sup overuse
  for (const card of unit.lecture_cards) {
    const cardTexts = [
      { field: 'body_html', text: card.body_html },
      { field: 'memory_hook', text: card.memory_hook ?? '' },
      ...card.key_points.map((kp, i) => ({ field: `key_points[${i}]`, text: kp })),
    ];
    if (card.micro_check) {
      cardTexts.push({ field: 'micro_check.question_html', text: card.micro_check.question_html });
      cardTexts.push({ field: 'micro_check.feedback_html', text: card.micro_check.feedback_html });
    }
    for (const entry of cardTexts) {
      if (hasUnclosedKatex(entry.text)) {
        issues.push({
          ruleId: 'unclosed_katex',
          severity: 'error',
          cardId: card.card_id,
          field: entry.field,
          message: `講義カード ${card.card_id} (${entry.field}) に未閉鎖の KaTeX 数式記法（$ / $$）があります。`,
          autoFixable: false,
        });
      }
    }
    const cardSubSup = countRawSubSup(card.body_html);
    if (cardSubSup >= 4) {
      issues.push({
        ruleId: 'raw_sub_sup_overuse',
        severity: 'info',
        cardId: card.card_id,
        field: 'body_html',
        message: `講義カード ${card.card_id} に生の <sub>/<sup> が ${cardSubSup} 箇所あります。化学式・数式には KaTeX ($...$) の利用を推奨します。`,
        autoFixable: false,
      });
    }
  }

  // 2. Check questions
  const conceptTagCounts = new Map<string, number>();
  const normalizedCardBodies = unit.lecture_cards.map((card) => ({
    cardId: card.card_id,
    norm: normalizeForOverlap(card.body_html),
  }));
  const trueFalseQuestions: Array<{ id: string; answer: boolean }> = [];

  for (const q of unit.questions) {
    if (q.type === 'true_false') {
      trueFalseQuestions.push({ id: q.question_id, answer: q.answer });
    }
    if (seenQuestionIds.has(q.question_id)) {
      issues.push({
        ruleId: 'duplicate_question_id',
        severity: 'error',
        questionId: q.question_id,
        message: `重複した question_id "${q.question_id}" が検出されました。`,
        autoFixable: false,
      });
    }
    seenQuestionIds.add(q.question_id);

    // 2a-0. Page reference format check (auto-fixable)
    if (needsPageRefNormalization(q.source_page)) {
      const normalized = normalizePageRefValue(q.source_page);
      issues.push({
        ruleId: 'page_ref_format',
        severity: 'warning',
        questionId: q.question_id,
        field: 'source_page',
        message: `source_page "${q.source_page}" に不要な接頭辞（p./pp.）や全角記号・接尾辞が含まれています。"${normalized}" へ正規化してください（自動修復可能）。`,
        autoFixable: true,
      });
    }

    // 2a-1. Concept tag (UI: テーマ) presence & length checks
    const trimmedTag = (q.concept_tag ?? '').trim();
    if (trimmedTag.length === 0) {
      issues.push({
        ruleId: 'concept_tag_missing',
        severity: 'warning',
        questionId: q.question_id,
        field: 'concept_tag',
        message:
          'concept_tag（UI表示：テーマ）が空です。1単元2〜5種類・16文字以内の簡潔なテーマ名を設定してください。',
        autoFixable: false,
      });
    } else {
      conceptTagCounts.set(trimmedTag, (conceptTagCounts.get(trimmedTag) ?? 0) + 1);
      const tagLen = Array.from(trimmedTag).length;
      if (tagLen > MAX_CONCEPT_TAG_LENGTH) {
        issues.push({
          ruleId: 'concept_tag_too_long',
          severity: 'warning',
          questionId: q.question_id,
          field: 'concept_tag',
          message: `concept_tag "${trimmedTag}" が ${tagLen} 文字と長すぎます（上限 ${MAX_CONCEPT_TAG_LENGTH} 文字・目安12文字以内の簡潔な名詞句にしてください）。`,
          autoFixable: false,
        });
      }
    }

    // 2a. Difficulty band mismatch (auto-fixable)
    const expectedBand = computeDifficultyBand(q.difficulty);
    if (q.difficulty_band !== expectedBand) {
      issues.push({
        ruleId: 'difficulty_band_mismatch',
        severity: 'warning',
        questionId: q.question_id,
        field: 'difficulty_band',
        message: `difficulty=${q.difficulty} に対して difficulty_band="${q.difficulty_band}" です（正しくは "${expectedBand}"）。`,
        autoFixable: true,
      });
    }

    // 2b. Top reference mismatch: 上図/上表 -> 下図/下表 (auto-fixable)
    const primaryTexts: Array<{ field: string; text: string }> = [
      { field: 'prompt_html', text: q.prompt_html },
    ];
    if (q.type === 'true_false') {
      primaryTexts.push({ field: 'payload.statement_html', text: q.payload.statement_html });
    } else if (q.type === 'cloze_choice') {
      primaryTexts.push({ field: 'payload.template_html', text: q.payload.template_html });
    }

    for (const entry of primaryTexts) {
      if (TOP_REF_DETECT_RE.test(entry.text)) {
        issues.push({
          ruleId: 'top_reference_mismatch',
          severity: 'warning',
          questionId: q.question_id,
          field: entry.field,
          message: `UI上では図表が問題文の下に描画されるため、「上図/上表」表記は位置ズレを起こします（「下図/下表」へ自動修復可能）。`,
          autoFixable: true,
        });
      }

      // 2c. External references
      const plain = stripHtmlToPlainText(entry.text);
      for (const ext of EXTERNAL_REF_PATTERNS) {
        if (ext.re.test(plain)) {
          issues.push({
            ruleId: 'external_reference',
            severity: 'error',
            questionId: q.question_id,
            field: entry.field,
            message: `問題文が外部資料へ依存しています（${ext.label}）。問題単体で完結させてください。`,
            autoFixable: false,
          });
          break;
        }
      }

      // 2d. Double negation
      for (const dn of DOUBLE_NEGATION_PATTERNS) {
        if (dn.test(plain)) {
          issues.push({
            ruleId: 'double_negation',
            severity: 'warning',
            questionId: q.question_id,
            field: entry.field,
            message: `二重否定表現が検出されました。学習者の誤読を防ぐため肯定形または単一否定へ書き換えてください。`,
            autoFixable: false,
          });
          break;
        }
      }
    }

    // 2e. Choice length bias, duplicate choice text, absolute word tell, prompt answer leak,
    //     and anti-bad-question test-wiseness gates
    const shortRecallIssue = checkDisallowedShortRecall(q);
    if (shortRecallIssue) {
      issues.push(shortRecallIssue);
    }
    const biasIssue = checkChoiceLengthBias(q);
    if (biasIssue) {
      issues.push(biasIssue);
    }
    const correctLenBiasIssue = checkCorrectChoiceLengthBias(q);
    if (correctLenBiasIssue) {
      issues.push(correctLenBiasIssue);
    }
    issues.push(...checkChoiceDuplicates(q));
    const absTellIssue = checkAbsoluteWordTell(q);
    if (absTellIssue) {
      issues.push(absTellIssue);
    }
    const metaNegIssue = checkMetaNegationDistractor(q);
    if (metaNegIssue) {
      issues.push(metaNegIssue);
    }
    const negAsymIssue = checkNegationAsymmetry(q);
    if (negAsymIssue) {
      issues.push(negAsymIssue);
    }
    const hedgeAsymIssue = checkHedgeAsymmetry(q);
    if (hedgeAsymIssue) {
      issues.push(hedgeAsymIssue);
    }
    const convergenceIssue = checkChoiceConvergenceBias(q);
    if (convergenceIssue) {
      issues.push(convergenceIssue);
    }
    const orderingCueIssue = checkOrderingLinguisticCue(q);
    if (orderingCueIssue) {
      issues.push(orderingCueIssue);
    }
    const verbatimIssue = checkCardVerbatimOverlap(q, normalizedCardBodies);
    if (verbatimIssue) {
      issues.push(verbatimIssue);
    }
    const leakIssue = checkPromptAnswerLeak(q);
    if (leakIssue) {
      issues.push(leakIssue);
    }

    // 2e-2. Missing stimulus when prompt refers to 下図 / 下表 / 下のグラフ
    if (!q.stimulus) {
      for (const entry of primaryTexts) {
        const plain = stripHtmlToPlainText(entry.text);
        if (STIMULUS_REF_RE.test(plain)) {
          issues.push({
            ruleId: 'missing_stimulus_for_ref',
            severity: 'error',
            questionId: q.question_id,
            field: 'stimulus',
            message: '問題文で図表（「下図」「下表」等）を参照していますが、stimulus が未設定です。',
            autoFixable: false,
          });
          break;
        }
      }
    }

    // 2f. Explanation completeness
    if (stripHtmlToPlainText(q.explanation.core).length < 10) {
      issues.push({
        ruleId: 'explanation_missing',
        severity: 'error',
        questionId: q.question_id,
        field: 'explanation.core',
        message: `解説の核心（explanation.core）が欠落または極端に短すぎます。`,
        autoFixable: false,
      });
    }
    if (
      q.type !== 'short_recall' &&
      stripHtmlToPlainText(q.explanation.distractor_analysis ?? '').length < 5
    ) {
      issues.push({
        ruleId: 'explanation_missing',
        severity: 'warning',
        questionId: q.question_id,
        field: 'explanation.distractor_analysis',
        message: `誤答の反証解説（explanation.distractor_analysis）が欠落しています。`,
        autoFixable: false,
      });
    }
    if (stripHtmlToPlainText(q.explanation.takeaway ?? '').length < 5) {
      issues.push({
        ruleId: 'explanation_missing',
        severity: 'warning',
        questionId: q.question_id,
        field: 'explanation.takeaway',
        message: `類題の判断軸（explanation.takeaway）が欠落しています。`,
        autoFixable: false,
      });
    }

    // 2g. Unclosed KaTeX & raw sub/sup overuse across all question fields
    const allFields = collectQuestionTextFields(q);
    let totalSubSup = 0;
    for (const f of allFields) {
      if (hasUnclosedKatex(f.text)) {
        issues.push({
          ruleId: 'unclosed_katex',
          severity: 'error',
          questionId: q.question_id,
          field: f.field,
          message: `フィールド ${f.field} に未閉鎖の KaTeX 数式記法（$ / $$）があります。`,
          autoFixable: false,
        });
      }
      totalSubSup += countRawSubSup(f.text);
    }
    if (totalSubSup >= 3) {
      issues.push({
        ruleId: 'raw_sub_sup_overuse',
        severity: 'info',
        questionId: q.question_id,
        field: 'prompt_html',
        message: `問題内に生の <sub>/<sup> タグが ${totalSubSup} 箇所あります。KaTeX 数式記法（例: $\\text{SiO}_2$）への統一を推奨します。`,
        autoFixable: false,
      });
    }

    // 2h. Answer integrity
    issues.push(...checkAnswerIntegrity(q));
  }

  // 2h-2. Unit-level true_false polarity balance check (2+ true_false must mix true & false)
  if (trueFalseQuestions.length >= 2) {
    const trueCount = trueFalseQuestions.filter((tf) => tf.answer).length;
    const falseCount = trueFalseQuestions.length - trueCount;
    if (trueCount === 0 || falseCount === 0) {
      issues.push({
        ruleId: 'true_false_polarity_bias',
        severity: 'warning',
        field: 'questions.true_false',
        message: `単元内の正誤問題（true_false）${trueFalseQuestions.length}問がすべて ${trueCount === 0 ? 'false（誤）' : 'true（正）'} に偏っています。true と false を必ず分散させてください。`,
        autoFixable: false,
      });
    }
  }

  // 2i. Unit-level concept_tag proliferation check (1単元 2〜5種類・原則1タグ2問以上)
  const totalQuestionCount = unit.questions.length;
  if (totalQuestionCount >= 6 && conceptTagCounts.size > 0) {
    const maxAllowedTags = totalQuestionCount >= 15 ? 6 : totalQuestionCount >= 10 ? 5 : 4;
    const uniqueTagCount = conceptTagCounts.size;
    const singletonCount = Array.from(conceptTagCounts.values()).filter((cnt) => cnt === 1).length;
    const singletonRatio = singletonCount / uniqueTagCount;

    const reasons: string[] = [];
    if (uniqueTagCount > maxAllowedTags) {
      reasons.push(
        `ユニーク数 ${uniqueTagCount} 種が上限（${maxAllowedTags} 種）を超過しています`,
      );
    }
    if (totalQuestionCount >= 8 && singletonRatio >= 0.6) {
      reasons.push(
        `1問のみの単発テーマが ${singletonCount}/${uniqueTagCount} 種（${Math.round(singletonRatio * 100)}%）と乱立しています`,
      );
    }

    if (reasons.length > 0) {
      issues.push({
        ruleId: 'concept_tag_proliferation',
        severity: 'warning',
        field: 'questions.concept_tag',
        message: `concept_tag（テーマ）が細分化されすぎています（${reasons.join(' / ')}）。1単元2〜5種類・原則1テーマ2問以上に集約してください。`,
        autoFixable: false,
      });
    }
  }

  // 3. Check source_metrics consistency (auto-fixable)
  const expectedMetrics = computeSourceMetrics(
    unit.lecture_cards,
    unit.questions,
    unit.source_metrics,
  );
  const sm = unit.source_metrics;
  const metricsMismatchReasons: string[] = [];

  if (sm.total_cards !== expectedMetrics.total_cards) {
    metricsMismatchReasons.push(
      `total_cards (${sm.total_cards} ≠ ${expectedMetrics.total_cards})`,
    );
  }
  if (sm.total_questions !== expectedMetrics.total_questions) {
    metricsMismatchReasons.push(
      `total_questions (${sm.total_questions} ≠ ${expectedMetrics.total_questions})`,
    );
  }
  if (
    sm.difficulty_summary.min !== expectedMetrics.difficulty_summary.min ||
    sm.difficulty_summary.max !== expectedMetrics.difficulty_summary.max ||
    sm.difficulty_summary.avg !== expectedMetrics.difficulty_summary.avg ||
    sm.difficulty_summary.bands.basic !== expectedMetrics.difficulty_summary.bands.basic ||
    sm.difficulty_summary.bands.standard !== expectedMetrics.difficulty_summary.bands.standard ||
    sm.difficulty_summary.bands.advanced !== expectedMetrics.difficulty_summary.bands.advanced
  ) {
    metricsMismatchReasons.push('difficulty_summary');
  }
  const allTypes = new Set([
    ...Object.keys(sm.type_distribution),
    ...Object.keys(expectedMetrics.type_distribution),
  ]);
  for (const t of allTypes) {
    if ((sm.type_distribution[t] ?? 0) !== (expectedMetrics.type_distribution[t] ?? 0)) {
      metricsMismatchReasons.push(`type_distribution.${t}`);
      break;
    }
  }

  if (metricsMismatchReasons.length > 0) {
    issues.push({
      ruleId: 'source_metrics_mismatch',
      severity: 'warning',
      field: 'source_metrics',
      message: `source_metrics の集計値が実データとズレています: ${metricsMismatchReasons.join(', ')}（自動修復可能）。`,
      autoFixable: true,
    });
  }

  // 4. If quality_audit is present, verify all 5 checks passed & summary is meaningful
  if (unit.quality_audit) {
    const auditStatus = evaluateQualityAudit(unit);
    if (!auditStatus.passedAll5) {
      const detail =
        auditStatus.failedLabels.length > 0
          ? `未合格項目: ${auditStatus.failedLabels.join(' / ')}`
          : '査読要約（summary）が短すぎます（10文字以上で記録してください）';
      issues.push({
        ruleId: 'quality_audit_incomplete',
        severity: 'error',
        field: 'quality_audit',
        message: `quality_audit の5項目チェックが完了していません（${detail}）。`,
        autoFixable: false,
      });
    }
  }

  // Compute score & summary
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let autoFixableCount = 0;
  const affectedSet = new Set<string>();

  for (const issue of issues) {
    if (issue.severity === 'error') errorCount += 1;
    else if (issue.severity === 'warning') warningCount += 1;
    else infoCount += 1;
    if (issue.autoFixable) autoFixableCount += 1;
    if (issue.questionId) affectedSet.add(issue.questionId);
  }

  const penalty = errorCount * 15 + warningCount * 5 + infoCount * 1;
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    score,
    issues,
    errorCount,
    warningCount,
    infoCount,
    autoFixableCount,
    affectedQuestionIds: Array.from(affectedSet),
  };
}

// ============================================================================
// One-Tap Auto-Fix
// ============================================================================

function replaceTopRefs(text: string): { next: string; replaced: string[] } {
  let next = text;
  const replaced: string[] = [];
  for (const rule of TOP_REF_REPLACEMENTS) {
    if (rule.pattern.test(next)) {
      rule.pattern.lastIndex = 0;
      next = next.replace(rule.pattern, rule.replacement);
      replaced.push(rule.label);
    }
  }
  return { next, replaced };
}

export function autoFixUnit(unit: UnitV3): AutoFixResult {
  const beforeReport = lintUnit(unit);
  const fixedUnit: UnitV3 = structuredClone(unit);
  const appliedFixes: AutoFixAction[] = [];

  // Fix unit.page_range format
  if (needsPageRefNormalization(fixedUnit.unit.page_range)) {
    const prev = fixedUnit.unit.page_range ?? '';
    const next = normalizePageRefValue(prev);
    fixedUnit.unit.page_range = next;
    appliedFixes.push({
      ruleId: 'page_ref_format',
      target: 'unit.page_range',
      description: `unit.page_range を "${prev}" → "${next}" へ正規化`,
    });
  }

  for (const q of fixedUnit.questions) {
    // Fix source_page format
    if (needsPageRefNormalization(q.source_page)) {
      const prev = String(q.source_page ?? '');
      const next = normalizePageRefValue(prev);
      q.source_page = next;
      appliedFixes.push({
        ruleId: 'page_ref_format',
        target: `${q.question_id}.source_page`,
        description: `${q.question_id}: source_page を "${prev}" → "${next}" へ正規化`,
      });
    }

    // Fix difficulty_band
    const expectedBand = computeDifficultyBand(q.difficulty);
    if (q.difficulty_band !== expectedBand) {
      const prev = q.difficulty_band;
      q.difficulty_band = expectedBand;
      appliedFixes.push({
        ruleId: 'difficulty_band_mismatch',
        target: q.question_id,
        description: `${q.question_id}: difficulty_band を "${prev}" → "${expectedBand}" へ修正`,
      });
    }

    // Fix 上図/上表 in prompt_html
    const promptRes = replaceTopRefs(q.prompt_html);
    if (promptRes.replaced.length > 0) {
      q.prompt_html = promptRes.next;
      appliedFixes.push({
        ruleId: 'top_reference_mismatch',
        target: `${q.question_id}.prompt_html`,
        description: `${q.question_id}: ${promptRes.replaced.join(', ')}`,
      });
    }

    if (q.type === 'true_false') {
      const stmtRes = replaceTopRefs(q.payload.statement_html);
      if (stmtRes.replaced.length > 0) {
        q.payload.statement_html = stmtRes.next;
        appliedFixes.push({
          ruleId: 'top_reference_mismatch',
          target: `${q.question_id}.payload.statement_html`,
          description: `${q.question_id}: ${stmtRes.replaced.join(', ')}`,
        });
      }
    } else if (q.type === 'cloze_choice') {
      const tplRes = replaceTopRefs(q.payload.template_html);
      if (tplRes.replaced.length > 0) {
        q.payload.template_html = tplRes.next;
        appliedFixes.push({
          ruleId: 'top_reference_mismatch',
          target: `${q.question_id}.payload.template_html`,
          description: `${q.question_id}: ${tplRes.replaced.join(', ')}`,
        });
      }
    }
  }

  // Recompute source_metrics
  const recomputed = computeSourceMetrics(
    fixedUnit.lecture_cards,
    fixedUnit.questions,
    fixedUnit.source_metrics,
  );
  if (JSON.stringify(fixedUnit.source_metrics) !== JSON.stringify(recomputed)) {
    fixedUnit.source_metrics = recomputed;
    appliedFixes.push({
      ruleId: 'source_metrics_mismatch',
      target: 'source_metrics',
      description: 'source_metrics の件数・難易度分布・出題形式集計を実データと同期',
    });
  }

  const afterReport = lintUnit(fixedUnit);
  return {
    fixedUnit,
    appliedFixes,
    beforeReport,
    afterReport,
  };
}

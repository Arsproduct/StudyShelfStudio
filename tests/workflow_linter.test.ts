import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  UnitV3Schema,
  computeSourceMetrics,
  type QuestionV3,
  type UnitV2,
  type UnitV3,
} from '../src/domain/schema';
import { evaluateQualityAudit, lintUnit } from '../src/domain/questionLinter';
import { createSampleBookUnits } from '../src/storage/sampleBook';
import {
  cleanAndParseJson,
  extractUnitFromText,
  repairJsonStringSyntax,
} from '../src/workflow/jsonCleaner';
import {
  applyQuestionPatch,
  generateRepairPrompt,
  runOneTapAutoFix,
} from '../src/workflow/repairPrompt';
import { mergeSplitUnits } from '../src/workflow/unitMerger';
import { buildBookSkill, buildSchemaV3JsonObject } from '../src/workflow/skillBuilder';

// ============================================================================
// Test Helpers & Temp Directory Management
// ============================================================================

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on Windows
    }
  }
});

function buildCleanBaseUnit(): UnitV3 {
  const unit = structuredClone(createSampleBookUnits()[0]!);
  // Replace legacy short_recall demo item (q07) with a clean auto-gradable single_choice
  // so buildCleanBaseUnit represents a 100/100 6-format newly authored unit.
  const q07Idx = unit.questions.findIndex((q) => q.question_id === 'sample-u01-q07');
  if (q07Idx >= 0) {
    unit.questions[q07Idx] = {
      question_id: 'sample-u01-q07',
      difficulty: 82,
      difficulty_band: 'advanced',
      discrimination: 1.3,
      type: 'single_choice',
      concept_tag: 'アレニウスの式',
      prompt_html:
        '同一温度において触媒添加により活性化エネルギーが $E_{a,1}$ から $E_{a,2}$ へ低下したとき（頻度因子 $A$ は同一とする）、速度定数の比 $k_2 / k_1$ を表す式として正しいものを選べ。',
      stimulus: null,
      payload: {
        choices: [
          { id: 'A', text_html: '$\\exp\\!\\left(\\frac{E_{a,1} - E_{a,2}}{RT}\\right)$' },
          { id: 'B', text_html: '$\\exp\\!\\left(\\frac{E_{a,2} - E_{a,1}}{RT}\\right)$' },
          { id: 'C', text_html: '$\\frac{E_{a,1} - E_{a,2}}{RT}$' },
          { id: 'D', text_html: '$\\frac{E_{a,1}}{E_{a,2}}$' },
        ],
      },
      answer: 'A',
      explanation: {
        core: 'アレニウスの式 $k = A\\exp(-E_a/RT)$ の比をとると $A$ が約分され、$k_2/k_1 = \\exp((E_{a,1}-E_{a,2})/RT)$ となる。',
        distractor_analysis:
          'B は指数部の符号が逆であり $k_2 < k_1$ となってしまう。C・D は指数関数を落とした線形誤算である。',
        takeaway: '速度定数の比は活性化エネルギー差 $\\Delta E_a$ の指数関数 $\\exp(\\Delta E_a/RT)$ で効く。',
      },
      source_page: '18',
    };
  }
  unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);
  return unit;
}

function buildIntentionallyFlawedUnit(): UnitV3 {
  const unit = buildCleanBaseUnit();
  // Keep q01 as a clean control question (must NOT appear in pinpoint repair prompt)
  // Keep q02..q07 modified or replaced with targeted defects:

  // q02: auto-fixable ONLY (上図 + difficulty_band mismatch) -> should be fully clean after autoFixUnit
  const q02 = unit.questions.find((q) => q.question_id === 'sample-u01-q02')!;
  q02.prompt_html = '上表の反応次数比較をもとに、1次反応 $v = k[\\text{A}]$ に関する正しい記述を2つ選べ。';
  q02.difficulty = 45;
  q02.difficulty_band = 'basic'; // Wrong! Should be 'standard'

  // q03: auto-fixable 上図 + non-auto-fixable external reference + double negation
  const q03 = unit.questions.find((q) => q.question_id === 'sample-u01-q03')!;
  q03.prompt_html = '上図および図3.2参照（p.45参照）の内容について、正しくないわけではない記述を判定せよ。';

  // q04: non-auto-fixable unclosed KaTeX + missing explanation
  const q04 = unit.questions.find((q) => q.question_id === 'sample-u01-q04')!;
  q04.prompt_html = 'アレニウスの式 $k = A\\exp(-E_a/RT) の傾きを答えよ。';
  q04.explanation = {
    core: '短い',
    distractor_analysis: '',
    takeaway: '',
  };

  // q05: replace with single_choice having extreme choice length bias
  const q05Idx = unit.questions.findIndex((q) => q.question_id === 'sample-u01-q05');
  unit.questions[q05Idx] = {
    question_id: 'sample-u01-q05',
    difficulty: 60,
    difficulty_band: 'standard',
    discrimination: 1.1,
    type: 'single_choice',
    concept_tag: '衝突理論と律速段階',
    prompt_html: '温度上昇による反応速度増大の主因として最も適切なものを選べ。',
    stimulus: null,
    payload: {
      choices: [
        {
          id: 'A',
          text_html:
            '温度上昇に伴って分子のボルツマン分布が高エネルギー側へ広がり、活性化エネルギー以上の運動エネルギーをもつ分子の割合が指数関数的に急増するため反応が加速する',
        },
        { id: 'B', text_html: '分子質量が減る' },
        { id: 'C', text_html: '活性化エネルギーが消える' },
        { id: 'D', text_html: '反応熱が倍になる' },
      ],
    },
    answer: 'A',
    explanation: {
      core: '温度上昇で活性化エネルギーを超える分子の割合が指数関数的に増大することが主因である。',
      distractor_analysis: 'B・C・Dはいずれも物理化学の原理に反する誤った記述である。',
      takeaway: '昇温加速の本質はボルツマン分布の高エネルギー側拡大にある。',
    },
    source_page: '19',
  };

  // Deliberately break source_metrics (auto-fixable)
  unit.source_metrics.total_questions = 999;
  unit.source_metrics.total_cards = 0;

  return unit;
}

function buildFixedQuestionsForFlawedUnit(): QuestionV3[] {
  const clean = buildCleanBaseUnit();
  return [
    clean.questions.find((q) => q.question_id === 'sample-u01-q03')!,
    clean.questions.find((q) => q.question_id === 'sample-u01-q04')!,
    clean.questions.find((q) => q.question_id === 'sample-u01-q05')!,
  ];
}

// ============================================================================
// 1. jsonCleaner.ts Tests
// ============================================================================

describe('Phase 6.1: jsonCleaner (AI Output Cleansing & Extraction)', () => {
  it('extracts main unit JSON from prose, multiple code fences, BOM, trailing commas, and unescaped LaTeX', () => {
    const baseUnit = buildCleanBaseUnit();
    // Create a broken JSON string with trailing commas and raw unescaped LaTeX commands
    const brokenUnitJson = [
      '{',
      '  "schema_version": "3.0.0",',
      `  "book": ${JSON.stringify(baseUnit.book)},`,
      '  "part": null,',
      `  "chapter": ${JSON.stringify(baseUnit.chapter)},`,
      `  "unit": ${JSON.stringify(baseUnit.unit)},`,
      `  "source_metrics": ${JSON.stringify(baseUnit.source_metrics)},`,
      '  "lecture_cards": [',
      '    {',
      '      "card_id": "clean-lc01",',
      '      "order": 1,',
      '      "tag": "熱力学",',
      '      "title": "エンタルピーと化学式",',
      '      "body_html": "<p>反応熱 $\\Delta H$、石英 $\\text{SiO}_2$、分数 $\\frac{1}{2}$、角度 $\\alpha + \\beta$、平衡 $\\rightleftharpoons$、不等号 $\\neq$ を確認。</p>",',
      '      "key_points": ["$\\Delta H < 0$ で発熱", "$\\text{SiO}_2$ は共有結合結晶",],',
      '      "comparison_table": null,',
      '      "stimulus": null,',
      '      "memory_hook": "$\\frac{1}{2}$ と $\\beta$ の係数を忘れない",',
      '    },',
      '  ],',
      '  "questions": [',
      `    ${JSON.stringify(baseUnit.questions[0])},`,
      '  ],',
      '}',
    ]
      .join('\n')
      // Intentionally unescape LaTeX backslashes to simulate broken Gemini output
      .replace(/\\\\Delta/g, '\\Delta')
      .replace(/\\\\text/g, '\\text')
      .replace(/\\\\frac/g, '\\frac')
      .replace(/\\\\alpha/g, '\\alpha')
      .replace(/\\\\beta/g, '\\beta')
      .replace(/\\\\rightleftharpoons/g, '\\rightleftharpoons')
      .replace(/\\\\neq/g, '\\neq');

    // Wrap with UTF-8 BOM, Japanese commentary, a decoy text fence, and a decoy tiny JSON snippet
    const geminiChatOutput = [
      '\uFEFFはい、ご依頼の単元JSONを作成しました！',
      '',
      '```text',
      '補足メモ: difficulty_band は 0-39 = basic, 40-70 = standard, 71-100 = advanced です。',
      '```',
      '',
      '以下はメタ情報の抜粋例です：',
      '```json',
      '{ "note": "small example snippet", "ok": true }',
      '```',
      '',
      'こちらが本体の StudyShelf v3.0.0 単元JSON です：',
      '```json',
      brokenUnitJson,
      '```',
      '',
      '以上で生成完了です。アプリのインポート画面へそのまま貼り付けてご利用ください。',
    ].join('\n');

    const extracted = extractUnitFromText(geminiChatOutput);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    expect(extracted.sourceVersion).toBe('3.0.0');
    expect(extracted.unit.unit.unit_id).toBe(baseUnit.unit.unit_id);
    expect(extracted.appliedFixes).toContain('BOM除去');
    expect(extracted.appliedFixes).toContain('末尾カンマ除去');
    expect(extracted.appliedFixes).toContain('LaTeXエスケープ修復');

    const body = extracted.unit.lecture_cards[0]!.body_html;
    expect(body).toContain('$\\Delta H$');
    expect(body).toContain('$\\text{SiO}_2$');
    expect(body).toContain('$\\frac{1}{2}$');
    expect(body).toContain('$\\alpha + \\beta$');
    expect(body).toContain('$\\rightleftharpoons$');
    expect(body).toContain('$\\neq$');
    // Must NOT contain corrupted control characters (\t, \f, \b, \r)
    expect(body).not.toMatch(/[\x08\x0c\x0d\t]/);
  });

  it('preserves already valid JSON escapes (\\\\text, \\n, \\\\$) without double-escaping corruption', () => {
    const validObj = {
      formula: '$\\text{SiO}_2$ と $\\Delta H$ と $\\frac{1}{2}$ と $\\beta$',
      multiline: '1行目\n2行目',
      price: '価格は \\$100 です',
    };
    const rawValid = JSON.stringify(validObj);
    const { repaired } = repairJsonStringSyntax(rawValid);
    const parsed = JSON.parse(repaired) as typeof validObj;

    expect(parsed.formula).toBe(validObj.formula);
    expect(parsed.multiline).toBe(validObj.multiline);
    expect(parsed.price).toBe(validObj.price);
  });

  it('extracts and auto-migrates a v2.0.0 unit wrapped in prose with no code fences', () => {
    const v2Unit: UnitV2 = {
      schema_version: '2.0.0',
      book: {
        book_id: 'v2_book',
        title: '旧版テスト書籍',
        short_title: '旧版',
        theme_color: '#059669',
        structure_type: 'flat',
      },
      part: null,
      chapter: null,
      unit: {
        unit_id: 'v2-u01',
        unit_number: '1',
        title: '旧版単元',
        subtitle: '',
        order: 1,
        page_range: '1-5',
        estimated_study_minutes: 10,
      },
      source_metrics: {
        source_pages: 5,
        estimated_char_count: 1000,
        key_concepts_count: 1,
        key_concepts: ['基礎'],
        total_cards: 0,
        total_questions: 1,
        difficulty_summary: {
          min: 30,
          max: 30,
          avg: 30,
          bands: { basic: 1, standard: 0, advanced: 0 },
        },
        type_distribution: { true_false: 1 },
      },
      lecture_cards: [],
      questions: [
        {
          question_id: 'v2-q01',
          difficulty: 30,
          difficulty_band: 'basic',
          discrimination: 1.0,
          type: 'true_false',
          concept_tag: '基礎',
          prompt_html: '次の記述の正誤を判定せよ。',
          stimulus: null,
          payload: {
            statement_html: '水の化学式は $\\text{H}_2\\text{O}$ である。',
            correction_html: '',
          },
          answer: true,
          explanation: {
            core: '水は水素原子2個と酸素原子1個から構成される分子である。',
            distractor_analysis: '過酸化水素 $\\text{H}_2\\text{O}_2$ と混同しないこと。',
            takeaway: '基本化合物の組成式を正確に押さえる。',
          },
        },
      ],
    };

    const rawText = `生成結果はこちらです：\n${JSON.stringify(v2Unit, null, 2)}\nご確認ください。`;
    const res = extractUnitFromText(rawText);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.sourceVersion).toBe('2.0.0');
    expect(res.unit.schema_version).toBe('3.0.0');
    expect(res.unit.questions[0]!.question_id).toBe('v2-q01');
  });

  it('selects patch array or { questions } object over surrounding prose', () => {
    const q = buildCleanBaseUnit().questions[0]!;
    const rawPatch = `修正した問題のみ返します。\n\`\`\`json\n{\n  "questions": [\n    ${JSON.stringify(q)},\n  ],\n}\n\`\`\`\n反映してください。`;
    const res = cleanAndParseJson<{ questions: QuestionV3[] }>(rawPatch, { target: 'patch' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Array.isArray(res.data.questions)).toBe(true);
    expect(res.data.questions[0]!.question_id).toBe(q.question_id);
  });
});

// ============================================================================
// 2. repairPrompt.ts Tests (Auto-Fix -> Pinpoint Prompt -> Patch Auto-Replace)
// ============================================================================

describe('Phase 6.2: repairPrompt (Auto-Fix, Pinpoint Prompt & Safe Patch Merge)', () => {
  it('auto-fixes safe issues, generates pinpoint prompt for remaining NG IDs only, and passes 0-issue lint after array & object patch replacement', () => {
    const flawedUnit = buildIntentionallyFlawedUnit();

    // Before auto-fix: verify all intended defects are detected
    const beforeLint = lintUnit(flawedUnit);
    const beforeRules = new Set(beforeLint.issues.map((i) => i.ruleId));
    expect(beforeRules.has('top_reference_mismatch')).toBe(true);
    expect(beforeRules.has('difficulty_band_mismatch')).toBe(true);
    expect(beforeRules.has('source_metrics_mismatch')).toBe(true);
    expect(beforeRules.has('external_reference')).toBe(true);
    expect(beforeRules.has('double_negation')).toBe(true);
    expect(beforeRules.has('choice_length_bias')).toBe(true);
    expect(beforeRules.has('explanation_missing')).toBe(true);
    expect(beforeRules.has('unclosed_katex')).toBe(true);

    // (a) One-tap auto-fix repairs 上表/上図, difficulty_band, and source_metrics
    const autoFixRes = runOneTapAutoFix(flawedUnit);
    expect(autoFixRes.appliedFixes.length).toBeGreaterThanOrEqual(4);
    const fixedQ02 = autoFixRes.fixedUnit.questions.find((q) => q.question_id === 'sample-u01-q02')!;
    expect(fixedQ02.prompt_html).toContain('下表');
    expect(fixedQ02.prompt_html).not.toContain('上表');
    expect(fixedQ02.difficulty_band).toBe('standard');
    expect(autoFixRes.fixedUnit.source_metrics.total_questions).toBe(
      autoFixRes.fixedUnit.questions.length,
    );
    expect(autoFixRes.fixedUnit.source_metrics.total_cards).toBe(
      autoFixRes.fixedUnit.lecture_cards.length,
    );

    const afterAutoFixRules = new Set(autoFixRes.afterReport.issues.map((i) => i.ruleId));
    expect(afterAutoFixRules.has('top_reference_mismatch')).toBe(false);
    expect(afterAutoFixRules.has('difficulty_band_mismatch')).toBe(false);
    expect(afterAutoFixRules.has('source_metrics_mismatch')).toBe(false);

    // (b) Pinpoint repair prompt targets ONLY remaining NG questions (q03, q04, q05)
    const promptRes = generateRepairPrompt(autoFixRes.fixedUnit, autoFixRes.afterReport);
    expect(promptRes.needsManualRepair).toBe(true);
    expect(promptRes.targetQuestionIds).toEqual([
      'sample-u01-q03',
      'sample-u01-q04',
      'sample-u01-q05',
    ]);
    expect(promptRes.prompt).toContain('sample-u01-q03');
    expect(promptRes.prompt).toContain('sample-u01-q04');
    expect(promptRes.prompt).toContain('sample-u01-q05');
    // Clean questions (q01, q02, q06, q07) must NOT be dumped into the repair prompt
    expect(promptRes.prompt).not.toContain('sample-u01-q01');
    expect(promptRes.prompt).not.toContain('sample-u01-q02');
    expect(promptRes.prompt).not.toContain('sample-u01-q06');
    expect(promptRes.prompt).not.toContain('sample-u01-q07');
    // Concrete violation reasons must be included
    expect(promptRes.prompt).toContain('external_reference');
    expect(promptRes.prompt).toContain('double_negation');
    expect(promptRes.prompt).toContain('unclosed_katex');
    expect(promptRes.prompt).toContain('explanation_missing');
    expect(promptRes.prompt).toContain('choice_length_bias');

    const fixedQuestions = buildFixedQuestionsForFlawedUnit();

    // (c1) Apply patch as raw JSON array `[...]` wrapped in Gemini prose + trailing comma
    const arrayPatchText = [
      'NGだった3問を修正しました。以下をそのまま貼り付けてください：',
      '```json',
      `${JSON.stringify(fixedQuestions, null, 2).replace(/\]$/, ',]')}`,
      '```',
    ].join('\n');

    const arrayApply = applyQuestionPatch(autoFixRes.fixedUnit, arrayPatchText);
    expect(arrayApply.ok).toBe(true);
    if (!arrayApply.ok) return;

    expect(arrayApply.patchFormat).toBe('array');
    expect(arrayApply.replacedQuestionIds).toEqual([
      'sample-u01-q03',
      'sample-u01-q04',
      'sample-u01-q05',
    ]);
    expect(arrayApply.lintReport.errorCount).toBe(0);
    expect(arrayApply.lintReport.warningCount).toBe(0);
    expect(arrayApply.lintReport.issues).toHaveLength(0);
    expect(arrayApply.lintReport.score).toBe(100);
    // Original question ordering preserved
    expect(arrayApply.unit.questions.map((q) => q.question_id)).toEqual(
      autoFixRes.fixedUnit.questions.map((q) => q.question_id),
    );

    // (c2) Apply patch as `{ "questions": [...] }` object format
    const objectPatchText = `\`\`\`json\n${JSON.stringify({ questions: fixedQuestions }, null, 2)}\n\`\`\``;
    const objectApply = applyQuestionPatch(autoFixRes.fixedUnit, objectPatchText);
    expect(objectApply.ok).toBe(true);
    if (!objectApply.ok) return;

    expect(objectApply.patchFormat).toBe('object');
    expect(objectApply.lintReport.issues).toHaveLength(0);
    expect(objectApply.lintReport.score).toBe(100);
    expect(objectApply.unit.source_metrics.total_questions).toBe(
      objectApply.unit.questions.length,
    );
  });

  it('rejects unknown question_id and schema-invalid patches without mutating original unit', () => {
    const original = buildCleanBaseUnit();
    const originalSnapshot = JSON.stringify(original);

    // 1. Unknown question_id
    const unknownQ = structuredClone(original.questions[0]!);
    unknownQ.question_id = 'non-existent-q999';
    const unknownRes = applyQuestionPatch(original, JSON.stringify([unknownQ]));
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) {
      expect(unknownRes.unknownQuestionIds).toEqual(['non-existent-q999']);
    }
    expect(JSON.stringify(original)).toBe(originalSnapshot);

    // 2. Schema-invalid patch
    const invalidPatch = JSON.stringify({
      questions: [
        {
          question_id: 'sample-u01-q01',
          type: 'single_choice',
          difficulty: 999, // out of 0..100 range & missing required fields
        },
      ],
    });
    const invalidRes = applyQuestionPatch(original, invalidPatch);
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.validationErrors?.length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(original)).toBe(originalSnapshot);
  });
});

// ============================================================================
// 3. unitMerger.ts Tests (3-Part Split-Dense Merge & Conflict Handling)
// ============================================================================

describe('Phase 6.3: unitMerger (Split-Dense 3-Part Merge & Re-Aggregation)', () => {
  it('merges 3 split parts (Part 1 lecture + Part 2 minimal-meta basic/standard + Part 3 v2/advanced) accurately', () => {
    const full = buildCleanBaseUnit();

    // Part 1: Canonical metadata + all 3 lecture cards + empty questions
    const part1: UnitV3 = {
      ...structuredClone(full),
      questions: [],
      source_metrics: computeSourceMetrics(full.lecture_cards, [], {
        source_pages: 9,
        estimated_char_count: 5400,
      }),
    };

    // Part 2: Minimal-meta JSON wrapped in Gemini chat prose (basic/standard q01..q04)
    const part2Raw = [
      'Part 2（基礎〜標準問題）を生成しました：',
      '```json',
      JSON.stringify(
        {
          schema_version: '3.0.0',
          unit: { unit_id: full.unit.unit_id },
          questions: full.questions.slice(0, 4),
        },
        null,
        2,
      ),
      '```',
    ].join('\n');

    // Part 3: Advanced + chart questions (q05..q07) as v3 minimal-meta + v2-style question compatibility
    const part3Obj = {
      unit_id: full.unit.unit_id,
      questions: full.questions.slice(4),
    };

    const merged = mergeSplitUnits([part1, part2Raw, part3Obj]);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;

    expect(merged.conflicts).toHaveLength(0);
    expect(merged.partSummaries).toHaveLength(3);
    expect(merged.unit.lecture_cards).toHaveLength(full.lecture_cards.length);
    expect(merged.unit.questions).toHaveLength(full.questions.length);

    // Verify exact source_metrics recalculation
    const expectedMetrics = computeSourceMetrics(
      merged.unit.lecture_cards,
      merged.unit.questions,
      merged.unit.source_metrics,
    );
    expect(merged.unit.source_metrics).toEqual(expectedMetrics);
    expect(merged.unit.source_metrics.total_cards).toBe(3);
    expect(merged.unit.source_metrics.total_questions).toBe(7);
    expect(merged.unit.source_metrics.difficulty_summary.bands).toEqual({
      basic: 2,
      standard: 3,
      advanced: 2,
    });
    expect(merged.lintReport.score).toBe(100);
    expect(UnitV3Schema.safeParse(merged.unit).success).toBe(true);
  });

  it('detects and safely resolves duplicate card_id/question_id (and supports strict error mode)', () => {
    const full = buildCleanBaseUnit();
    const part1: UnitV3 = {
      ...structuredClone(full),
      lecture_cards: full.lecture_cards.slice(0, 1),
      questions: full.questions.slice(0, 2),
    };
    // Part 2 intentionally reuses card_id and question_id from Part 1, and uses v2.0.0 schema_version
    const dupCard = structuredClone(full.lecture_cards[1]!);
    dupCard.card_id = part1.lecture_cards[0]!.card_id;
    const dupQ = structuredClone(full.questions[2]!);
    dupQ.question_id = part1.questions[0]!.question_id;

    const part2 = {
      schema_version: '2.0.0',
      unit_id: full.unit.unit_id,
      lecture_cards: [dupCard],
      questions: [dupQ],
    };

    // Default strategy: 'rename' -> preserves all items with unique IDs + reports conflicts
    const renamed = mergeSplitUnits([part1, part2]);
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;

    expect(renamed.conflicts).toHaveLength(2);
    expect(renamed.conflicts.map((c) => c.kind)).toEqual([
      'duplicate_card_id',
      'duplicate_question_id',
    ]);
    expect(renamed.unit.lecture_cards).toHaveLength(2);
    expect(renamed.unit.questions).toHaveLength(3);
    expect(new Set(renamed.unit.lecture_cards.map((c) => c.card_id)).size).toBe(2);
    expect(new Set(renamed.unit.questions.map((q) => q.question_id)).size).toBe(3);
    expect(renamed.unit.source_metrics.total_cards).toBe(2);
    expect(renamed.unit.source_metrics.total_questions).toBe(3);

    // Strict strategy: 'error' -> explicitly rejects duplicate IDs with conflict report
    const rejected = mergeSplitUnits([part1, part2], { conflictStrategy: 'error' });
    expect(rejected.ok).toBe(false);
    expect(rejected.conflicts).toHaveLength(2);
  });
});

// ============================================================================
// 4. skillBuilder.ts Tests (Standard Single-Shot & Split-Dense + schema_v3.json)
// ============================================================================

describe('Phase 6.4: skillBuilder (v3.0.0 Prompt & JSON Schema Generation)', () => {
  const baseInput = {
    book_id: 'phys_chem_01',
    title: 'アトキンス物理化学（上）',
    short_title: '物理化学',
    theme_color: '#1D4ED8',
    structure_type: 'part_chapter_unit' as const,
  };

  it('generates complete standard_single skill prompt and valid schema_v3.json', () => {
    const out = buildBookSkill({ ...baseInput, mode: 'standard_single' });

    // Book metadata embedded verbatim
    expect(out.skillPrompt).toContain('"book_id": "phys_chem_01"');
    expect(out.skillPrompt).toContain('"title": "アトキンス物理化学（上）"');
    expect(out.skillPrompt).toContain('"short_title": "物理化学"');
    expect(out.skillPrompt).toContain('"theme_color": "#1D4ED8"');
    expect(out.skillPrompt).toContain('"structure_type": "part_chapter_unit"');

    // Mode-specific section
    expect(out.skillPrompt).toContain('標準1発モード');

    // Confirmed difficulty_band thresholds
    expect(out.skillPrompt).toContain('0〜39');
    expect(out.skillPrompt).toContain('basic');
    expect(out.skillPrompt).toContain('40〜70');
    expect(out.skillPrompt).toContain('standard');
    expect(out.skillPrompt).toContain('71〜100');
    expect(out.skillPrompt).toContain('advanced');

    // Internal 4-stage thinking
    expect(out.skillPrompt).toContain('内部4段階思考');

    // All 4 unified stimulus types with concrete examples
    expect(out.skillPrompt).toContain('"type": "xy_plot"');
    expect(out.skillPrompt).toContain('"type": "bar"');
    expect(out.skillPrompt).toContain('"type": "table"');
    expect(out.skillPrompt).toContain('"type": "svg"');

    // KaTeX, Cloze (<mark> & cloze_terms), and micro_check
    expect(out.skillPrompt).toContain('KaTeX');
    expect(out.skillPrompt).toContain('<mark>');
    expect(out.skillPrompt).toContain('cloze_terms');
    expect(out.skillPrompt).toContain('micro_check');

    // All bad-question prohibition rules & new Step A standards
    expect(out.skillPrompt).toContain('専門知識不要で解ける問題');
    expect(out.skillPrompt).toContain('講義丸暗記マッチ');
    expect(out.skillPrompt).toContain('前提条件欠落');
    expect(out.skillPrompt).toContain('外部参照');
    expect(out.skillPrompt).toContain('選択肢文字数の極端な偏り');
    expect(out.skillPrompt).toContain('上図');
    expect(out.skillPrompt).toContain('上表');
    expect(out.skillPrompt).toContain('下図');
    expect(out.skillPrompt).toContain('下表');
    expect(out.skillPrompt).toContain('覚え方のコツ');
    expect(out.skillPrompt).toContain('絶対難易度ルーブリック');
    expect(out.skillPrompt).toContain('単元内均等配分ノルマの廃止');
    expect(out.skillPrompt).toContain('上限16文字');
    expect(out.skillPrompt).toContain('ページ表記規約');

    // Valid schema_v3.json
    const parsedSchema = JSON.parse(out.schemaJson) as Record<string, unknown>;
    expect(parsedSchema['$schema']).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(parsedSchema).toEqual(buildSchemaV3JsonObject());
    const schemaText = out.schemaJson;
    expect(schemaText).toContain('"short_recall"');
    expect(schemaText).toContain('"xy_plot"');
    expect(schemaText).toContain('"bar"');
    expect(schemaText).toContain('"cloze_terms"');
    expect(schemaText).toContain('"micro_check"');
  });

  it('generates split_dense skill prompt with explicit Part 1 / Part 2 / Part 3 instructions', () => {
    const out = buildBookSkill({ ...baseInput, mode: 'split_dense' });

    expect(out.skillPrompt).toContain('分割濃密モード');
    expect(out.skillPrompt).toContain('Part 1');
    expect(out.skillPrompt).toContain('Part 2');
    expect(out.skillPrompt).toContain('Part 3');
    expect(out.skillPrompt).toContain('分割JSON結合');
    expect(out.fileNames.skillMarkdown).toContain('split_dense');
    expect(out.fileNames.schemaJson).toBe('schema_v3.json');
  });
});

// ============================================================================
// 5. scripts/validate_unit.mjs CLI Real Child-Process Execution Tests
// ============================================================================

describe('Phase 6.5: scripts/validate_unit.mjs CLI Subprocess Verification', () => {
  const projectRoot = process.cwd();
  const cliScript = path.join(projectRoot, 'scripts', 'validate_unit.mjs');

  function runCli(args: string[]) {
    return spawnSync(process.execPath, [cliScript, ...args], {
      cwd: projectRoot,
      encoding: 'utf8',
    });
  }

  it('exits 0 on clean v3.0.0 sample unit JSON (standard and --json modes)', () => {
    const tmpDir = createTempDir('studyshelf-cli-clean-');
    const cleanFile = path.join(tmpDir, 'clean_unit.json');
    fs.writeFileSync(cleanFile, JSON.stringify(buildCleanBaseUnit(), null, 2), 'utf8');

    const res = runCli([cleanFile]);
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('[PASS]');
    expect(res.stdout).toContain('Score: 100/100');

    const jsonRes = runCli([cleanFile, '--json']);
    expect(jsonRes.stderr).toBe('');
    expect(jsonRes.status).toBe(0);
    const report = JSON.parse(jsonRes.stdout) as {
      ok: boolean;
      score: number;
      schemaVersion: string;
      issues: unknown[];
    };
    expect(report.ok).toBe(true);
    expect(report.score).toBe(100);
    expect(report.schemaVersion).toBe('3.0.0');
    expect(report.issues).toHaveLength(0);
  });

  it('exits non-zero with violation list on flawed unit JSON and exits non-zero on schema violation', () => {
    const tmpDir = createTempDir('studyshelf-cli-bad-');
    const badFile = path.join(tmpDir, 'bad_unit.json');
    fs.writeFileSync(badFile, JSON.stringify(buildIntentionallyFlawedUnit(), null, 2), 'utf8');

    const res = runCli([badFile]);
    expect(res.status).not.toBe(0);
    expect(res.stdout).toContain('[FAIL]');
    expect(res.stdout).toContain('external_reference');
    expect(res.stdout).toContain('choice_length_bias');
    expect(res.stdout).toContain('unclosed_katex');

    const jsonRes = runCli([badFile, '--json']);
    expect(jsonRes.status).not.toBe(0);
    const report = JSON.parse(jsonRes.stdout) as {
      ok: boolean;
      issues: Array<{ ruleId: string }>;
    };
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.ruleId === 'external_reference')).toBe(true);

    // Schema-broken file
    const brokenSchemaFile = path.join(tmpDir, 'broken_schema.json');
    fs.writeFileSync(brokenSchemaFile, JSON.stringify({ schema_version: '3.0.0', foo: 'bar' }), 'utf8');
    const brokenRes = runCli([brokenSchemaFile]);
    expect(brokenRes.status).not.toBe(0);
    expect(brokenRes.stdout).toContain('Schema/Parse Errors');
  });

  it('auto-fixes safe issues (上図/上表, difficulty_band, source_metrics, unsafe XSS) with --fix and then exits 0', () => {
    const tmpDir = createTempDir('studyshelf-cli-fix-');
    const fixableFile = path.join(tmpDir, 'fixable_unit.json');

    const unit = buildCleanBaseUnit();
    unit.questions[0]!.prompt_html = '上図のエネルギー図において触媒の影響を選べ。<script>alert(1)</script>';
    unit.questions[0]!.difficulty = 25;
    unit.questions[0]!.difficulty_band = 'advanced'; // Wrong band
    unit.source_metrics.total_questions = 0; // Wrong metrics

    fs.writeFileSync(fixableFile, JSON.stringify(unit, null, 2), 'utf8');

    // Before --fix: must fail
    const beforeRes = runCli([fixableFile, '--json']);
    expect(beforeRes.status).not.toBe(0);
    const beforeReport = JSON.parse(beforeRes.stdout) as {
      ok: boolean;
      issues: Array<{ ruleId: string }>;
    };
    expect(beforeReport.ok).toBe(false);
    expect(beforeReport.issues.some((i) => i.ruleId === 'top_reference_mismatch')).toBe(true);
    expect(beforeReport.issues.some((i) => i.ruleId === 'difficulty_band_mismatch')).toBe(true);
    expect(beforeReport.issues.some((i) => i.ruleId === 'source_metrics_mismatch')).toBe(true);
    expect(beforeReport.issues.some((i) => i.ruleId === 'unsafe_html')).toBe(true);

    // Run --fix: repairs & saves file, exits 0
    const fixRes = runCli([fixableFile, '--fix', '--json']);
    expect(fixRes.stderr).toBe('');
    expect(fixRes.status).toBe(0);
    const fixReport = JSON.parse(fixRes.stdout) as {
      ok: boolean;
      fixed: boolean;
      score: number;
      appliedFixes: Array<{ ruleId: string }>;
    };
    expect(fixReport.ok).toBe(true);
    expect(fixReport.fixed).toBe(true);
    expect(fixReport.score).toBe(100);
    expect(fixReport.appliedFixes.length).toBeGreaterThanOrEqual(4);

    // Saved file must now pass cleanly without --fix and have sanitized HTML
    const saved = JSON.parse(fs.readFileSync(fixableFile, 'utf8')) as UnitV3;
    expect(saved.questions[0]!.prompt_html).toContain('下図');
    expect(saved.questions[0]!.prompt_html).not.toContain('<script>');
    expect(saved.questions[0]!.difficulty_band).toBe('basic');
    expect(saved.source_metrics.total_questions).toBe(saved.questions.length);

    const verifyRes = runCli([fixableFile]);
    expect(verifyRes.status).toBe(0);
    expect(verifyRes.stdout).toContain('[PASS]');
  });

  it('enforces Stage 3 independent blind quality_audit when --require-audit is passed and detects enhanced Stage 2 linter rules', () => {
    const tmpDir = createTempDir('studyshelf-cli-audit-');

    // 1. Clean sample unit HAS valid 5/5 independent_blind quality_audit -> PASS with --require-audit
    const auditedFile = path.join(tmpDir, 'audited_unit.json');
    const cleanUnit = buildCleanBaseUnit();
    fs.writeFileSync(auditedFile, JSON.stringify(cleanUnit, null, 2), 'utf8');

    const auditStatus = evaluateQualityAudit(cleanUnit);
    expect(auditStatus.present).toBe(true);
    expect(auditStatus.passedAll5).toBe(true);
    expect(auditStatus.isIndependentBlind).toBe(true);

    const passRes = runCli([auditedFile, '--require-audit', '--json']);
    expect(passRes.stderr).toBe('');
    expect(passRes.status).toBe(0);
    const passReport = JSON.parse(passRes.stdout) as {
      ok: boolean;
      qualityAudit: { present: boolean; passedAll5: boolean; isIndependentBlind: boolean };
    };
    expect(passReport.ok).toBe(true);
    expect(passReport.qualityAudit.present).toBe(true);
    expect(passReport.qualityAudit.passedAll5).toBe(true);
    expect(passReport.qualityAudit.isIndependentBlind).toBe(true);

    // 2. Unit WITHOUT quality_audit -> PASS normally, FAIL with --require-audit
    const noAuditUnit = buildCleanBaseUnit();
    delete noAuditUnit.quality_audit;
    const noAuditFile = path.join(tmpDir, 'no_audit_unit.json');
    fs.writeFileSync(noAuditFile, JSON.stringify(noAuditUnit, null, 2), 'utf8');

    expect(runCli([noAuditFile]).status).toBe(0);
    const failNoAudit = runCli([noAuditFile, '--require-audit', '--json']);
    expect(failNoAudit.status).not.toBe(0);
    const noAuditReport = JSON.parse(failNoAudit.stdout) as {
      ok: boolean;
      issues: Array<{ ruleId: string }>;
    };
    expect(noAuditReport.ok).toBe(false);
    expect(noAuditReport.issues.some((i) => i.ruleId === 'quality_audit_required')).toBe(true);

    // 3. Unit with self_review or incomplete checks -> FAIL with --require-audit (and incomplete fails standard lint)
    const selfReviewUnit = buildCleanBaseUnit();
    selfReviewUnit.quality_audit = {
      protocol_version: '3.0.0',
      audited_at: '2026-12-27T12:00:00+09:00',
      auditor_mode: 'self_review',
      checks: {
        blind_solve_passed: false,
        source_fact_verified: true,
        premise_attack_passed: true,
        cognitive_level_passed: true,
        difficulty_calibrated: true,
      },
      summary: '自己チェックのみ実施。',
    };
    const lintSelf = lintUnit(selfReviewUnit);
    expect(lintSelf.issues.some((i) => i.ruleId === 'quality_audit_incomplete')).toBe(true);

    // 4. Enhanced Stage 2 linter rules: duplicate choices, missing stimulus ref, absolute word tell, prompt answer leak
    const enhancedBadUnit = buildCleanBaseUnit();
    enhancedBadUnit.questions[0] = {
      question_id: 'enh-q01',
      difficulty: 50,
      difficulty_band: 'standard',
      discrimination: 1.0,
      type: 'single_choice',
      concept_tag: '強化テスト',
      prompt_html:
        '下図をもとに、活性化エネルギーが低下して反応速度定数が増大する現象について選べ。',
      stimulus: null, // missing_stimulus_for_ref!
      payload: {
        choices: [
          {
            id: 'A',
            text_html: '活性化エネルギーが低下して反応速度定数が増大する', // prompt_answer_leak!
          },
          { id: 'B', text_html: '絶対に起こらない現象であり例外なくすべて静止する' }, // absolute_word_tell 1
          { id: 'C', text_html: '絶対に変わらない定数であり例外なくすべて不変である' }, // absolute_word_tell 2
          { id: 'D', text_html: '絶対に変わらない定数であり例外なくすべて不変である' }, // choice_duplicate_text!
        ],
      },
      answer: 'A',
      explanation: {
        core: '触媒は活性化エネルギーを下げて反応速度定数を増大させる。',
        distractor_analysis: 'B・C・Dは極端な断定であり誤り。',
        takeaway: '触媒は反応経路を変えて活性化エネルギーを低下させる。',
      },
      source_page: '10',
    };
    const enhancedReport = lintUnit(enhancedBadUnit);
    const rules = new Set(enhancedReport.issues.map((i) => i.ruleId));
    expect(rules.has('missing_stimulus_for_ref')).toBe(true);
    expect(rules.has('choice_duplicate_text')).toBe(true);
    expect(rules.has('absolute_word_tell')).toBe(true);
    expect(rules.has('prompt_answer_leak')).toBe(true);
  });

  it('auto-migrates and validates clean v2.0.0 unit JSON via CLI', () => {
    const tmpDir = createTempDir('studyshelf-cli-v2-');
    const v2File = path.join(tmpDir, 'v2_unit.json');
    const v2Unit: UnitV2 = {
      schema_version: '2.0.0',
      book: {
        book_id: 'chem_v2',
        title: '化学v2',
        short_title: '化学v2',
        theme_color: '#1D4ED8',
        structure_type: 'flat',
      },
      part: null,
      chapter: null,
      unit: {
        unit_id: 'chem-v2-u01',
        unit_number: '1',
        title: '基礎単元',
        subtitle: '',
        order: 1,
        page_range: '1-3',
        estimated_study_minutes: 5,
      },
      source_metrics: {
        source_pages: 3,
        estimated_char_count: 800,
        key_concepts_count: 1,
        key_concepts: ['モル質量'],
        total_cards: 0,
        total_questions: 1,
        difficulty_summary: {
          min: 25,
          max: 25,
          avg: 25,
          bands: { basic: 1, standard: 0, advanced: 0 },
        },
        type_distribution: { true_false: 1 },
      },
      lecture_cards: [],
      questions: [
        {
          question_id: 'chem-v2-q01',
          difficulty: 25,
          difficulty_band: 'basic',
          discrimination: 1.0,
          type: 'true_false',
          concept_tag: 'モル質量',
          prompt_html: '次の記述の正誤を判定せよ。',
          stimulus: null,
          payload: {
            statement_html: 'アボガドロ定数は約 $6.02 \\times 10^{23}\\text{ mol}^{-1}$ である。',
            correction_html: '',
          },
          answer: true,
          explanation: {
            core: '物質量 1 mol あたりの構成粒子数はアボガドロ定数 $N_A \\approx 6.02 \\times 10^{23}\\text{ mol}^{-1}$ で定義される。',
            distractor_analysis: '指数の $23$ を $-23$ と取り違えるミスに注意すること。',
            takeaway: '1 mol の粒子数と SI 定義値を正確に覚えておく。',
          },
        },
      ],
    };

    fs.writeFileSync(v2File, JSON.stringify(v2Unit, null, 2), 'utf8');
    const res = runCli([v2File, '--json']);
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    const report = JSON.parse(res.stdout) as {
      ok: boolean;
      migratedFromV2: boolean;
      schemaVersion: string;
      score: number;
    };
    expect(report.ok).toBe(true);
    expect(report.migratedFromV2).toBe(true);
    expect(report.schemaVersion).toBe('2.0.0');
    expect(report.score).toBe(100);
  });

  it('validates new page_ref_format (--fix auto-repair), concept_tag rules, disallowed_short_recall CLI block, and skewed absolute difficulty units via CLI', () => {
    // 1. Built-in sampleBook units have 0 errors and ONLY disallowed_short_recall on legacy showcase items
    for (const sampleUnit of createSampleBookUnits()) {
      const rep = lintUnit(sampleUnit);
      expect(rep.errorCount).toBe(0);
      expect(rep.issues.every((i) => i.ruleId === 'disallowed_short_recall')).toBe(true);
    }

    // 1b. CLI blocks units containing short_recall at the 100-point gate
    const tmpShortDir = createTempDir('studyshelf-cli-sr-');
    const srFile = path.join(tmpShortDir, 'legacy_sr_unit.json');
    fs.writeFileSync(srFile, JSON.stringify(createSampleBookUnits()[0]!, null, 2), 'utf8');
    const srCliRes = runCli([srFile, '--json']);
    expect(srCliRes.status).not.toBe(0);
    const srReport = JSON.parse(srCliRes.stdout) as {
      ok: boolean;
      issues: Array<{ ruleId: string }>;
    };
    expect(srReport.ok).toBe(false);
    expect(srReport.issues.some((i) => i.ruleId === 'disallowed_short_recall')).toBe(true);

    // 2. page_ref_format detection -> CLI --fix auto-repair -> 100/100 PASS
    const tmpDir = createTempDir('studyshelf-cli-newrules-');
    const pageUnit = buildCleanBaseUnit();
    pageUnit.unit.page_range = 'p.12-20';
    pageUnit.questions[0]!.source_page = 'pp. 12';
    pageUnit.questions[1]!.source_page = '１５ページ';
    pageUnit.questions[2]!.source_page = 'p.p.14';

    const pageFile = path.join(tmpDir, 'page_ref_unit.json');
    fs.writeFileSync(pageFile, JSON.stringify(pageUnit, null, 2), 'utf8');

    const beforePageRes = runCli([pageFile, '--json']);
    expect(beforePageRes.status).not.toBe(0);
    const beforePageReport = JSON.parse(beforePageRes.stdout) as {
      ok: boolean;
      issues: Array<{ ruleId: string; autoFixable: boolean }>;
    };
    const pageIssues = beforePageReport.issues.filter((i) => i.ruleId === 'page_ref_format');
    expect(pageIssues).toHaveLength(4);
    expect(pageIssues.every((i) => i.autoFixable)).toBe(true);

    const fixedPageRes = runCli([pageFile, '--fix', '--json']);
    expect(fixedPageRes.stderr).toBe('');
    expect(fixedPageRes.status).toBe(0);
    const fixedPageReport = JSON.parse(fixedPageRes.stdout) as {
      ok: boolean;
      score: number;
      issues: unknown[];
    };
    expect(fixedPageReport.ok).toBe(true);
    expect(fixedPageReport.score).toBe(100);
    expect(fixedPageReport.issues).toHaveLength(0);

    const savedPageUnit = JSON.parse(fs.readFileSync(pageFile, 'utf8')) as UnitV3;
    expect(savedPageUnit.unit.page_range).toBe('12-20');
    expect(savedPageUnit.questions[0]!.source_page).toBe('12');
    expect(savedPageUnit.questions[1]!.source_page).toBe('15');
    expect(savedPageUnit.questions[2]!.source_page).toBe('14');

    // 3. concept_tag_missing, concept_tag_too_long (16 OK vs 17 warn), concept_tag_proliferation
    const tagUnit = buildCleanBaseUnit();
    // 16 chars -> OK; 17 chars -> warn; empty -> missing
    tagUnit.questions[0]!.concept_tag = 'あいうえおかきくけこさしすせそた'; // exactly 16 chars (OK)
    tagUnit.questions[1]!.concept_tag = 'あいうえおかきくけこさしすせそたち'; // 17 chars (too_long)
    tagUnit.questions[2]!.concept_tag = '   '; // missing
    // Add distinct tags across remaining questions so unique count > 4 for 7 questions -> proliferation
    tagUnit.questions[3]!.concept_tag = 'テーマA';
    tagUnit.questions[4]!.concept_tag = 'テーマB';
    tagUnit.questions[5]!.concept_tag = 'テーマC';
    tagUnit.questions[6]!.concept_tag = 'テーマD';

    const tagReport = lintUnit(tagUnit);
    const tagRuleIds = tagReport.issues.map((i) => i.ruleId);
    expect(tagRuleIds).toContain('concept_tag_missing');
    expect(tagRuleIds).toContain('concept_tag_too_long');
    expect(tagRuleIds).toContain('concept_tag_proliferation');
    // Confirm 16-char question was NOT flagged as too_long
    expect(
      tagReport.issues.some(
        (i) => i.ruleId === 'concept_tag_too_long' && i.questionId === tagUnit.questions[0]!.question_id,
      ),
    ).toBe(false);
    expect(
      tagReport.issues.some(
        (i) => i.ruleId === 'concept_tag_too_long' && i.questionId === tagUnit.questions[1]!.question_id,
      ),
    ).toBe(true);

    // 4. Singleton proliferation check on an 8-question unit (4 tags: [5, 1, 1, 1] -> 75% singletons >= 60%)
    const singletonUnit = buildCleanBaseUnit();
    const extraQ = structuredClone(singletonUnit.questions[0]!);
    extraQ.question_id = 'sample-u01-q08';
    singletonUnit.questions.push(extraQ);
    const singletonTags = ['共通テーマ', '共通テーマ', '共通テーマ', '共通テーマ', '共通テーマ', '単発1', '単発2', '単発3'];
    singletonUnit.questions.forEach((q, idx) => {
      q.concept_tag = singletonTags[idx]!;
    });
    singletonUnit.source_metrics = computeSourceMetrics(
      singletonUnit.lecture_cards,
      singletonUnit.questions,
      singletonUnit.source_metrics,
    );
    expect(
      lintUnit(singletonUnit).issues.some((i) => i.ruleId === 'concept_tag_proliferation'),
    ).toBe(true);

    // 5. Skewed absolute-difficulty units (intro Lv.15..55 & advanced Lv.45..95) pass CLI 100/100
    const introUnit = buildCleanBaseUnit();
    const introDiffs = [15, 22, 28, 34, 42, 48, 55];
    introUnit.questions.forEach((q, idx) => {
      const d = introDiffs[idx]!;
      q.difficulty = d;
      q.difficulty_band = d <= 39 ? 'basic' : 'standard';
    });
    introUnit.source_metrics = computeSourceMetrics(
      introUnit.lecture_cards,
      introUnit.questions,
      introUnit.source_metrics,
    );
    expect(introUnit.source_metrics.difficulty_summary.bands.advanced).toBe(0);
    const introFile = path.join(tmpDir, 'intro_skewed.json');
    fs.writeFileSync(introFile, JSON.stringify(introUnit, null, 2), 'utf8');
    const introCliRes = runCli([introFile, '--require-audit', '--json']);
    expect(introCliRes.status).toBe(0);
    expect((JSON.parse(introCliRes.stdout) as { score: number }).score).toBe(100);

    const advUnit = buildCleanBaseUnit();
    const advDiffs = [45, 56, 68, 74, 82, 88, 95];
    advUnit.questions.forEach((q, idx) => {
      const d = advDiffs[idx]!;
      q.difficulty = d;
      q.difficulty_band = d <= 70 ? 'standard' : 'advanced';
    });
    advUnit.source_metrics = computeSourceMetrics(
      advUnit.lecture_cards,
      advUnit.questions,
      advUnit.source_metrics,
    );
    expect(advUnit.source_metrics.difficulty_summary.bands.basic).toBe(0);
    const advFile = path.join(tmpDir, 'advanced_skewed.json');
    fs.writeFileSync(advFile, JSON.stringify(advUnit, null, 2), 'utf8');
    const advCliRes = runCli([advFile, '--require-audit', '--json']);
    expect(advCliRes.status).toBe(0);
    expect((JSON.parse(advCliRes.stdout) as { score: number }).score).toBe(100);
  });
});

// ============================================================================
// 6. Strict DAG Architectural Purity Verification
// ============================================================================

describe('Phase 6.6: DAG Purity (src/domain pure, src/workflow -> src/domain only)', () => {
  it('ensures src/workflow/*.ts imports ONLY from src/domain/ or sibling src/workflow/ modules', () => {
    const workflowDir = path.join(process.cwd(), 'src', 'workflow');
    const files = fs.readdirSync(workflowDir).filter((f) => f.endsWith('.ts'));
    expect(files.sort()).toEqual([
      'jsonCleaner.ts',
      'repairPrompt.ts',
      'skillBuilder.ts',
      'unitMerger.ts',
    ]);

    const importRe = /from\s+['"]([^'"]+)['"]/g;
    for (const file of files) {
      const content = fs.readFileSync(path.join(workflowDir, file), 'utf8');
      let match: RegExpExecArray | null;
      while ((match = importRe.exec(content)) !== null) {
        const spec = match[1]!;
        const isAllowed = spec.startsWith('../domain/') || spec.startsWith('./');
        expect(isAllowed, `Forbidden import "${spec}" in src/workflow/${file}`).toBe(true);
      }
      expect(content).not.toMatch(/\b(?:window|document|localStorage|indexedDB)\b/);
    }
  });

  it('ensures src/domain/*.ts has zero references to src/workflow/ or src/storage/', () => {
    const domainDir = path.join(process.cwd(), 'src', 'domain');
    const files = fs.readdirSync(domainDir).filter((f) => f.endsWith('.ts'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(domainDir, file), 'utf8');
      expect(content).not.toContain('../workflow/');
      expect(content).not.toContain('../storage/');
      expect(content).not.toContain('react');
      expect(content).not.toContain('dexie');
    }
  });
});

// Book Skill Builder v3.0.0 (Standard Single-Shot & Split-Dense Modes)
// Pure TypeScript — depends ONLY on src/domain/schema.ts.

import { BookMetaSchema, type BookMeta, type StructureType } from '../domain/schema';

export type GenerationMode = 'standard_single' | 'split_dense';

export interface SkillBuilderInput {
  book_id: string;
  title: string;
  short_title: string;
  theme_color: string;
  structure_type: StructureType;
  mode: GenerationMode;
}

export interface SkillBuilderOutput {
  skillPrompt: string;
  schemaJson: string;
  schemaObject: Record<string, unknown>;
  bookMeta: BookMeta;
  mode: GenerationMode;
  fileNames: {
    skillMarkdown: string;
    schemaJson: string;
  };
}

// ============================================================================
// Structure Type Guidance
// ============================================================================

const STRUCTURE_GUIDANCE: Record<StructureType, string> = {
  flat:
    '`part` は `null`、`chapter` は `null` とし、`unit` のみでフラットに単元を管理してください。',
  chapter_only:
    '`part` は `null` とし、`chapter` と `unit`（1章＝1単元または章直下単元）を設定してください。',
  chapter_unit:
    '`part` は `null` とし、`chapter`（章）と `unit`（節・単元）の2階層を設定してください。',
  part_chapter_unit:
    '`part`（部）・`chapter`（章）・`unit`（節・単元）の3階層すべてを設定してください。',
};

// ============================================================================
// Canonical JSON Schema (Draft 2020-12) for StudyShelf Studio v3.0.0
// ============================================================================

export function buildSchemaV3JsonObject(): Record<string, unknown> {
  const stimulusRef = { $ref: '#/$defs/StimulusV3' };

  const questionBaseProperties = {
    question_id: { type: 'string', minLength: 1 },
    difficulty: { type: 'number', minimum: 0, maximum: 100 },
    difficulty_band: {
      type: 'string',
      enum: ['basic', 'standard', 'advanced'],
      description: '0-39: basic, 40-70: standard, 71-100: advanced',
    },
    discrimination: { type: 'number', exclusiveMinimum: 0, default: 1.0 },
    concept_tag: { type: 'string' },
    prompt_html: { type: 'string', minLength: 1 },
    stimulus: {
      anyOf: [stimulusRef, { type: 'null' }],
    },
    explanation: { $ref: '#/$defs/Explanation' },
    source_page: {
      anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }],
    },
  };

  const questionBaseRequired = [
    'question_id',
    'difficulty',
    'difficulty_band',
    'type',
    'concept_tag',
    'prompt_html',
    'payload',
    'answer',
    'explanation',
  ];

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://studyshelf.studio/schemas/unit-v3.0.0.schema.json',
    title: 'StudyShelf Studio Unit v3.0.0',
    type: 'object',
    additionalProperties: false,
    required: [
      'schema_version',
      'book',
      'unit',
      'source_metrics',
      'lecture_cards',
      'questions',
    ],
    properties: {
      schema_version: { const: '3.0.0' },
      book: {
        type: 'object',
        required: ['book_id', 'title', 'short_title', 'theme_color', 'structure_type'],
        properties: {
          book_id: { type: 'string', minLength: 1 },
          title: { type: 'string', minLength: 1 },
          short_title: { type: 'string', minLength: 1 },
          theme_color: { type: 'string', minLength: 1 },
          structure_type: {
            type: 'string',
            enum: ['flat', 'chapter_only', 'chapter_unit', 'part_chapter_unit'],
          },
        },
      },
      part: {
        anyOf: [
          { type: 'null' },
          {
            type: 'object',
            required: ['part_id', 'part_number', 'title', 'order'],
            properties: {
              part_id: { type: 'string', minLength: 1 },
              part_number: { anyOf: [{ type: 'string' }, { type: 'number' }] },
              title: { type: 'string', minLength: 1 },
              order: { type: 'integer', minimum: 0 },
            },
          },
        ],
      },
      chapter: {
        anyOf: [
          { type: 'null' },
          {
            type: 'object',
            required: ['chapter_id', 'chapter_number', 'title', 'order'],
            properties: {
              chapter_id: { type: 'string', minLength: 1 },
              chapter_number: { anyOf: [{ type: 'string' }, { type: 'number' }] },
              title: { type: 'string', minLength: 1 },
              order: { type: 'integer', minimum: 0 },
            },
          },
        ],
      },
      unit: {
        type: 'object',
        required: ['unit_id', 'unit_number', 'title', 'order'],
        properties: {
          unit_id: { type: 'string', minLength: 1 },
          unit_number: { anyOf: [{ type: 'string' }, { type: 'number' }] },
          title: { type: 'string', minLength: 1 },
          subtitle: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          order: { type: 'integer', minimum: 0 },
          page_range: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          estimated_study_minutes: { type: 'number', minimum: 0 },
          generated_at: { type: 'string' },
          updatedAt: { type: 'number' },
        },
      },
      source_metrics: {
        type: 'object',
        required: [
          'source_pages',
          'estimated_char_count',
          'key_concepts_count',
          'key_concepts',
          'total_cards',
          'total_questions',
          'difficulty_summary',
          'type_distribution',
        ],
        properties: {
          source_pages: { type: 'number', minimum: 0 },
          estimated_char_count: { type: 'number', minimum: 0 },
          key_concepts_count: { type: 'integer', minimum: 0 },
          key_concepts: { type: 'array', items: { type: 'string' } },
          total_cards: { type: 'integer', minimum: 0 },
          total_questions: { type: 'integer', minimum: 0 },
          difficulty_summary: {
            type: 'object',
            required: ['min', 'max', 'avg', 'bands'],
            properties: {
              min: { type: 'number' },
              max: { type: 'number' },
              avg: { type: 'number' },
              bands: {
                type: 'object',
                required: ['basic', 'standard', 'advanced'],
                properties: {
                  basic: { type: 'integer', minimum: 0 },
                  standard: { type: 'integer', minimum: 0 },
                  advanced: { type: 'integer', minimum: 0 },
                },
              },
            },
          },
          type_distribution: {
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 0 },
          },
        },
      },
      lecture_cards: {
        type: 'array',
        items: { $ref: '#/$defs/LectureCardV3' },
      },
      questions: {
        type: 'array',
        items: { $ref: '#/$defs/QuestionV3' },
      },
      quality_audit: {
        anyOf: [
          { type: 'null' },
          {
            type: 'object',
            required: ['audited_at', 'checks', 'summary'],
            properties: {
              protocol_version: { type: 'string', minLength: 1 },
              audited_at: { type: 'string', minLength: 1 },
              auditor_mode: { type: 'string', enum: ['independent_blind', 'self_review'] },
              checks: {
                type: 'object',
                required: [
                  'blind_solve_passed',
                  'source_fact_verified',
                  'premise_attack_passed',
                  'cognitive_level_passed',
                  'difficulty_calibrated',
                ],
                properties: {
                  blind_solve_passed: { type: 'boolean' },
                  source_fact_verified: { type: 'boolean' },
                  premise_attack_passed: { type: 'boolean' },
                  cognitive_level_passed: { type: 'boolean' },
                  difficulty_calibrated: { type: 'boolean' },
                },
              },
              blind_solve_accuracy: { type: 'number', minimum: 0, maximum: 100 },
              summary: { type: 'string', minLength: 1 },
            },
          },
        ],
      },
    },
    $defs: {
      StimulusV3: {
        oneOf: [
          {
            type: 'object',
            required: ['type', 'xAxis', 'yAxis', 'series'],
            properties: {
              type: { const: 'xy_plot' },
              caption: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              title: { type: 'string' },
              variant: {
                type: 'string',
                enum: ['line', 'curve', 'scatter', 'energy_diagram'],
              },
              xAxis: {
                type: 'object',
                required: ['label'],
                properties: {
                  label: { type: 'string' },
                  unit: { type: 'string' },
                  min: { type: 'number' },
                  max: { type: 'number' },
                },
              },
              yAxis: {
                type: 'object',
                required: ['label'],
                properties: {
                  label: { type: 'string' },
                  unit: { type: 'string' },
                  min: { type: 'number' },
                  max: { type: 'number' },
                },
              },
              series: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'object',
                  required: ['label', 'points'],
                  properties: {
                    id: { type: 'string' },
                    label: { type: 'string' },
                    color: { type: 'string' },
                    style: { type: 'string', enum: ['solid', 'dashed', 'dotted', 'scatter'] },
                    points: {
                      type: 'array',
                      minItems: 1,
                      items: {
                        type: 'object',
                        required: ['x', 'y'],
                        properties: {
                          x: { type: 'number' },
                          y: { type: 'number' },
                          label: { type: 'string' },
                        },
                      },
                    },
                  },
                },
              },
              refLines: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['axis', 'value'],
                  properties: {
                    axis: { type: 'string', enum: ['x', 'y'] },
                    value: { type: 'number' },
                    label: { type: 'string' },
                    style: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
                    color: { type: 'string' },
                  },
                },
              },
              annotations: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['x', 'y', 'text'],
                  properties: {
                    x: { type: 'number' },
                    y: { type: 'number' },
                    text: { type: 'string' },
                    align: { type: 'string', enum: ['left', 'center', 'right'] },
                  },
                },
              },
            },
          },
          {
            type: 'object',
            required: ['type', 'categories', 'series'],
            properties: {
              type: { const: 'bar' },
              caption: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              title: { type: 'string' },
              xLabel: { type: 'string' },
              yLabel: { type: 'string' },
              yUnit: { type: 'string' },
              yMin: { type: 'number' },
              yMax: { type: 'number' },
              categories: { type: 'array', minItems: 1, items: { type: 'string' } },
              series: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'object',
                  required: ['label', 'values'],
                  properties: {
                    id: { type: 'string' },
                    label: { type: 'string' },
                    color: { type: 'string' },
                    values: { type: 'array', minItems: 1, items: { type: 'number' } },
                  },
                },
              },
              showValues: { type: 'boolean' },
            },
          },
          {
            type: 'object',
            required: ['type', 'headers', 'rows'],
            properties: {
              type: { const: 'table' },
              caption: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              headers: { type: 'array', minItems: 1, items: { type: 'string' } },
              rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            },
          },
          {
            type: 'object',
            required: ['type', 'svg_html'],
            properties: {
              type: { const: 'svg' },
              caption: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              svg_html: { type: 'string', minLength: 1 },
            },
          },
        ],
      },
      MicroCheck: {
        type: 'object',
        required: ['question_html', 'options', 'answer_index', 'feedback_html'],
        properties: {
          question_html: { type: 'string', minLength: 1 },
          options: {
            type: 'array',
            prefixItems: [{ type: 'string', minLength: 1 }, { type: 'string', minLength: 1 }],
            minItems: 2,
            maxItems: 2,
          },
          answer_index: { enum: [0, 1] },
          feedback_html: { type: 'string', minLength: 1 },
        },
      },
      LectureCardV3: {
        type: 'object',
        required: ['card_id', 'order', 'tag', 'title', 'body_html', 'key_points'],
        properties: {
          card_id: { type: 'string', minLength: 1 },
          order: { type: 'integer', minimum: 0 },
          tag: { type: 'string' },
          title: { type: 'string', minLength: 1 },
          body_html: { type: 'string' },
          key_points: { type: 'array', items: { type: 'string' } },
          comparison_table: {
            anyOf: [
              { type: 'null' },
              {
                type: 'object',
                required: ['headers', 'rows'],
                properties: {
                  headers: { type: 'array', minItems: 1, items: { type: 'string' } },
                  rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
                },
              },
            ],
          },
          stimulus: { anyOf: [stimulusRef, { type: 'null' }] },
          memory_hook: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          cloze_terms: { type: 'array', items: { type: 'string' } },
          micro_check: { anyOf: [{ $ref: '#/$defs/MicroCheck' }, { type: 'null' }] },
        },
      },
      Explanation: {
        type: 'object',
        required: ['core', 'distractor_analysis', 'takeaway'],
        properties: {
          core: { type: 'string', minLength: 10 },
          distractor_analysis: { type: 'string' },
          takeaway: { type: 'string', minLength: 5 },
        },
      },
      QuestionV3: {
        oneOf: [
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'single_choice' },
              payload: {
                type: 'object',
                required: ['choices'],
                properties: {
                  choices: {
                    type: 'array',
                    minItems: 2,
                    items: {
                      type: 'object',
                      required: ['id', 'text_html'],
                      properties: {
                        id: { type: 'string', minLength: 1 },
                        text_html: { type: 'string' },
                      },
                    },
                  },
                },
              },
              answer: { type: 'string', minLength: 1 },
            },
          },
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'multi_select' },
              payload: {
                type: 'object',
                required: ['select_count', 'choices'],
                properties: {
                  select_count: { type: 'integer', minimum: 1 },
                  choices: {
                    type: 'array',
                    minItems: 2,
                    items: {
                      type: 'object',
                      required: ['id', 'text_html'],
                      properties: {
                        id: { type: 'string', minLength: 1 },
                        text_html: { type: 'string' },
                      },
                    },
                  },
                },
              },
              answer: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
            },
          },
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'true_false' },
              payload: {
                type: 'object',
                required: ['statement_html'],
                properties: {
                  statement_html: { type: 'string', minLength: 1 },
                  correction_html: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                },
              },
              answer: { type: 'boolean' },
            },
          },
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'cloze_choice' },
              payload: {
                type: 'object',
                required: ['template_html', 'blanks'],
                properties: {
                  template_html: { type: 'string', minLength: 1 },
                  blanks: {
                    type: 'array',
                    minItems: 1,
                    items: {
                      type: 'object',
                      required: ['index', 'options'],
                      properties: {
                        index: { type: 'integer', minimum: 1 },
                        options: { type: 'array', minItems: 2, items: { type: 'string' } },
                      },
                    },
                  },
                },
              },
              answer: { type: 'array', minItems: 1, items: { type: 'string' } },
            },
          },
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'ordering' },
              payload: {
                type: 'object',
                required: ['items'],
                properties: {
                  instruction: { type: 'string' },
                  items: {
                    type: 'array',
                    minItems: 2,
                    items: {
                      type: 'object',
                      required: ['id', 'text_html'],
                      properties: {
                        id: { type: 'string', minLength: 1 },
                        text_html: { type: 'string' },
                      },
                    },
                  },
                },
              },
              answer: { type: 'array', minItems: 2, items: { type: 'string', minLength: 1 } },
            },
          },
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'matching' },
              payload: {
                type: 'object',
                required: ['pairs'],
                properties: {
                  pairs: {
                    type: 'array',
                    minItems: 2,
                    items: {
                      type: 'object',
                      required: ['left_id', 'left_html', 'right_id', 'right_html'],
                      properties: {
                        left_id: { type: 'string', minLength: 1 },
                        left_html: { type: 'string' },
                        right_id: { type: 'string', minLength: 1 },
                        right_html: { type: 'string' },
                      },
                    },
                  },
                },
              },
              answer: { type: 'object', additionalProperties: { type: 'string' } },
            },
          },
          {
            type: 'object',
            required: questionBaseRequired,
            properties: {
              ...questionBaseProperties,
              type: { const: 'short_recall' },
              payload: {
                type: 'object',
                required: ['model_answer_html'],
                properties: {
                  prompt_hint: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                  model_answer_html: { type: 'string', minLength: 1 },
                  key_terms: { type: 'array', items: { type: 'string' } },
                },
              },
              answer: { type: 'string' },
            },
          },
        ],
      },
    },
  };
}

// ============================================================================
// Skill Prompt Generator (v3.0.0)
// ============================================================================

function buildModeSection(mode: GenerationMode, bookId: string): string {
  if (mode === 'standard_single') {
    return [
      '## 2. 生成モード：標準1発モード（Standard Single-Shot）',
      '- 1回の応答で **完全な v3.0.0 単元JSON を1つだけ**（途中で切らさず最後まで）出力してください。',
      '- 分量目安：',
      '  - `lecture_cards`: **5〜8枚**（導入→核心原理→比較整理→応用/注意点の流れ。全カードに `<mark>` 伏せ字＋`cloze_terms`、主要カードに `micro_check` と `memory_hook`（覚え方のコツ）を付与）',
      '  - `questions`: **10〜12問**（全7出題形式のうち最低4形式以上＋図表付き問題を2問以上含める。難易度は単元内均等配分を強制せず、下記「書籍共通5段階絶対難易度ルーブリック」で内容に即して採点）',
      `- ID命名規則：\`card_id\` は \`${bookId}-u01-lc01\` 形式、\`question_id\` は \`${bookId}-u01-q01\` 形式で単元内重複ゼロにしてください。`,
    ].join('\n');
  }

  return [
    '## 2. 生成モード：分割濃密モード（Split-Dense Mode・3パート出力）',
    '長い章・情報量の多い専門書を途切れなく最高密度で教材化するため、ユーザーからの指示に応じて **Part 1 → Part 2 → Part 3 の3パートに分けてJSONを出力** します（アプリ側の「分割JSON結合」で1単元へ自動結合されます）。',
    '',
    '### Part 1：講義パート（正のメタデータ＋講義カード8〜12枚）',
    '- 完全な `schema_version: "3.0.0"`, `book`, `part`, `chapter`, `unit`, `source_metrics` を出力する。',
    '- `lecture_cards` に **8〜12枚** の濃密な講義カード（`<mark>` 伏せ字・`cloze_terms`・`comparison_table`・統一4種 `stimulus`・`memory_hook`（覚え方のコツ）・`micro_check`）を格納し、`questions` は空配列 `[]` とする。',
    '',
    '### Part 2：前半演習パート（基礎・理解・適用中心）',
    '- Part 1 と **同一の `unit.unit_id`** を維持し、`lecture_cards` は `[]`（または省略）とする。',
    `- \`questions\` に **8〜10問** の概念理解・原理適用中心の問題を出力する（\`difficulty\` は書籍共通の絶対難易度ルーブリックで採点し、単元内均等配分は不要）。\`question_id\` は \`${bookId}-u01-q01\`〜\`q10\` のように連番にする。`,
    '',
    '### Part 3：後半演習パート（比較・図表・統合・記述想起中心）',
    '- Part 1 と **同一の `unit.unit_id`** を維持し、`lecture_cards` は `[]`（または省略）とする。',
    `- \`questions\` に **6〜8問** の比較・図表読解・複合推論問題（\`xy_plot\` / \`bar\` / \`table\` / \`svg\` 図表問題や \`short_recall\` を積極活用。難易度は書籍共通の絶対ルーブリックで採点）を出力する。`,
    `- \`question_id\` は Part 2 と重複しない連番（例：\`${bookId}-u01-q11\`〜\`q18\`）にすること。`,
  ].join('\n');
}

export function buildBookSkill(input: SkillBuilderInput): SkillBuilderOutput {
  const bookMeta = BookMetaSchema.parse({
    book_id: input.book_id.trim(),
    title: input.title.trim(),
    short_title: input.short_title.trim(),
    theme_color: input.theme_color.trim() || '#1D4ED8',
    structure_type: input.structure_type,
  });

  const schemaObject = buildSchemaV3JsonObject();
  const schemaJson = JSON.stringify(schemaObject, null, 2);

  const modeLabel = input.mode === 'standard_single' ? '標準1発モード' : '分割濃密モード';

  const skillPrompt = `# StudyShelf Studio v3.0.0 教材生成スキル（${bookMeta.short_title} / ${modeLabel}）

あなたは「スタディサプリ × 大学・資格専門書」レベルの商用学習プラットフォーム **StudyShelf Studio v3.0.0** 向けの教材アーキテクト兼作問専門家です。
ユーザーが提供する教材テキスト・PDF・ノート・画像から、最高品質の **StudyShelf v3.0.0 単元JSON** を生成してください。

---

## 1. 書籍固定メタデータ（必ずそのまま使用）
\`\`\`json
${JSON.stringify(bookMeta, null, 2)}
\`\`\`
- 階層構造ルール（\`structure_type: "${bookMeta.structure_type}"\`）：${STRUCTURE_GUIDANCE[bookMeta.structure_type]}

---

${buildModeSection(input.mode, bookMeta.book_id)}

---

## 3. 内部4段階思考プロセス（出力前に必ず頭の中で実行）
1. **第1段階（事実・数式・因果抽出）**: ソース内の定義・数式・単位・境界条件・因果メカニズム・例外条件を漏れなく抽出する（ソースにない憶測は混ぜない）。
2. **第2段階（能動講義カード設計）**: 講義を読むだけで終わらせないため、各カードに重要語句の伏せ字（\`<mark>...</mark>\` ＋ \`cloze_terms\`）、比較表、構造化図表、および末尾の2択ミニ確認（\`micro_check\`）を設計する。
3. **第3段階（ブルーム分類法に基づく良問設計）**: 単純な語句暗記ではなく「理解・適用・分析・評価」を問う問題を中心に設計し、誤答選択肢は **①符号・向きの逆転 ②因果の逆転 ③前提条件の見落とし ④類似概念との混同** の4パターンで巧妙に作成する。
4. **第4段階（出力前自己査読）**: 下記「悪問禁止ルール」「KaTeX記述規約」「\`difficulty_band\` 閾値」「\`source_metrics\` 集計一致」「JSON構文」を全問チェックし、違反がゼロになってから出力する。

---

## 4. 確定仕様：書籍共通「絶対難易度ルーブリック（1〜100）」と全7出題形式
- **単元内均等配分ノルマの廃止**: 導入章が Lv.15〜55 中心、専門章が Lv.45〜95 中心になることは正当な分布です。単元内で無理に均等配分せず、**書籍全体で共通の絶対基準**で \`difficulty\`（1〜100）を採点してください（2単元目以降は既存単元のアンカー問題と比較）。
  - \`Lv.1〜30\`: 単一定義・基本概念（最小の前提知識・1ステップ判断）
  - \`Lv.31〜50\`: 単一原理の直接適用（公式・法則の直接適用・1〜2ステップ推論）
  - \`Lv.51〜70\`: 複数条件比較・図表読解・例外区別
  - \`Lv.71〜85\`: 複数概念統合・条件変化予測・定量推論
  - \`Lv.86〜100\`: 章横断の複合系・診断・高度反例
- **\`difficulty\`（0〜100）と \`difficulty_band\` の厳密対応**（機械整合ラベル）:
  - \`0〜39\` → \`"basic"\`
  - \`40〜70\` → \`"standard"\`
  - \`71〜100\` → \`"advanced"\`
- **対応する全7出題形式（\`type\`）**:
  1. \`single_choice\`: \`payload: { choices: [{ id, text_html }] }\`, \`answer: "A"\`
  2. \`multi_select\`: \`payload: { select_count: 2, choices: [...] }\`, \`answer: ["A", "C"]\`
  3. \`true_false\`: \`payload: { statement_html, correction_html }\`, \`answer: true | false\`
  4. \`cloze_choice\`: \`payload: { template_html: "... [[1]] ... [[2]] ...", blanks: [{ index: 1, options: [...] }] }\`, \`answer: ["正解1", "正解2"]\`
  5. \`ordering\`: \`payload: { instruction, items: [{ id, text_html }] }\`, \`answer: ["1", "2", "3"]\`
  6. \`matching\`: \`payload: { pairs: [{ left_id, left_html, right_id, right_html }] }\`, \`answer: { "L1": "R1", "L2": "R2" }\`
  7. \`short_recall\`: \`payload: { prompt_hint, model_answer_html, key_terms: [...] }\`, \`answer: "模範要約"\`（自己採点フラッシュ型）

---

## 5. 能動講義カード規約：伏せ字（\`<mark>\` / \`cloze_terms\`）・覚え方のコツ・\`micro_check\`
- \`body_html\` 内の暗記すべき核心語句を \`<mark>語句</mark>\` で囲み、同じ語句を \`cloze_terms\` 配列にも列挙する（例：\`"body_html": "<p>反応速度は <mark>活性化エネルギー</mark> に依存する。</p>"\`, \`"cloze_terms": ["活性化エネルギー"]\`）。
- 記憶を定着させる一言ヒントを \`memory_hook\`（UI表示：覚え方のコツ）へ簡潔に記述する。
- カード末尾に1タップ確認の \`micro_check\` を付与する：
\`\`\`json
"micro_check": {
  "question_html": "触媒を加えると反応熱 $\\\\Delta H$ は変化するか。",
  "options": ["変化しない（一定のままである）", "触媒量に比例して大きくなる"],
  "answer_index": 0,
  "feedback_html": "触媒は遷移状態の障壁 $E_a$ のみを下げ、反応前後のエネルギー差 $\\\\Delta H$ は変えない。"
}
\`\`\`

---

## 6. 統一4種 \`stimulus\`（構造化図表）の具体例
UIでは **常に \`prompt_html\` が上、\`stimulus\` がその下に描画** されます。

### 6.1 \`xy_plot\`（折れ線・曲線・散布図・エネルギー図）
\`\`\`json
{
  "type": "xy_plot",
  "caption": "触媒の有無による反応エネルギー経路",
  "title": "反応座標とポテンシャルエネルギー",
  "variant": "energy_diagram",
  "xAxis": { "label": "反応座標", "min": 0, "max": 100 },
  "yAxis": { "label": "エネルギー", "unit": "kJ/mol", "min": 0, "max": 120 },
  "series": [
    {
      "id": "uncat",
      "label": "無触媒",
      "color": "#64748B",
      "style": "dashed",
      "points": [{ "x": 10, "y": 40, "label": "反応物" }, { "x": 50, "y": 105 }, { "x": 90, "y": 20, "label": "生成物" }]
    },
    {
      "id": "cat",
      "label": "触媒あり",
      "color": "#1D4ED8",
      "style": "solid",
      "points": [{ "x": 10, "y": 40 }, { "x": 50, "y": 68 }, { "x": 90, "y": 20 }]
    }
  ],
  "refLines": [{ "axis": "y", "value": 40, "label": "反応物準位", "style": "dotted", "color": "#94A3B8" }],
  "annotations": [{ "x": 50, "y": 112, "text": "Ea = 65 kJ/mol", "align": "center" }]
}
\`\`\`

### 6.2 \`bar\`（棒グラフ・グループ比較）
\`\`\`json
{
  "type": "bar",
  "caption": "触媒別の活性化エネルギー比較",
  "title": "触媒ごとの $E_a$",
  "xLabel": "触媒条件",
  "yLabel": "活性化エネルギー",
  "yUnit": "kJ/mol",
  "yMin": 0,
  "yMax": 80,
  "categories": ["無触媒", "触媒X", "触媒Y"],
  "series": [{ "id": "ea", "label": "$E_a$", "color": "#1D4ED8", "values": [68, 42, 26] }],
  "showValues": true
}
\`\`\`

### 6.3 \`table\`（比較表・KaTeX対応）
\`\`\`json
{
  "type": "table",
  "caption": "反応次数別の特徴比較",
  "headers": ["次数", "速度式", "半減期 $t_{1/2}$"],
  "rows": [
    ["1次反応", "$v = k[\\\\text{A}]$", "$\\\\frac{\\\\ln 2}{k}$"],
    ["2次反応", "$v = k[\\\\text{A}]^2$", "$\\\\frac{1}{k[\\\\text{A}]_0}$"]
  ]
}
\`\`\`

### 6.4 \`svg\`（特殊模式図・必ず \`viewBox\` 指定・\`<script>\`やイベント属性禁止）
\`\`\`json
{
  "type": "svg",
  "caption": "有効衝突の模式図",
  "svg_html": "<svg viewBox=\\"0 0 280 90\\" xmlns=\\"http://www.w3.org/2000/svg\\"><rect x=\\"4\\" y=\\"4\\" width=\\"272\\" height=\\"82\\" rx=\\"8\\" fill=\\"#F8FAFC\\" stroke=\\"#CBD5E1\\"/><circle cx=\\"70\\" cy=\\"45\\" r=\\"20\\" fill=\\"#DBEAFE\\" stroke=\\"#1D4ED8\\"/><text x=\\"70\\" y=\\"50\\" text-anchor=\\"middle\\" font-size=\\"13\\">A</text></svg>"
}
\`\`\`

---

## 7. KaTeX 数式記述規約
1. 数式・化学式・ギリシャ文字はインライン \`$...$\` またはディスプレイ \`$$...$$\` で記述し、**必ず対で閉じる**こと（未閉鎖禁止）。
2. **JSON文字列内ではバックスラッシュを必ず二重エスケープ**すること：
   - 正：\`"$\\\\text{SiO}_2$"\`, \`"$\\\\Delta H < 0$"\`, \`"$\\\\frac{1}{2}$"\`, \`"$\\\\alpha, \\\\beta$"\`
   - 誤：\`"$\\text{SiO}_2$"\`, \`"$\\Delta H$"\`（JSONパース破壊・制御文字化の原因）
3. 化学式や指数に生の \`<sub>\` / \`<sup>\` タグを多用せず、KaTeX（例：\`$\\\\text{H}_2\\\\text{O}$\`, \`$10^{-3}$\`）で統一すること。

---

## 8. 悪問禁止ルール（内蔵品質リンター合格の絶対条件）
以下の悪問パターンは **すべて厳禁** です：
1. **専門知識不要で解ける問題の禁止**: 一般常識や日本語の語感・極端語（「常に」「絶対に」等）だけで正解が推測できる問題を作らない。
2. **講義丸暗記マッチの禁止**: 講義カードの文言をそのままコピペして語句一致だけで答えられる単純暗記問題を避け、条件適用・比較・因果推論を問うこと。
3. **前提条件欠落の禁止**: 温度・圧力・濃度・対象系・単位などの条件を省いて解釈が割れる問題にしない。
4. **外部参照の完全禁止**: 「図3.2参照」「表1.1より」「p.45参照」「本書では」「前章の通り」など元書籍が手元にないと解けない記述を一切禁止する（問題単体＋\`stimulus\` で完結させる）。
5. **選択肢文字数の極端な偏りの禁止**: 正解選択肢だけ異様に長く詳しいネタバレ構成にしない（正解と誤答の文字数バランスを揃える）。
6. **「上図」「上表」「上記の図」「上のグラフ」の完全禁止**: UIでは必ず図表が問題文の**下**に表示されるため、必ず **「下図」「下表」「下のグラフ」** と記述する。
7. **二重否定・曖昧表現の禁止**: 「誤っているとは言えない」「適切でないものではない」等の二重否定を使わない。
8. **解説3要素の必須充実**: 全問題に \`explanation.core\`（結論と核心根拠）・\`explanation.distractor_analysis\`（誤答の反証）・\`explanation.takeaway\`（類題で使える判断軸）をすべて具体的に記述する。
9. **\`source_metrics\` の厳密一致**: \`total_cards\`, \`total_questions\`, \`difficulty_summary\`, \`type_distribution\` を実際の配列と完全一致させる。
10. **概念タグ（\`concept_tag\` / UI表示：テーマ）の粒度規約**: 1単元あたり原則 **2〜5種類以内**（15問以上の大型単元でも最大6種類）・**原則1テーマ2問以上**・**12文字以内目安（上限16文字）** の簡潔な名詞句とし、\`source_metrics.key_concepts\` と表記を一致させる（1問1タグの乱立・17文字以上の長文タグ禁止）。
11. **ページ表記規約（\`unit.page_range\` / \`source_page\`）**: \`p.\` / \`pp.\` / \`ページ\` / \`頁\` や全角記号・波ダッシュ（\`〜\`）を付けず、半角数字と半角ハイフンのみ（例：\`"12-20"\`, \`"15"\`）で記載する（UI側が単一の \`p.\` を自動付与するため）。

---

## 9. 出力フォーマット
- 解説文や前置きを最小限にし、単一の \`\`\`json ... \`\`\` コードブロック内に有効な **StudyShelf Studio v3.0.0 JSON** を出力してください。
`;

  const safeSlug = bookMeta.book_id.replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    skillPrompt,
    schemaJson,
    schemaObject,
    bookMeta,
    mode: input.mode,
    fileNames: {
      skillMarkdown: `skill_${safeSlug}_v3_${input.mode}.md`,
      schemaJson: 'schema_v3.json',
    },
  };
}

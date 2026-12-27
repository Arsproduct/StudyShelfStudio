import { z } from 'zod';

// ============================================================================
// Common Enums & Primitives
// ============================================================================

export const StructureTypeSchema = z.enum([
  'flat',
  'chapter_only',
  'chapter_unit',
  'part_chapter_unit',
]);
export type StructureType = z.infer<typeof StructureTypeSchema>;

export const DifficultyBandSchema = z.enum(['basic', 'standard', 'advanced']);
export type DifficultyBand = z.infer<typeof DifficultyBandSchema>;

export const QuestionTypeV2Schema = z.enum([
  'single_choice',
  'multi_select',
  'true_false',
  'cloze_choice',
  'ordering',
  'matching',
]);
export type QuestionTypeV2 = z.infer<typeof QuestionTypeV2Schema>;

export const QuestionTypeV3Schema = z.enum([
  'single_choice',
  'multi_select',
  'true_false',
  'cloze_choice',
  'ordering',
  'matching',
  'short_recall',
]);
export type QuestionTypeV3 = z.infer<typeof QuestionTypeV3Schema>;

export const TierNameSchema = z.enum([
  'Unranked',
  'Bronze',
  'Silver',
  'Gold',
  'Platinum',
  'Diamond',
  'Master',
  'Grandmaster',
]);
export type TierName = z.infer<typeof TierNameSchema>;

export function computeDifficultyBand(difficulty: number): DifficultyBand {
  if (difficulty <= 39) return 'basic';
  if (difficulty <= 70) return 'standard';
  return 'advanced';
}

// ============================================================================
// Stimulus Schemas (Unified 4 types: table, svg, xy_plot, bar)
// ============================================================================

export const TableStimulusSchema = z.object({
  type: z.literal('table'),
  caption: z.string().nullable().optional(),
  headers: z.array(z.string()).min(1),
  rows: z.array(z.array(z.string())),
});
export type TableStimulus = z.infer<typeof TableStimulusSchema>;

export const SvgStimulusSchema = z.object({
  type: z.literal('svg'),
  caption: z.string().nullable().optional(),
  svg_html: z.string().min(1),
});
export type SvgStimulus = z.infer<typeof SvgStimulusSchema>;

export const XYPlotPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  label: z.string().optional(),
});

export const XYPlotAxisSchema = z.object({
  label: z.string(),
  unit: z.string().optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
});

export const XYPlotSeriesSchema = z.object({
  id: z.string().optional(),
  label: z.string(),
  color: z.string().optional(),
  style: z.enum(['solid', 'dashed', 'dotted', 'scatter']).optional(),
  points: z.array(XYPlotPointSchema).min(1),
});

export const XYPlotRefLineSchema = z.object({
  axis: z.enum(['x', 'y']),
  value: z.number().finite(),
  label: z.string().optional(),
  style: z.enum(['solid', 'dashed', 'dotted']).optional(),
  color: z.string().optional(),
});

export const XYPlotAnnotationSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  text: z.string(),
  align: z.enum(['left', 'center', 'right']).optional(),
});

export const XYPlotStimulusSchema = z.object({
  type: z.literal('xy_plot'),
  caption: z.string().nullable().optional(),
  title: z.string().optional(),
  variant: z.enum(['line', 'curve', 'scatter', 'energy_diagram']).optional(),
  xAxis: XYPlotAxisSchema,
  yAxis: XYPlotAxisSchema,
  series: z.array(XYPlotSeriesSchema).min(1),
  refLines: z.array(XYPlotRefLineSchema).optional(),
  annotations: z.array(XYPlotAnnotationSchema).optional(),
});
export type XYPlotStimulus = z.infer<typeof XYPlotStimulusSchema>;

export const BarSeriesSchema = z.object({
  id: z.string().optional(),
  label: z.string(),
  color: z.string().optional(),
  values: z.array(z.number().finite()).min(1),
});

export const BarStimulusSchema = z.object({
  type: z.literal('bar'),
  caption: z.string().nullable().optional(),
  title: z.string().optional(),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  yUnit: z.string().optional(),
  yMin: z.number().finite().optional(),
  yMax: z.number().finite().optional(),
  categories: z.array(z.string()).min(1),
  series: z.array(BarSeriesSchema).min(1),
  showValues: z.boolean().optional(),
});
export type BarStimulus = z.infer<typeof BarStimulusSchema>;

export const StimulusV2Schema = z.discriminatedUnion('type', [
  TableStimulusSchema,
  SvgStimulusSchema,
]);
export type StimulusV2 = z.infer<typeof StimulusV2Schema>;

export const StimulusV3Schema = z.discriminatedUnion('type', [
  TableStimulusSchema,
  SvgStimulusSchema,
  XYPlotStimulusSchema,
  BarStimulusSchema,
]);
export type StimulusV3 = z.infer<typeof StimulusV3Schema>;

// ============================================================================
// Book / Part / Chapter / Unit Metadata
// ============================================================================

export const BookMetaSchema = z.object({
  book_id: z.string().min(1),
  title: z.string().min(1),
  short_title: z.string().min(1),
  theme_color: z.string().min(1).default('#1D4ED8'),
  structure_type: StructureTypeSchema.default('chapter_unit'),
});
export type BookMeta = z.infer<typeof BookMetaSchema>;

export const PartMetaSchema = z.object({
  part_id: z.string().min(1),
  part_number: z.union([z.string(), z.number()]).transform(String),
  title: z.string().min(1),
  order: z.number().int().nonnegative(),
});
export type PartMeta = z.infer<typeof PartMetaSchema>;

export const ChapterMetaSchema = z.object({
  chapter_id: z.string().min(1),
  chapter_number: z.union([z.string(), z.number()]).transform(String),
  title: z.string().min(1),
  order: z.number().int().nonnegative(),
});
export type ChapterMeta = z.infer<typeof ChapterMetaSchema>;

export const UnitMetaSchema = z.object({
  unit_id: z.string().min(1),
  unit_number: z.union([z.string(), z.number()]).transform(String),
  title: z.string().min(1),
  subtitle: z.string().nullable().optional().default(''),
  order: z.number().int().nonnegative(),
  page_range: z.string().nullable().optional().default(''),
  estimated_study_minutes: z.number().nonnegative().optional().default(15),
  generated_at: z.string().optional(),
  updatedAt: z.number().optional(),
});
export type UnitMeta = z.infer<typeof UnitMetaSchema>;

export const SourceMetricsSchema = z.object({
  source_pages: z.number().nonnegative().default(0),
  estimated_char_count: z.number().nonnegative().default(0),
  key_concepts_count: z.number().nonnegative().default(0),
  key_concepts: z.array(z.string()).default([]),
  total_cards: z.number().int().nonnegative().default(0),
  total_questions: z.number().int().nonnegative().default(0),
  difficulty_summary: z.object({
    min: z.number().default(0),
    max: z.number().default(0),
    avg: z.number().default(0),
    bands: z.object({
      basic: z.number().int().nonnegative().default(0),
      standard: z.number().int().nonnegative().default(0),
      advanced: z.number().int().nonnegative().default(0),
    }),
  }),
  type_distribution: z.record(z.string(), z.number().int().nonnegative()).default({}),
});
export type SourceMetrics = z.infer<typeof SourceMetricsSchema>;

// ============================================================================
// Lecture Cards (v2 + v3 extensions: cloze_terms, micro_check)
// ============================================================================

export const ComparisonTableSchema = z.object({
  headers: z.array(z.string()).min(1),
  rows: z.array(z.array(z.string())),
});
export type ComparisonTable = z.infer<typeof ComparisonTableSchema>;

export const MicroCheckSchema = z.object({
  question_html: z.string().min(1),
  options: z.tuple([z.string().min(1), z.string().min(1)]),
  answer_index: z.union([z.literal(0), z.literal(1)]),
  feedback_html: z.string().min(1),
});
export type MicroCheck = z.infer<typeof MicroCheckSchema>;

export const LectureCardV2Schema = z.object({
  card_id: z.string().min(1),
  order: z.number().int().nonnegative(),
  tag: z.string().default(''),
  title: z.string().min(1),
  body_html: z.string(),
  key_points: z.array(z.string()).default([]),
  comparison_table: ComparisonTableSchema.nullable().optional(),
  stimulus: StimulusV2Schema.nullable().optional(),
  memory_hook: z.string().nullable().optional().default(''),
});
export type LectureCardV2 = z.infer<typeof LectureCardV2Schema>;

export const LectureCardV3Schema = LectureCardV2Schema.extend({
  stimulus: StimulusV3Schema.nullable().optional(),
  cloze_terms: z.array(z.string()).optional(),
  micro_check: MicroCheckSchema.nullable().optional(),
});
export type LectureCardV3 = z.infer<typeof LectureCardV3Schema>;

// ============================================================================
// Questions (6 types in v2, 7 types in v3)
// ============================================================================

export const ExplanationSchema = z.object({
  core: z.string(),
  distractor_analysis: z.string().optional().default(''),
  takeaway: z.string().optional().default(''),
});
export type Explanation = z.infer<typeof ExplanationSchema>;

const ChoiceItemSchema = z.object({
  id: z.string().min(1),
  text_html: z.string(),
});

const OrderingItemSchema = z.object({
  id: z.string().min(1),
  text_html: z.string(),
});

const MatchingPairSchema = z.object({
  left_id: z.string().min(1),
  left_html: z.string(),
  right_id: z.string().min(1),
  right_html: z.string(),
});

const ClozeBlankSchema = z.object({
  index: z.number().int().positive(),
  options: z.array(z.string()).min(2),
});

const QuestionBaseV2Fields = {
  question_id: z.string().min(1),
  difficulty: z.number().min(0).max(100),
  difficulty_band: DifficultyBandSchema,
  discrimination: z.number().positive().default(1.0),
  concept_tag: z.string().default(''),
  prompt_html: z.string().min(1),
  stimulus: StimulusV2Schema.nullable().optional(),
  explanation: ExplanationSchema,
  source_page: z.union([z.string(), z.number()]).nullable().optional(),
};

const QuestionBaseV3Fields = {
  ...QuestionBaseV2Fields,
  stimulus: StimulusV3Schema.nullable().optional(),
};

export const SingleChoiceQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('single_choice'),
  payload: z.object({
    choices: z.array(ChoiceItemSchema).min(2),
  }),
  answer: z.string().min(1),
});

export const MultiSelectQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('multi_select'),
  payload: z.object({
    select_count: z.number().int().positive(),
    choices: z.array(ChoiceItemSchema).min(2),
  }),
  answer: z.array(z.string().min(1)).min(1),
});

export const TrueFalseQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('true_false'),
  payload: z.object({
    statement_html: z.string().min(1),
    correction_html: z.string().nullable().optional().default(''),
  }),
  answer: z.boolean(),
});

export const ClozeChoiceQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('cloze_choice'),
  payload: z.object({
    template_html: z.string().min(1),
    blanks: z.array(ClozeBlankSchema).min(1),
  }),
  answer: z.array(z.string()).min(1),
});

export const OrderingQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('ordering'),
  payload: z.object({
    instruction: z.string().optional().default('正しい順に並べてください'),
    items: z.array(OrderingItemSchema).min(2),
  }),
  answer: z.array(z.string().min(1)).min(2),
});

export const MatchingQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('matching'),
  payload: z.object({
    pairs: z.array(MatchingPairSchema).min(2),
  }),
  answer: z.record(z.string(), z.string()),
});

export const ShortRecallQuestionV3Schema = z.object({
  ...QuestionBaseV3Fields,
  type: z.literal('short_recall'),
  payload: z.object({
    prompt_hint: z.string().nullable().optional(),
    model_answer_html: z.string().min(1),
    key_terms: z.array(z.string()).optional().default([]),
  }),
  answer: z.string(),
});

export const QuestionV3Schema = z.discriminatedUnion('type', [
  SingleChoiceQuestionV3Schema,
  MultiSelectQuestionV3Schema,
  TrueFalseQuestionV3Schema,
  ClozeChoiceQuestionV3Schema,
  OrderingQuestionV3Schema,
  MatchingQuestionV3Schema,
  ShortRecallQuestionV3Schema,
]);
export type QuestionV3 = z.infer<typeof QuestionV3Schema>;

export const QuestionV2Schema = z.discriminatedUnion('type', [
  SingleChoiceQuestionV3Schema.extend({ stimulus: StimulusV2Schema.nullable().optional() }),
  MultiSelectQuestionV3Schema.extend({ stimulus: StimulusV2Schema.nullable().optional() }),
  TrueFalseQuestionV3Schema.extend({ stimulus: StimulusV2Schema.nullable().optional() }),
  ClozeChoiceQuestionV3Schema.extend({ stimulus: StimulusV2Schema.nullable().optional() }),
  OrderingQuestionV3Schema.extend({ stimulus: StimulusV2Schema.nullable().optional() }),
  MatchingQuestionV3Schema.extend({ stimulus: StimulusV2Schema.nullable().optional() }),
]);
export type QuestionV2 = z.infer<typeof QuestionV2Schema>;

// ============================================================================
// Unit Schemas (v2.0.0 & v3.0.0)
// ============================================================================

export const UnitV2Schema = z.object({
  schema_version: z.literal('2.0.0'),
  book: BookMetaSchema,
  part: PartMetaSchema.nullable().optional().default(null),
  chapter: ChapterMetaSchema.nullable().optional().default(null),
  unit: UnitMetaSchema,
  source_metrics: SourceMetricsSchema,
  lecture_cards: z.array(LectureCardV2Schema).default([]),
  questions: z.array(QuestionV2Schema).default([]),
});
export type UnitV2 = z.infer<typeof UnitV2Schema>;

export const QualityAuditChecksSchema = z.object({
  blind_solve_passed: z.boolean(),
  source_fact_verified: z.boolean(),
  premise_attack_passed: z.boolean(),
  cognitive_level_passed: z.boolean(),
  difficulty_calibrated: z.boolean(),
});
export type QualityAuditChecks = z.infer<typeof QualityAuditChecksSchema>;

export const QualityAuditSchema = z.object({
  protocol_version: z.string().min(1).default('3.0.0'),
  audited_at: z.string().min(1),
  auditor_mode: z.enum(['independent_blind', 'self_review']).default('independent_blind'),
  checks: QualityAuditChecksSchema,
  blind_solve_accuracy: z.number().min(0).max(100).optional(),
  summary: z.string().min(1),
});
export type QualityAudit = z.infer<typeof QualityAuditSchema>;

export const UnitV3Schema = z.object({
  schema_version: z.literal('3.0.0'),
  book: BookMetaSchema,
  part: PartMetaSchema.nullable().optional().default(null),
  chapter: ChapterMetaSchema.nullable().optional().default(null),
  unit: UnitMetaSchema,
  source_metrics: SourceMetricsSchema,
  lecture_cards: z.array(LectureCardV3Schema).default([]),
  questions: z.array(QuestionV3Schema).default([]),
  quality_audit: QualityAuditSchema.nullable().optional(),
});
export type UnitV3 = z.infer<typeof UnitV3Schema>;

export const AnyUnitSchema = z.union([UnitV3Schema, UnitV2Schema]);
export type AnyUnit = z.infer<typeof AnyUnitSchema>;

// ============================================================================
// Backup v2.0.0 Contract (Matches reference/studyshelf-backup-2026-12-20.json)
// ============================================================================

export const HistoryEntryV2Schema = z.object({
  attempts: z.number().int().nonnegative().default(0),
  correctCount: z.number().int().nonnegative().default(0),
  streak: z.number().int().nonnegative().default(0),
  lastResult: z.boolean().default(false),
  isUnsure: z.boolean().optional().default(false),
  nextReviewAt: z.number().nullable().optional(),
  lastAnsweredAt: z.number().nullable().optional(),
});
export type HistoryEntryV2 = z.infer<typeof HistoryEntryV2Schema>;

export const AbilityEntryV2Schema = z.object({
  theta: z.number(),
  rd: z.number().nonnegative().default(25),
  answeredCount: z.number().int().nonnegative().default(0),
  uniqueSolvedIds: z.array(z.string()).default([]),
  highDiffAttempts: z.number().int().nonnegative().optional().default(0),
  highDiffCorrect: z.number().int().nonnegative().optional().default(0),
  highDiffResults: z.record(z.string(), z.unknown()).optional(),
  lastUpdatedAt: z.number().optional(),
});
export type AbilityEntryV2 = z.infer<typeof AbilityEntryV2Schema>;

export const BookV2Schema = z.object({
  book_id: z.string().min(1),
  title: z.string().min(1),
  short_title: z.string().min(1),
  theme_color: z.string().default('#1D4ED8'),
  structure_type: StructureTypeSchema.default('chapter_unit'),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
  units: z.union([z.record(z.string(), UnitV2Schema), z.array(UnitV2Schema)]),
});
export type BookV2 = z.infer<typeof BookV2Schema>;

export const BackupV2Schema = z.object({
  backup_version: z.literal('2.0.0'),
  exported_at: z.string().optional(),
  state: z.object({
    storageVersion: z.string().optional(),
    updatedAt: z.number().optional(),
    books: z.record(z.string(), BookV2Schema),
    progress: z.object({
      history: z.record(z.string(), HistoryEntryV2Schema).default({}),
      abilities: z.record(z.string(), AbilityEntryV2Schema).default({}),
      completedLectures: z.record(z.string(), z.number()).default({}),
    }),
  }),
});
export type BackupV2 = z.infer<typeof BackupV2Schema>;

// ============================================================================
// v3 Domain Persistence / Runtime Entities (Shared Single Source of Truth)
// ============================================================================

export type FsrsState = 0 | 1 | 2 | 3; // 0: New, 1: Learning, 2: Review, 3: Relearning
export type FsrsRating = 1 | 2 | 3 | 4; // 1: Again, 2: Hard, 3: Good, 4: Easy

export interface ReviewCard {
  questionId: string;
  bookId: string;
  unitId: string;
  state: FsrsState;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  due: number; // epoch ms
  lastReviewedAt: number | null; // epoch ms
  masteredExcluded?: boolean;
  // Preserved stats for analytics / v2 compatibility
  totalAttempts: number;
  totalCorrect: number;
}

export interface StudyLog {
  id: string; // UUID
  questionId: string;
  bookId: string;
  unitId: string;
  conceptTag: string;
  difficulty: number;
  isCorrect: boolean;
  rating: FsrsRating;
  mode: 'unit' | 'review' | 'assessment' | 'weakness';
  durationMs: number;
  answeredAt: number; // epoch ms
}

export interface DailyStat {
  date: string; // YYYY-MM-DD (local date)
  questionsAnswered: number;
  correctCount: number;
  lecturesCompleted: number;
  xpEarned: number;
  studyTimeMs: number;
  freezeUsed?: boolean;
}

export interface BookScoreRecord {
  bookId: string;
  score: number; // 0..1000
  tier: TierName;
  theta: number; // 0..100 internal IRT ability
  rd: number; // uncertainty
  answeredCount: number;
  uniqueSolvedIds: string[];
  highDiffAttempts: number;
  highDiffCorrect: number;
  assessmentCount: number;
  updatedAt: number;
}

export interface BookRecord {
  bookId: string;
  title: string;
  shortTitle: string;
  themeColor: string;
  structureType: StructureType;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface UnitRecord {
  unitId: string;
  bookId: string;
  data: UnitV3;
  updatedAt: number;
  deletedAt: number | null;
}

export interface CompletedLectureRecord {
  unitId: string;
  bookId: string;
  completedAt: number;
}

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  dailyGoal: number; // 5..30, default 10
  reviewSessionLimit: number; // default 10 or 20
  reviewQueueMode: 'rehab' | 'lowest_retention';
  targetRetention: number; // 0.70..0.97, default 0.90
  soundEnabled: boolean;
  soundVolume: number; // 0..1
  hapticsEnabled: boolean;
  ttsRate: number; // 0.8 | 1.0 | 1.25 | 1.5 | 1.75
  ttsAutoAdvance: boolean;
  streakFreezes: number; // 0..2
  lastExportedAt: number | null;
  progressResetAt?: number | null;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  dailyGoal: 10,
  reviewSessionLimit: 10,
  reviewQueueMode: 'rehab',
  targetRetention: 0.9,
  soundEnabled: true,
  soundVolume: 0.6,
  hapticsEnabled: true,
  ttsRate: 1.0,
  ttsAutoAdvance: true,
  streakFreezes: 0,
  lastExportedAt: null,
  progressResetAt: null,
};

// ============================================================================
// Canonical Source Metrics Calculator
// ============================================================================

export function computeSourceMetrics(
  lectureCards: ReadonlyArray<{ body_html?: string; title?: string }>,
  questions: ReadonlyArray<{
    difficulty: number;
    difficulty_band?: DifficultyBand;
    type: string;
    concept_tag?: string;
    prompt_html?: string;
  }>,
  existing?: Partial<SourceMetrics>,
): SourceMetrics {
  const totalCards = lectureCards.length;
  const totalQuestions = questions.length;

  const bands = { basic: 0, standard: 0, advanced: 0 };
  const typeDistribution: Record<string, number> = {};
  let min = totalQuestions > 0 ? Infinity : 0;
  let max = totalQuestions > 0 ? -Infinity : 0;
  let sum = 0;

  for (const q of questions) {
    const d = Number.isFinite(q.difficulty) ? q.difficulty : 50;
    if (d < min) min = d;
    if (d > max) max = d;
    sum += d;

    const band = computeDifficultyBand(d);
    bands[band] += 1;
    typeDistribution[q.type] = (typeDistribution[q.type] ?? 0) + 1;
  }

  const avg = totalQuestions > 0 ? Math.round(sum / totalQuestions) : 0;
  const keyConcepts =
    existing?.key_concepts && existing.key_concepts.length > 0
      ? existing.key_concepts
      : Array.from(
          new Set(
            questions
              .map((q) => (q.concept_tag ?? '').trim())
              .filter((t) => t.length > 0),
          ),
        );

  return {
    source_pages: existing?.source_pages ?? 0,
    estimated_char_count: existing?.estimated_char_count ?? 0,
    key_concepts_count: keyConcepts.length,
    key_concepts: keyConcepts,
    total_cards: totalCards,
    total_questions: totalQuestions,
    difficulty_summary: {
      min: totalQuestions > 0 ? min : 0,
      max: totalQuestions > 0 ? max : 0,
      avg,
      bands,
    },
    type_distribution: typeDistribution,
  };
}

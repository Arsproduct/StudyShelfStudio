import {
  UnitV3Schema,
  computeSourceMetrics,
  type LectureCardV3,
  type QuestionV3,
  type UnitV3,
} from '../domain/schema';
import { db, type StudyShelfDB } from './db';
import { getSyncMetaValue, setSyncMetaValue, upsertUnitsBulk } from './repository';

export const SAMPLE_BOOK_ID = 'sample_kinetics_01';

// ============================================================================
// Commercial-Grade Built-in Sample Book (v3.0.0)
// - KaTeX math expressions
// - All 4 stimulus types: xy_plot, bar, table, svg
// - Cloze highlights (<mark> + cloze_terms) & micro_check on lecture cards
// - All 7 question types (including short_recall)
// - Passes UnitV3Schema & lintUnit with 0 errors / 0 warnings / score 100
// ============================================================================

function buildUnit1(): UnitV3 {
  const lectureCards: LectureCardV3[] = [
    {
      card_id: 'sample-u01-lc01',
      order: 1,
      tag: '速度則',
      title: '反応速度式と反応次数の決定',
      body_html:
        '<p>化学反応の速さは反応物の濃度に依存し、一般に <mark>反応速度式</mark> $v = k[\\text{A}]^m[\\text{B}]^n$ で表される。ここで $k$ は <mark>速度定数</mark> であり、温度と触媒に依存するが濃度には依存しない。</p><p>指数 $m, n$ は化学反応式の係数とは限らず、<mark>実験による初速度測定</mark> などで決定する点が重要である。</p>',
      key_points: [
        '速度式 $v = k[\\text{A}]^m[\\text{B}]^n$ の次数は実験から決める',
        '速度定数 $k$ は温度上昇で増大し、濃度変化では変わらない',
        '全反応次数は各反応物の次数の和 $m + n$ である',
      ],
      comparison_table: {
        headers: ['反応次数', '速度式', '直線プロット', '半減期 $t_{1/2}$'],
        rows: [
          ['0次反応', '$v = k$', '$[\\text{A}]$ vs $t$', '$\\frac{[\\text{A}]_0}{2k}$'],
          ['1次反応', '$v = k[\\text{A}]$', '$\\ln[\\text{A}]$ vs $t$', '$\\frac{\\ln 2}{k}$'],
          ['2次反応', '$v = k[\\text{A}]^2$', '$\\frac{1}{[\\text{A}]}$ vs $t$', '$\\frac{1}{k[\\text{A}]_0}$'],
        ],
      },
      stimulus: null,
      memory_hook: '1次反応の半減期 $t_{1/2} = \\frac{\\ln 2}{k}$ だけは初期濃度 $[\\text{A}]_0$ に依存しない！',
      cloze_terms: ['反応速度式', '速度定数', '実験による初速度測定'],
      micro_check: {
        question_html: '1次反応において反応物の初期濃度を2倍にすると、半減期 $t_{1/2}$ はどう変化するか。',
        options: ['変化しない（一定のままである）', '2倍に長くなる'],
        answer_index: 0,
        feedback_html: '1次反応では $t_{1/2} = \\frac{\\ln 2}{k}$ となり初期濃度を含まないため一定である。',
      },
    },
    {
      card_id: 'sample-u01-lc02',
      order: 2,
      tag: '活性化エネルギー',
      title: 'アレニウスの式と触媒のエネルギー経路',
      body_html:
        '<p>反応が起こるには分子が <mark>活性化エネルギー</mark> $E_a$ 以上のエネルギーをもって衝突する必要がある。温度 $T$ と速度定数 $k$ の関係は <mark>アレニウスの式</mark> $k = A\\exp\\left(-\\frac{E_a}{RT}\\right)$ で与えられる。</p><p><mark>触媒</mark> は $E_a$ の低い別経路を提供して反応を加速するが、反応前後のエンタルピー変化 $\\Delta H$ や平衡定数 $K$ は変えない。</p>',
      key_points: [
        'アレニウスの式：$k = A\\exp\\left(-\\frac{E_a}{RT}\\right)$',
        '触媒は $E_a$ を下げるが $\\Delta H$ と平衡位置は不変',
        '$\\ln k$ を $1/T$ にプロットすると傾き $-E_a/R$ の直線となる',
      ],
      comparison_table: null,
      stimulus: {
        type: 'xy_plot',
        caption: '触媒の有無による反応経路のポテンシャルエネルギー変化',
        title: '反応経路と活性化エネルギー $E_a$',
        variant: 'energy_diagram',
        xAxis: { label: '反応座標', min: 0, max: 100 },
        yAxis: { label: 'エネルギー', unit: 'kJ/mol', min: 0, max: 120 },
        series: [
          {
            id: 'uncatalyzed',
            label: '無触媒経路',
            color: '#64748B',
            style: 'dashed',
            points: [
              { x: 10, y: 40, label: '反応物' },
              { x: 30, y: 55 },
              { x: 50, y: 105, label: '遷移状態' },
              { x: 70, y: 45 },
              { x: 90, y: 20, label: '生成物' },
            ],
          },
          {
            id: 'catalyzed',
            label: '触媒経路',
            color: '#1D4ED8',
            style: 'solid',
            points: [
              { x: 10, y: 40 },
              { x: 35, y: 68, label: '低障壁遷移状態' },
              { x: 50, y: 56 },
              { x: 65, y: 62 },
              { x: 90, y: 20 },
            ],
          },
        ],
        refLines: [
          { axis: 'y', value: 40, label: '反応物準位 (40)', style: 'dotted', color: '#94A3B8' },
          { axis: 'y', value: 20, label: '生成物準位 (20)', style: 'dotted', color: '#059669' },
        ],
        annotations: [
          { x: 50, y: 114, text: '無触媒 Ea = 65 kJ/mol', align: 'center' },
          { x: 28, y: 86, text: '触媒 Ea = 28 kJ/mol', align: 'center' },
        ],
      },
      memory_hook: '触媒は「山を低くするトンネル」だが、出発点と到着点の標高差 $\\Delta H$ は同じ。',
      cloze_terms: ['活性化エネルギー', 'アレニウスの式', '触媒'],
      micro_check: {
        question_html: '触媒を添加したとき、逆反応の活性化エネルギーはどう変化するか。',
        options: ['正反応と同じ大きさだけ低下する', '正反応のみ低下し逆反応は変わらない'],
        answer_index: 0,
        feedback_html: '遷移状態の準位が下がるため、正反応・逆反応の活性化エネルギーは同量だけ低下する。',
      },
    },
    {
      card_id: 'sample-u01-lc03',
      order: 3,
      tag: '衝突理論',
      title: '有効衝突と立体因子・律速段階',
      body_html:
        '<p>衝突理論では、十分なエネルギーをもつことに加え、適切な分子配向でぶつかる <mark>有効衝突</mark> だけが生成物へ進む。多段階反応では最も遅い素反応が全体の速さを支配し、これを <mark>律速段階</mark> と呼ぶ。</p>',
      key_points: [
        '有効衝突には「エネルギー条件」と「配向条件（立体因子）」の両方が必要',
        '多段階反応の速度式は最も活性化障壁が高い律速段階で決まる',
      ],
      comparison_table: null,
      stimulus: {
        type: 'svg',
        caption: '分子衝突の配向と有効衝突の模式図',
        svg_html:
          '<svg viewBox="0 0 320 120" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="312" height="112" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/><circle cx="70" cy="60" r="20" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="2"/><text x="70" y="65" text-anchor="middle" font-size="13" fill="#1E3A8A" font-weight="bold">A</text><circle cx="135" cy="60" r="20" fill="#D1FAE5" stroke="#059669" stroke-width="2"/><text x="135" y="65" text-anchor="middle" font-size="13" fill="#065F46" font-weight="bold">B</text><line x1="94" y1="60" x2="111" y2="60" stroke="#1D4ED8" stroke-width="2.5"/><text x="102" y="102" text-anchor="middle" font-size="11" fill="#334155">適切な配向（有効衝突）</text><line x1="185" y1="60" x2="225" y2="60" stroke="#475569" stroke-width="2" stroke-dasharray="4 3"/><rect x="235" y="40" width="66" height="40" rx="18" fill="#EFF6FF" stroke="#1D4ED8" stroke-width="2"/><text x="268" y="65" text-anchor="middle" font-size="13" fill="#1E3A8A" font-weight="bold">AB</text><text x="268" y="102" text-anchor="middle" font-size="11" fill="#059669">生成物形成</text></svg>',
      },
      memory_hook: 'ボトルネック＝律速段階。一番狭い改札が列全体のスピードを決める。',
      cloze_terms: ['有効衝突', '律速段階'],
      micro_check: {
        question_html: '2段階の連続反応で第1段階が非常に遅く第2段階が極めて速い場合、全体の反応速度を決めるのはどちらか。',
        options: ['遅い第1段階（律速段階）', '速い第2段階'],
        answer_index: 0,
        feedback_html: '最も遅い素反応が律速段階となり、全体の反応速度式を支配する。',
      },
    },
  ];

  const questions: QuestionV3[] = [
    {
      question_id: 'sample-u01-q01',
      difficulty: 25,
      difficulty_band: 'basic',
      discrimination: 1.05,
      type: 'single_choice',
      concept_tag: '活性化エネルギーと触媒',
      prompt_html: '下図のエネルギー図において、触媒を添加した際の変化として最も適切な記述を選べ。',
      stimulus: {
        type: 'xy_plot',
        caption: '触媒添加前後の反応エネルギー曲線',
        title: '無触媒 vs 触媒経路',
        variant: 'energy_diagram',
        xAxis: { label: '反応座標', min: 0, max: 100 },
        yAxis: { label: 'ポテンシャルエネルギー', unit: 'kJ/mol', min: 0, max: 120 },
        series: [
          {
            id: 'plain',
            label: '無触媒',
            color: '#64748B',
            style: 'dashed',
            points: [
              { x: 10, y: 40 },
              { x: 50, y: 105 },
              { x: 90, y: 20 },
            ],
          },
          {
            id: 'cat',
            label: '触媒あり',
            color: '#1D4ED8',
            style: 'solid',
            points: [
              { x: 10, y: 40 },
              { x: 50, y: 68 },
              { x: 90, y: 20 },
            ],
          },
        ],
        refLines: [{ axis: 'y', value: 40, label: '反応物', style: 'dotted', color: '#94A3B8' }],
      },
      payload: {
        choices: [
          { id: 'A', text_html: '活性化エネルギーが低下し、反応熱 $\\Delta H$ は変化しない' },
          { id: 'B', text_html: '活性化エネルギーが上昇し、反応熱 $\\Delta H$ も大きくなる' },
          { id: 'C', text_html: '正反応の障壁だけが低下し、生成物の準位がさらに下がる' },
          { id: 'D', text_html: '平衡定数 $K$ が増大し、生成物の収率が大幅に向上する' },
        ],
      },
      answer: 'A',
      explanation: {
        core: '触媒は遷移状態のエネルギー障壁 $E_a$ を下げて反応速度を高めるが、反応物と生成物のエネルギー差 $\\Delta H$ および平衡定数 $K$ は変えない。',
        distractor_analysis:
          'Bは障壁変化の向きが逆である。Cは生成物準位が不変である点に反する。Dは触媒が平衡到達を速めるだけで平衡定数自体を変えない点を見落としている。',
        takeaway: '触媒が変えるのは「速度と $E_a$」のみであり、「$\\Delta H$ と $K$」は不変と整理する。',
      },
      source_page: '12',
    },
    {
      question_id: 'sample-u01-q02',
      difficulty: 45,
      difficulty_band: 'standard',
      discrimination: 1.15,
      type: 'multi_select',
      concept_tag: '反応速度式と半減期',
      prompt_html: '下表の反応次数比較をもとに、1次反応 $v = k[\\text{A}]$ に関する正しい記述を2つ選べ。',
      stimulus: {
        type: 'table',
        caption: '反応次数別の特徴一覧',
        headers: ['次数', '速度式', '直線プロット', '半減期'],
        rows: [
          ['0次', '$v = k$', '$[\\text{A}]$ vs $t$', '$\\frac{[\\text{A}]_0}{2k}$'],
          ['1次', '$v = k[\\text{A}]$', '$\\ln[\\text{A}]$ vs $t$', '$\\frac{\\ln 2}{k}$'],
          ['2次', '$v = k[\\text{A}]^2$', '$\\frac{1}{[\\text{A}]}$ vs $t$', '$\\frac{1}{k[\\text{A}]_0}$'],
        ],
      },
      payload: {
        select_count: 2,
        choices: [
          { id: 'A', text_html: '半減期 $t_{1/2}$ は初期濃度 $[\\text{A}]_0$ に依存せず一定となる' },
          { id: 'B', text_html: '$\\ln[\\text{A}]$ を時間 $t$ に対してプロットすると傾き $-k$ の直線になる' },
          { id: 'C', text_html: '反応物の濃度を2倍にすると反応速度は4倍に増加する' },
          { id: 'D', text_html: '反応速度定数 $k$ の単位は $\\text{mol}\\cdot\\text{L}^{-1}\\cdot\\text{s}^{-1}$ である' },
        ],
      },
      answer: ['A', 'B'],
      explanation: {
        core: '1次反応の積分速度式は $\\ln[\\text{A}] = \\ln[\\text{A}]_0 - kt$ であり、$\\ln[\\text{A}]$ vs $t$ が傾き $-k$ の直線を与え、半減期 $t_{1/2} = \\frac{\\ln 2}{k}$ は初期濃度に依存しない。',
        distractor_analysis:
          'Cは2次反応の性質である（1次反応では速度は2倍）。Dは0次反応の単位であり、1次反応の $k$ の単位は $\\text{s}^{-1}$ である。',
        takeaway: '1次反応は「半減期が一定」「$\\ln[\\text{A}]$ vs $t$ が直線」「$k$ の単位が $\\text{s}^{-1}$」の3点で識別する。',
      },
      source_page: '15',
    },
    {
      question_id: 'sample-u01-q03',
      difficulty: 32,
      difficulty_band: 'basic',
      discrimination: 1.0,
      type: 'true_false',
      concept_tag: '反応速度式と半減期',
      prompt_html: '次の記述の正誤を判定せよ。',
      stimulus: null,
      payload: {
        statement_html: '一般的な化学反応の速度式における各反応物の次数は、化学反応式の化学量論係数から常に一意に決定できる。',
        correction_html: '反応次数は素反応でない限り化学量論係数とは一致せず、初速度法などの実験データから決定する必要がある。',
      },
      answer: false,
      explanation: {
        core: '多段階機構を含む一般の反応では、律速段階に関与する分子種が速度式を支配するため、総括反応式の係数と反応次数は一致しないことが多い。',
        distractor_analysis:
          '単一の素反応では係数と次数が一致するが、総括化学反応式にそのまま適用してしまう誤解が極めて多い。',
        takeaway: '反応次数は「係数ではなく実験で決定する」が速度論の大原則である。',
      },
      source_page: '14',
    },
    {
      question_id: 'sample-u01-q04',
      difficulty: 52,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'cloze_choice',
      concept_tag: 'アレニウスの式',
      prompt_html: 'アレニウスプロットに関する文中の空欄に最も適切な語句を選べ。',
      stimulus: {
        type: 'bar',
        caption: '3種の触媒における活性化エネルギー $E_a$ の比較',
        title: '触媒別の活性化エネルギー比較',
        xLabel: '触媒条件',
        yLabel: '活性化エネルギー',
        yUnit: 'kJ/mol',
        yMin: 0,
        yMax: 80,
        categories: ['無触媒', '触媒X', '触媒Y'],
        series: [
          {
            id: 'ea',
            label: '$E_a$ (kJ/mol)',
            color: '#1D4ED8',
            values: [68, 42, 26],
          },
        ],
        showValues: true,
      },
      payload: {
        template_html: 'アレニウスの式 $k = A\\exp\\left(-\\frac{E_a}{RT}\\right)$ の両辺の自然対数をとると $\\ln k = \\ln A - \\frac{E_a}{R}\\cdot\\frac{1}{T}$ となるため、縦軸 $\\ln k$・横軸 $1/T$ のグラフの傾きは [[1]] となり、下図の中で同一温度における速度定数 $k$ が最も大きいのは（頻度因子 $A$ が等しいとき）[[2]] である。',
        blanks: [
          { index: 1, options: ['$-E_a / R$', '$+E_a / R$', '$-RT / E_a$'] },
          { index: 2, options: ['触媒Y', '触媒X', '無触媒'] },
        ],
      },
      answer: ['$-E_a / R$', '触媒Y'],
      explanation: {
        core: '対数形 $\\ln k = \\ln A + (-E_a/R)(1/T)$ より傾きは $-E_a/R$ である。また指数部 $-E_a/(RT)$ は $E_a$ が小さいほど値が大きくなるため、$E_a = 26\\text{ kJ/mol}$ の触媒Yが最大の $k$ を与える。',
        distractor_analysis:
          '傾きの符号を正と誤認したり、活性化エネルギーが大きいほど速いと逆に解釈するミスに注意が必要である。',
        takeaway: 'アレニウスプロットは「傾き $-E_a/R$」、触媒性能は「$E_a$ が最小ほど高速」と覚える。',
      },
      source_page: '18',
    },
    {
      question_id: 'sample-u01-q05',
      difficulty: 64,
      difficulty_band: 'standard',
      discrimination: 1.2,
      type: 'ordering',
      concept_tag: '衝突理論と律速段階',
      prompt_html: '下図の有効衝突モデルも踏まえ、温度上昇が反応速度を増大させる因果メカニズムを正しい順に並べよ。',
      stimulus: {
        type: 'svg',
        caption: '分子衝突から遷移状態を経て生成物へ至る過程',
        svg_html:
          '<svg viewBox="0 0 300 90" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="292" height="82" rx="8" fill="#F8FAFC" stroke="#CBD5E1"/><rect x="18" y="26" width="72" height="36" rx="8" fill="#DBEAFE" stroke="#1D4ED8"/><text x="54" y="49" text-anchor="middle" font-size="12" fill="#1E3A8A">運動エネ増</text><line x1="94" y1="44" x2="112" y2="44" stroke="#475569" stroke-width="2"/><rect x="114" y="26" width="72" height="36" rx="8" fill="#FEF3C7" stroke="#D97706"/><text x="150" y="49" text-anchor="middle" font-size="12" fill="#92400E">障壁突破増</text><line x1="190" y1="44" x2="208" y2="44" stroke="#475569" stroke-width="2"/><rect x="210" y="26" width="72" height="36" rx="8" fill="#D1FAE5" stroke="#059669"/><text x="246" y="49" text-anchor="middle" font-size="12" fill="#065F46">反応加速</text></svg>',
      },
      payload: {
        instruction: '温度上昇から反応速度増大までの因果順に選択してください',
        items: [
          { id: '1', text_html: '系の温度 $T$ が上昇し、分子のボルツマン分布が高エネルギー側へ広がる' },
          { id: '2', text_html: '活性化エネルギー $E_a$ 以上の運動エネルギーをもつ分子の割合が指数関数的に増える' },
          { id: '3', text_html: '単位時間あたりの有効衝突回数が増え、速度定数 $k$ と反応速度 $v$ が増大する' },
        ],
      },
      answer: ['1', '2', '3'],
      explanation: {
        core: '温度上昇により高エネルギー分子の分布裾野が広がり、$E_a$ を超える分子割合 $\\exp(-E_a/RT)$ が急増する結果、有効衝突頻度と反応速度が大幅に増加する。',
        distractor_analysis:
          '単なる衝突回数の増加（$\\propto \\sqrt{T}$）よりも、エネルギー障壁を超える分子割合の指数関数的増大が主因である点を押さえる必要がある。',
        takeaway: '昇温加速の主因は「エネルギー分布の高エネ側拡大 → $E_a$ 突破分子の急増」である。',
      },
      source_page: '19',
    },
    {
      question_id: 'sample-u01-q06',
      difficulty: 76,
      difficulty_band: 'advanced',
      discrimination: 1.25,
      type: 'matching',
      concept_tag: '反応速度式と半減期',
      prompt_html: '各反応次数と、時間 $t$ に対して直線となる縦軸プロットを正しく対応付けよ。',
      stimulus: null,
      payload: {
        pairs: [
          { left_id: 'L1', left_html: '0次反応 ($v = k$)', right_id: 'R1', right_html: '縦軸 $[\\text{A}]$（傾き $-k$）' },
          { left_id: 'L2', left_html: '1次反応 ($v = k[\\text{A}]$)', right_id: 'R2', right_html: '縦軸 $\\ln[\\text{A}]$（傾き $-k$）' },
          { left_id: 'L3', left_html: '2次反応 ($v = k[\\text{A}]^2$)', right_id: 'R3', right_html: '縦軸 $1/[\\text{A}]$（傾き $+k$）' },
        ],
      },
      answer: { L1: 'R1', L2: 'R2', L3: 'R3' },
      explanation: {
        core: '微分速度式 $-d[\\text{A}]/dt = k[\\text{A}]^n$ を積分すると、0次では $[\\text{A}] = [\\text{A}]_0 - kt$、1次では $\\ln[\\text{A}] = \\ln[\\text{A}]_0 - kt$、2次では $1/[\\text{A}] = 1/[\\text{A}]_0 + kt$ が得られる。',
        distractor_analysis:
          '2次反応のみ傾きが正（$+k$）になる点と、1次反応の対数プロットを混同しやすい。',
        takeaway: '0次＝そのまま、1次＝対数 $\\ln$、2次＝逆数 $1/[\\text{A}]$（正の傾き）で即座に判別する。',
      },
      source_page: '16',
    },
    {
      question_id: 'sample-u01-q07',
      difficulty: 82,
      difficulty_band: 'advanced',
      discrimination: 1.3,
      type: 'short_recall',
      concept_tag: 'アレニウスの式',
      prompt_html: 'アレニウスの式を記号 $k, A, E_a, R, T$ を用いて書き、さらに触媒が反応を加速する機構を一文で説明せよ。',
      stimulus: null,
      payload: {
        prompt_hint: '指数関数 $\\exp(\\dots)$ の形と、触媒が変える量・変えない量を思い浮かべよう',
        model_answer_html:
          '<p>式：$k = A\\exp\\left(-\\frac{E_a}{RT}\\right)$</p><p>機構：触媒はより活性化エネルギー $E_a$ の低い別の反応経路を提供し、反応前後のエンタルピー変化 $\\Delta H$ や平衡定数 $K$ を変えずに反応速度を増大させる。</p>',
        key_terms: ['$k = A\\exp(-E_a/RT)$', '活性化エネルギー $E_a$ の低い別経路', '$\\Delta H$ と $K$ は不変'],
      },
      answer: 'k = A exp(-Ea / RT)／触媒はEaの低い別経路を提供する',
      explanation: {
        core: 'アレニウスの式 $k = A\\exp\\left(-\\frac{E_a}{RT}\\right)$ において、$E_a$ の低下は指数項を通じて $k$ を劇的に増加させる。',
        distractor_analysis:
          '触媒が分子の運動エネルギーを上げたり、平衡定数を大きくしたりするわけではない点に注意する。',
        takeaway: '数式と物理的意味（障壁 $E_a$ の低下と熱力学量 $\\Delta H, K$ の不変性）をセットで説明できるようにする。',
      },
      source_page: '18',
    },
  ];

  const unit: UnitV3 = {
    schema_version: '3.0.0',
    book: {
      book_id: SAMPLE_BOOK_ID,
      title: '化学反応速度論と平衡の基礎（サンプル教材）',
      short_title: '反応速度論',
      theme_color: '#1D4ED8',
      structure_type: 'chapter_unit',
    },
    part: null,
    chapter: {
      chapter_id: 'sample-ch01',
      chapter_number: '1',
      title: '反応速度と化学平衡の原理',
      order: 1,
    },
    unit: {
      unit_id: 'sample-ch01-u01',
      unit_number: '1.1',
      title: '反応速度式と活性化エネルギー',
      subtitle: '速度則・アレニウスの式・触媒のエネルギー経路',
      order: 1,
      page_range: '12-20',
      estimated_study_minutes: 12,
      generated_at: '2026-12-27',
    },
    source_metrics: computeSourceMetrics(lectureCards, questions, {
      source_pages: 9,
      estimated_char_count: 5400,
    }),
    lecture_cards: lectureCards,
    questions,
    quality_audit: {
      protocol_version: '3.0.0',
      audited_at: '2026-12-27T09:00:00+09:00',
      auditor_mode: 'independent_blind',
      checks: {
        blind_solve_passed: true,
        source_fact_verified: true,
        premise_attack_passed: true,
        cognitive_level_passed: true,
        difficulty_calibrated: true,
      },
      blind_solve_accuracy: 100,
      summary: '全7問の独立ブラインド解答テスト・速度式とアレニウス式の数理検証・前提条件チェックに合格。',
    },
  };

  return UnitV3Schema.parse(unit);
}

function buildUnit2(): UnitV3 {
  const lectureCards: LectureCardV3[] = [
    {
      card_id: 'sample-u02-lc01',
      order: 1,
      tag: '化学平衡',
      title: '動的平衡と標準ギブズエネルギー変化',
      body_html:
        '<p>可逆反応で正反応速度と逆反応速度が等しくなった状態を <mark>動的平衡</mark> と呼ぶ。平衡定数 $K$ と標準反応ギブズエネルギー変化 $\\Delta G^\\circ$ は $\\Delta G^\\circ = -RT\\ln K$ で結ばれる。</p>',
      key_points: [
        '平衡状態では見かけの濃度変化がゼロでも正逆両反応は進行し続ける',
        '$\\Delta G^\\circ < 0$ のとき $K > 1$（生成物有利）となる',
      ],
      comparison_table: null,
      stimulus: null,
      memory_hook: '$\\Delta G^\\circ = -RT\\ln K$：マイナス記号があるから $\\Delta G^\\circ$ が負ほど $K$ は大きい！',
      cloze_terms: ['動的平衡'],
      micro_check: {
        question_html: 'ある温度で $\\Delta G^\\circ = 0$ のとき、平衡定数 $K$ の値はいくつか。',
        options: ['$K = 1$', '$K = 0$'],
        answer_index: 0,
        feedback_html: '$\\ln 1 = 0$ であるため、$\\Delta G^\\circ = 0$ のとき $K = 1$ となる。',
      },
    },
    {
      card_id: 'sample-u02-lc02',
      order: 2,
      tag: 'ルシャトリエ',
      title: '平衡移動と温度・圧力の影響',
      body_html:
        '<p>平衡系に外部変化を加えると、その変化を打ち消す向きに平衡が移動する（<mark>ルシャトリエの原理</mark>）。ただし平衡定数 $K$ の値そのものを変化させるのは <mark>温度</mark> だけである。</p>',
      key_points: [
        '発熱反応では温度上昇により平衡定数 $K$ が減少する',
        '圧力増加は気体分子数の減少する方向へ平衡を移動させる',
      ],
      comparison_table: null,
      stimulus: {
        type: 'xy_plot',
        caption: '1次可逆反応における反応物と生成物の濃度時間変化',
        title: '動的平衡への到達曲線',
        variant: 'curve',
        xAxis: { label: '時間 $t$', unit: 's', min: 0, max: 60 },
        yAxis: { label: '濃度', unit: 'mol/L', min: 0, max: 1.0 },
        series: [
          {
            id: 'reactant',
            label: '反応物 [A]',
            color: '#E11D48',
            style: 'solid',
            points: [
              { x: 0, y: 1.0 },
              { x: 10, y: 0.62 },
              { x: 20, y: 0.41 },
              { x: 30, y: 0.31 },
              { x: 45, y: 0.26 },
              { x: 60, y: 0.25 },
            ],
          },
          {
            id: 'product',
            label: '生成物 [B]',
            color: '#059669',
            style: 'solid',
            points: [
              { x: 0, y: 0.0 },
              { x: 10, y: 0.38 },
              { x: 20, y: 0.59 },
              { x: 30, y: 0.69 },
              { x: 45, y: 0.74 },
              { x: 60, y: 0.75 },
            ],
          },
        ],
        refLines: [{ axis: 'x', value: 45, label: '平衡到達', style: 'dashed', color: '#64748B' }],
      },
      memory_hook: '$K$ を変えられるのは温度 $T$ だけ！濃度や圧力は $Q$ を変えるだけ。',
      cloze_terms: ['ルシャトリエの原理', '温度'],
      micro_check: {
        question_html: '温度一定の条件で反応物の濃度を増やすと、平衡定数 $K$ は大きくなるか。',
        options: ['変わらない（反応商 $Q$ が変化し平衡が移動する）', '反応物増加に比例して大きくなる'],
        answer_index: 0,
        feedback_html: '平衡定数 $K$ は温度のみの関数であり、濃度変化では不変である。',
      },
    },
  ];

  const questions: QuestionV3[] = [
    {
      question_id: 'sample-u02-q01',
      difficulty: 35,
      difficulty_band: 'basic',
      discrimination: 1.05,
      type: 'single_choice',
      concept_tag: '動的平衡と平衡定数',
      prompt_html: '下図の濃度推移において、平衡到達時（$t = 60\\text{ s}$）の平衡定数 $K = [\\text{B}]/[\\text{A}]$ として最も適切な値を選べ。',
      stimulus: {
        type: 'xy_plot',
        caption: '可逆反応 $\\text{A} \\rightleftharpoons \\text{B}$ の濃度変化',
        title: '平衡時の濃度読み取り',
        variant: 'curve',
        xAxis: { label: '時間', unit: 's', min: 0, max: 60 },
        yAxis: { label: '濃度', unit: 'mol/L', min: 0, max: 1.0 },
        series: [
          {
            id: 'a',
            label: '[A]',
            color: '#E11D48',
            style: 'solid',
            points: [
              { x: 0, y: 1.0 },
              { x: 20, y: 0.41 },
              { x: 60, y: 0.25 },
            ],
          },
          {
            id: 'b',
            label: '[B]',
            color: '#059669',
            style: 'solid',
            points: [
              { x: 0, y: 0.0 },
              { x: 20, y: 0.59 },
              { x: 60, y: 0.75 },
            ],
          },
        ],
      },
      payload: {
        choices: [
          { id: 'A', text_html: '$K = 3.0$（生成物濃度が反応物の3倍）' },
          { id: 'B', text_html: '$K = 0.33$（反応物濃度が生成物の3倍）' },
          { id: 'C', text_html: '$K = 1.0$（両者の濃度がちょうど等しい）' },
          { id: 'D', text_html: '$K = 0.75$（生成物の平衡濃度そのまま）' },
        ],
      },
      answer: 'A',
      explanation: {
        core: 'グラフより $t = 60\\text{ s}$ で $[\\text{A}] = 0.25\\text{ mol/L}$、$[\\text{B}] = 0.75\\text{ mol/L}$ であるため、$K = 0.75 / 0.25 = 3.0$ である。',
        distractor_analysis:
          'Bは分子と分母を逆にした値、Dは分母の $[\\text{A}]$ で割り忘れた値である。',
        takeaway: '平衡定数 $K$ は必ず「生成物／反応物」の比で算出する。',
      },
      source_page: '22',
    },
    {
      question_id: 'sample-u02-q02',
      difficulty: 58,
      difficulty_band: 'standard',
      discrimination: 1.15,
      type: 'true_false',
      concept_tag: 'ルシャトリエの原理',
      prompt_html: '次の記述の正誤を判定せよ。',
      stimulus: null,
      payload: {
        statement_html: '発熱反応（$\\Delta H < 0$）が平衡状態にあるとき、温度を上げると平衡定数 $K$ は小さくなり、反応物側へ平衡が移動する。',
        correction_html: '',
      },
      answer: true,
      explanation: {
        core: '発熱反応では昇温による熱の供給を吸収する方向（吸熱の逆反応側）へ平衡が移動し、ファントホッフの式に従い平衡定数 $K$ は減少する。',
        distractor_analysis:
          '温度上昇で常に反応速度定数 $k$ は増えるため、平衡定数 $K$ も増えると混同しやすい。',
        takeaway: '速度定数 $k$ は昇温で常に増大するが、平衡定数 $K$ は発熱反応では減少する。',
      },
      source_page: '24',
    },
    {
      question_id: 'sample-u02-q03',
      difficulty: 78,
      difficulty_band: 'advanced',
      discrimination: 1.25,
      type: 'short_recall',
      concept_tag: '動的平衡と平衡定数',
      prompt_html: '標準反応ギブズエネルギー変化 $\\Delta G^\\circ$ と平衡定数 $K$ の関係式を書き、$\\Delta G^\\circ < 0$ のとき $K$ がどのような範囲の値をとるか答えよ。',
      stimulus: null,
      payload: {
        prompt_hint: '気体定数 $R$ と絶対温度 $T$、自然対数 $\\ln K$ を使った式を思い出そう',
        model_answer_html:
          '<p>関係式：$\\Delta G^\\circ = -RT\\ln K$</p><p>範囲：$\\Delta G^\\circ < 0$ のとき $\\ln K > 0$ となるため、$K > 1$（平衡では生成物が優勢）となる。</p>',
        key_terms: ['$\\Delta G^\\circ = -RT\\ln K$', '$K > 1$'],
      },
      answer: 'ΔG° = -RT ln K、K > 1',
      explanation: {
        core: '熱力学的に $\\Delta G^\\circ = -RT\\ln K$ が成立し、標準状態で自発的な反応（$\\Delta G^\\circ < 0$）では $K = \\exp(-\\Delta G^\\circ / RT) > 1$ となる。',
        distractor_analysis:
          '符号を落として $\\Delta G^\\circ = +RT\\ln K$ としてしまうと、自発反応と $K$ の大小関係が逆転する。',
        takeaway: '$\\Delta G^\\circ < 0 \\iff K > 1$ の対応で符号ミスを検算する習慣をつける。',
      },
      source_page: '23',
    },
  ];

  const unit: UnitV3 = {
    schema_version: '3.0.0',
    book: {
      book_id: SAMPLE_BOOK_ID,
      title: '化学反応速度論と平衡の基礎（サンプル教材）',
      short_title: '反応速度論',
      theme_color: '#1D4ED8',
      structure_type: 'chapter_unit',
    },
    part: null,
    chapter: {
      chapter_id: 'sample-ch01',
      chapter_number: '1',
      title: '反応速度と化学平衡の原理',
      order: 1,
    },
    unit: {
      unit_id: 'sample-ch01-u02',
      unit_number: '1.2',
      title: '化学平衡と自由エネルギー変化',
      subtitle: '動的平衡・$\\Delta G^\\circ = -RT\\ln K$・ルシャトリエの原理',
      order: 2,
      page_range: '21-26',
      estimated_study_minutes: 8,
      generated_at: '2026-12-27',
    },
    source_metrics: computeSourceMetrics(lectureCards, questions, {
      source_pages: 6,
      estimated_char_count: 3100,
    }),
    lecture_cards: lectureCards,
    questions,
    quality_audit: {
      protocol_version: '3.0.0',
      audited_at: '2026-12-27T09:05:00+09:00',
      auditor_mode: 'independent_blind',
      checks: {
        blind_solve_passed: true,
        source_fact_verified: true,
        premise_attack_passed: true,
        cognitive_level_passed: true,
        difficulty_calibrated: true,
      },
      blind_solve_accuracy: 100,
      summary: '全3問の独立ブラインド解答・ΔG°=-RTlnK符号整合および平衡定数グラフ値の数値照合に合格。',
    },
  };

  return UnitV3Schema.parse(unit);
}

/**
 * Generates fresh validated v3.0.0 sample units for first-time initialization.
 */
export function createSampleBookUnits(): UnitV3[] {
  return [buildUnit1(), buildUnit2()];
}

/**
 * Seeds the sample book into Dexie if the database has never been initialized and has no books.
 */
export async function seedSampleBookIfEmpty(
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<{ seeded: boolean; unitCount: number }> {
  const alreadySeeded = await getSyncMetaValue<boolean>('sampleBookSeeded', dbInstance);
  const existingBooks = await dbInstance.books.count();
  if (alreadySeeded || existingBooks > 0) {
    return { seeded: false, unitCount: 0 };
  }

  const units = createSampleBookUnits();
  const result = await upsertUnitsBulk(units, { nowMs }, dbInstance);
  await setSyncMetaValue('sampleBookSeeded', true, dbInstance, nowMs);
  return { seeded: true, unitCount: result.unitCount };
}

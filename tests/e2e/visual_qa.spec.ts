import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// ============================================================================
// Phase 12: Layer 3 (3-Viewport Mechanical Layout Audit)
//         & Layer 4 (12+ Screens Light + Dark Mode Screenshot Capture)
// ============================================================================

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'qa_screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

interface ViewportSpec {
  id: 'mobile_360' | 'mobile_390' | 'android_412' | 'desktop_1280';
  width: number;
  height: number;
  captureScreenshots: boolean;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { id: 'mobile_360', width: 360, height: 800, captureScreenshots: true },
  { id: 'mobile_390', width: 390, height: 844, captureScreenshots: true },
  { id: 'android_412', width: 412, height: 915, captureScreenshots: false },
  { id: 'desktop_1280', width: 1280, height: 800, captureScreenshots: true },
];

interface ScreenAuditMetrics {
  viewport: string;
  screen: string;
  horizontalOverflowPx: number;
  buttonOverlaps: string[];
  bottomNavOcclusions: string[];
  smallTouchTargets: string[];
  viewportClippedElements: string[];
  forbiddenCopyHits: string[];
  buttonTruncationHits: string[];
  tabWidthViolations: string[];
  contrastViolations: string[];
  heatmapViolations: string[];
  kpiViolations: string[];
  katexErrors: number;
  brokenSvgs: string[];
  consoleErrors: string[];
  pageErrors: string[];
  unhandledRejections: string[];
}

const allAuditResults: ScreenAuditMetrics[] = [];

// Realistic v3.0.0 unit JSON with Stage 3 independent blind quality_audit (5/5 verified)
const SAMPLE_AUDITED_UNIT_JSON = JSON.stringify(
  {
    schema_version: '3.0.0',
    book: {
      book_id: 'qa_audited_book_01',
      title: '有機反応機構の整理（独立査読済みサンプル）',
      short_title: '有機反応機構',
      theme_color: '#059669',
      structure_type: 'chapter_unit',
    },
    part: null,
    chapter: {
      chapter_id: 'qa-aud-ch01',
      chapter_number: '1',
      title: '求核置換反応の立体化学',
      order: 1,
    },
    unit: {
      unit_id: 'qa-aud-u01',
      unit_number: '1.1',
      title: 'SN1反応とSN2反応の速度論と立体化学',
      subtitle: '独立ブラインド査読5/5合格バッジの表示確認',
      order: 1,
      page_range: '12-20',
      estimated_study_minutes: 10,
      generated_at: '2026-12-27',
    },
    source_metrics: {
      source_pages: 9,
      estimated_char_count: 2600,
      key_concepts_count: 1,
      key_concepts: '求核置換反応'.split(','),
      total_cards: 1,
      total_questions: 1,
      difficulty_summary: {
        min: 55,
        max: 55,
        avg: 55,
        bands: { basic: 0, standard: 1, advanced: 0 },
      },
      type_distribution: { single_choice: 1 },
    },
    lecture_cards: [
      {
        card_id: 'qa-aud-lc01',
        order: 1,
        tag: 'SN2反応',
        title: '背面攻撃とワルデン反転',
        body_html:
          '<p>$\\text{S}_\\text{N}2$ 反応は1段階で進行する <mark>協奏反応</mark> であり、立体配置が反転する。</p>',
        key_points: ['速度式は $v = k[\\text{RX}][\\text{Nu}^-]$ の2次反応'],
        comparison_table: null,
        stimulus: null,
        memory_hook: 'S_N2 の 2 は 2分子が律速段階に関与する意味',
        cloze_terms: ['協奏反応'],
      },
    ],
    questions: [
      {
        question_id: 'qa-aud-q01',
        difficulty: 55,
        difficulty_band: 'standard',
        discrimination: 1.1,
        type: 'single_choice',
        concept_tag: '求核置換反応',
        prompt_html:
          '光学活性な2級ハロゲン化アルキルに対して非プロトン性極性溶媒中で強求核剤が $\\text{S}_\\text{N}2$ 反応を起こすとき、主生成物の立体化学として最も適切なものを選べ。',
        stimulus: null,
        payload: {
          choices: [
            { id: 'A', text_html: '反応中心の立体配置が反転した生成物（ワルデン反転）' },
            { id: 'B', text_html: '反応中心の立体配置が完全に保持された生成物' },
            { id: 'C', text_html: '50:50の完全なラセミ体混合物' },
            { id: 'D', text_html: '脱離のみが起きて不斉中心が消失したアルケン' },
          ],
        },
        answer: 'A',
        explanation: {
          core: '$\\text{S}_\\text{N}2$ 反応では求核剤が脱離基の背面から攻撃するため、不斉炭素の立体配置は反転する。',
          distractor_analysis: 'Bは隣接基関与など特殊例、Cは平面カルボカチオンを経る $\\text{S}_\\text{N}1$ 反応の特徴、DはE2脱離の記述である。',
          takeaway: '$\\text{S}_\\text{N}2$ は「背面攻撃＝反転」、$\\text{S}_\\text{N}1$ は「カチオン中間体＝ラセミ化」と対比する。',
        },
        source_page: '15',
      },
    ],
    quality_audit: {
      protocol_version: '3.0.0',
      audited_at: '2026-12-27T14:00:00+09:00',
      auditor_mode: 'independent_blind',
      checks: {
        blind_solve_passed: true,
        source_fact_verified: true,
        premise_attack_passed: true,
        cognitive_level_passed: true,
        difficulty_calibrated: true,
      },
      blind_solve_accuracy: 100,
      summary: '独立ブラインド解答テストで一意正答を確認。溶媒・求核剤の前提条件および誤答バランスを検証済み。',
    },
  },
  null,
  2,
);

// Realistic v3.0.0 unit JSON with deliberate lint violations (both auto-fixable and manual-patchable)
const SAMPLE_BAD_UNIT_JSON = JSON.stringify(
  {
    schema_version: '3.0.0',
    book: {
      book_id: 'qa_bad_book_01',
      title: '品質検品テスト用教材（悪問サンプル）',
      short_title: '検品テスト',
      theme_color: '#7C3AED',
      structure_type: 'chapter_unit',
    },
    part: null,
    chapter: {
      chapter_id: 'qa-ch01',
      chapter_number: '1',
      title: '悪問リンター検証章',
      order: 1,
    },
    unit: {
      unit_id: 'qa-ch01-u01',
      unit_number: '1.1',
      title: '熱力学第一法則とエントロピー（悪問サンプル）',
      subtitle: '自動修復＋パッチ差し替えUIの動作確認',
      order: 1,
      page_range: '1-10',
      estimated_study_minutes: 8,
      generated_at: '2026-12-27',
    },
    source_metrics: {
      source_pages: 10,
      estimated_char_count: 2000,
      key_concepts_count: 1,
      key_concepts: ['熱力学第一法則'],
      total_cards: 99, // Deliberate mismatch (auto-fixable)
      total_questions: 99, // Deliberate mismatch (auto-fixable)
      difficulty_summary: {
        min: 10,
        max: 20,
        avg: 15,
        bands: {
          basic: 99,
          standard: 0,
          advanced: 0,
        },
      },
      type_distribution: { single_choice: 1 },
    },
    lecture_cards: [
      {
        card_id: 'qa-u01-lc01',
        order: 1,
        tag: '熱力学',
        title: '内部エネルギーと仕事',
        body_html:
          '<p>閉じた系における内部エネルギー変化は $\\Delta U = q + w$ で表される。</p>',
        key_points: ['$\\Delta U = q + w$'],
        comparison_table: null,
        stimulus: null,
        memory_hook: 'エネルギー保存則の熱力学表現',
      },
    ],
    questions: [
      {
        question_id: 'qa-u01-q01',
        difficulty: 82,
        difficulty_band: 'basic', // Deliberate band mismatch (auto-fixable)
        discrimination: 1.1,
        type: 'single_choice',
        concept_tag: '熱力学第一法則',
        prompt_html:
          '上図および図3.2参照の内容から、断熱自由膨張で変化しないわけではない量を選べ。',
        stimulus: null,
        payload: {
          choices: [
            {
              id: 'A',
              text_html:
                '理想気体の断熱自由膨張では外界への仕事も熱の出入りもゼロとなるため内部エネルギー変化がゼロかつ温度も一定に保たれる',
            },
            { id: 'B', text_html: '体積' },
            { id: 'C', text_html: '圧力' },
            { id: 'D', text_html: 'エントロピー' },
          ],
        },
        answer: 'A',
        explanation: {
          core: '理想気体の断熱自由膨張では $q = 0, w = 0$ より $\\Delta U = 0$ である。',
          distractor_analysis: '',
          takeaway: '',
        },
        source_page: '4',
      },
    ],
  },
  null,
  2,
);

// Runtime error collector attached per page
interface RuntimeErrorCollector {
  consoleErrors: string[];
  pageErrors: string[];
  unhandledRejections: string[];
  snapshotAndReset: () => {
    consoleErrors: string[];
    pageErrors: string[];
    unhandledRejections: string[];
  };
}

async function attachErrorCollector(page: Page): Promise<RuntimeErrorCollector> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const unhandledRejections: string[] = [];

  await page.addInitScript(() => {
    const win = window as unknown as { __qaUnhandledRejections?: string[] };
    win.__qaUnhandledRejections = [];
    window.addEventListener('unhandledrejection', (ev) => {
      win.__qaUnhandledRejections?.push(
        ev.reason instanceof Error ? ev.reason.message : String(ev.reason),
      );
    });
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return {
    consoleErrors,
    pageErrors,
    unhandledRejections,
    snapshotAndReset() {
      const snap = {
        consoleErrors: [...consoleErrors],
        pageErrors: [...pageErrors],
        unhandledRejections: [...unhandledRejections],
      };
      consoleErrors.length = 0;
      pageErrors.length = 0;
      unhandledRejections.length = 0;
      return snap;
    },
  };
}

async function waitForUiSettled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  // Allow Motion spring/fade transitions (duration 0.16–0.35s) to settle
  await page.waitForTimeout(420);
}

interface AuditOptions {
  /** Capture screenshot file basename (without .png) if viewport captures screenshots */
  screenshotName?: string;
  /** Only capture screenshot on mobile_390 (default: false) */
  mobileOnlyScreenshot?: boolean;
  /** Scroll to top before screenshot (default: true) */
  scrollToTopBeforeShot?: boolean;
  /** Optional selector to scroll into view before screenshot */
  scrollSelectorBeforeShot?: string;
  /** Skip bottom-nav occlusion scroll test (e.g. when fixed modal/sheet is open) */
  isOverlayActive?: boolean;
  /** Assert at least one chart/QR SVG has non-trivial rendered dimensions */
  expectLargeSvgSelector?: string;
}

async function auditScreen(
  page: Page,
  vp: ViewportSpec,
  screenId: string,
  collector: RuntimeErrorCollector,
  options: AuditOptions = {},
): Promise<void> {
  await waitForUiSettled(page);

  // Pull any unhandled rejections recorded inside browser window
  const winRejections = await page.evaluate(() => {
    const win = window as unknown as { __qaUnhandledRejections?: string[] };
    const list = [...(win.__qaUnhandledRejections ?? [])];
    if (win.__qaUnhandledRejections) win.__qaUnhandledRejections.length = 0;
    return list;
  });

  // 1) Check bottom-nav occlusion on mobile by scrolling to bottom (only when no overlay is open)
  let bottomNavOcclusions: string[] = [];
  if (vp.width < 768 && !options.isOverlayActive) {
    bottomNavOcclusions = await page.evaluate(async () => {
      const nav = document.querySelector<HTMLElement>(
        'nav[aria-label="ボトムナビゲーション"]',
      );
      if (!nav) return [];
      const navStyle = window.getComputedStyle(nav);
      if (navStyle.display === 'none' || navStyle.visibility === 'hidden') return [];

      const prevY = window.scrollY;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const navRect = nav.getBoundingClientRect();
      if (navRect.height <= 0) {
        window.scrollTo(0, prevY);
        return [];
      }

      const main = document.querySelector('main');
      const occlusions: string[] = [];
      if (main) {
        const candidates = main.querySelectorAll<HTMLElement>(
          'button, a[href], [role="button"], [role="tab"], [role="radio"], [role="switch"]',
        );
        for (const el of candidates) {
          if (el.closest('[aria-hidden="true"]')) continue;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          // Check if the element overlaps BottomNav significantly (more than 4px vertical overlap)
          const overlapY = Math.min(rect.bottom, navRect.bottom) - Math.max(rect.top, navRect.top);
          const overlapX = Math.min(rect.right, navRect.right) - Math.max(rect.left, navRect.left);
          if (overlapY > 4 && overlapX > 4) {
            const label =
              (el.getAttribute('aria-label') || el.innerText || el.tagName)
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 40);
            occlusions.push(
              `"${label}" (bottom=${Math.round(rect.bottom)} > navTop=${Math.round(navRect.top)})`,
            );
          }
        }
      }

      window.scrollTo(0, prevY);
      await new Promise((r) => requestAnimationFrame(r));
      return occlusions;
    });
  }

  // Optional positioning before taking screenshot and running primary geometric audit
  if (options.scrollSelectorBeforeShot) {
    const loc = page.locator(options.scrollSelectorBeforeShot).first();
    if (await loc.count()) {
      await loc.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const targetY = Math.max(0, window.scrollY + rect.top - 72);
        window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior });
      });
      await page.waitForTimeout(220);
    }
  } else if (options.scrollToTopBeforeShot !== false && !options.isOverlayActive) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(120);
  }

  // 2) Run comprehensive DOM geometry & rendering checks
  const domAudit = await page.evaluate((expectLargeSvgSel) => {
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const horizontalOverflowPx = Math.max(
      0,
      document.documentElement.scrollWidth - vw,
      document.body.scrollWidth - vw,
    );

    const katexErrors = document.querySelectorAll('.katex-error').length;

    // Determine active top-level layer (dialog > bottom sheet > page)
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(
      (d) => {
        const s = window.getComputedStyle(d);
        return s.display !== 'none' && s.visibility !== 'hidden';
      },
    );
    const activeDialog = dialogs.length > 0 ? dialogs[dialogs.length - 1]! : null;
    const activeSheet = !activeDialog
      ? document.querySelector<HTMLElement>('section[aria-label="解説ボトムシート"]')
      : null;

    // Helper: check if element is inside an intentionally horizontally scrollable container
    const isInsideHorizontalScroller = (el: HTMLElement): boolean => {
      let cur: HTMLElement | null = el.parentElement;
      while (cur && cur !== document.body) {
        const st = window.getComputedStyle(cur);
        if (
          (st.overflowX === 'auto' || st.overflowX === 'scroll') &&
          cur.scrollWidth > cur.clientWidth + 2
        ) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const isVisibleElement = (el: Element): boolean => {
      if (el.closest('[aria-hidden="true"]')) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
        return false;
      }
      // Check ancestor opacity / collapsed accordion (height: 0 + overflow: hidden)
      let cur: HTMLElement | null = el.parentElement;
      while (cur && cur !== document.body) {
        const pst = window.getComputedStyle(cur);
        if (pst.display === 'none' || pst.visibility === 'hidden') return false;
        if (
          (pst.overflow === 'hidden' || pst.overflowY === 'hidden') &&
          cur.getBoundingClientRect().height < 1
        ) {
          return false;
        }
        cur = cur.parentElement;
      }
      return true;
    };

    // Check SVGs for zero-size breakage
    const brokenSvgs: string[] = [];
    const svgRoot: ParentNode = activeDialog ?? document;
    for (const svg of Array.from(svgRoot.querySelectorAll('svg'))) {
      if (!isVisibleElement(svg)) continue;
      // Ignore hidden decorative SVGs inside screen-reader or zero-opacity motion shells
      const r = svg.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        const label = svg.getAttribute('aria-label') || svg.getAttribute('class') || 'svg';
        brokenSvgs.push(`SVG(${label}) size=${r.width}x${r.height}`);
      }
    }

    if (expectLargeSvgSel) {
      const targetSvg = document.querySelector(expectLargeSvgSel);
      if (!targetSvg) {
        brokenSvgs.push(`Expected SVG not found: ${expectLargeSvgSel}`);
      } else {
        const r = targetSvg.getBoundingClientRect();
        if (r.width < 120 || r.height < 100) {
          brokenSvgs.push(
            `Expected large SVG (${expectLargeSvgSel}) too small: ${Math.round(r.width)}x${Math.round(r.height)}`,
          );
        }
      }
    }

    // Collect interactive elements in the active stacking layer(s)
    // Group by layer key so we only compare pairwise overlap within the SAME layer
    const selector =
      'button, a[href], [role="button"], [role="tab"], [role="radio"], [role="switch"]';
    const rootNodes: Array<{ layer: string; root: ParentNode }> = activeDialog
      ? [{ layer: 'dialog', root: activeDialog }]
      : activeSheet
        ? [{ layer: 'sheet', root: activeSheet }]
        : [
            { layer: 'main', root: document.querySelector('main') ?? document.body },
            ...(document.querySelector('nav[aria-label="ボトムナビゲーション"]')
              ? [
                  {
                    layer: 'bottom-nav',
                    root: document.querySelector('nav[aria-label="ボトムナビゲーション"]')!,
                  },
                ]
              : []),
            ...(document.querySelector('aside[aria-label="メインナビゲーション"]')
              ? [
                  {
                    layer: 'side-rail',
                    root: document.querySelector('aside[aria-label="メインナビゲーション"]')!,
                  },
                ]
              : []),
          ];

    const buttonOverlaps: string[] = [];
    const smallTouchTargets: string[] = [];
    const viewportClippedElements: string[] = [];

    for (const { layer, root } of rootNodes) {
      const items: Array<{ el: HTMLElement; rect: DOMRect; label: string }> = [];

      for (const el of Array.from(root.querySelectorAll<HTMLElement>(selector))) {
        if (!isVisibleElement(el)) continue;
        // Skip elements scrolled off-screen inside a modal's own scroll container? Still check size!
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;

        const label =
          (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.tagName)
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 42);

        items.push({ el, rect, label });

        // Check viewport horizontal clipping (ignore elements inside horizontal scrollers like 16-week heatmap)
        const inHScroll = isInsideHorizontalScroller(el);
        if (!inHScroll) {
          if (rect.left < -1.5 || rect.right > vw + 1.5) {
            viewportClippedElements.push(
              `[${layer}] "${label}" x=[${Math.round(rect.left)}..${Math.round(rect.right)}] vw=${vw}`,
            );
          }
        }

        // Check 44px touch target requirement on interactive elements
        // Exclude intentionally tiny 14x14 GitHub-grass calendar cells (title contains "問解答")
        // and inline prose cloze masks (<mark data-cloze-interactive="true">, WCAG 2.5.8 inline exception)
        const isHeatmapCell = (el.getAttribute('title') ?? '').includes('問解答');
        const isInlineClozeMark = el.getAttribute('data-cloze-interactive') === 'true';
        if (!isHeatmapCell && !isInlineClozeMark) {
          // Strict 44px threshold (allow 0.5px subpixel rounding tolerance -> 43.5px)
          if (rect.height < 43.5 || rect.width < 43.5) {
            smallTouchTargets.push(
              `[${layer}] "${label}" ${Math.round(rect.width)}x${Math.round(rect.height)}px`,
            );
          }
        }
      }

      // Helper: compute visible rect clipped by any ancestor overflow clipping container (e.g. modal body scroller)
      const getVisibleClippedRect = (
        el: HTMLElement,
        raw: DOMRect,
      ): { left: number; top: number; right: number; bottom: number } | null => {
        let left = raw.left;
        let top = raw.top;
        let right = raw.right;
        let bottom = raw.bottom;

        let cur: HTMLElement | null = el.parentElement;
        while (cur && cur !== document.body && cur !== document.documentElement) {
          const st = window.getComputedStyle(cur);
          const clipsY =
            st.overflowY === 'auto' || st.overflowY === 'scroll' || st.overflowY === 'hidden';
          const clipsX =
            st.overflowX === 'auto' || st.overflowX === 'scroll' || st.overflowX === 'hidden';
          if (clipsX || clipsY) {
            const cr = cur.getBoundingClientRect();
            if (clipsX) {
              left = Math.max(left, cr.left);
              right = Math.min(right, cr.right);
            }
            if (clipsY) {
              top = Math.max(top, cr.top);
              bottom = Math.min(bottom, cr.bottom);
            }
          }
          cur = cur.parentElement;
        }
        if (right - left <= 1 || bottom - top <= 1) return null;
        return { left, top, right, bottom };
      };

      // Pairwise overlap check within the same stacking layer (using true visible clipped hitboxes)
      for (let i = 0; i < items.length; i += 1) {
        const a = items[i]!;
        const aFixed = Boolean(a.el.closest('header.sticky, header.fixed, footer.fixed, .fixed'));
        const aBox = getVisibleClippedRect(a.el, a.rect);
        if (!aBox) continue;

        for (let j = i + 1; j < items.length; j += 1) {
          const b = items[j]!;
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const bFixed = Boolean(b.el.closest('header.sticky, header.fixed, footer.fixed, .fixed'));
          if (aFixed !== bFixed) continue;

          const bBox = getVisibleClippedRect(b.el, b.rect);
          if (!bBox) continue;

          // Only check overlap for elements currently within the visible vertical band
          if (aBox.bottom < 0 || aBox.top > vh || bBox.bottom < 0 || bBox.top > vh) {
            continue;
          }

          const ox = Math.min(aBox.right, bBox.right) - Math.max(aBox.left, bBox.left);
          const oy = Math.min(aBox.bottom, bBox.bottom) - Math.max(aBox.top, bBox.top);
          if (ox > 2.5 && oy > 2.5) {
            buttonOverlaps.push(
              `[${layer}] "${a.label}" overlaps "${b.label}" by ${Math.round(ox)}x${Math.round(oy)}px`,
            );
          }
        }
      }
    }

    const forbiddenCopyHits: string[] = [];
    const buttonTruncationHits: string[] = [];
    const tabWidthViolations: string[] = [];
    const contrastViolations: string[] = [];
    const heatmapViolations: string[] = [];
    const kpiViolations: string[] = [];

    // Gate 1: Forbidden Copy & Anti-Pattern Zero Check on visible text
    const visibleBodyText = document.body.innerText || '';
    const FORBIDDEN_PATTERNS: Array<{ name: string; re: RegExp }> = [
      { name: 'double_p_prefix', re: /p\.\s*p\./i },
      { name: 'redundant_cat_max', re: /\(最大\d+\)/ },
      { name: 'unranked_zero_pct', re: /0%\s*\/\s*0%/ },
      { name: 'memory_hook_old', re: /記憶のフック/ },
      { name: 'non_decreasing_badge', re: /スコア絶対不減/ },
      { name: 'non_decreasing_short', re: /通常演習スコア不減/ },
      { name: 'old_chat_json', re: /チャットで作った/ },
      { name: 'old_chat_ai', re: /チャットAI/ },
      { name: 'preachy_basic_flow', re: /(?:いちばん|一番)安全で迷わない基本フロー/ },
      { name: 'old_review_empty', re: /現在、期限到達の復習問題はありません/ },
      { name: 'old_next_tier', re: /次ティア/ },
      { name: 'old_concept_tag', re: /概念タグ/ },
      { name: 'old_rehab_label', re: /リハビリ優先/ },
      { name: 'old_smart_review', re: /スマート復習/ },
      { name: 'old_active_lecture', re: /アクティブ講義/ },
      { name: 'tier_up_en', re: /TIER UP/ },
      { name: 'book_wording_shoseki', re: /書籍/ },
      {
        name: 'tier_katakana_suffix',
        re: /（(?:ブロンズ|シルバー|ゴールド|プラチナ|ダイヤモンド|マスター|グランドマスター)）/,
      },
      { name: 'old_review_sort_long', re: /思い出しやすい順|忘れかけ優先/ },
      { name: 'home_mission_noise', re: /今日のリング完成|今日解いて継続/ },
      { name: 'redundant_re_review_label', re: /すぐに再復習|後に再復習/ },
      { name: 'raw_dev_jargon', re: /\b(?:FSRS|IRT-CAT|prompt_html|source_metrics|independent_blind)\b/ },
    ];
    for (const pat of FORBIDDEN_PATTERNS) {
      if (pat.re.test(visibleBodyText)) {
        // Allow `independent_blind` inside read-only prompt textarea only if expanded on GuideScreen
        if (pat.name === 'raw_dev_jargon') {
          const textWithoutTextareas = visibleBodyText.replace(/`auditor_mode: "independent_blind"`/g, '');
          if (!pat.re.test(textWithoutTextareas)) continue;
        }
        forbiddenCopyHits.push(pat.name);
      }
    }

    // Gate 1b: No "?" guide button inside any screen header
    for (const header of Array.from(document.querySelectorAll('header'))) {
      if (header.querySelector('button[aria-label="使い方ガイドを開く"]')) {
        forbiddenCopyHits.push('header_guide_question_button');
      }
    }

    // Gate 1d (v3.3): View-only Analytics, no redundant "直近ミス" filter in Review, no Flame icon in Home Streak
    const h1Text = (document.querySelector('main h1')?.textContent || '').trim();
    if (h1Text === '分析・ツール') {
      if (/弱点集中演習/.test(visibleBodyText)) {
        forbiddenCopyHits.push('analytics_weakness_quiz_button');
      }
      if (/タップして苦手なテーマだけ演習できます/.test(visibleBodyText)) {
        forbiddenCopyHits.push('analytics_theme_tap_hint');
      }
      const themeCard = document.querySelector<HTMLElement>('[data-testid="theme-weakness-card"]');
      if (themeCard) {
        const practiceBtns = Array.from(themeCard.querySelectorAll<HTMLElement>('button')).filter(
          (b) => /^\s*演習\s*$/.test((b.innerText || '').trim()) || /弱点集中演習/.test(b.innerText || ''),
        );
        if (practiceBtns.length > 0) {
          forbiddenCopyHits.push('analytics_theme_practice_button');
        }
      }
    }
    if (h1Text === '復習') {
      const recentMissTabs = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]')).filter(
        (t) => (t.innerText || '').includes('直近ミス'),
      );
      if (recentMissTabs.length > 0) {
        forbiddenCopyHits.push('review_redundant_recent_miss_tab');
      }
    }
    const streakCol = document.querySelector<HTMLElement>('[data-testid="mission-streak-col"]');
    const questionsCol = document.querySelector<HTMLElement>('[data-testid="mission-questions-col"]');
    if (streakCol && questionsCol && isVisibleElement(streakCol)) {
      if (streakCol.querySelector('svg')) {
        forbiddenCopyHits.push('home_streak_flame_icon_present');
      }
      const qVal = questionsCol.querySelector<HTMLElement>('[data-testid="mission-questions-value"]');
      const sVal = streakCol.querySelector<HTMLElement>('[data-testid="mission-streak-value"]');
      const qSub = questionsCol.querySelector<HTMLElement>('[data-testid="mission-questions-sub"]');
      const sSub = streakCol.querySelector<HTMLElement>('[data-testid="mission-streak-sub"]');
      if (qVal && sVal) {
        const qR = qVal.getBoundingClientRect();
        const sR = sVal.getBoundingClientRect();
        if (Math.abs(qR.top - sR.top) > 1.5 || Math.abs(qR.bottom - sR.bottom) > 1.5) {
          kpiViolations.push(
            `Home mission value alignment mismatch (questions top=${qR.top.toFixed(1)}..${qR.bottom.toFixed(1)} vs streak top=${sR.top.toFixed(1)}..${sR.bottom.toFixed(1)})`,
          );
        }
      }
      if (qSub && sSub) {
        const qR = qSub.getBoundingClientRect();
        const sR = sSub.getBoundingClientRect();
        if (Math.abs(qR.top - sR.top) > 1.5) {
          kpiViolations.push(
            `Home mission sub alignment mismatch (questions top=${qR.top.toFixed(1)} vs streak top=${sR.top.toFixed(1)})`,
          );
        }
      }
    }

    // Gate 1c: Zero text truncation inside roadmap lecture/quiz buttons even at 360px
    for (const btn of Array.from(document.querySelectorAll<HTMLElement>('main button'))) {
      if (!isVisibleElement(btn)) continue;
      const txt = (btn.innerText || '').trim();
      if (!/^(?:講義|演習)\s*\(\d+(?:枚|問)\)$/.test(txt)) continue;
      if (btn.scrollWidth > btn.clientWidth + 1) {
        buttonTruncationHits.push(`Button overflow: "${txt}" (${btn.scrollWidth}>${btn.clientWidth})`);
      }
      for (const sp of Array.from(btn.querySelectorAll<HTMLElement>('span'))) {
        if (sp.scrollWidth > sp.clientWidth + 1) {
          buttonTruncationHits.push(`Span truncated: "${txt}" (${sp.scrollWidth}>${sp.clientWidth})`);
        }
      }
    }

    // Gate 3 & 4: Tablist uniformity & zero tab label truncation
    const tablists = Array.from(document.querySelectorAll<HTMLElement>('[role="tablist"]'));
    for (const tl of tablists) {
      const tlStyle = window.getComputedStyle(tl);
      const isScrollableRail =
        tlStyle.overflowX === 'auto' || tlStyle.overflowX === 'scroll';
      const tabs = Array.from(tl.querySelectorAll<HTMLElement>('[role="tab"]')).filter((t) => {
        const r = t.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (tabs.length >= 2) {
        for (const t of tabs) {
          if (t.scrollWidth > t.clientWidth + 2) {
            tabWidthViolations.push(`Tab truncated: "${(t.innerText || '').trim()}"`);
          }
        }
        if (!isScrollableRail) {
          const widths = tabs.map((t) => t.getBoundingClientRect().width);
          const minW = Math.min(...widths);
          const maxW = Math.max(...widths);
          if (minW > 0 && maxW / minW > 1.35) {
            tabWidthViolations.push(
              `Non-uniform tab widths (${Math.round(minW)}px..${Math.round(maxW)}px)`,
            );
          }
        }
      }
    }

    // Gate 7: Active/selected button contrast check (light & dark)
    const parseRgb = (color: string): [number, number, number, number] | null => {
      const m = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    };
    const relLum = (r: number, g: number, b: number): number => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
    };
    const contrastRatio = (c1: [number, number, number], c2: [number, number, number]): number => {
      const l1 = relLum(c1[0], c1[1], c1[2]);
      const l2 = relLum(c2[0], c2[1], c2[2]);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    };
    const getOpaqueBg = (el: HTMLElement): [number, number, number] => {
      let cur: HTMLElement | null = el;
      while (cur) {
        const bg = parseRgb(window.getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0.85) return [bg[0], bg[1], bg[2]];
        cur = cur.parentElement;
      }
      return document.documentElement.classList.contains('dark') ? [11, 17, 32] : [255, 255, 255];
    };

    const activeControls = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button[aria-selected="true"], button[aria-checked="true"], button[aria-pressed="true"]',
      ),
    );
    for (const ctrl of activeControls) {
      const rect = ctrl.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10 || rect.bottom < 0 || rect.top > vh) continue;
      const st = window.getComputedStyle(ctrl);
      const fg = parseRgb(st.color);
      if (!fg) continue;
      const bg = getOpaqueBg(ctrl);
      const ratio = contrastRatio([fg[0], fg[1], fg[2]], bg);
      if (ratio < 4.2) {
        contrastViolations.push(
          `Low active contrast (${ratio.toFixed(2)}:1) on "${(ctrl.innerText || ctrl.getAttribute('aria-label') || '').trim().slice(0, 24)}"`,
        );
      }
    }

    // Gate 8: 16-week Learning Calendar Heatmap equal-pitch, zero-clipping & month-label non-overlap gate
    const heatmapCard = document.querySelector<HTMLElement>('[data-testid="heatmap-card"]');
    const heatmapWeeks = document.querySelector<HTMLElement>('[data-testid="heatmap-weeks"]');
    const heatmapScroller = document.querySelector<HTMLElement>(
      '[data-testid="heatmap-scroll-container"]',
    );
    if (heatmapCard && heatmapWeeks && isVisibleElement(heatmapWeeks)) {
      const cardRect = heatmapCard.getBoundingClientRect();
      const scrollerRect = heatmapScroller?.getBoundingClientRect() ?? cardRect;
      const weekCols = Array.from(
        heatmapWeeks.querySelectorAll<HTMLElement>('[data-testid="heatmap-week-col"]'),
      );

      if (weekCols.length !== 16) {
        heatmapViolations.push(`Expected 16 week columns, found ${weekCols.length}`);
      } else {
        const colRects = weekCols.map((col) => col.getBoundingClientRect());
        const colWidths = colRects.map((r) => r.width);
        const minColW = Math.min(...colWidths);
        const maxColW = Math.max(...colWidths);
        if (maxColW - minColW > 1) {
          heatmapViolations.push(
            `Week column widths uneven: min=${minColW.toFixed(2)}px max=${maxColW.toFixed(2)}px`,
          );
        }

        // Check horizontal pitch between every consecutive week column (must be <= 1px variance)
        const colPitches: number[] = [];
        for (let i = 0; i < colRects.length - 1; i += 1) {
          colPitches.push(colRects[i + 1]!.left - colRects[i]!.left);
        }
        const minPitch = Math.min(...colPitches);
        const maxPitch = Math.max(...colPitches);
        if (maxPitch - minPitch > 1) {
          heatmapViolations.push(
            `Week column horizontal pitch uneven (diff=${(maxPitch - minPitch).toFixed(2)}px > 1px): pitches=[${colPitches.map((p) => p.toFixed(1)).join(', ')}]`,
          );
        }

        // Also check horizontal pitch on first-row day cells directly
        const firstCells = weekCols
          .map((col) => col.querySelector<HTMLElement>('button'))
          .filter((b): b is HTMLElement => b !== null);
        if (firstCells.length === 16) {
          const cellRects = firstCells.map((b) => b.getBoundingClientRect());
          const cellPitches: number[] = [];
          for (let i = 0; i < cellRects.length - 1; i += 1) {
            cellPitches.push(cellRects[i + 1]!.left - cellRects[i]!.left);
          }
          const minCellPitch = Math.min(...cellPitches);
          const maxCellPitch = Math.max(...cellPitches);
          if (maxCellPitch - minCellPitch > 1) {
            heatmapViolations.push(
              `Heatmap cell horizontal pitch uneven (diff=${(maxCellPitch - minCellPitch).toFixed(2)}px > 1px)`,
            );
          }
        }

        // Verify rightmost week column is completely unclipped inside card & scroller
        const lastColRect = colRects[colRects.length - 1]!;
        if (lastColRect.right > cardRect.right - 0.5) {
          heatmapViolations.push(
            `Rightmost week column overflows heatmap card: colRight=${lastColRect.right.toFixed(1)} > cardRight=${cardRect.right.toFixed(1)}`,
          );
        }
        if (lastColRect.right > scrollerRect.right + 0.5) {
          heatmapViolations.push(
            `Rightmost week column clipped by scroll container: colRight=${lastColRect.right.toFixed(1)} > scrollerRight=${scrollerRect.right.toFixed(1)}`,
          );
        }
        if (lastColRect.right > vw - 0.5) {
          heatmapViolations.push(
            `Rightmost week column overflows viewport: colRight=${lastColRect.right.toFixed(1)} > vw=${vw}`,
          );
        }
        if (heatmapScroller && heatmapScroller.scrollWidth > heatmapScroller.clientWidth + 1) {
          heatmapViolations.push(
            `Heatmap scroll container overflows horizontally: scrollWidth=${heatmapScroller.scrollWidth} > clientWidth=${heatmapScroller.clientWidth}`,
          );
        }

        // Verify month labels do not overlap each other and remain inside card bounds
        const monthLabels = Array.from(
          heatmapWeeks.querySelectorAll<HTMLElement>('[data-testid="heatmap-month-label"]'),
        );
        if (monthLabels.length < 3) {
          heatmapViolations.push(`Expected >= 3 month labels, found ${monthLabels.length}`);
        }
        const labelRects = monthLabels.map((el) => ({
          text: (el.textContent || '').trim(),
          rect: el.getBoundingClientRect(),
        }));
        for (let i = 0; i < labelRects.length; i += 1) {
          const cur = labelRects[i]!;
          if (cur.rect.left < cardRect.left || cur.rect.right > cardRect.right) {
            heatmapViolations.push(
              `Month label "${cur.text}" overflows card bounds: [${cur.rect.left.toFixed(1)}..${cur.rect.right.toFixed(1)}] vs card [${cardRect.left.toFixed(1)}..${cardRect.right.toFixed(1)}]`,
            );
          }
          if (i > 0) {
            const prev = labelRects[i - 1]!;
            if (prev.rect.right > cur.rect.left - 1) {
              heatmapViolations.push(
                `Month labels overlap: "${prev.text}" (right=${prev.rect.right.toFixed(1)}) vs "${cur.text}" (left=${cur.rect.left.toFixed(1)})`,
              );
            }
          }
        }
      }
    }

    // Gate 9: Analytics 4-card KPI strip — single-line value/sub/label, zero overflow, uniform row heights
    const kpiStrip = document.querySelector<HTMLElement>('[data-testid="kpi-strip"]');
    if (kpiStrip && isVisibleElement(kpiStrip)) {
      const kpiCards = Array.from(
        kpiStrip.querySelectorAll<HTMLElement>('[data-testid="kpi-card"]'),
      ).filter((c) => isVisibleElement(c));
      if (kpiCards.length !== 4) {
        kpiViolations.push(`Expected 4 KPI cards, found ${kpiCards.length}`);
      } else {
        const cardMeasurements = kpiCards.map((card, idx) => {
          const cardRect = card.getBoundingClientRect();
          if (card.scrollWidth > card.clientWidth + 1) {
            kpiViolations.push(
              `KPI card #${idx + 1} overflows horizontally (${card.scrollWidth}>${card.clientWidth})`,
            );
          }

          const labelEl = card.querySelector<HTMLElement>('[data-testid="kpi-label"]');
          const valueEl = card.querySelector<HTMLElement>('[data-testid="kpi-value"]');
          const subEl = card.querySelector<HTMLElement>('[data-testid="kpi-sub"]');

          const checkSingleLine = (
            el: HTMLElement | null,
            name: string,
            maxSingleLinePx: number,
          ): DOMRect | null => {
            if (!el) {
              kpiViolations.push(`KPI card #${idx + 1} missing ${name}`);
              return null;
            }
            const r = el.getBoundingClientRect();
            const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (el.scrollWidth > el.clientWidth + 1) {
              kpiViolations.push(
                `KPI card #${idx + 1} ${name} overflows ("${txt}": ${el.scrollWidth}>${el.clientWidth})`,
              );
            }
            if (r.height > maxSingleLinePx) {
              kpiViolations.push(
                `KPI card #${idx + 1} ${name} wrapped to multi-line ("${txt}": h=${r.height.toFixed(1)}px > ${maxSingleLinePx}px)`,
              );
            }
            return r;
          };

          const labelRect = checkSingleLine(labelEl, 'label', 22);
          const labelSpan = labelEl?.querySelector<HTMLElement>('span');
          if (labelSpan && labelSpan.scrollWidth > labelSpan.clientWidth + 1) {
            kpiViolations.push(
              `KPI card #${idx + 1} label text truncated ("${(labelSpan.innerText || '').trim()}": ${labelSpan.scrollWidth}>${labelSpan.clientWidth})`,
            );
          }
          const valueRect = checkSingleLine(valueEl, 'value', 32);
          const subRect = checkSingleLine(subEl, 'sub', 22);

          return { idx, cardRect, labelRect, valueRect, subRect };
        });

        // All 4 cards must share uniform height (<= 1px diff)
        const heights = cardMeasurements.map((m) => m.cardRect.height);
        const minH = Math.min(...heights);
        const maxH = Math.max(...heights);
        if (maxH - minH > 1) {
          kpiViolations.push(
            `KPI cards height mismatch: min=${minH.toFixed(1)}px max=${maxH.toFixed(1)}px`,
          );
        }

        // Same-row cards must align on label, value, and sub vertical offsets
        for (let i = 0; i < cardMeasurements.length; i += 1) {
          for (let j = i + 1; j < cardMeasurements.length; j += 1) {
            const a = cardMeasurements[i]!;
            const b = cardMeasurements[j]!;
            if (Math.abs(a.cardRect.top - b.cardRect.top) > 2) continue;
            if (Math.abs(a.cardRect.height - b.cardRect.height) > 1) {
              kpiViolations.push(
                `Same-row KPI cards #${a.idx + 1} & #${b.idx + 1} height mismatch (${a.cardRect.height.toFixed(1)} vs ${b.cardRect.height.toFixed(1)})`,
              );
            }
            if (a.valueRect && b.valueRect && Math.abs(a.valueRect.top - b.valueRect.top) > 1.5) {
              kpiViolations.push(
                `Same-row KPI cards #${a.idx + 1} & #${b.idx + 1} value vertical misalignment (${a.valueRect.top.toFixed(1)} vs ${b.valueRect.top.toFixed(1)})`,
              );
            }
            if (a.subRect && b.subRect && Math.abs(a.subRect.top - b.subRect.top) > 1.5) {
              kpiViolations.push(
                `Same-row KPI cards #${a.idx + 1} & #${b.idx + 1} sub vertical misalignment (${a.subRect.top.toFixed(1)} vs ${b.subRect.top.toFixed(1)})`,
              );
            }
          }
        }
      }
    }

    return {
      horizontalOverflowPx,
      buttonOverlaps,
      smallTouchTargets,
      viewportClippedElements,
      forbiddenCopyHits,
      buttonTruncationHits,
      tabWidthViolations,
      contrastViolations,
      heatmapViolations,
      kpiViolations,
      katexErrors,
      brokenSvgs,
    };
  }, options.expectLargeSvgSelector ?? null);

  const errSnap = collector.snapshotAndReset();
  const metrics: ScreenAuditMetrics = {
    viewport: `${vp.id} (${vp.width}x${vp.height})`,
    screen: screenId,
    horizontalOverflowPx: domAudit.horizontalOverflowPx,
    buttonOverlaps: domAudit.buttonOverlaps,
    bottomNavOcclusions,
    smallTouchTargets: domAudit.smallTouchTargets,
    viewportClippedElements: domAudit.viewportClippedElements,
    forbiddenCopyHits: domAudit.forbiddenCopyHits,
    buttonTruncationHits: domAudit.buttonTruncationHits,
    tabWidthViolations: domAudit.tabWidthViolations,
    contrastViolations: domAudit.contrastViolations,
    heatmapViolations: domAudit.heatmapViolations,
    kpiViolations: domAudit.kpiViolations,
    katexErrors: domAudit.katexErrors,
    brokenSvgs: domAudit.brokenSvgs,
    consoleErrors: errSnap.consoleErrors,
    pageErrors: errSnap.pageErrors,
    unhandledRejections: [...errSnap.unhandledRejections, ...winRejections],
  };

  allAuditResults.push(metrics);

  // Capture PNG screenshot if requested for this viewport
  if (
    options.screenshotName &&
    vp.captureScreenshots &&
    (!options.mobileOnlyScreenshot || vp.id === 'mobile_390' || vp.id === 'mobile_360')
  ) {
    const suffix =
      vp.id === 'mobile_360'
        ? '360'
        : vp.id === 'mobile_390'
          ? '390'
          : '1280';
    const pngPath = path.join(SCREENSHOT_DIR, `${options.screenshotName}_${suffix}.png`);
    await page.screenshot({ path: pngPath, fullPage: false });
  }
}

/**
 * Seeds realistic historical FSRS due cards (Rehab band R=70..89% and <70%) & 14 days
 * of GitHub grass heatmap activity directly into Dexie AFTER real quiz interactions,
 * so ReviewHub & Analytics can be audited with rich, non-empty real-world data.
 */
async function enrichHistoryForReviewAndHeatmap(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const MS_PER_DAY = 86_400_000;
    const now = Date.now();

    const openReq = indexedDB.open('StudyShelfStudioDB');
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      openReq.onsuccess = () => resolve(openReq.result);
      openReq.onerror = () => reject(openReq.error);
    });

    const tx = db.transaction(['reviewCards', 'dailyStats'], 'readwrite');
    const cardStore = tx.objectStore('reviewCards');
    const statStore = tx.objectStore('dailyStats');

    const cards: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
      const req = cardStore.getAll();
      req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
      req.onerror = () => reject(req.error);
    });

    // Age existing cards created during the real quiz so Rehab Priority Queue shows
    // realistic retrievability bands: ~82%, ~74%, ~61%, and ~94%
    const ageProfiles = [
      { daysAgo: 2.1, stability: 1.4, dueDaysAgo: 0.6, state: 2 }, // R ~ 82% (rehab bucket)
      { daysAgo: 3.4, stability: 1.1, dueDaysAgo: 1.2, state: 2 }, // R ~ 75% (rehab bucket)
      { daysAgo: 5.5, stability: 0.85, dueDaysAgo: 2.5, state: 3 }, // R ~ 63% (deeply overdue)
      { daysAgo: 1.8, stability: 1.25, dueDaysAgo: 0.4, state: 2 }, // R ~ 83% (rehab bucket)
    ];

    cards.forEach((card, idx) => {
      const prof = ageProfiles[idx];
      if (!prof) return;
      card.state = prof.state;
      card.stability = prof.stability;
      card.lastReviewedAt = now - prof.daysAgo * MS_PER_DAY;
      card.due = now - prof.dueDaysAgo * MS_PER_DAY;
      card.reps = Math.max(2, Number(card.reps ?? 1));
      cardStore.put(card);
    });

    // Add realistic past-day activity for the 16-week GitHub grass heatmap & 7-day bar chart
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmtDate = (d: Date) =>
      `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

    const pastOffsets = [
      { daysAgo: 1, answered: 12, correct: 10, xp: 185 },
      { daysAgo: 2, answered: 15, correct: 13, xp: 240 },
      { daysAgo: 3, answered: 8, correct: 6, xp: 110 },
      { daysAgo: 4, answered: 11, correct: 9, xp: 165 },
      { daysAgo: 5, answered: 18, correct: 16, xp: 310 },
      { daysAgo: 6, answered: 10, correct: 8, xp: 150 },
      { daysAgo: 9, answered: 14, correct: 12, xp: 220 },
      { daysAgo: 12, answered: 6, correct: 5, xp: 90 },
      { daysAgo: 15, answered: 20, correct: 18, xp: 340 },
      { daysAgo: 21, answered: 10, correct: 9, xp: 160 },
      { daysAgo: 28, answered: 12, correct: 10, xp: 190 },
      { daysAgo: 35, answered: 16, correct: 14, xp: 260 },
    ];

    for (const item of pastOffsets) {
      const dt = new Date(now - item.daysAgo * MS_PER_DAY);
      const dateKey = fmtDate(dt);
      statStore.put({
        date: dateKey,
        questionsAnswered: item.answered,
        correctCount: item.correct,
        lecturesCompleted: item.daysAgo % 3 === 0 ? 1 : 0,
        xpEarned: item.xp,
        studyTimeMs: item.answered * 28_000,
        freezeUsed: false,
      });
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
}

// ============================================================================
// Main Visual QA Test Suite (All 3 Viewports x 12+ Screens + Dark Mode)
// ============================================================================

test.describe('Phase 12 Visual QA (Layer 3 Mechanical + Layer 4 Screenshots)', () => {
  test.setTimeout(180_000);

  for (const vp of VIEWPORTS) {
    test(`Full 12-screen + dark-mode audit on ${vp.id} (${vp.width}x${vp.height})`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.id === 'desktop_1280' ? 1 : 2,
        colorScheme: 'light',
      });
      const page = await context.newPage();
      const collector = await attachErrorCollector(page);

      const navClick = async (tabLabel: 'ホーム' | '本棚' | '復習' | '分析') => {
        if (vp.width < 768) {
          await page
            .locator('nav[aria-label="ボトムナビゲーション"] button')
            .filter({ hasText: tabLabel })
            .first()
            .click();
        } else {
          const desktopLabel = tabLabel === '分析' ? '分析・ツール' : tabLabel;
          await page
            .locator('aside[aria-label="メインナビゲーション"] button')
            .filter({ hasText: desktopLabel })
            .first()
            .click();
        }
        await waitForUiSettled(page);
      };

      // ------------------------------------------------------------------
      // 01. Home Screen (Light)
      // ------------------------------------------------------------------
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('反応速度式と活性化エネルギー')).toBeVisible({ timeout: 15_000 });

      await auditScreen(page, vp, '01_home_light', collector, {
        screenshotName: '01_home',
      });

      // ------------------------------------------------------------------
      // 02. Library Screen
      // ------------------------------------------------------------------
      await navClick('本棚');
      await expect(page.getByRole('heading', { name: '本棚' })).toBeVisible();
      await expect(page.getByText('化学反応速度論と平衡の基礎')).toBeVisible();

      await auditScreen(page, vp, '02_library', collector, {
        screenshotName: '02_library',
        mobileOnlyScreenshot: true,
      });

      // ------------------------------------------------------------------
      // 03. Book Detail Screen (Roadmap + Unranked 0/1 Checklist + Dynamic CAT)
      // ------------------------------------------------------------------
      await page.locator('main').getByRole('button', { name: '開く', exact: true }).first().click();
      await expect(page.getByText(/次のランク/)).toBeVisible();
      await expect(page.getByText('達成 0 / 1')).toBeVisible();
      await expect(page.getByRole('heading', { name: '実力判定テスト' })).toBeVisible();

      await auditScreen(page, vp, '03_book_detail_top', collector, {
        screenshotName: '03_book_detail',
      });

      await auditScreen(page, vp, '03b_book_detail_roadmap', collector, {
        screenshotName: '03b_book_detail_roadmap',
        mobileOnlyScreenshot: true,
        scrollToTopBeforeShot: false,
        scrollSelectorBeforeShot: 'text=学習ロードマップ',
      });

      // ------------------------------------------------------------------
      // 04. Active Lecture Screen (Cloze Mask + Micro-Check + TTS Bar)
      // ------------------------------------------------------------------
      await page.getByRole('button', { name: /講義\s*\(3枚\)/ }).first().click();
      await expect(page.getByText('反応速度式と反応次数の決定')).toBeVisible();

      // Enable Cloze Mask ("暗記シート")
      await page.getByRole('button', { name: /暗記シート/ }).click();
      await waitForUiSettled(page);

      // Answer the 1-tap micro-check on Card 1
      await page.getByRole('button', { name: /変化しない（一定のままである）/ }).click();
      await waitForUiSettled(page);

      await auditScreen(page, vp, '04_lecture_cloze_tts', collector, {
        screenshotName: '04_lecture',
        mobileOnlyScreenshot: true,
        scrollToTopBeforeShot: true,
      });

      // Move to Card 2 (which has xy_plot + KaTeX + cloze + micro-check)
      await page.getByRole('button', { name: '次のカードへ' }).click();
      await expect(page.getByText('アレニウスの式と触媒のエネルギー経路')).toBeVisible();
      await auditScreen(page, vp, '04b_lecture_xy_plot', collector, {
        screenshotName: '04b_lecture_chart',
        mobileOnlyScreenshot: true,
        scrollToTopBeforeShot: false,
        scrollSelectorBeforeShot: 'svg[role="img"]',
        expectLargeSvgSelector: 'svg[role="img"]',
      });

      // Move to Card 3 -> finish lecture & launch Unit 1.1 quiz
      await page.getByRole('button', { name: '次のカードへ' }).click();
      await expect(page.getByRole('button', { name: 'この単元の演習を始める' })).toBeVisible();
      await page.getByRole('button', { name: 'この単元の演習を始める' }).click();

      // ------------------------------------------------------------------
      // 05. Quiz Screen (KaTeX + xy_plot)
      // ------------------------------------------------------------------
      await expect(page.getByText('1 / 7')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('svg[role="img"]').first()).toBeVisible();

      await auditScreen(page, vp, '05_quiz_xy_plot', collector, {
        screenshotName: '05_quiz_xy_plot',
        mobileOnlyScreenshot: true,
        expectLargeSvgSelector: 'svg[role="img"]',
      });

      // ------------------------------------------------------------------
      // 06. Quiz Immediately After Answer (Seamless Bottom Sheet + Hard/Good/Easy)
      // ------------------------------------------------------------------
      // Select Choice A (correct answer)
      await page
        .locator('[role="radiogroup"] button')
        .filter({ hasText: '活性化エネルギーが低下し' })
        .first()
        .click();
      await expect(page.locator('section[aria-label="解説ボトムシート"]')).toBeVisible();
      await expect(page.getByRole('button', { name: /できた/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /迷った/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /楽勝/ })).toBeVisible();

      await auditScreen(page, vp, '06_quiz_explanation_sheet', collector, {
        screenshotName: '06_quiz_explanation_sheet',
        isOverlayActive: true,
      });

      // Advance Q1 -> Q2 (multi_select + table)
      await page.getByRole('button', { name: /できた/ }).click();
      await expect(page.getByText('2 / 7')).toBeVisible();
      await page.locator('button').filter({ hasText: '半減期' }).first().click();
      await page.locator('button').filter({ hasText: '時間' }).first().click();
      await page.getByRole('button', { name: '解答を確定する' }).click();
      await page.getByRole('button', { name: /できた/ }).click();

      // Advance Q3 (true_false) -> answer WRONG intentionally so Again sheet & miss review work!
      await expect(page.getByText('3 / 7')).toBeVisible();
      await page.locator('main button').filter({ hasText: '○' }).first().click();
      const wrongSheet = page.locator('section[aria-label="解説ボトムシート"]');
      await expect(wrongSheet).toBeVisible();
      const wrongNextBtn = wrongSheet.getByRole('button', { name: '次へ進む', exact: true });
      await expect(wrongNextBtn).toBeVisible();
      await expect(wrongSheet.getByText(/すぐに再復習|後に再復習/)).toHaveCount(0);
      await auditScreen(page, vp, '06b_quiz_wrong_sheet', collector, {
        screenshotName: '06b_quiz_wrong_sheet',
        isOverlayActive: true,
      });
      await wrongNextBtn.click();

      // Q4 (cloze_choice + bar chart + KaTeX) -> Audit & capture bar chart!
      await expect(page.getByText('4 / 7')).toBeVisible();
      await expect(page.locator('svg[role="img"]').first()).toBeVisible();

      await auditScreen(page, vp, '05b_quiz_bar_chart', collector, {
        screenshotName: '05b_quiz_bar',
        mobileOnlyScreenshot: true,
        expectLargeSvgSelector: 'svg[role="img"]',
      });

      // Complete Q4 (select first option in option picker for blank 1, then 触媒Y for blank 2)
      await page
        .locator('div.rounded-2xl.bg-elevated .grid button')
        .first()
        .click();
      await page.locator('main button').filter({ hasText: '触媒Y' }).first().click();
      await page.getByRole('button', { name: '解答を確定する' }).click();
      await page.getByRole('button', { name: /迷った/ }).click();

      // Complete Q5 (ordering): tap 3 remaining pool items in order
      await expect(page.getByText('5 / 7')).toBeVisible();
      for (let k = 0; k < 3; k += 1) {
        await page.locator('button').filter({ hasText: '＋追加' }).first().click();
      }
      await page.getByRole('button', { name: '解答を確定する' }).click();
      // Could be Good or Again depending on deterministic shuffle
      const q5NextBtn = page.locator('section[aria-label="解説ボトムシート"] button').filter({
        hasText: /できた|次へ進む/,
      });
      await q5NextBtn.first().click();

      // Complete Q6 (matching): pair each left button with a right button
      await expect(page.getByText('6 / 7')).toBeVisible();
      const leftPairs = [
        { left: '0次反応', right: '縦軸' },
        { left: '1次反応', right: 'ln' },
        { left: '2次反応', right: '1/' },
      ];
      for (const pair of leftPairs) {
        await page.locator('button').filter({ hasText: pair.left }).first().click();
        // Pick first unpaired right card (has dashed placeholder box)
        const rightCards = page.locator('main button').filter({ hasText: '縦軸' });
        const count = await rightCards.count();
        for (let rIdx = 0; rIdx < count; rIdx += 1) {
          const btn = rightCards.nth(rIdx);
          const hasEmptyBox = (await btn.locator('span.border-dashed').count()) > 0;
          if (hasEmptyBox) {
            await btn.click();
            break;
          }
        }
      }
      await page.getByRole('button', { name: '解答を確定する' }).click();
      const q6NextBtn = page.locator('section[aria-label="解説ボトムシート"] button').filter({
        hasText: /できた|次へ進む/,
      });
      await q6NextBtn.first().click();

      // Complete Q7 (short_recall)
      await expect(page.getByText('7 / 7')).toBeVisible();
      await page.getByRole('button', { name: '模範解答を表示' }).click();
      await page.getByRole('button', { name: /合っていた/ }).click();
      await page.getByRole('button', { name: /楽勝/ }).click();

      // ------------------------------------------------------------------
      // 07. Celebration Result Screen
      // ------------------------------------------------------------------
      await expect(page.getByText('今回の演習ふりかえり')).toBeVisible({ timeout: 10_000 });
      await auditScreen(page, vp, '07_result', collector, {
        screenshotName: '07_result',
        mobileOnlyScreenshot: true,
      });

      // Return Home — Q3 was answered WRONG intentionally, so Today's Review must IMMEDIATELY reflect >= 1 due item!
      await page.getByRole('button', { name: 'ホームへ' }).click();
      await expect(page.getByText('今日のミッション')).toBeVisible();
      await expect(page.getByText('今日の復習はありません')).toHaveCount(0);
      await expect(page.getByText(/復習待ちが/)).toBeVisible();

      // Verify ReviewHub immediately lists missed Q3 under "今日" with 0% retrievability and NO "直近ミス" tab
      await navClick('復習');
      await expect(page.getByRole('tab', { name: /直近ミス/ })).toHaveCount(0);
      await expect(page.getByText('今日の復習はありません')).toHaveCount(0);
      await expect(page.getByText('定着率 0%').first()).toBeVisible();
      await navClick('ホーム');

      // Enrich FSRS timestamps + past-day heatmap stats for rich ReviewHub & Analytics states
      await enrichHistoryForReviewAndHeatmap(page);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });

      // Re-capture enriched Home Screen (now with active daily ring, streak & 7-day bars!)
      await auditScreen(page, vp, '01b_home_active', collector, {
        screenshotName: '01_home',
      });

      // ------------------------------------------------------------------
      // 08. Review Hub (易しい順 / 期限順 + Slim 2-Button Cards)
      // ------------------------------------------------------------------
      await navClick('復習');
      await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
      await expect(page.getByRole('tab', { name: /直近ミス/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '易しい順', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '期限順', exact: true })).toBeVisible();
      await expect(page.getByText(/定着率 \d+%/).first()).toBeVisible();

      await auditScreen(page, vp, '08_review_hub', collector, {
        screenshotName: '08_review_hub',
        mobileOnlyScreenshot: true,
      });

      await auditScreen(page, vp, '08b_review_hub_cards', collector, {
        screenshotName: '08b_review_hub_cards',
        mobileOnlyScreenshot: true,
        scrollToTopBeforeShot: false,
        scrollSelectorBeforeShot: 'article.card-editorial',
      });

      // Test switching to 期限順 & back to 易しい順
      await page.getByRole('button', { name: '期限順', exact: true }).click();
      await waitForUiSettled(page);
      await page.getByRole('button', { name: '易しい順', exact: true }).click();
      await waitForUiSettled(page);

      // Test Multi-Select Weakness-Sorted Theme Sheet (<= 8 themes: search bar MUST be hidden)
      const themeTrigger = page.getByTestId('review-theme-trigger');
      await expect(themeTrigger).toContainText(/すべてのテーマ \(\d+\)/);
      await themeTrigger.click();
      const themeSheet = page.getByTestId('review-theme-sheet');
      await expect(themeSheet).toBeVisible();
      await expect(page.getByTestId('review-theme-search')).toHaveCount(0);

      await auditScreen(page, vp, '08c_review_theme_sheet', collector, {
        screenshotName: '08c_review_theme_sheet',
        isOverlayActive: true,
      });

      const themeOptions = themeSheet.getByTestId('review-theme-option');
      const optionCount = await themeOptions.count();
      expect(optionCount).toBeGreaterThanOrEqual(2);
      await themeOptions.nth(0).click();
      await themeOptions.nth(1).click();
      await themeSheet.getByRole('button', { name: '適用' }).click();
      await expect(themeSheet).toBeHidden();
      await expect(themeTrigger).toContainText('2テーマ選択中');

      // Re-open, clear all & apply -> returns to all themes
      await themeTrigger.click();
      await expect(themeSheet).toBeVisible();
      await themeSheet.getByRole('button', { name: 'すべて解除' }).click();
      await themeSheet.getByRole('button', { name: '適用' }).click();
      await expect(themeSheet).toBeHidden();
      await expect(themeTrigger).toContainText(/すべてのテーマ \(\d+\)/);

      // Re-open and close safely via Escape key
      await themeTrigger.click();
      await expect(themeSheet).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(themeSheet).toBeHidden();

      // ------------------------------------------------------------------
      // 11b. Question Editor Modal (opened from ReviewHub card […] menu)
      // ------------------------------------------------------------------
      await page.getByRole('button', { name: 'その他の操作を開く' }).first().click();
      await page.getByRole('button', { name: '問題を編集' }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('問題の編集')).toBeVisible();

      await auditScreen(page, vp, '11b_question_editor_edit', collector, {
        screenshotName: '11b_question_editor',
        mobileOnlyScreenshot: true,
        isOverlayActive: true,
      });

      // Switch to Preview tab inside QuestionEditorModal
      await page.getByRole('button', { name: 'プレビュー', exact: true }).click();
      await waitForUiSettled(page);
      await auditScreen(page, vp, '11b_question_editor_preview', collector, {
        isOverlayActive: true,
      });

      await page.getByRole('button', { name: '編集モーダルを閉じる' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // ------------------------------------------------------------------
      // 09. Analytics Screen (View-Only: GitHub Grass Heatmap + Theme & Book Summary)
      // ------------------------------------------------------------------
      await navClick('分析');
      await expect(page.getByRole('heading', { name: '分析・ツール' })).toBeVisible();
      await expect(page.getByText('学習カレンダー（直近16週間）')).toBeVisible();
      await expect(page.getByText('テーマ別の弱点')).toBeVisible();
      // View-only verification: zero quiz launch buttons or tap hint on Analytics
      await expect(page.getByText(/弱点集中演習/)).toHaveCount(0);
      await expect(page.getByText('タップして苦手なテーマだけ演習できます')).toHaveCount(0);
      // Single-book subtraction principle: book filter dropdown must NOT render when <= 1 active book
      await expect(page.getByTestId('weakness-book-filter')).toHaveCount(0);

      await auditScreen(page, vp, '09_analytics_top', collector, {
        screenshotName: '09_analytics',
      });

      await auditScreen(page, vp, '09b_analytics_weakness', collector, {
        screenshotName: '09b_analytics_weakness',
        mobileOnlyScreenshot: true,
        scrollToTopBeforeShot: false,
        scrollSelectorBeforeShot: 'text=テーマ別の弱点',
      });

      // Verify Analytics theme row tap seamlessly opens ReviewHub with that theme pre-selected (zero empty state)
      const firstWeakThemeRow = page.getByTestId('theme-weakness-row').first();
      const tappedThemeText = (
        await firstWeakThemeRow.locator('div').first().innerText()
      ).trim();
      await firstWeakThemeRow.click();
      await waitForUiSettled(page);
      await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
      await expect(page.getByTestId('review-theme-trigger')).toContainText(tappedThemeText);
      await expect(page.locator('main article.card-editorial').first()).toBeVisible();
      await navClick('分析');
      await expect(page.getByRole('heading', { name: '分析・ツール' })).toBeVisible();

      // ------------------------------------------------------------------
      // 10. Unified Material Import Screen ("教材を追加" — Single Pipeline)
      // ------------------------------------------------------------------
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('main').getByRole('button', { name: /教材を追加/ }).click();
      await expect(page.getByRole('heading', { name: '教材を追加' })).toBeVisible();

      await auditScreen(page, vp, '10a_material_import', collector, {
        screenshotName: '10_workflow',
      });

      // ------------------------------------------------------------------
      // 10b. Dedicated Guide Screen (5 Chapters + Auto Question Count Prompt + Q&A)
      // ------------------------------------------------------------------
      await page.getByRole('button', { name: /作り方ガイドを見る/ }).click();
      await expect(page.getByRole('heading', { name: '使い方ガイド' })).toBeVisible();
      await expect(page.getByText('第1章: 教材の作り方と取り込み')).toBeVisible();
      await expect(page.getByRole('radio', { name: 'おまかせ' })).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('button', { name: /プロンプトをコピー/ })).toBeVisible();

      await auditScreen(page, vp, '10b_guide_materials', collector, {
        screenshotName: '10b_guide_materials',
      });

      await page.getByRole('tab', { name: /5\. よくある質問/ }).click();
      await expect(page.getByText('第5章: よくある質問（Q&A）')).toBeVisible();
      await auditScreen(page, vp, '10c_guide_faq', collector, {
        screenshotName: '10c_guide_faq',
        mobileOnlyScreenshot: true,
      });

      // Return to Material Import Screen via back button
      await page.getByRole('button', { name: '前の画面に戻る' }).click();
      await expect(page.getByRole('heading', { name: '教材を追加' })).toBeVisible();

      // ------------------------------------------------------------------
      // 11a0. Import Confirm Modal — Verified 5/5 Independent Audit Badge
      // ------------------------------------------------------------------
      await page.locator('#workflow-paste-area').fill(SAMPLE_AUDITED_UNIT_JSON);
      await page.getByRole('button', { name: '確認して取り込む' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('独立査読・品質チェック済み（5 / 5 合格）')).toBeVisible();

      await auditScreen(page, vp, '11a0_import_modal_audited', collector, {
        screenshotName: '11a0_import_modal_audited',
        mobileOnlyScreenshot: true,
        isOverlayActive: true,
      });
      await page.getByRole('button', { name: 'モーダルを閉じる' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // ------------------------------------------------------------------
      // 11a. Import Quality Gate Modal (Bad Question JSON -> Score, Auto-Fix, Patch UI)
      // ------------------------------------------------------------------
      await page.locator('#workflow-paste-area').fill(SAMPLE_BAD_UNIT_JSON);
      await page.getByRole('button', { name: '確認して取り込む' }).click();

      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('自動品質チェック結果')).toBeVisible();
      await expect(page.getByRole('button', { name: /ワンタップ自動修復/ })).toBeVisible();

      await auditScreen(page, vp, '11a_import_modal_bad_unit', collector, {
        screenshotName: '11a_import_modal',
        mobileOnlyScreenshot: true,
        isOverlayActive: true,
      });

      // Verify 1-Tap Auto-Fix & Patch UI are interactive
      await page.getByRole('button', { name: /ワンタップ自動修復/ }).click();
      await waitForUiSettled(page);
      // Scroll inside modal to show Pinpoint Repair Prompt & Patch JSON Auto-Replace UI
      await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]');
        const scroller = dialog?.querySelector('.overflow-y-auto');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
      await waitForUiSettled(page);
      await auditScreen(page, vp, '11a2_import_modal_patch_ui', collector, {
        screenshotName: '11a2_import_modal_patch',
        mobileOnlyScreenshot: true,
        isOverlayActive: true,
      });
      await page.getByRole('button', { name: 'モーダルを閉じる' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // ------------------------------------------------------------------
      // 12. Settings Screen (All 3 Tabs: 学習・表示 / 同期・データ + QR / 教材管理)
      // ------------------------------------------------------------------
      await navClick('分析');
      await page.getByRole('button', { name: /設定・同期/ }).click();
      await expect(page.getByRole('heading', { name: '設定', exact: true })).toBeVisible();

      // Tab 1: 学習・表示 (+ App Version visible)
      await expect(page.getByText(/アプリバージョン: v3\.4/)).toBeVisible();
      await expect(
        page.getByRole('button', { name: '最新バージョンを確認・再読み込み' }),
      ).toBeVisible();
      await auditScreen(page, vp, '12a_settings_learning', collector, {
        screenshotName: '12a_settings_learning',
      });

      // Tab 3: 教材管理
      await page.getByRole('tab', { name: '教材管理' }).click();
      await expect(page.getByText(/登録中の教材/)).toBeVisible();
      await auditScreen(page, vp, '12c_settings_materials', collector, {
        screenshotName: '12c_settings_materials',
        mobileOnlyScreenshot: true,
      });

      // Tab 2: 同期・データ (GitHub Split Sync + Bidirectional Offline SVG QR Expanded)
      await page.getByRole('tab', { name: '同期・データ' }).click();
      await expect(page.getByText('クラウド同期（スマホ ⇄ PC）')).toBeVisible();
      await page.getByRole('button', { name: /GitHub 非公開リポジトリ/ }).click();
      await page.locator('#sync-pat-input').fill('github_pat_visual_qa_demo_token_0123456789');
      await page.getByPlaceholder('your-github-id').fill('demo-studyshelf');
      await page.getByPlaceholder('studyshelf-sync-data').fill('studyshelf-sync-private');

      await page.getByLabel('暗号化用の合言葉').fill('demo-pass-2026');
      await page.getByRole('button', { name: '引き継ぎコード＆QRを作成' }).click();

      await expect(page.getByLabel('生成された暗号化引き継ぎコード')).toBeVisible({
        timeout: 10_000,
      });

      await auditScreen(page, vp, '12b_settings_sync_qr_light', collector, {
        screenshotName: '12_settings_qr',
        scrollToTopBeforeShot: false,
        scrollSelectorBeforeShot: 'text=スマホ ⇄ PC 同期設定の引き継ぎ',
        expectLargeSvgSelector: 'svg[aria-label*="QR"]',
      });

      // Audit Progress-Only Reset 2-Step Confirmation Modal
      await page.getByRole('button', { name: '学習記録のみリセット' }).click();
      await expect(page.getByRole('dialog', { name: '学習記録リセットの確認' })).toBeVisible();
      await auditScreen(page, vp, '12d_settings_reset_dialog', collector, {
        isOverlayActive: true,
      });
      await page.getByRole('button', { name: 'キャンセル' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // ------------------------------------------------------------------
      // DARK MODE AUDIT & SCREENSHOTS (4 Key Screens)
      // ------------------------------------------------------------------
      await page.getByRole('tab', { name: '学習・表示' }).click();
      await page.getByRole('button', { name: 'ダーク' }).click();
      await expect
        .poll(async () => page.evaluate(() => document.documentElement.classList.contains('dark')))
        .toBe(true);
      await waitForUiSettled(page);

      // Dark 1: Settings Sync + Offline QR Code
      await page.getByRole('tab', { name: '同期・データ' }).click();
      await waitForUiSettled(page);
      await auditScreen(page, vp, '13_dark_settings_qr', collector, {
        screenshotName: '13_dark_settings_qr',
        mobileOnlyScreenshot: true,
        scrollToTopBeforeShot: false,
        scrollSelectorBeforeShot: 'text=スマホ ⇄ PC 同期設定の引き継ぎ',
        expectLargeSvgSelector: 'svg[aria-label*="QR"]',
      });

      // Dark 2: Home Screen
      await navClick('ホーム');
      await expect(page.getByText('今日のミッション')).toBeVisible();
      await auditScreen(page, vp, '14_dark_home', collector, {
        screenshotName: '14_dark_home',
      });

      // Dark 3: Book Detail Screen
      await navClick('本棚');
      await page.locator('main').getByRole('button', { name: '開く', exact: true }).first().click();
      await expect(page.getByText(/次のランク/)).toBeVisible();
      await auditScreen(page, vp, '15_dark_book_detail', collector, {
        screenshotName: '15_dark_book_detail',
        mobileOnlyScreenshot: true,
      });

      // Dark 3b: ReviewHub Theme Selection Sheet (Dark Mode)
      await navClick('復習');
      await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
      await page.getByTestId('review-theme-trigger').click();
      await expect(page.getByTestId('review-theme-sheet')).toBeVisible();
      await auditScreen(page, vp, '15b_dark_review_theme_sheet', collector, {
        screenshotName: '15b_dark_review_theme_sheet',
        isOverlayActive: true,
      });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('review-theme-sheet')).toBeHidden();

      // Dark 4: Quiz + Seamless Explanation Bottom Sheet
      await navClick('本棚');
      await page.locator('main').getByRole('button', { name: '開く', exact: true }).first().click();
      await page.getByRole('button', { name: /演習\s*\(7問\)/ }).first().click();
      await expect(page.getByText('1 / 7')).toBeVisible();
      await page
        .locator('[role="radiogroup"] button')
        .filter({ hasText: '活性化エネルギーが低下し' })
        .first()
        .click();
      await expect(page.locator('section[aria-label="解説ボトムシート"]')).toBeVisible();

      await auditScreen(page, vp, '16_dark_quiz_sheet', collector, {
        screenshotName: '16_dark_quiz_sheet',
        mobileOnlyScreenshot: true,
        isOverlayActive: true,
      });

      // Clean up temporary PAT from localStorage inside test context
      await page.evaluate(() => localStorage.clear());
      await context.close();

      // Persist this viewport's audit results so multi-worker restarts never lose data
      const vpResults = allAuditResults.filter((r) => r.viewport.startsWith(vp.id));
      fs.writeFileSync(
        path.join(SCREENSHOT_DIR, `audit-${vp.id}.json`),
        JSON.stringify(vpResults, null, 2),
        'utf8',
      );
    });
  }

  // Extra Gate Suite: Empty State (0 books) & Heavy Data Scale (3 books, 150 questions, 40 themes, 36 reviews, multi-digit KPIs)
  test('Empty-state semantics & Heavy-data (multi-digit KPIs / 3 books / 40 themes / 36 reviews) audit at 360px & 1280px (Light + Dark)', async ({
    browser,
  }) => {
    const vp: ViewportSpec = {
      id: 'mobile_360',
      width: 360,
      height: 800,
      captureScreenshots: true,
    };
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      colorScheme: 'light',
    });
    const page = await context.newPage();
    const collector = await attachErrorCollector(page);

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });

    // 1. Soft-delete existing books to test realistic 0-book Empty State semantics (Gate 6)
    await page.evaluate(async () => {
      const now = Date.now();
      const openReq = indexedDB.open('StudyShelfStudioDB');
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        openReq.onsuccess = () => resolve(openReq.result);
        openReq.onerror = () => reject(openReq.error);
      });
      const tx = db.transaction(['books', 'units', 'reviewCards'], 'readwrite');
      const bookStore = tx.objectStore('books');
      const unitStore = tx.objectStore('units');
      const allBooks: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
        const r = bookStore.getAll();
        r.onsuccess = () => resolve(r.result as Array<Record<string, unknown>>);
        r.onerror = () => reject(r.error);
      });
      for (const b of allBooks) {
        bookStore.put({ ...b, deletedAt: now, updatedAt: now });
      }
      const allUnits: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
        const r = unitStore.getAll();
        r.onsuccess = () => resolve(r.result as Array<Record<string, unknown>>);
        r.onerror = () => reject(r.error);
      });
      for (const u of allUnits) {
        unitStore.put({ ...u, deletedAt: now, updatedAt: now });
      }
      tx.objectStore('reviewCards').clear();
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await page.reload({ waitUntil: 'networkidle' });
    await waitForUiSettled(page);

    // Home 0-book: Primary CTA inside first viewport
    const addBtn = page.locator('main').getByRole('button', { name: '教材を追加' }).first();
    await expect(addBtn).toBeVisible();
    const addBox = await addBtn.boundingBox();
    expect(addBox).not.toBeNull();
    expect(addBox!.y + addBox!.height).toBeLessThanOrEqual(vp.height);
    await auditScreen(page, vp, 'scale_empty_home_360', collector);

    // Review 0-book: No "完了！" or "素晴らしいペース"
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '復習' })
      .first()
      .click();
    await waitForUiSettled(page);
    const reviewEmptyText = await page.locator('main').innerText();
    expect(reviewEmptyText).not.toContain('完了！');
    expect(reviewEmptyText).not.toContain('素晴らしいペース');
    await auditScreen(page, vp, 'scale_empty_review_360', collector);

    // Analytics 0-book: Book filter must NOT render
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByTestId('weakness-book-filter')).toHaveCount(0);
    await auditScreen(page, vp, 'scale_empty_analytics_360', collector);

    // 2. Seed Heavy Data Scale: 3 books (with long formal titles), 10 units, 150 questions, 40 themes (incl. shared theme),
    //    36 due review cards, and multi-digit KPI dailyStats (12,345問 / 365日 / Lv.101・258,400 XP / 125時間40分 -> 125時間)
    await page.evaluate(async () => {
      const now = Date.now();
      const MS_DAY = 86_400_000;
      const openReq = indexedDB.open('StudyShelfStudioDB');
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        openReq.onsuccess = () => resolve(openReq.result);
        openReq.onerror = () => reject(openReq.error);
      });
      const tx = db.transaction(
        ['books', 'units', 'reviewCards', 'bookScores', 'dailyStats'],
        'readwrite',
      );
      const bookStore = tx.objectStore('books');
      const unitStore = tx.objectStore('units');
      const cardStore = tx.objectStore('reviewCards');
      const scoreStore = tx.objectStore('bookScores');
      const statStore = tx.objectStore('dailyStats');

      statStore.clear();
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const fmtDate = (d: Date) =>
        `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

      // 365 consecutive active days:
      // - totalAnswered = 364 * 33 + 333 = 12,345
      // - totalCorrect  = 364 * 29 + 308 = 10,864 (88%)
      // - totalXp       = 364 * 700 + 3,600 = 258,400 XP (Lv.101)
      // - totalStudyMs  = (125 * 60 + 40) * 60_000 = 452,400,000 ms (125時間40分 -> 125時間)
      const totalStudyMsTarget = (125 * 60 + 40) * 60_000;
      const perDayStudyMs = Math.floor(totalStudyMsTarget / 365);
      const todayStudyMs = totalStudyMsTarget - perDayStudyMs * 364;
      for (let daysAgo = 0; daysAgo < 365; daysAgo += 1) {
        const dt = new Date(now - daysAgo * MS_DAY);
        const isToday = daysAgo === 0;
        statStore.put({
          date: fmtDate(dt),
          questionsAnswered: isToday ? 333 : 33,
          correctCount: isToday ? 308 : 29,
          lecturesCompleted: daysAgo % 5 === 0 ? 1 : 0,
          xpEarned: isToday ? 3600 : 700,
          studyTimeMs: isToday ? todayStudyMs : perDayStudyMs,
          freezeUsed: false,
        });
      }

      const bookDefs = [
        {
          id: 'heavy_b1',
          title: 'ゼオライト科学と分子ふるい触媒の基礎・反応設計ハンドブック',
          short: 'ゼオライト科学',
          color: '#1D4ED8',
          unitCount: 4,
        },
        {
          id: 'heavy_b2',
          title: '物理化学と統計熱力学の応用問題集（上級演習編）',
          short: '統計熱力学',
          color: '#059669',
          unitCount: 3,
        },
        {
          id: 'heavy_b3',
          title: '錯体化学と光触媒反応の精密解析と応用実践',
          short: '錯体・光触媒',
          color: '#7C3AED',
          unitCount: 3,
        },
      ];

      let globalTagIdx = 0;
      let dueCounter = 0;
      for (const b of bookDefs) {
        bookStore.put({
          bookId: b.id,
          title: b.title,
          shortTitle: b.short,
          themeColor: b.color,
          structureType: 'chapter_unit',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        scoreStore.put({
          bookId: b.id,
          score: 420,
          tier: 'Gold',
          theta: 42,
          rd: 14,
          answeredCount: 15,
          uniqueSolvedIds: [],
          highDiffAttempts: 2,
          highDiffCorrect: 1,
          assessmentCount: 1,
          updatedAt: now,
        });

        for (let uIdx = 0; uIdx < b.unitCount; uIdx += 1) {
          const unitId = `${b.id}-u${uIdx + 1}`;
          const questions = [];
          for (let qIdx = 0; qIdx < 15; qIdx += 1) {
            const qId = `${unitId}-q${qIdx + 1}`;
            // Put a deliberate shared theme on uIdx=0, qIdx=0..1 of heavy_b1 and heavy_b2
            // so book-scoped weakness quiz launch can be verified strictly.
            const isShared = (b.id === 'heavy_b1' || b.id === 'heavy_b2') && uIdx === 0 && qIdx < 2;
            const tag = isShared
              ? '共通テーマ：速度論と平衡'
              : `テーマ${(globalTagIdx % 39) + 1}（${b.short}）`;
            if (!isShared) globalTagIdx += 1;
            questions.push({
              question_id: qId,
              difficulty: 30 + ((qIdx * 5) % 60),
              difficulty_band: qIdx < 5 ? 'basic' : qIdx < 11 ? 'standard' : 'advanced',
              discrimination: 1.0,
              type: 'single_choice',
              concept_tag: tag,
              prompt_html: `${b.short} 第${uIdx + 1}単元 Q${qIdx + 1}: 反応条件と平衡定数の関係を選べ。`,
              stimulus: null,
              payload: {
                choices: [
                  { id: 'A', text_html: '温度上昇で吸熱方向に移動する' },
                  { id: 'B', text_html: '触媒により平衡定数が変化する' },
                  { id: 'C', text_html: '圧力変化で常に左へ移動する' },
                  { id: 'D', text_html: '反応次数は化学量論係数と常に等しい' },
                ],
              },
              answer: 'A',
              explanation: {
                core: 'ルシャトリエの原理により吸熱方向へ移動する。',
                distractor_analysis: '触媒は速度のみを変える。',
                takeaway: '平衡定数は温度のみの関数。',
              },
              source_page: '12',
            });

            if (isShared || dueCounter < 36) {
              if (!isShared) dueCounter += 1;
              cardStore.put({
                questionId: qId,
                bookId: b.id,
                unitId,
                state: 2,
                stability: 1.5,
                difficulty: 5.5,
                elapsedDays: 2,
                scheduledDays: 1,
                reps: 2,
                lapses: isShared ? 2 : dueCounter % 3 === 0 ? 1 : 0,
                due: now - MS_DAY,
                lastReviewedAt: now - 2 * MS_DAY,
                masteredExcluded: false,
                totalAttempts: 4,
                totalCorrect: isShared ? 1 : dueCounter % 2 === 0 ? 2 : 1,
              });
            }
          }

          unitStore.put({
            unitId,
            bookId: b.id,
            updatedAt: now,
            deletedAt: null,
            data: {
              schema_version: '3.0.0',
              book: {
                book_id: b.id,
                title: b.title,
                short_title: b.short,
                theme_color: b.color,
                structure_type: 'chapter_unit',
              },
              part: null,
              chapter: {
                chapter_id: `${b.id}-ch${uIdx + 1}`,
                chapter_number: String(uIdx + 1),
                title: `第${uIdx + 1}章 基礎と応用`,
                order: uIdx + 1,
              },
              unit: {
                unit_id: unitId,
                unit_number: `${uIdx + 1}.1`,
                title: `単元${uIdx + 1} 原理と演習`,
                subtitle: '',
                order: 1,
                page_range: 'p.1-12',
                estimated_study_minutes: 10,
              },
              source_metrics: {
                source_pages: 12,
                estimated_char_count: 3000,
                key_concepts_count: 4,
                key_concepts: [],
                total_cards: 0,
                total_questions: 15,
                difficulty_summary: { min: 30, max: 85, avg: 55, bands: { basic: 5, standard: 6, advanced: 4 } },
                type_distribution: { single_choice: 15 },
              },
              lecture_cards: [],
              questions,
            },
          });
        }
      }

      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });

    // Gate 5a: ReviewHub heavy-data density (scrollHeight <= 4.5 * vh, cardHeight <= 240px)
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '復習' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByText(/復習待ち/).first()).toBeVisible();
    const reviewMetrics = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll<HTMLElement>('main article.card-editorial'));
      const maxCardH = cards.reduce((m, c) => Math.max(m, c.getBoundingClientRect().height), 0);
      return {
        scrollHeight: document.documentElement.scrollHeight,
        cardCount: cards.length,
        maxCardH,
      };
    });
    expect(reviewMetrics.cardCount).toBeLessThanOrEqual(10);
    expect(reviewMetrics.maxCardH).toBeLessThanOrEqual(240);
    expect(reviewMetrics.scrollHeight).toBeLessThanOrEqual(vp.height * 4.5);
    await auditScreen(page, vp, 'scale_heavy_review_360', collector);

    // Gate 5a-2: Heavy-data (>= 9 themes) Theme Sheet MUST show search bar, support multi-select OR union & clean quiz header
    const heavyThemeTrigger = page.getByTestId('review-theme-trigger');
    await heavyThemeTrigger.click();
    const heavyThemeSheet = page.getByTestId('review-theme-sheet');
    await expect(heavyThemeSheet).toBeVisible();
    const heavyThemeSearch = page.getByTestId('review-theme-search');
    await expect(heavyThemeSearch).toBeVisible();
    await auditScreen(page, vp, 'scale_heavy_review_theme_sheet_360', collector, {
      screenshotName: 'scale_heavy_review_theme_sheet',
      isOverlayActive: true,
    });

    // Search and select 2 themes, apply, and verify OR union + book-switch reconciliation + clean quiz title
    await heavyThemeSearch.fill('共通テーマ');
    await waitForUiSettled(page);
    await heavyThemeSheet.getByTestId('review-theme-option').first().click();
    await heavyThemeSearch.fill('');
    await waitForUiSettled(page);
    await heavyThemeSheet.getByTestId('review-theme-option').nth(1).click();
    await heavyThemeSheet.getByRole('button', { name: '適用' }).click();
    await expect(heavyThemeSheet).toBeHidden();
    await expect(heavyThemeTrigger).toContainText('2テーマ選択中');

    // Book switch reconciliation: switching to heavy_b3 (which lacks '共通テーマ') drops invalid selections cleanly
    await page.getByLabel('教材フィルタ').selectOption('heavy_b3');
    await waitForUiSettled(page);
    await expect(heavyThemeTrigger).toContainText(/すべてのテーマ \(\d+\)/);

    // Switch back to all books, select 2 themes, and launch review quiz to verify concise 1-line header
    await page.getByLabel('教材フィルタ').selectOption('all');
    await waitForUiSettled(page);
    await heavyThemeTrigger.click();
    await expect(heavyThemeSheet).toBeVisible();
    await heavyThemeSheet.getByTestId('review-theme-option').nth(0).click();
    await heavyThemeSheet.getByTestId('review-theme-option').nth(1).click();
    await heavyThemeSheet.getByRole('button', { name: '適用' }).click();
    await expect(heavyThemeTrigger).toContainText('2テーマ選択中');

    await page.getByRole('button', { name: /復習を始める（\d+問）/ }).click();
    await expect(page.locator('header h1')).toContainText('テーマ復習 (2テーマ)');
    await page.getByRole('button', { name: '演習を終了' }).click();
    await page.getByRole('button', { name: '終了する' }).click();
    await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
    await expect(page.getByTestId('review-theme-trigger')).toContainText(/すべてのテーマ \(\d+\)/);

    // Gate 5b: Analytics heavy-data (360px Light) — Multi-digit KPIs + Book Filter + 40 Themes
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByText('テーマ別の弱点')).toBeVisible();

    // Verify multi-digit KPI rendered strings
    const kpiStripText = await page.getByTestId('kpi-strip').innerText();
    expect(kpiStripText).toContain('12,345');
    expect(kpiStripText).toContain('365');
    expect(kpiStripText).toContain('Lv.');
    expect(kpiStripText).toContain('101');
    expect(kpiStripText).toContain('258,400 XP');
    expect(kpiStripText).toContain('125');
    expect(kpiStripText).toContain('時間');
    expect(kpiStripText).not.toContain('125時間40分');

    // Verify book filter dropdown is visible with 'すべての教材' default and formal titles
    const bookFilter = page.getByTestId('weakness-book-filter');
    await expect(bookFilter).toBeVisible();
    await expect(bookFilter).toHaveValue('all');
    const optionTexts = await bookFilter.locator('option').allInnerTexts();
    expect(optionTexts[0]).toBe('すべての教材');
    expect(optionTexts).toContain('ゼオライト科学と分子ふるい触媒の基礎・反応設計ハンドブック');
    expect(optionTexts).toContain('物理化学と統計熱力学の応用問題集（上級演習編）');
    expect(optionTexts).toContain('錯体化学と光触媒反応の精密解析と応用実践');

    // Capture Light 360px heavy analytics (top + weakness card)
    await auditScreen(page, vp, 'scale_heavy_analytics_light_360', collector, {
      screenshotName: 'scale_heavy_analytics_light',
    });
    await auditScreen(page, vp, 'scale_heavy_analytics_weakness_360', collector, {
      screenshotName: 'scale_heavy_analytics_weakness',
      scrollToTopBeforeShot: false,
      scrollSelectorBeforeShot: '[data-testid="theme-weakness-card"]',
    });

    const weaknessCardHeight = await page.evaluate(() => {
      const sec = document.querySelector<HTMLElement>('[data-testid="theme-weakness-card"]');
      return sec ? sec.getBoundingClientRect().height : 0;
    });
    expect(weaknessCardHeight).toBeGreaterThan(0);
    expect(weaknessCardHeight).toBeLessThanOrEqual(680);

    // Test interactive book filtering: expand themes -> switch book -> verify collapse reset, count update, search persistence, and scoped quiz launch
    const expandAllBtn = page
      .getByTestId('theme-weakness-card')
      .getByRole('button', { name: /すべて見る/ });
    if (await expandAllBtn.isVisible()) {
      await expandAllBtn.click();
      await waitForUiSettled(page);
      await expect(
        page.getByTestId('theme-weakness-card').getByRole('button', { name: '上位5件に戻す' }),
      ).toBeVisible();
    }

    // Read all-books shared theme question count (view-only row, should be 4問: 2 from heavy_b1 + 2 from heavy_b2)
    await expect(page.getByText(/弱点集中演習/)).toHaveCount(0);
    await expect(page.getByText('タップして苦手なテーマだけ演習できます')).toHaveCount(0);
    const sharedThemeRowAll = page
      .getByTestId('theme-weakness-card')
      .getByTestId('theme-weakness-row')
      .filter({ hasText: '共通テーマ：速度論と平衡' })
      .first();
    await expect(sharedThemeRowAll).toContainText('4問');

    // Switch book filter to heavy_b1 -> collapse resets, shared theme shows ONLY 2問 (heavy_b1 only)
    await bookFilter.selectOption('heavy_b1');
    await waitForUiSettled(page);
    await expect(
      page.getByTestId('theme-weakness-card').getByRole('button', { name: '上位5件に戻す' }),
    ).toHaveCount(0);
    const sharedThemeRowB1 = page
      .getByTestId('theme-weakness-card')
      .getByTestId('theme-weakness-row')
      .filter({ hasText: '共通テーマ：速度論と平衡' })
      .first();
    await expect(sharedThemeRowB1).toContainText('2問');

    // Search persistence: even if a filtered book has <= 8 themes, search box remains visible while query is entered
    await bookFilter.selectOption('all');
    await waitForUiSettled(page);
    const themeSearchInput = page.getByLabel('テーマを検索');
    await expect(themeSearchInput).toBeVisible();
    await themeSearchInput.fill('共通テーマ');
    await waitForUiSettled(page);
    await bookFilter.selectOption('heavy_b2');
    await waitForUiSettled(page);
    await expect(page.getByLabel('テーマを検索')).toBeVisible();
    await expect(
      page
        .getByTestId('theme-weakness-card')
        .getByTestId('theme-weakness-row')
        .filter({ hasText: '共通テーマ：速度論と平衡' })
        .first(),
    ).toContainText('2問');

    // Tapping a theme row while heavy_b2 is filtered hands off both bookId='heavy_b2' and that theme to ReviewHub (due > 0 -> '今日')
    await page
      .getByTestId('theme-weakness-card')
      .getByTestId('theme-weakness-row')
      .filter({ hasText: '共通テーマ：速度論と平衡' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
    await expect(page.getByLabel('教材フィルタ')).toHaveValue('heavy_b2');
    await expect(page.getByTestId('review-theme-trigger')).toContainText('共通テーマ：速度論と平衡');
    await expect(page.getByRole('tab', { name: /今日/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('main article.card-editorial')).toHaveCount(2);

    // Return to Analytics, tap an unattempted theme (due === 0) -> auto-switches to 'すべて' tab (zero empty screen!)
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);
    await page.getByRole('tab', { name: /未演習/ }).click();
    await waitForUiSettled(page);
    const firstUnattemptedRow = page
      .getByTestId('theme-weakness-card')
      .getByTestId('theme-weakness-row')
      .first();
    const unattemptedTag = (
      await firstUnattemptedRow.locator('div').first().innerText()
    ).trim();
    await firstUnattemptedRow.click();
    await waitForUiSettled(page);
    await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
    await expect(page.getByTestId('review-theme-trigger')).toContainText(unattemptedTag);
    await expect(page.getByRole('tab', { name: /すべて/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('main article.card-editorial').first()).toBeVisible();

    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);

    // Verify 99時間59分 (worst-case 2-part duration width) also passes 360px single-line KPI audit!
    await page.evaluate(async () => {
      const openReq = indexedDB.open('StudyShelfStudioDB');
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        openReq.onsuccess = () => resolve(openReq.result);
        openReq.onerror = () => reject(openReq.error);
      });
      const tx = db.transaction(['dailyStats'], 'readwrite');
      const store = tx.objectStore('dailyStats');
      const all: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
        req.onerror = () => reject(req.error);
      });
      const targetMs = (99 * 60 + 59) * 60_000;
      all.forEach((rec, i) => {
        store.put({ ...rec, studyTimeMs: i === 0 ? targetMs : 0 });
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByTestId('kpi-strip')).toContainText('99');
    await expect(page.getByTestId('kpi-strip')).toContainText('59');
    await auditScreen(page, vp, 'scale_heavy_analytics_99h59m_360', collector);

    // Restore 125時間40分 -> 125時間 for Dark & Desktop screenshots
    await page.evaluate(async () => {
      const openReq = indexedDB.open('StudyShelfStudioDB');
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        openReq.onsuccess = () => resolve(openReq.result);
        openReq.onerror = () => reject(openReq.error);
      });
      const tx = db.transaction(['dailyStats'], 'readwrite');
      const store = tx.objectStore('dailyStats');
      const all: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
        req.onerror = () => reject(req.error);
      });
      const targetMs = (125 * 60 + 40) * 60_000;
      all.forEach((rec, i) => {
        store.put({ ...rec, studyTimeMs: i === 0 ? targetMs : 0 });
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByTestId('kpi-strip')).toContainText('125');

    // Switch to Dark Mode on 360px and audit + capture heavy analytics
    await page.getByRole('button', { name: /設定・同期/ }).click();
    await waitForUiSettled(page);
    await page.getByRole('button', { name: 'ダーク' }).click();
    await expect
      .poll(async () => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(true);
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '分析' })
      .first()
      .click();
    await waitForUiSettled(page);
    await auditScreen(page, vp, 'scale_heavy_analytics_dark_360', collector, {
      screenshotName: 'scale_heavy_analytics_dark',
    });

    // Resize to Desktop 1280x800 (Dark then Light) and audit + capture heavy analytics
    const desktopVp: ViewportSpec = {
      id: 'desktop_1280',
      width: 1280,
      height: 800,
      captureScreenshots: true,
    };
    await page.setViewportSize({ width: 1280, height: 800 });
    await waitForUiSettled(page);
    await auditScreen(page, desktopVp, 'scale_heavy_analytics_dark_1280', collector, {
      screenshotName: 'scale_heavy_analytics_dark',
    });

    await page.getByRole('button', { name: /設定・同期/ }).click();
    await waitForUiSettled(page);
    await page.getByRole('button', { name: 'ライト' }).click();
    await expect
      .poll(async () => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(false);
    await page
      .locator('aside[aria-label="メインナビゲーション"] button')
      .filter({ hasText: '分析・ツール' })
      .first()
      .click();
    await waitForUiSettled(page);
    await auditScreen(page, desktopVp, 'scale_heavy_analytics_light_1280', collector, {
      screenshotName: 'scale_heavy_analytics_light',
    });

    // Verify auto-fallback to 'all' when currently selected book is soft-deleted,
    // and dropdown disappears completely once <= 1 active book remains
    await page.getByTestId('weakness-book-filter').selectOption('heavy_b3');
    await expect(page.getByTestId('weakness-book-filter')).toHaveValue('heavy_b3');
    await page.evaluate(async () => {
      const now = Date.now();
      const openReq = indexedDB.open('StudyShelfStudioDB');
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        openReq.onsuccess = () => resolve(openReq.result);
        openReq.onerror = () => reject(openReq.error);
      });
      const tx = db.transaction(['books'], 'readwrite');
      const bookStore = tx.objectStore('books');
      const b3: Record<string, unknown> | undefined = await new Promise((resolve, reject) => {
        const r = bookStore.get('heavy_b3');
        r.onsuccess = () => resolve(r.result as Record<string, unknown> | undefined);
        r.onerror = () => reject(r.error);
      });
      if (b3) {
        bookStore.put({ ...b3, deletedAt: now, updatedAt: now });
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page
      .locator('aside[aria-label="メインナビゲーション"] button')
      .filter({ hasText: '分析・ツール' })
      .first()
      .click();
    await waitForUiSettled(page);
    await expect(page.getByTestId('weakness-book-filter')).toHaveValue('all', { timeout: 5_000 });
    const remainingOptions = await page
      .getByTestId('weakness-book-filter')
      .locator('option')
      .allInnerTexts();
    expect(remainingOptions).toHaveLength(3); // 'すべての教材' + 2 remaining books

    // Gate 5c: BookDetail on heavy book with p.1-12 raw page_range -> zero p.p.1-12!
    await page.setViewportSize({ width: 360, height: 800 });
    await waitForUiSettled(page);
    await page
      .locator('nav[aria-label="ボトムナビゲーション"] button')
      .filter({ hasText: '本棚' })
      .first()
      .click();
    await waitForUiSettled(page);
    await page.locator('main').getByRole('button', { name: '開く', exact: true }).first().click();
    await waitForUiSettled(page);
    await auditScreen(page, vp, 'scale_heavy_book_detail_360', collector);

    await context.close();
  });

  test.afterAll(() => {
    // Merge all per-viewport audit files (handles worker restarts cleanly)
    const mergedResults: ScreenAuditMetrics[] = [];
    for (const vp of VIEWPORTS) {
      const f = path.join(SCREENSHOT_DIR, `audit-${vp.id}.json`);
      if (fs.existsSync(f)) {
        const parsed = JSON.parse(fs.readFileSync(f, 'utf8')) as ScreenAuditMetrics[];
        mergedResults.push(...parsed);
      } else {
        mergedResults.push(...allAuditResults.filter((r) => r.viewport.startsWith(vp.id)));
      }
    }
    // Include scale tests if not already present
    for (const r of allAuditResults) {
      if (r.screen.startsWith('scale_') && !mergedResults.some((m) => m.screen === r.screen)) {
        mergedResults.push(r);
      }
    }

    // Write machine-readable audit report
    const reportPath = path.join(SCREENSHOT_DIR, 'audit-report.json');
    const summary = {
      generatedAt: new Date().toISOString(),
      totalChecks: mergedResults.length,
      totals: {
        horizontalOverflowCount: mergedResults.filter((r) => r.horizontalOverflowPx > 0).length,
        buttonOverlapCount: mergedResults.reduce((s, r) => s + r.buttonOverlaps.length, 0),
        bottomNavOcclusionCount: mergedResults.reduce(
          (s, r) => s + r.bottomNavOcclusions.length,
          0,
        ),
        smallTouchTargetCount: mergedResults.reduce(
          (s, r) => s + r.smallTouchTargets.length,
          0,
        ),
        viewportClippedCount: mergedResults.reduce(
          (s, r) => s + r.viewportClippedElements.length,
          0,
        ),
        forbiddenCopyCount: mergedResults.reduce(
          (s, r) => s + (r.forbiddenCopyHits?.length ?? 0),
          0,
        ),
        buttonTruncationCount: mergedResults.reduce(
          (s, r) => s + (r.buttonTruncationHits?.length ?? 0),
          0,
        ),
        tabWidthViolationCount: mergedResults.reduce(
          (s, r) => s + (r.tabWidthViolations?.length ?? 0),
          0,
        ),
        contrastViolationCount: mergedResults.reduce(
          (s, r) => s + (r.contrastViolations?.length ?? 0),
          0,
        ),
        heatmapViolationCount: mergedResults.reduce(
          (s, r) => s + (r.heatmapViolations?.length ?? 0),
          0,
        ),
        kpiViolationCount: mergedResults.reduce(
          (s, r) => s + (r.kpiViolations?.length ?? 0),
          0,
        ),
        katexErrorCount: mergedResults.reduce((s, r) => s + r.katexErrors, 0),
        brokenSvgCount: mergedResults.reduce((s, r) => s + r.brokenSvgs.length, 0),
        consoleErrorCount: mergedResults.reduce((s, r) => s + r.consoleErrors.length, 0),
        pageErrorCount: mergedResults.reduce((s, r) => s + r.pageErrors.length, 0),
        unhandledRejectionCount: mergedResults.reduce(
          (s, r) => s + r.unhandledRejections.length,
          0,
        ),
      },
      results: mergedResults,
    };

    fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2), 'utf8');

    // Assert ZERO violations across every mechanical Layer 3 + Plan 5.2 criterion
    const failures: string[] = [];
    for (const r of mergedResults) {
      const tag = `[${r.viewport} :: ${r.screen}]`;
      if (r.horizontalOverflowPx > 0) {
        failures.push(`${tag} Horizontal overflow: +${r.horizontalOverflowPx}px`);
      }
      for (const item of r.buttonOverlaps) {
        failures.push(`${tag} Overlap: ${item}`);
      }
      for (const item of r.bottomNavOcclusions) {
        failures.push(`${tag} BottomNav occlusion: ${item}`);
      }
      for (const item of r.smallTouchTargets) {
        failures.push(`${tag} Touch target <44px: ${item}`);
      }
      for (const item of r.viewportClippedElements) {
        failures.push(`${tag} Viewport clipped: ${item}`);
      }
      for (const item of r.forbiddenCopyHits ?? []) {
        failures.push(`${tag} Forbidden copy: ${item}`);
      }
      for (const item of r.buttonTruncationHits ?? []) {
        failures.push(`${tag} Button truncation: ${item}`);
      }
      for (const item of r.tabWidthViolations ?? []) {
        failures.push(`${tag} Tab width/clip: ${item}`);
      }
      for (const item of r.contrastViolations ?? []) {
        failures.push(`${tag} Contrast: ${item}`);
      }
      for (const item of r.heatmapViolations ?? []) {
        failures.push(`${tag} Heatmap: ${item}`);
      }
      for (const item of r.kpiViolations ?? []) {
        failures.push(`${tag} KPI: ${item}`);
      }
      if (r.katexErrors > 0) {
        failures.push(`${tag} KaTeX errors: ${r.katexErrors}`);
      }
      for (const item of r.brokenSvgs) {
        failures.push(`${tag} Broken SVG: ${item}`);
      }
      for (const item of r.consoleErrors) {
        failures.push(`${tag} console.error: ${item}`);
      }
      for (const item of r.pageErrors) {
        failures.push(`${tag} pageerror: ${item}`);
      }
      for (const item of r.unhandledRejections) {
        failures.push(`${tag} unhandledrejection: ${item}`);
      }
    }

    if (failures.length > 0) {
      const preview = failures.slice(0, 40).join('\n  - ');
      throw new Error(
        `Layer 3 Mechanical Visual QA failed with ${failures.length} violation(s) (full details in qa_screenshots/audit-report.json):\n  - ${preview}`,
      );
    }
  });
});

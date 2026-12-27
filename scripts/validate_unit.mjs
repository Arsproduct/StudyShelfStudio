#!/usr/bin/env node
// StudyShelf Studio Unit Validator & Auto-Fixer CLI
// Shares pure TypeScript schema, sanitizer, v2 migration, and question linter from src/domain/.
// Usage:
//   node scripts/validate_unit.mjs <file.json> [more.json...] [--fix] [--json]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'tsx/esm/api';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function printUsage() {
  console.log(
    [
      'StudyShelf Studio Unit Validator CLI (v3.0.0 / v2.0.0)',
      '',
      'Usage:',
      '  node scripts/validate_unit.mjs <file.json> [file2.json ...] [--fix] [--require-audit] [--json]',
      '',
      'Options:',
      '  --fix            Auto-fix safe issues (上図/上表, page_range/source_page, difficulty_band, source_metrics, unsafe HTML/SVG) and save',
      '  --require-audit  Require completed Stage 3 independent blind quality_audit (all 5 checks passed)',
      '  --json           Output machine-readable JSON report',
      '  --help           Show this help message',
    ].join('\n'),
  );
}

function parseCliArgs(argv) {
  const files = [];
  let fix = false;
  let requireAudit = false;
  let json = false;
  let help = false;

  for (const arg of argv) {
    if (arg === '--fix') {
      fix = true;
    } else if (arg === '--require-audit') {
      requireAudit = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      files.push(arg);
    }
  }

  return { files, fix, requireAudit, json, help };
}

const DANGEROUS_HTML_RE =
  /<\s*(?:script|iframe|object|embed|applet|form|style|foreignobject)\b|\bon[a-z]+\s*=|\b(?:javascript|vbscript)\s*:|\bdata\s*:\s*text\/html/i;

function checkSecurityIssues(unit, sanitizeHtmlPreservingMath, sanitizeSvg) {
  const securityIssues = [];

  const inspectHtml = (value, location) => {
    if (typeof value !== 'string' || !value) return;
    if (DANGEROUS_HTML_RE.test(value)) {
      const sanitized = sanitizeHtmlPreservingMath(value);
      if (sanitized !== value) {
        securityIssues.push({
          ruleId: 'unsafe_html',
          severity: 'error',
          field: location,
          message: `${location} に危険なHTML/スクリプト構文が検出されました（--fix でサニタイズ可能）。`,
          autoFixable: true,
        });
      }
    }
  };

  const inspectStimulus = (stimulus, location) => {
    if (!stimulus || typeof stimulus !== 'object') return;
    if (stimulus.type === 'svg' && typeof stimulus.svg_html === 'string') {
      if (DANGEROUS_HTML_RE.test(stimulus.svg_html)) {
        const sanitized = sanitizeSvg(stimulus.svg_html);
        if (sanitized !== stimulus.svg_html) {
          securityIssues.push({
            ruleId: 'unsafe_svg',
            severity: 'error',
            field: `${location}.svg_html`,
            message: `${location}.svg_html に危険なSVG/スクリプト構文が検出されました（--fix でサニタイズ可能）。`,
            autoFixable: true,
          });
        }
      }
    }
  };

  for (const card of unit.lecture_cards) {
    inspectHtml(card.body_html, `lecture_cards[${card.card_id}].body_html`);
    inspectHtml(card.memory_hook ?? '', `lecture_cards[${card.card_id}].memory_hook`);
    if (card.micro_check) {
      inspectHtml(card.micro_check.question_html, `lecture_cards[${card.card_id}].micro_check.question_html`);
      inspectHtml(card.micro_check.feedback_html, `lecture_cards[${card.card_id}].micro_check.feedback_html`);
    }
    inspectStimulus(card.stimulus, `lecture_cards[${card.card_id}].stimulus`);
  }

  for (const q of unit.questions) {
    inspectHtml(q.prompt_html, `questions[${q.question_id}].prompt_html`);
    inspectHtml(q.explanation.core, `questions[${q.question_id}].explanation.core`);
    inspectHtml(q.explanation.distractor_analysis ?? '', `questions[${q.question_id}].explanation.distractor_analysis`);
    inspectHtml(q.explanation.takeaway ?? '', `questions[${q.question_id}].explanation.takeaway`);
    inspectStimulus(q.stimulus, `questions[${q.question_id}].stimulus`);

    if (q.type === 'single_choice' || q.type === 'multi_select') {
      q.payload.choices.forEach((c, idx) =>
        inspectHtml(c.text_html, `questions[${q.question_id}].payload.choices[${idx}]`),
      );
    } else if (q.type === 'true_false') {
      inspectHtml(q.payload.statement_html, `questions[${q.question_id}].payload.statement_html`);
      inspectHtml(q.payload.correction_html ?? '', `questions[${q.question_id}].payload.correction_html`);
    } else if (q.type === 'cloze_choice') {
      inspectHtml(q.payload.template_html, `questions[${q.question_id}].payload.template_html`);
    } else if (q.type === 'ordering') {
      q.payload.items.forEach((it, idx) =>
        inspectHtml(it.text_html, `questions[${q.question_id}].payload.items[${idx}]`),
      );
    } else if (q.type === 'matching') {
      q.payload.pairs.forEach((p, idx) => {
        inspectHtml(p.left_html, `questions[${q.question_id}].payload.pairs[${idx}].left_html`);
        inspectHtml(p.right_html, `questions[${q.question_id}].payload.pairs[${idx}].right_html`);
      });
    } else if (q.type === 'short_recall') {
      inspectHtml(q.payload.model_answer_html, `questions[${q.question_id}].payload.model_answer_html`);
    }
  }

  return securityIssues;
}

function sanitizeUnitMarkupInPlace(unit, sanitizeHtmlPreservingMath, sanitizeSvg) {
  const applied = [];

  const cleanHtml = (val, location) => {
    if (typeof val !== 'string' || !val || !DANGEROUS_HTML_RE.test(val)) return val;
    const next = sanitizeHtmlPreservingMath(val);
    if (next !== val) {
      applied.push({
        ruleId: 'unsafe_html',
        target: location,
        description: `${location}: 危険なHTML構文をサニタイズ`,
      });
    }
    return next;
  };

  const cleanStimulus = (stimulus, location) => {
    if (!stimulus || stimulus.type !== 'svg' || typeof stimulus.svg_html !== 'string') return;
    if (!DANGEROUS_HTML_RE.test(stimulus.svg_html)) return;
    const next = sanitizeSvg(stimulus.svg_html);
    if (next !== stimulus.svg_html) {
      stimulus.svg_html = next;
      applied.push({
        ruleId: 'unsafe_svg',
        target: `${location}.svg_html`,
        description: `${location}.svg_html: 危険なSVG構文をサニタイズ`,
      });
    }
  };

  for (const card of unit.lecture_cards) {
    card.body_html = cleanHtml(card.body_html, `lecture_cards[${card.card_id}].body_html`);
    if (typeof card.memory_hook === 'string') {
      card.memory_hook = cleanHtml(card.memory_hook, `lecture_cards[${card.card_id}].memory_hook`);
    }
    if (card.micro_check) {
      card.micro_check.question_html = cleanHtml(
        card.micro_check.question_html,
        `lecture_cards[${card.card_id}].micro_check.question_html`,
      );
      card.micro_check.feedback_html = cleanHtml(
        card.micro_check.feedback_html,
        `lecture_cards[${card.card_id}].micro_check.feedback_html`,
      );
    }
    cleanStimulus(card.stimulus, `lecture_cards[${card.card_id}].stimulus`);
  }

  for (const q of unit.questions) {
    q.prompt_html = cleanHtml(q.prompt_html, `questions[${q.question_id}].prompt_html`);
    q.explanation.core = cleanHtml(q.explanation.core, `questions[${q.question_id}].explanation.core`);
    if (typeof q.explanation.distractor_analysis === 'string') {
      q.explanation.distractor_analysis = cleanHtml(
        q.explanation.distractor_analysis,
        `questions[${q.question_id}].explanation.distractor_analysis`,
      );
    }
    if (typeof q.explanation.takeaway === 'string') {
      q.explanation.takeaway = cleanHtml(
        q.explanation.takeaway,
        `questions[${q.question_id}].explanation.takeaway`,
      );
    }
    cleanStimulus(q.stimulus, `questions[${q.question_id}].stimulus`);

    if (q.type === 'single_choice' || q.type === 'multi_select') {
      q.payload.choices.forEach((c, idx) => {
        c.text_html = cleanHtml(c.text_html, `questions[${q.question_id}].payload.choices[${idx}]`);
      });
    } else if (q.type === 'true_false') {
      q.payload.statement_html = cleanHtml(
        q.payload.statement_html,
        `questions[${q.question_id}].payload.statement_html`,
      );
      if (typeof q.payload.correction_html === 'string') {
        q.payload.correction_html = cleanHtml(
          q.payload.correction_html,
          `questions[${q.question_id}].payload.correction_html`,
        );
      }
    } else if (q.type === 'cloze_choice') {
      q.payload.template_html = cleanHtml(
        q.payload.template_html,
        `questions[${q.question_id}].payload.template_html`,
      );
    } else if (q.type === 'ordering') {
      q.payload.items.forEach((it, idx) => {
        it.text_html = cleanHtml(it.text_html, `questions[${q.question_id}].payload.items[${idx}]`);
      });
    } else if (q.type === 'matching') {
      q.payload.pairs.forEach((p, idx) => {
        p.left_html = cleanHtml(p.left_html, `questions[${q.question_id}].payload.pairs[${idx}].left_html`);
        p.right_html = cleanHtml(p.right_html, `questions[${q.question_id}].payload.pairs[${idx}].right_html`);
      });
    } else if (q.type === 'short_recall') {
      q.payload.model_answer_html = cleanHtml(
        q.payload.model_answer_html,
        `questions[${q.question_id}].payload.model_answer_html`,
      );
    }
  }

  return applied;
}

async function main() {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    printUsage();
    process.exitCode = 1;
    return;
  }

  if (options.help || options.files.length === 0) {
    printUsage();
    process.exitCode = options.help ? 0 : 1;
    return;
  }

  const unregister = register();
  try {
    const schemaMod = await import(pathToFileURL(path.join(projectRoot, 'src/domain/schema.ts')).href);
    const migrateMod = await import(pathToFileURL(path.join(projectRoot, 'src/domain/v2Migration.ts')).href);
    const linterMod = await import(pathToFileURL(path.join(projectRoot, 'src/domain/questionLinter.ts')).href);
    const sanitizeMod = await import(pathToFileURL(path.join(projectRoot, 'src/domain/sanitize.ts')).href);

    const { UnitV2Schema, UnitV3Schema } = schemaMod;
    const { migrateUnitV2ToV3 } = migrateMod;
    const { lintUnit, autoFixUnit, evaluateQualityAudit } = linterMod;
    const { sanitizeHtmlPreservingMath, sanitizeSvg } = sanitizeMod;

    const results = [];
    let anyFailed = false;

    for (const fileArg of options.files) {
      const absPath = path.resolve(process.cwd(), fileArg);
      const result = {
        ok: false,
        file: fileArg,
        schemaVersion: null,
        migratedFromV2: false,
        unitId: null,
        score: 0,
        fixed: false,
        appliedFixes: [],
        schemaErrors: [],
        issues: [],
        qualityAudit: {
          present: false,
          passedAll5: false,
          isIndependentBlind: false,
          passedCount: 0,
          totalChecks: 5,
          auditedAt: null,
          summary: null,
        },
        summary: {
          errorCount: 0,
          warningCount: 0,
          infoCount: 0,
          autoFixableCount: 0,
        },
      };

      if (!fs.existsSync(absPath)) {
        result.schemaErrors.push(`ファイルが見つかりません: ${absPath}`);
        anyFailed = true;
        results.push(result);
        continue;
      }

      let rawJson;
      try {
        const text = fs.readFileSync(absPath, 'utf8').replace(/^\uFEFF/, '');
        rawJson = JSON.parse(text);
      } catch (err) {
        result.schemaErrors.push(
          `JSON構文エラー: ${err instanceof Error ? err.message : String(err)}`,
        );
        anyFailed = true;
        results.push(result);
        continue;
      }

      // Validate v3.0.0 or v2.0.0 (auto-migrated to v3.0.0)
      let unitV3 = null;
      const v3Res = UnitV3Schema.safeParse(rawJson);
      if (v3Res.success) {
        unitV3 = v3Res.data;
        result.schemaVersion = '3.0.0';
      } else {
        const v2Res = UnitV2Schema.safeParse(rawJson);
        if (v2Res.success) {
          unitV3 = migrateUnitV2ToV3(v2Res.data);
          result.schemaVersion = '2.0.0';
          result.migratedFromV2 = true;
        } else {
          result.schemaErrors = v3Res.error.issues.map((iss) => {
            const p = iss.path.length > 0 ? iss.path.join('.') : '(root)';
            return `${p}: ${iss.message}`;
          });
          anyFailed = true;
          results.push(result);
          continue;
        }
      }

      result.unitId = unitV3.unit.unit_id;

      // Apply --fix if requested
      if (options.fix) {
        const fixRes = autoFixUnit(unitV3);
        const workingUnit = fixRes.fixedUnit;
        const secFixes = sanitizeUnitMarkupInPlace(
          workingUnit,
          sanitizeHtmlPreservingMath,
          sanitizeSvg,
        );
        const allApplied = [...fixRes.appliedFixes, ...secFixes];

        if (allApplied.length > 0 || result.migratedFromV2) {
          fs.writeFileSync(absPath, JSON.stringify(workingUnit, null, 2) + '\n', 'utf8');
          result.fixed = true;
          result.appliedFixes = allApplied;
        }
        unitV3 = workingUnit;
      }

      const lintReport = lintUnit(unitV3);
      const securityIssues = checkSecurityIssues(
        unitV3,
        sanitizeHtmlPreservingMath,
        sanitizeSvg,
      );
      const auditStatus = evaluateQualityAudit(unitV3);
      result.qualityAudit = {
        present: auditStatus.present,
        passedAll5: auditStatus.passedAll5,
        isIndependentBlind: auditStatus.isIndependentBlind,
        passedCount: auditStatus.passedCount,
        totalChecks: auditStatus.totalChecks,
        auditedAt: auditStatus.audit?.audited_at ?? null,
        summary: auditStatus.audit?.summary ?? null,
      };

      const auditGateIssues = [];
      if (options.requireAudit) {
        if (!auditStatus.present) {
          auditGateIssues.push({
            ruleId: 'quality_audit_required',
            severity: 'error',
            field: 'quality_audit',
            message:
              '--require-audit が指定されていますが、Stage 3 の独立査読記録（quality_audit）が未記入です。',
            autoFixable: false,
          });
        } else if (!auditStatus.isIndependentBlind) {
          auditGateIssues.push({
            ruleId: 'quality_audit_required',
            severity: 'error',
            field: 'quality_audit.auditor_mode',
            message:
              'Stage 3 独立査読では auditor_mode="independent_blind"（作問履歴を見ないブラインド査読）が必須です。',
            autoFixable: false,
          });
        } else if (!auditStatus.passedAll5) {
          auditGateIssues.push({
            ruleId: 'quality_audit_required',
            severity: 'error',
            field: 'quality_audit.checks',
            message: `Stage 3 独立査読の5項目が全合格していません（合格 ${auditStatus.passedCount}/5）。`,
            autoFixable: false,
          });
        }
      }

      const allIssues = [...lintReport.issues, ...securityIssues, ...auditGateIssues];
      const errorCount = lintReport.errorCount + securityIssues.length + auditGateIssues.length;
      const warningCount = lintReport.warningCount;
      const infoCount = lintReport.infoCount;
      const autoFixableCount = lintReport.autoFixableCount + securityIssues.length;
      const score = Math.max(
        0,
        lintReport.score - securityIssues.length * 15 - auditGateIssues.length * 15,
      );

      result.score = score;
      result.issues = allIssues;
      result.summary = {
        errorCount,
        warningCount,
        infoCount,
        autoFixableCount,
      };
      result.ok = errorCount === 0 && warningCount === 0;

      if (!result.ok) {
        anyFailed = true;
      }
      results.push(result);
    }

    if (options.json) {
      const payload = results.length === 1 ? results[0] : results;
      console.log(JSON.stringify(payload, null, 2));
    } else {
      for (const r of results) {
        const statusLabel = r.ok ? 'PASS' : 'FAIL';
        const verLabel = r.migratedFromV2
          ? 'v2.0.0 -> v3.0.0'
          : r.schemaVersion
            ? `v${r.schemaVersion}`
            : 'unknown';
        const auditTag = r.qualityAudit.present
          ? r.qualityAudit.passedAll5 && r.qualityAudit.isIndependentBlind
            ? ' [Audit: 5/5 Verified]'
            : ` [Audit: ${r.qualityAudit.passedCount}/5]`
          : '';
        console.log(
          `[${statusLabel}] ${r.file} (${verLabel}${r.unitId ? `, unit_id=${r.unitId}` : ''}) Score: ${r.score}/100${auditTag}`,
        );

        if (r.fixed && r.appliedFixes.length > 0) {
          console.log(`  Auto-fixed (${r.appliedFixes.length}件保存済み):`);
          for (const fx of r.appliedFixes) {
            console.log(`    - [${fx.ruleId}] ${fx.description}`);
          }
        }

        if (r.schemaErrors.length > 0) {
          console.log(`  Schema/Parse Errors (${r.schemaErrors.length}):`);
          for (const err of r.schemaErrors) {
            console.log(`    - ${err}`);
          }
        }

        if (r.issues.length > 0) {
          console.log(
            `  Issues (errors=${r.summary.errorCount}, warnings=${r.summary.warningCount}, info=${r.summary.infoCount}):`,
          );
          for (const iss of r.issues) {
            const loc = [iss.questionId, iss.cardId, iss.field].filter(Boolean).join('.');
            const fixTag = iss.autoFixable ? ' [auto-fixable]' : '';
            console.log(
              `    - [${iss.severity.toUpperCase()}] (${iss.ruleId})${loc ? ` ${loc}` : ''}: ${iss.message}${fixTag}`,
            );
          }
        }
      }
    }

    process.exitCode = anyFailed ? 1 : 0;
  } finally {
    unregister();
  }
}

await main();

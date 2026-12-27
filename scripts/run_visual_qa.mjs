#!/usr/bin/env node
// Phase 12 Visual QA Runner
// 1. Builds production bundle (`npm run build`) unless `--skip-build` is passed
// 2. Starts a clean `vite preview` server on 127.0.0.1:4173 and tears it down reliably on exit
// 3. Runs Playwright `tests/e2e/visual_qa.spec.ts` (Chromium primary, auto-fallback to `channel: 'chrome'`)
// 4. Prints concise Layer 3 mechanical audit summary and generated screenshot manifest

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const rootDir = process.cwd();
const screenshotDir = path.join(rootDir, 'qa_screenshots');
const skipBuild = process.argv.includes('--skip-build');
const forceChrome = process.argv.includes('--chrome') || process.env.PW_USE_CHROME === '1';

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const npxBin = isWin ? 'npx.cmd' : 'npx';
const PREVIEW_PORT = 4173;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

function runStep(label, bin, args, extraEnv = {}) {
  console.log(`\n[visual-qa] >>> ${label}`);
  const res = isWin
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', bin, ...args], {
        cwd: rootDir,
        stdio: 'inherit',
        env: { ...process.env, ...extraEnv },
      })
    : spawnSync(bin, args, {
        cwd: rootDir,
        stdio: 'inherit',
        env: { ...process.env, ...extraEnv },
      });
  return res.status ?? 1;
}

function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else if (Date.now() - start > timeoutMs) {
          reject(new Error(`Server responded with ${res.statusCode}`));
        } else {
          setTimeout(probe, 250);
        }
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(probe, 250);
        }
      });
      req.end();
    };
    probe();
  });
}

async function main() {
  if (!skipBuild) {
    const buildCode = runStep('Building production bundle (tsc && vite build)', npmBin, ['run', 'build']);
    if (buildCode !== 0) {
      console.error('[visual-qa] Production build failed.');
      process.exit(buildCode);
    }
  }

  // Clear stale PNGs/reports before fresh run
  fs.mkdirSync(screenshotDir, { recursive: true });
  for (const entry of fs.readdirSync(screenshotDir)) {
    if (entry.endsWith('.png') || (entry.startsWith('audit-') && entry.endsWith('.json'))) {
      fs.rmSync(path.join(screenshotDir, entry), { force: true });
    }
  }

  // Start local preview server directly via Node so teardown never hangs on Windows
  const viteCli = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  const previewProc = spawn(
    process.execPath,
    [viteCli, 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'],
    {
      cwd: rootDir,
      stdio: 'ignore',
      windowsHide: true,
    },
  );

  const stopPreview = () => {
    try {
      if (!previewProc.killed) previewProc.kill('SIGTERM');
    } catch {
      // Ignore cleanup errors
    }
  };
  process.on('exit', stopPreview);
  process.on('SIGINT', () => {
    stopPreview();
    process.exit(130);
  });

  let exitCode = 1;
  try {
    await waitForServer(PREVIEW_URL);
    console.log(`[visual-qa] Preview server ready at ${PREVIEW_URL}`);

    const pwArgs = ['playwright', 'test', 'tests/e2e/visual_qa.spec.ts'];
    const baseEnv = { PW_EXTERNAL_SERVER: '1' };
    exitCode = runStep(
      forceChrome
        ? 'Running Visual QA (Playwright with system Chrome)'
        : 'Running Visual QA (Playwright Chromium)',
      npxBin,
      pwArgs,
      forceChrome ? { ...baseEnv, PW_USE_CHROME: '1' } : baseEnv,
    );

    // Fallback to system Chrome if Playwright Chromium failed before producing an audit report
    const reportPath = path.join(screenshotDir, 'audit-report.json');
    if (exitCode !== 0 && !forceChrome && !fs.existsSync(reportPath)) {
      console.warn(
        '\n[visual-qa] Playwright Chromium did not produce a report. Retrying with channel: "chrome" fallback...',
      );
      exitCode = runStep(
        'Running Visual QA (Fallback: system Chrome)',
        npxBin,
        pwArgs,
        { ...baseEnv, PW_USE_CHROME: '1' },
      );
    }

    console.log('\n============================================================');
    console.log(' StudyShelf Studio — Phase 12 Layer 3 & Layer 4 Summary');
    console.log('============================================================');

    if (fs.existsSync(reportPath)) {
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      console.log(`Checked viewport-screen pairs: ${report.totalChecks}`);
      for (const [k, v] of Object.entries(report.totals)) {
        const badge = v === 0 ? 'PASS' : 'FAIL';
        console.log(`  [${badge}] ${k}: ${v}`);
      }
    } else {
      console.log('  [WARN] audit-report.json was not generated.');
    }

    const pngs = fs
      .readdirSync(screenshotDir)
      .filter((f) => f.endsWith('.png'))
      .sort();
    console.log(`\nGenerated screenshots (${pngs.length}) in qa_screenshots/:`);
    for (const f of pngs) {
      console.log(`  - qa_screenshots/${f}`);
    }
  } finally {
    stopPreview();
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error('[visual-qa] Fatal error:', err);
  process.exit(1);
});

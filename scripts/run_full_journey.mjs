#!/usr/bin/env node
// Phase 13 Layer 5 Full-Journey E2E & Offline PWA Runner
// 1. Builds production bundle (`npm run build`) unless `--skip-build` is passed
// 2. Starts a clean `vite preview` server on 127.0.0.1:4173 and tears it down reliably on exit
// 3. Runs Playwright `tests/e2e/full_journey.spec.ts` with `PW_EXTERNAL_SERVER=1`
//    (Chromium primary, automatic fallback to `channel: 'chrome'` if Chromium cannot launch)

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const rootDir = process.cwd();
const skipBuild = process.argv.includes('--skip-build');
const forceChrome = process.argv.includes('--chrome') || process.env.PW_USE_CHROME === '1';

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const npxBin = isWin ? 'npx.cmd' : 'npx';
const PREVIEW_PORT = 4173;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

function runStep(label, bin, args, extraEnv = {}) {
  console.log(`\n[full-journey] >>> ${label}`);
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
    const buildCode = runStep(
      'Building production bundle (tsc && vite build)',
      npmBin,
      ['run', 'build'],
    );
    if (buildCode !== 0) {
      console.error('[full-journey] Production build failed.');
      process.exit(buildCode);
    }
  } else if (!fs.existsSync(path.join(rootDir, 'dist', 'index.html'))) {
    console.error('[full-journey] dist/index.html not found. Run without --skip-build first.');
    process.exit(1);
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

  const sentinelPath = path.join(rootDir, 'test-results', '.full-journey-started');
  fs.rmSync(sentinelPath, { force: true });

  let exitCode = 1;
  try {
    await waitForServer(PREVIEW_URL);
    console.log(`[full-journey] Preview server ready at ${PREVIEW_URL}`);

    const pwArgs = ['playwright', 'test', 'tests/e2e/full_journey.spec.ts'];
    const baseEnv = { PW_EXTERNAL_SERVER: '1', PW_JOURNEY_SENTINEL: sentinelPath };

    exitCode = runStep(
      forceChrome
        ? 'Running Layer 5 Full-Journey E2E (Playwright with system Chrome)'
        : 'Running Layer 5 Full-Journey E2E (Playwright Chromium)',
      npxBin,
      pwArgs,
      forceChrome ? { ...baseEnv, PW_USE_CHROME: '1' } : baseEnv,
    );

    // Fallback to system Chrome only if Playwright Chromium failed before browser launch
    if (exitCode !== 0 && !forceChrome && !fs.existsSync(sentinelPath)) {
      console.warn(
        '\n[full-journey] Playwright Chromium failed to start. Retrying with channel: "chrome" fallback...',
      );
      exitCode = runStep(
        'Running Layer 5 Full-Journey E2E (Fallback: system Chrome)',
        npxBin,
        pwArgs,
        { ...baseEnv, PW_USE_CHROME: '1' },
      );
    }
  } finally {
    fs.rmSync(sentinelPath, { force: true });
    stopPreview();
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error('[full-journey] Fatal error:', err);
  process.exit(1);
});

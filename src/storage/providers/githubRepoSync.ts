import {
  AnyUnitSchema,
  type BookRecord,
  type UnitRecord,
} from '../../domain/schema';
import { migrateUnitV2ToV3 } from '../../domain/v2Migration';
import { scrubSecretFields } from '../backup';
import type {
  RemoteBookBundle,
  RemoteDeviceProgress,
  RemoteManifest,
  RemotePushResult,
  RemoteSnapshot,
  SyncConflictHooks,
} from '../syncEngine';

// ============================================================================
// UTF-8 Safe Base64 Helpers (Guaranteed safe for Japanese & KaTeX Math)
// ============================================================================

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUtf8(base64: string): string {
  // GitHub Contents API embeds `\n` every 60 chars; strip whitespace first
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

// ============================================================================
// Antigravity Material Factory / Remote Book Bundle Flexible Parser
// Supports:
//  1) Standard RemoteBookBundle ({ schemaVersion: '3.0.0', book, units, updatedAt })
//  2) Raw UnitV3 / UnitV2 JSON pushed directly via `git push` into `books/`
//  3) Array of UnitV3 / UnitV2 JSONs pushed into `books/`
// ============================================================================

export function parseRemoteBookFile(raw: unknown, fallbackNowMs: number = Date.now()): RemoteBookBundle | null {
  if (!raw || typeof raw !== 'object') return null;

  // Case 1: Standard RemoteBookBundle
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion === '3.0.0' && obj.book && Array.isArray(obj.units)) {
    return raw as RemoteBookBundle;
  }

  // Case 2: Array of raw UnitV3/UnitV2
  if (Array.isArray(raw) && raw.length > 0) {
    const units: UnitRecord[] = [];
    let book: BookRecord | null = null;
    for (const item of raw) {
      const parsed = AnyUnitSchema.safeParse(item);
      if (!parsed.success) continue;
      const u3 = migrateUnitV2ToV3(parsed.data);
      const ts = u3.unit.updatedAt ?? fallbackNowMs;
      if (!book) {
        book = {
          bookId: u3.book.book_id,
          title: u3.book.title,
          shortTitle: u3.book.short_title,
          themeColor: u3.book.theme_color,
          structureType: u3.book.structure_type,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        };
      }
      units.push({
        unitId: u3.unit.unit_id,
        bookId: u3.book.book_id,
        data: u3,
        updatedAt: ts,
        deletedAt: null,
      });
    }
    if (book && units.length > 0) {
      return {
        schemaVersion: '3.0.0',
        book,
        units,
        updatedAt: Math.max(...units.map((u) => u.updatedAt)),
      };
    }
    return null;
  }

  // Case 3: Single raw UnitV3/UnitV2
  const single = AnyUnitSchema.safeParse(raw);
  if (single.success) {
    const u3 = migrateUnitV2ToV3(single.data);
    const ts = u3.unit.updatedAt ?? fallbackNowMs;
    const book: BookRecord = {
      bookId: u3.book.book_id,
      title: u3.book.title,
      shortTitle: u3.book.short_title,
      themeColor: u3.book.theme_color,
      structureType: u3.book.structure_type,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    };
    return {
      schemaVersion: '3.0.0',
      book,
      units: [
        {
          unitId: u3.unit.unit_id,
          bookId: u3.book.book_id,
          data: u3,
          updatedAt: ts,
          deletedAt: null,
        },
      ],
      updatedAt: ts,
    };
  }

  return null;
}

// ============================================================================
// GitHub Private Repo File-Split Sync Provider
// Layout:
//   manifest.json
//   books/<book_id>.json
//   progress/<device_id>.json
// ============================================================================

export interface GitHubRepoSyncConfig {
  owner: string;
  repo: string;
  branch?: string;
  token: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  maxConflictRetries?: number;
}

interface GitHubContentFileResponse {
  type?: string;
  name?: string;
  path?: string;
  sha?: string;
  content?: string;
  encoding?: string;
}

interface GitHubDirectoryEntry {
  type: 'file' | 'dir' | string;
  name: string;
  path: string;
  sha: string;
}

export class GitHubRepoSyncProvider {
  private readonly owner: string;
  private readonly repo: string;
  private readonly branch?: string;
  private readonly token: string;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxConflictRetries: number;

  constructor(config: GitHubRepoSyncConfig) {
    this.owner = config.owner.trim();
    this.repo = config.repo.trim();
    this.branch = config.branch?.trim() || undefined;
    this.token = config.token.trim();
    this.apiBaseUrl = (config.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.maxConflictRetries = Math.max(1, config.maxConflictRetries ?? 3);
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  }

  private contentsUrl(filePath: string, includeRef: boolean = true): string {
    const encodedPath = filePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const base = `${this.apiBaseUrl}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}`;
    if (includeRef && this.branch) {
      return `${base}?ref=${encodeURIComponent(this.branch)}`;
    }
    return base;
  }

  async testConnection(): Promise<{ ok: boolean; defaultBranch?: string; error?: string }> {
    const url = `${this.apiBaseUrl}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers: this.headers(),
    });
    if (!res.ok) {
      return { ok: false, error: `GitHub API Error (${res.status}): ${res.statusText}` };
    }
    const data = (await res.json()) as { default_branch?: string };
    return { ok: true, defaultBranch: data.default_branch };
  }

  async getJsonFile<T>(filePath: string): Promise<{ data: T; sha: string } | null> {
    const res = await this.fetchImpl(this.contentsUrl(filePath, true), {
      method: 'GET',
      headers: this.headers(),
    });

    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`GitHub GET ${filePath} failed (${res.status}): ${res.statusText}`);
    }

    const body = (await res.json()) as GitHubContentFileResponse;
    if (!body.content || !body.sha) {
      return null;
    }

    const text =
      body.encoding === 'base64' || !body.encoding
        ? base64ToUtf8(body.content)
        : body.content;

    return {
      data: JSON.parse(text) as T,
      sha: body.sha,
    };
  }

  async listDirectory(dirPath: string): Promise<GitHubDirectoryEntry[]> {
    const res = await this.fetchImpl(this.contentsUrl(dirPath, true), {
      method: 'GET',
      headers: this.headers(),
    });

    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      throw new Error(`GitHub LIST ${dirPath} failed (${res.status}): ${res.statusText}`);
    }

    const body = (await res.json()) as unknown;
    if (!Array.isArray(body)) {
      return [];
    }
    return (body as GitHubDirectoryEntry[]).filter(
      (entry) => entry.type === 'file' && entry.name.endsWith('.json'),
    );
  }

  /**
   * Pulls manifest.json, all books/*.json, and all progress/*.json.
   * Gracefully handles empty/brand-new repositories (404).
   */
  async pullAll(nowMs: number = Date.now()): Promise<RemoteSnapshot> {
    const [manifestRes, bookEntries, progressEntries] = await Promise.all([
      this.getJsonFile<RemoteManifest>('manifest.json'),
      this.listDirectory('books'),
      this.listDirectory('progress'),
    ]);

    const bookBundles: RemoteBookBundle[] = [];
    const bookShas: Record<string, string> = {};

    for (const entry of bookEntries) {
      const file = await this.getJsonFile<unknown>(entry.path);
      if (!file) continue;
      const parsed = parseRemoteBookFile(file.data, nowMs);
      if (parsed) {
        bookBundles.push(parsed);
        bookShas[parsed.book.bookId] = file.sha;
      }
    }

    const deviceProgressList: RemoteDeviceProgress[] = [];
    const progressShas: Record<string, string> = {};

    for (const entry of progressEntries) {
      const file = await this.getJsonFile<RemoteDeviceProgress>(entry.path);
      if (!file || !file.data) continue;
      deviceProgressList.push(file.data);
      progressShas[file.data.deviceId] = file.sha;
    }

    return {
      manifest: manifestRes?.data ?? null,
      manifestSha: manifestRes?.sha,
      bookBundles,
      bookShas,
      deviceProgressList,
      progressShas,
    };
  }

  /**
   * Writes a JSON file via GitHub Contents API with UTF-8 Base64 encoding and
   * automatic 409/422 Conflict re-fetch + re-merge retry loop.
   */
  async putJsonFileWithRetry<T>(params: {
    filePath: string;
    initialValue: T;
    initialSha?: string;
    commitMessage: string;
    onConflictRemerge?: (latestRemote: T | null) => T;
  }): Promise<{ sha: string; value: T; retries: number }> {
    let currentValue = scrubSecretFields(params.initialValue);
    let currentSha = params.initialSha;
    let retries = 0;

    for (let attempt = 0; attempt <= this.maxConflictRetries; attempt += 1) {
      const cleanJson = JSON.stringify(scrubSecretFields(currentValue), null, 2);
      const bodyPayload: Record<string, unknown> = {
        message: params.commitMessage,
        content: utf8ToBase64(cleanJson),
      };
      if (currentSha) {
        bodyPayload.sha = currentSha;
      }
      if (this.branch) {
        bodyPayload.branch = this.branch;
      }

      const res = await this.fetchImpl(this.contentsUrl(params.filePath, false), {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify(bodyPayload),
      });

      if (res.ok) {
        const result = (await res.json()) as { content?: { sha?: string } };
        return {
          sha: result.content?.sha ?? currentSha ?? '',
          value: currentValue,
          retries,
        };
      }

      // 409 Conflict (or 422 SHA mismatch): re-fetch latest remote, re-merge, retry
      if ((res.status === 409 || res.status === 422) && attempt < this.maxConflictRetries) {
        retries += 1;
        const latest = await this.getJsonFile<T>(params.filePath);
        currentSha = latest?.sha;
        if (params.onConflictRemerge) {
          currentValue = scrubSecretFields(
            params.onConflictRemerge(latest?.data ?? null),
          );
        }
        continue;
      }

      throw new Error(
        `GitHub PUT ${params.filePath} failed (${res.status}): ${res.statusText}`,
      );
    }

    throw new Error(`GitHub PUT ${params.filePath} exceeded maximum conflict retries.`);
  }

  /**
   * Pushes split book bundles, self device progress, and manifest.json with
   * automatic 409 Conflict re-merge handling.
   */
  async pushMergedState(params: {
    deviceId: string;
    booksToPush: RemoteBookBundle[];
    bookShas: Record<string, string>;
    deviceProgress: RemoteDeviceProgress;
    progressSha?: string;
    manifest: RemoteManifest;
    manifestSha?: string;
    conflictHooks: SyncConflictHooks;
  }): Promise<RemotePushResult> {
    let totalConflictRetries = 0;
    const updatedBookShas: Record<string, string> = { ...params.bookShas };
    const finalBooks: RemoteBookBundle[] = [];

    for (const bundle of params.booksToPush) {
      const bookId = bundle.book.bookId;
      const safeFile = `books/${bookId}.json`;
      const res = await this.putJsonFileWithRetry<RemoteBookBundle>({
        filePath: safeFile,
        initialValue: bundle,
        initialSha: updatedBookShas[bookId],
        commitMessage: `sync(book): update ${bookId} from ${params.deviceId}`,
        onConflictRemerge: (latestRemote) => {
          const parsedLatest = latestRemote ? parseRemoteBookFile(latestRemote) : null;
          return params.conflictHooks.remergeBook(bundle, parsedLatest);
        },
      });
      updatedBookShas[bookId] = res.sha;
      totalConflictRetries += res.retries;
      finalBooks.push(res.value);
    }

    const progressPath = `progress/${params.deviceId}.json`;
    const progressRes = await this.putJsonFileWithRetry<RemoteDeviceProgress>({
      filePath: progressPath,
      initialValue: params.deviceProgress,
      initialSha: params.progressSha,
      commitMessage: `sync(progress): update ${params.deviceId}`,
      onConflictRemerge: (latestRemote) =>
        params.conflictHooks.remergeProgress(params.deviceProgress, latestRemote),
    });
    totalConflictRetries += progressRes.retries;

    const manifestRes = await this.putJsonFileWithRetry<RemoteManifest>({
      filePath: 'manifest.json',
      initialValue: params.manifest,
      initialSha: params.manifestSha,
      commitMessage: `sync(manifest): update from ${params.deviceId}`,
      onConflictRemerge: (latestRemote) =>
        params.conflictHooks.remergeManifest(params.manifest, latestRemote),
    });
    totalConflictRetries += manifestRes.retries;

    return {
      booksPushed: finalBooks.length,
      conflictRetries: totalConflictRetries,
      manifestSha: manifestRes.sha,
      bookShas: updatedBookShas,
      progressSha: progressRes.sha,
    };
  }
}

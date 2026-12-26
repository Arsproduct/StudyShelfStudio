import { scrubSecretFields } from '../backup';
import { parseRemoteBookFile } from './githubRepoSync';
import type {
  RemoteBookBundle,
  RemoteDeviceProgress,
  RemoteManifest,
  RemotePushResult,
  RemoteSnapshot,
  SyncConflictHooks,
} from '../syncEngine';

// ============================================================================
// GitHub Secret Gist Sync Provider (Zero-Repo Ultra-Lightweight Mode)
// File naming inside Gist (Gist filenames cannot contain `/`):
//   manifest.json
//   book__<book_id>.json
//   progress__<device_id>.json
// ============================================================================

export interface GitHubGistSyncConfig {
  token: string;
  gistId?: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  maxConflictRetries?: number;
}

interface GitHubGistFile {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GitHubGistResponse {
  id: string;
  public: boolean;
  files: Record<string, GitHubGistFile>;
}

const BOOK_PREFIX = 'book__';
const PROGRESS_PREFIX = 'progress__';

export function bookGistFilename(bookId: string): string {
  return `${BOOK_PREFIX}${encodeURIComponent(bookId)}.json`;
}

export function progressGistFilename(deviceId: string): string {
  return `${PROGRESS_PREFIX}${encodeURIComponent(deviceId)}.json`;
}

export class GitHubGistSyncProvider {
  private readonly token: string;
  private gistId?: string;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxConflictRetries: number;

  constructor(config: GitHubGistSyncConfig) {
    this.token = config.token.trim();
    this.gistId = config.gistId?.trim() || undefined;
    this.apiBaseUrl = (config.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.maxConflictRetries = Math.max(1, config.maxConflictRetries ?? 3);
  }

  getGistId(): string | undefined {
    return this.gistId;
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  }

  async testConnection(): Promise<{ ok: boolean; gistId?: string; error?: string }> {
    const url = this.gistId
      ? `${this.apiBaseUrl}/gists/${encodeURIComponent(this.gistId)}`
      : `${this.apiBaseUrl}/user`;
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers: this.headers(),
    });
    if (!res.ok) {
      return { ok: false, error: `GitHub Gist API Error (${res.status}): ${res.statusText}` };
    }
    return { ok: true, gistId: this.gistId };
  }

  private async resolveFileContent(file: GitHubGistFile): Promise<string | null> {
    if (file.truncated && file.raw_url) {
      const rawRes = await this.fetchImpl(file.raw_url, { method: 'GET' });
      if (!rawRes.ok) return null;
      return rawRes.text();
    }
    return typeof file.content === 'string' ? file.content : null;
  }

  async pullAll(nowMs: number = Date.now()): Promise<RemoteSnapshot> {
    if (!this.gistId) {
      return {
        manifest: null,
        bookBundles: [],
        bookShas: {},
        deviceProgressList: [],
        progressShas: {},
      };
    }

    const res = await this.fetchImpl(
      `${this.apiBaseUrl}/gists/${encodeURIComponent(this.gistId)}`,
      {
        method: 'GET',
        headers: this.headers(),
      },
    );

    if (res.status === 404) {
      return {
        manifest: null,
        bookBundles: [],
        bookShas: {},
        deviceProgressList: [],
        progressShas: {},
      };
    }

    if (!res.ok) {
      throw new Error(`GitHub Gist GET failed (${res.status}): ${res.statusText}`);
    }

    const gist = (await res.json()) as GitHubGistResponse;
    let manifest: RemoteManifest | null = null;
    const bookBundles: RemoteBookBundle[] = [];
    const deviceProgressList: RemoteDeviceProgress[] = [];

    for (const [filename, fileObj] of Object.entries(gist.files ?? {})) {
      if (!filename.endsWith('.json')) continue;
      const text = await this.resolveFileContent(fileObj);
      if (!text) continue;

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        continue;
      }

      if (filename === 'manifest.json') {
        manifest = parsed as RemoteManifest;
      } else if (filename.startsWith(BOOK_PREFIX)) {
        const bundle = parseRemoteBookFile(parsed, nowMs);
        if (bundle) bookBundles.push(bundle);
      } else if (filename.startsWith(PROGRESS_PREFIX)) {
        deviceProgressList.push(parsed as RemoteDeviceProgress);
      }
    }

    return {
      manifest,
      bookBundles,
      bookShas: {},
      deviceProgressList,
      progressShas: {},
      gistId: gist.id,
    };
  }

  async pushMergedState(params: {
    deviceId: string;
    booksToPush: RemoteBookBundle[];
    deviceProgress: RemoteDeviceProgress;
    manifest: RemoteManifest;
    conflictHooks: SyncConflictHooks;
  }): Promise<RemotePushResult> {
    let currentBooks = params.booksToPush.map((b) => scrubSecretFields(b));
    let currentProgress = scrubSecretFields(params.deviceProgress);
    let currentManifest = scrubSecretFields(params.manifest);
    let retries = 0;

    const buildFilesMap = (): Record<string, { content: string }> => {
      const files: Record<string, { content: string }> = {
        'manifest.json': {
          content: JSON.stringify(scrubSecretFields(currentManifest), null, 2),
        },
        [progressGistFilename(params.deviceId)]: {
          content: JSON.stringify(scrubSecretFields(currentProgress), null, 2),
        },
      };
      for (const bundle of currentBooks) {
        files[bookGistFilename(bundle.book.bookId)] = {
          content: JSON.stringify(scrubSecretFields(bundle), null, 2),
        };
      }
      return files;
    };

    for (let attempt = 0; attempt <= this.maxConflictRetries; attempt += 1) {
      const isCreate = !this.gistId;
      const url = isCreate
        ? `${this.apiBaseUrl}/gists`
        : `${this.apiBaseUrl}/gists/${encodeURIComponent(this.gistId!)}`;
      const method = isCreate ? 'POST' : 'PATCH';
      const bodyPayload = isCreate
        ? {
            description: 'StudyShelf Studio v3.0.0 Sync Store (Private)',
            public: false,
            files: buildFilesMap(),
          }
        : {
            description: 'StudyShelf Studio v3.0.0 Sync Store (Private)',
            files: buildFilesMap(),
          };

      const res = await this.fetchImpl(url, {
        method,
        headers: this.headers(),
        body: JSON.stringify(bodyPayload),
      });

      if (res.ok) {
        const result = (await res.json()) as GitHubGistResponse;
        if (result.id) {
          this.gistId = result.id;
        }
        return {
          booksPushed: currentBooks.length,
          conflictRetries: retries,
          bookShas: {},
          gistId: this.gistId,
        };
      }

      if ((res.status === 409 || res.status === 422) && attempt < this.maxConflictRetries) {
        retries += 1;
        const latest = await this.pullAll();
        const remoteBookMap = new Map(latest.bookBundles.map((b) => [b.book.bookId, b]));
        currentBooks = currentBooks.map((b) =>
          params.conflictHooks.remergeBook(b, remoteBookMap.get(b.book.bookId) ?? null),
        );
        const latestOwnProgress =
          latest.deviceProgressList.find((p) => p.deviceId === params.deviceId) ?? null;
        currentProgress = params.conflictHooks.remergeProgress(
          currentProgress,
          latestOwnProgress,
        );
        currentManifest = params.conflictHooks.remergeManifest(
          currentManifest,
          latest.manifest,
        );
        continue;
      }

      throw new Error(`GitHub Gist ${method} failed (${res.status}): ${res.statusText}`);
    }

    throw new Error('GitHub Gist sync exceeded maximum conflict retries.');
  }
}

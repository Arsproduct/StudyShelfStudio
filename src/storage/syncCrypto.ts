import { z } from 'zod';

// ============================================================================
// Sync Configuration Transfer Crypto (PC -> Mobile)
// Web Crypto API: PBKDF2-HMAC-SHA256 (120,000 iter) + AES-256-GCM
// ============================================================================

const TRANSFER_PREFIX = 'SSYNC1.';
const TRANSFER_AAD = 'StudyShelfStudio:SyncTransfer:v1';
const PBKDF2_ITERATIONS = 120_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export const SyncTransferPayloadSchema = z.object({
  version: z.literal(1),
  provider: z.enum(['github_repo', 'github_gist']),
  token: z.string().min(1),
  owner: z.string().optional(),
  repo: z.string().optional(),
  branch: z.string().optional(),
  gistId: z.string().optional(),
  createdAt: z.number().int().positive(),
});
export type SyncTransferPayload = z.infer<typeof SyncTransferPayloadSchema>;

const TransferEnvelopeSchema = z.object({
  v: z.literal(1),
  iter: z.number().int().min(10_000).max(2_000_000),
  salt: z.string().min(1),
  iv: z.string().min(1),
  ct: z.string().min(1),
});

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c?.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('Web Crypto API (crypto.subtle) が利用できません。');
  }
  return c;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const cryptoObj = getCrypto();
  const baseKey = await cryptoObj.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

/**
 * Encrypts sync credentials (GitHub PAT + Repo/Gist settings) into a portable
 * ASCII string suitable for clipboard copy or QR code display.
 */
export async function encryptSyncConfig(
  payload: SyncTransferPayload,
  passphrase: string,
): Promise<string> {
  const validated = SyncTransferPayloadSchema.parse(payload);
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 4) {
    throw new Error('パスフレーズは4文字以上で指定してください。');
  }

  const cryptoObj = getCrypto();
  const salt = new Uint8Array(SALT_BYTES);
  const iv = new Uint8Array(IV_BYTES);
  cryptoObj.getRandomValues(salt);
  cryptoObj.getRandomValues(iv);

  const key = await deriveAesGcmKey(trimmedPass, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(validated));
  const aad = new TextEncoder().encode(TRANSFER_AAD);

  const ciphertextBuf = await cryptoObj.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    key,
    toArrayBuffer(plaintext),
  );

  const envelope = {
    v: 1 as const,
    iter: PBKDF2_ITERATIONS,
    salt: bytesToBase64Url(salt),
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(ciphertextBuf)),
  };

  const envelopeBytes = new TextEncoder().encode(JSON.stringify(envelope));
  return TRANSFER_PREFIX + bytesToBase64Url(envelopeBytes);
}

/**
 * Decrypts a sync transfer code using the user's passphrase.
 * Rejects wrong passphrases, malformed codes, and tampered ciphertexts via AES-GCM auth tag.
 */
export async function decryptSyncConfig(
  transferCode: string,
  passphrase: string,
): Promise<SyncTransferPayload> {
  const cleaned = transferCode.trim();
  const trimmedPass = passphrase.trim();

  if (!trimmedPass) {
    throw new Error('パスフレーズを入力してください。');
  }
  if (!cleaned.startsWith(TRANSFER_PREFIX)) {
    throw new Error('引き継ぎコードの形式が正しくありません（SSYNC1. で始まる必要があります）。');
  }

  let envelopeRaw: unknown;
  try {
    const encodedPart = cleaned.slice(TRANSFER_PREFIX.length);
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(
      base64UrlToBytes(encodedPart),
    );
    envelopeRaw = JSON.parse(jsonText);
  } catch {
    throw new Error('引き継ぎコードのデコードに失敗しました。コードが破損または改ざんされています。');
  }

  const parsedEnv = TransferEnvelopeSchema.safeParse(envelopeRaw);
  if (!parsedEnv.success) {
    throw new Error('引き継ぎコードのヘッダ情報が不正です。');
  }

  const env = parsedEnv.data;
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ct: Uint8Array;
  try {
    salt = base64UrlToBytes(env.salt);
    iv = base64UrlToBytes(env.iv);
    ct = base64UrlToBytes(env.ct);
  } catch {
    throw new Error('暗号データの展開に失敗しました。');
  }

  if (salt.byteLength !== SALT_BYTES || iv.byteLength !== IV_BYTES || ct.byteLength < 16) {
    throw new Error('暗号パラメータの長さが不正です。');
  }

  const cryptoObj = getCrypto();
  const key = await deriveAesGcmKey(trimmedPass, salt, env.iter, ['decrypt']);
  const aad = new TextEncoder().encode(TRANSFER_AAD);

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await cryptoObj.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      key,
      toArrayBuffer(ct),
    );
  } catch {
    throw new Error(
      '復号に失敗しました。パスフレーズが誤っているか、引き継ぎコードが改ざんされています。',
    );
  }

  let payloadRaw: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(decryptedBuf));
    payloadRaw = JSON.parse(text);
  } catch {
    throw new Error('復号後の設定データが不正なJSONです。');
  }

  const validated = SyncTransferPayloadSchema.safeParse(payloadRaw);
  if (!validated.success) {
    throw new Error('復号された同期設定の形式が不正です。');
  }

  return validated.data;
}

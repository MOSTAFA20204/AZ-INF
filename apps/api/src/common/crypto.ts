import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { config } from '../config.js';

/**
 * Envelope encryption: every secret gets its own random data key (AES-256-GCM); the data key is wrapped with the
 * key-encryption key (KEK), which lives outside the database. Only the worker and auth code call decrypt.
 */
export interface Sealed {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  wrappedDek: Buffer;
  kekVersion: number;
}

let kek: Buffer | undefined;

function loadKek(): Buffer {
  if (kek) return kek;
  const c = config();
  let raw: Buffer | undefined;
  if (c.KEK_PATH) {
    const file = readFileSync(c.KEK_PATH);
    raw = file.length === 32 ? file : Buffer.from(file.toString('utf8').trim(), 'base64');
  } else if (c.KEK_BASE64) raw = Buffer.from(c.KEK_BASE64, 'base64');
  else if (c.NODE_ENV !== 'production') raw = createHash('sha256').update('infraops-dev-only-kek').digest();
  if (!raw || raw.length !== 32) throw new Error('KEK must be exactly 32 bytes');
  kek = raw;
  return kek;
}

function gcmEncrypt(key: Buffer, plaintext: Buffer): { ciphertext: Buffer; iv: Buffer; authTag: Buffer } {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

function gcmDecrypt(key: Buffer, ciphertext: Buffer, iv: Buffer, authTag: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function seal(plaintext: string): Sealed {
  const dek = randomBytes(32);
  const body = gcmEncrypt(dek, Buffer.from(plaintext, 'utf8'));
  const wrapped = gcmEncrypt(loadKek(), dek);
  dek.fill(0);
  return {
    ciphertext: body.ciphertext,
    iv: body.iv,
    authTag: body.authTag,
    wrappedDek: Buffer.concat([wrapped.iv, wrapped.authTag, wrapped.ciphertext]),
    kekVersion: config().KEK_VERSION,
  };
}

export function unseal(s: Sealed): string {
  const w = Buffer.from(s.wrappedDek);
  const dek = gcmDecrypt(loadKek(), w.subarray(28), w.subarray(0, 12), w.subarray(12, 28));
  try {
    return gcmDecrypt(dek, Buffer.from(s.ciphertext), Buffer.from(s.iv), Buffer.from(s.authTag)).toString('utf8');
  } finally {
    dek.fill(0);
  }
}

/** Compact single-string form for small secrets kept in one column (e.g. TOTP secrets). */
export function sealToString(plaintext: string): string {
  const s = seal(plaintext);
  return [s.kekVersion, s.iv, s.authTag, s.wrappedDek, s.ciphertext].map((p) => (typeof p === 'number' ? String(p) : p.toString('base64'))).join('.');
}

export function unsealFromString(value: string): string {
  const [v, iv, tag, dek, ct] = value.split('.');
  if (!v || !iv || !tag || !dek || !ct) throw new Error('Malformed sealed value');
  return unseal({ kekVersion: Number(v), iv: Buffer.from(iv, 'base64'), authTag: Buffer.from(tag, 'base64'), wrappedDek: Buffer.from(dek, 'base64'), ciphertext: Buffer.from(ct, 'base64') });
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Sealing of short-lived OAuth cookies (AES-256-GCM).
 *
 * The OAuth state and the token handoff travel through cookies so that neither
 * the authorization code nor the token ever appears in a URL (which would leak
 * into browser history, the `Referer` header and server access logs).
 *
 * Server-only.
 */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const IV_LENGTH = 12;
const KEY_LENGTH = 32;

/**
 * Each purpose gets its own derived key, so a state cookie can never be
 * replayed as a handoff cookie (or vice versa).
 */
export type CookiePurpose = 'oauth-state' | 'jira-handoff';

function deriveKey(secret: string, purpose: CookiePurpose): Buffer {
  const key = hkdfSync(
    'sha256',
    Buffer.from(secret, 'utf8'),
    Buffer.from('timesheet-cookie-salt', 'utf8'),
    Buffer.from(`timesheet:${purpose}`, 'utf8'),
    KEY_LENGTH
  );
  return Buffer.from(key);
}

/** Encrypt a plaintext into a `iv.tag.ciphertext` base64url string. */
export function sealCookie(secret: string, purpose: CookiePurpose, plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret, purpose), iv);
  cipher.setAAD(Buffer.from(purpose, 'utf8'));

  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [iv, tag, ciphertext].map((part) => part.toString('base64url')).join('.');
}

/** Decrypt a sealed cookie. Returns null when the value is malformed or tampered with. */
export function openCookie(secret: string, purpose: CookiePurpose, sealed: string): string | null {
  try {
    const parts = sealed.split('.');
    if (parts.length !== 3) return null;

    const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64url'));
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret, purpose), iv);
    decipher.setAAD(Buffer.from(purpose, 'utf8'));
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

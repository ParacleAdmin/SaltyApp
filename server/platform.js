/**
 * Node-specific primitives (randomness, password hashing, image storage).
 * The browser demo build swaps this file for src/demo/platform.js, so the rest of
 * server/ stays free of Node-only APIs.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_DIR } from './db.js';

export const randomBytes = (n) => new Uint8Array(crypto.randomBytes(n));
export const toBase64Url = (bytes) => Buffer.from(bytes).toString('base64url');

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(pw, stored) {
  const [alg, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(pw, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

/** Writes a base64 image to the uploads folder and returns its public URL. */
export function storeImage(ext, base64) {
  const name = `${toBase64Url(randomBytes(16))}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), Buffer.from(base64, 'base64'));
  return `/uploads/${name}`;
}

/** Deletes an image stored by storeImage(); a missing file or a foreign address is ignored. */
export function removeImage(url) {
  if (!isStoredImage(url)) return;
  const file = path.join(UPLOAD_DIR, path.basename(url));
  try {
    fs.unlinkSync(file);
  } catch {
    /* already gone */
  }
}

/** Whether saveImage() can keep this URL as is (an image stored earlier). */
export const isStoredImage = (url) => url.startsWith('/uploads/');

export const cookieSecure = process.env.COOKIE_SECURE === '1';

/** Operator accounts' e-mails, comma-separated (see server/operator.js). */
export const operatorEmails = () => process.env.OPERATOR_EMAILS || '';

/** Key of the e-mail service (Resend) that sends the operator their 문제 알림 mails; unset = no mails. */
export const mailKey = () => process.env.RESEND_API_KEY || '';

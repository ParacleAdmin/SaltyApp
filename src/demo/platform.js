/**
 * Browser replacement for server/platform.js (demo build only).
 * Passwords use PBKDF2 from Web Crypto; images stay inline as data URLs in the database.
 */
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export function toBase64Url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(pw, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const iterations = 100000;
  return `pbkdf2$${iterations}$${toB64(salt)}$${toB64(await pbkdf2(pw, salt, iterations))}`;
}

export async function verifyPassword(pw, stored) {
  const [alg, iter, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'pbkdf2') return false;
  const actual = await pbkdf2(pw, fromB64(saltB64), Number(iter));
  const expected = fromB64(hashB64);
  return actual.length === expected.length && actual.every((b, i) => b === expected[i]);
}

export function storeImage(_ext, base64, mime) {
  return `data:${mime};base64,${base64}`;
}

/** Demo images live inside the data, so there is no file to delete. */
export const removeImage = () => {};

/** Demo images are data URLs, which saveImage() checks and keeps again. */
export const isStoredImage = () => false;

export const cookieSecure = false;

/** In the demo the demo admin also plays the operator, to show the overview (see server/operator.js). */
export const operatorEmails = () => 'demo@saltybank.test';

/** No mails from the demo. */
export const mailKey = () => '';

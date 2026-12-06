/**
 * Supabase replacement for server/platform.js: Web Crypto randomness and
 * photos stored in the public Storage bucket "uploads".
 */
import { env, serviceHeaders } from './env.js';

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export function toBase64Url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const BUCKET = 'uploads';
const publicPrefix = () => `${env('SUPABASE_URL')}/storage/v1/object/public/${BUCKET}/`;

/** Uploads a base64 image to Storage and returns its public URL. */
export async function storeImage(ext, base64, mime) {
  const name = `${toBase64Url(randomBytes(16))}.${ext}`;
  const headers = { ...serviceHeaders(), 'Content-Type': mime, 'Cache-Control': 'max-age=31536000' };
  const res = await fetch(`${env('SUPABASE_URL')}/storage/v1/object/${BUCKET}/${name}`, {
    method: 'POST',
    headers,
    body: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
  });
  if (!res.ok) throw new Error(`Storage upload failed (${res.status}): ${await res.text()}`);
  return publicPrefix() + name;
}

/** Whether saveImage() can keep this URL as is (a photo already in the bucket). */
export const isStoredImage = (url) => url.startsWith(publicPrefix());

export const cookieSecure = true;

/** Operator accounts' e-mails, comma-separated: the function secret OPERATOR_EMAILS (see server/operator.js). */
export const operatorEmails = () => env('OPERATOR_EMAILS') || '';

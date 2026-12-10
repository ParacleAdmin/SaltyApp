import { isStoredImage, randomBytes, removeImage, storeImage, toBase64Url } from './platform.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new HttpError(status, message);
};

/**
 * Dates and times are kept in Korean time whatever the server's own time zone is
 * (Supabase Edge Functions run in UTC). They are stored as text: 'YYYY-MM-DD HH:MM:SS'.
 */
export const APP_TZ = 'Asia/Seoul';
const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
function clockParts(d) {
  const o = {};
  for (const p of clock.formatToParts(d)) o[p.type] = p.value;
  return o;
}
/** YYYY-MM-DD in Korean time. */
export function localDate(d = new Date()) {
  const p = clockParts(d);
  return `${p.year}-${p.month}-${p.day}`;
}
/** 'YYYY-MM-DD HH:MM:SS' in Korean time, the format of the *_at columns. */
export function localStamp(d = new Date()) {
  const p = clockParts(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
/** Minutes since midnight, Korean time. */
export function localMinutes(d = new Date()) {
  const p = clockParts(d);
  return Number(p.hour) * 60 + Number(p.minute);
}
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** 0 (Sunday) – 6 for a YYYY-MM-DD date. */
export const weekdayOf = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay();
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode(len = 6) {
  const bytes = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  return s;
}
export const randomToken = (bytes = 18) => toBase64Url(randomBytes(bytes));

export function str(v, max = 2000) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}
export function required(v, label, max = 200) {
  const s = str(v, max);
  if (!s) fail(400, `${label}을(를) 입력해 주세요.`);
  return s;
}
export function int(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Deletes the stored files of an images column (a JSON list of addresses) once its row is gone. */
export async function removeImages(json) {
  let list = [];
  try {
    list = JSON.parse(json || '[]');
  } catch {
    /* not a list */
  }
  if (Array.isArray(list)) for (const url of list) if (typeof url === 'string') await removeImage(url);
}

const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
/** Stores a base64 data URL image and returns its URL, or null when no image was given. */
export async function saveImage(dataUrl) {
  if (!dataUrl) return null;
  if (typeof dataUrl === 'string' && isStoredImage(dataUrl)) return dataUrl; // already stored
  const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
  if (!m || !MIME_EXT[m[1]]) fail(400, '이미지 형식을 확인해 주세요.');
  if ((m[2].length * 3) / 4 > 6 * 1024 * 1024) fail(400, '이미지는 6MB 이하만 올릴 수 있어요.');
  return await storeImage(MIME_EXT[m[1]], m[2], m[1]);
}

/** A word with the Korean particle that fits it, as josa() in src/lib.js: josa('교구', '을/를') → '교구를'. */
export function josa(word, pair) {
  const [withFinal, withoutFinal] = pair.split('/');
  const code = String(word).charCodeAt(String(word).length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${withFinal}`;
  const final = code % 28;
  const takesFinal = pair === '으로/로' ? final !== 0 && final !== 8 : final !== 0;
  return `${word}${takesFinal ? withFinal : withoutFinal}`;
}

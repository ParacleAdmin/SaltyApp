import { useCallback, useEffect, useRef, useState } from 'react';
import { viewAs } from './viewAs.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** True in the browser-only demo build, where the backend runs inside the browser. */
export const IS_DEMO = import.meta.env.MODE === 'demo';
/** True in the Supabase build: Supabase Auth for accounts, the Edge Function "api" as the server. */
export const IS_SUPABASE = import.meta.env.MODE === 'supabase';
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
if (IS_SUPABASE && !(SUPABASE_URL && SUPABASE_KEY)) {
  throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY가 없어요. .env.supabase를 확인해 주세요.');
}
/**
 * What a Korean (두벌식) keyboard types for the English letters on the same keys, so an invite code
 * typed while the keyboard is on 한글 still reads as the letters: "ㅓㄱ7ㅔ7ㅜ" or "저7ㅔ" → "JR7P7N".
 * Hangul syllables are taken apart into their jamo first. Other characters stay as they are.
 */
const KEYS = {
  ㅂ: 'q', ㅈ: 'w', ㄷ: 'e', ㄱ: 'r', ㅅ: 't', ㅛ: 'y', ㅕ: 'u', ㅑ: 'i', ㅐ: 'o', ㅔ: 'p',
  ㅁ: 'a', ㄴ: 's', ㅇ: 'd', ㄹ: 'f', ㅎ: 'g', ㅗ: 'h', ㅓ: 'j', ㅏ: 'k', ㅣ: 'l',
  ㅋ: 'z', ㅌ: 'x', ㅊ: 'c', ㅍ: 'v', ㅠ: 'b', ㅜ: 'n', ㅡ: 'm',
  ㅃ: 'Q', ㅉ: 'W', ㄸ: 'E', ㄲ: 'R', ㅆ: 'T', ㅒ: 'O', ㅖ: 'P',
};
const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const MEDIALS = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'];
const FINALS = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const COMPAT = 'ㄱㄲㄳㄴㄵㄶㄷㄸㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅃㅄㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const COMPOUND = { ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ', ㅘ: 'ㅗㅏ', ㅙ: 'ㅗㅐ', ㅚ: 'ㅗㅣ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅡㅣ' };
export function hangulToKeys(text) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    let jamo = ch;
    if (code >= 0xac00 && code <= 0xd7a3) {
      const n = code - 0xac00;
      jamo = INITIALS[Math.floor(n / 588)] + MEDIALS[Math.floor((n % 588) / 28)] + FINALS[n % 28];
    } else if (COMPAT.includes(ch)) {
      jamo = COMPOUND[ch] || ch;
    }
    for (const j of jamo) out += KEYS[j] || j;
  }
  return out;
}

/** The app's base path without the trailing slash ('' locally, '/SaltyApp' on GitHub Pages). */
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');
/** Absolute URL of an in-app path, for links shared outside the app (QR codes, invites). */
export const appUrl = (path) => `${location.origin}${BASE_PATH}${path}`;

async function send(path, method, body) {
  const json = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(viewAs() ? { 'X-View-As': viewAs() } : {}) };
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  if (import.meta.env.MODE === 'supabase') {
    // The list of social logins is public: don't wait for the stored sign-in (which can hang, e.g. while another window refreshes it).
    const token = path === '/auth/providers' ? null : await (await import('./supabase.js')).accessToken();
    return fetch(`${SUPABASE_URL}/functions/v1/api${path}`, {
      method,
      headers: { ...json, apikey: SUPABASE_KEY, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: payload,
    });
  }
  return fetch(`/api${path}`, { method, headers: json, body: payload, credentials: 'same-origin' });
}

export async function api(path, { method = 'GET', body } = {}) {
  if (import.meta.env.MODE === 'demo') {
    // Written out (not IS_DEMO) so other builds drop the in-browser backend entirely.
    const { demoRequest } = await import('./demo/backend.js');
    const { status, data } = await demoRequest(path, { method, body });
    if (status >= 400) throw new ApiError(status, data?.error || '요청을 처리하지 못했어요.');
    return data;
  }
  let res;
  try {
    res = await send(path, method, body);
  } catch {
    throw new ApiError(0, '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(res.status, data?.error || '요청을 처리하지 못했어요.');
  return data;
}

/** Fetches `path` (skips when null) and exposes { data, error, loading, reload, setData }. */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: false, path: null });
  const seq = useRef(0);
  const load = useCallback(
    async (quiet = false) => {
      if (!path) return;
      const n = ++seq.current;
      if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const data = await api(path);
        if (n === seq.current) setState({ data, error: null, loading: false, path });
      } catch (error) {
        if (n === seq.current) setState((s) => ({ ...s, error, loading: false, path }));
      }
    },
    [path],
  );
  useEffect(() => {
    load();
  }, [load]);
  const setData = useCallback((fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), []);
  return {
    data: state.data,
    error: state.error,
    // Also "loading" for the first render after `path` changes, before the effect has started the request.
    loading: !!path && (state.loading || state.path !== path),
    reload: () => load(true),
    setData,
  };
}

/* ---------- dates ---------- */

const pad = (n) => String(n).padStart(2, '0');
export const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toDateStr(new Date());
export const isDateStr = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseDate(s).getTime());
export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtDate(s, { year = false, weekday = true } = {}) {
  if (!s) return '';
  const d = parseDate(s.slice(0, 10));
  const y = year || d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}년 ` : '';
  return `${y}${d.getMonth() + 1}월 ${d.getDate()}일${weekday ? ` (${WD[d.getDay()]})` : ''}`;
}
export const fmtShort = (s) => {
  const d = parseDate(s.slice(0, 10));
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
export const weekday = (s) => WD[parseDate(s).getDay()];

/* ---------- event times ---------- */

/** "HH:MM" ⇄ minutes after midnight. */
export const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMinutes = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** "1시간 30분" */
export function fmtDuration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h && `${h}시간`, m && `${m}분`].filter(Boolean).join(' ') || '0분';
}

/**
 * When an event happens. start_time belongs to start_date and end_time to end_date;
 * events without start_time are all-day (old events may carry a free-text `time` instead).
 * `dates: false` leaves out the date of a one-day event.
 */
export function eventWhen(e, { dates = true } = {}) {
  if (e.end_date !== e.start_date) {
    const from = `${fmtDate(e.start_date)}${e.start_time ? ` ${e.start_time}` : ''}`;
    const to = `${fmtDate(e.end_date)}${e.end_time ? ` ${e.end_time}` : ''}`;
    return `${from} ~ ${to}${e.time ? ` · ${e.time}` : ''}`;
  }
  const time = e.start_time ? `${e.start_time} – ${e.end_time}` : e.time || '하루 종일';
  return dates ? `${fmtDate(e.start_date)} · ${time}` : time;
}
export function nextSunday(from = today()) {
  const d = parseDate(from);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return toDateStr(d);
}
export function timeAgo(dt) {
  if (!dt) return '';
  const t = new Date(dt.replace(' ', 'T'));
  const diff = (Date.now() - t.getTime()) / 1000;
  if (diff < 60) return '방금';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}일 전`;
  return fmtDate(dt.slice(0, 10), { weekday: false });
}

/* ---------- numbers ---------- */

export const won = (n) => `${Math.round(n || 0).toLocaleString('ko-KR')}원`;
export const pct = (r) => (r == null ? '-' : `${Math.round(r * 100)}%`);

/* ---------- misc ---------- */

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** Reads an image file and downsizes it to a JPEG data URL (keeps uploads small). */
export function imageToDataUrl(file, maxDim = 1600) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('이미지 파일만 올릴 수 있어요.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function downloadCsv(filename, rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Minimal CSV parser (handles quotes, commas, CRLF). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\t') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Every status a record may have; 지각·온라인 are only on old records and are no longer picked. */
export const STATUS = {
  present: { label: '출석', short: '출', color: 'var(--st-present)' },
  both: { label: '출석+셀', short: '출+', color: 'var(--st-both)' },
  cell: { label: '셀 모임만', short: '셀', color: 'var(--st-cell)' },
  absent: { label: '결석', short: '결', color: 'var(--st-absent)' },
  late: { label: '지각', short: '지', color: 'var(--st-late)' },
  online: { label: '온라인', short: '온', color: 'var(--st-online)' },
};
/** Status label; 셀 follows the community's small-group name (셀/반/목장...). */
export const statusLabel = (st, cellLabel = '셀') => (st === 'cell' ? `${cellLabel} 모임만` : st === 'both' ? `출석+${cellLabel}` : STATUS[st]?.label);
/** The statuses one can pick: 출석 (예배만), 출석+셀, 셀 모임만, 결석. */
export const STATUS_ORDER = ['present', 'both', 'cell', 'absent'];
export const ATTENDED = new Set(['present', 'both', 'late', 'online']);
/** A count for each status, all at 0. */
export const statusCounts = () => Object.fromEntries(Object.keys(STATUS).map((k) => [k, 0]));

/**
 * A word with the Korean particle that fits it: josa('교구', '을/를') → '교구를',
 * josa('셀', '을/를') → '셀을'. Pairs: '을/를', '은/는', '이/가', '과/와', '으로/로'.
 */
export function josa(word, pair) {
  const [withFinal, withoutFinal] = pair.split('/');
  const code = String(word).charCodeAt(String(word).length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${withFinal}`;
  const final = code % 28;
  // 으로/로: words ending in ㄹ take 로.
  const takesFinal = pair === '으로/로' ? final !== 0 && final !== 8 : final !== 0;
  return `${word}${takesFinal ? withFinal : withoutFinal}`;
}

/**
 * 생일 with hyphens added as it is typed: 19881102 → 1988-11-02. Only what starts with a 4-digit
 * year is changed, so a 생일 kept without its year (03-15) stays as it is.
 */
export function formatBirthday(value) {
  const s = String(value ?? '');
  if (!/^\d{4}[\d\-/.\s]*$/.test(s)) return s; // 1988-11-02, 1988/11/02, 1988.11.02 or just digits
  const all = s.replace(/\D/g, '').slice(0, 8);
  const year = all.slice(0, 4);
  // Month and day only take real values: a digit that cannot lead to one is dropped (month 13, day 32, 2/30 …),
  // and a first digit that can only be a single-digit month or day gets its 0 (2 → 02).
  let month = '';
  let day = '';
  for (const c of all.slice(4)) {
    if (month.length < 2) {
      if (month === '') month = c === '0' || c === '1' ? c : `0${c}`;
      else if (month === '0' ? c !== '0' : c <= '2') month += c;
    } else {
      const max = new Date(Number(year) || 2000, Number(month), 0).getDate();
      if (day === '') day = Number(`${c}0`) <= max || c === '0' ? c : `0${c}`;
      else if (Number(day + c) >= 1 && Number(day + c) <= max) day += c;
    }
  }
  return [year, month, day].filter((x, k) => x !== '' || k === 0).join('-');
}

/** 생일 to show: 1988/11/02, or 11/02 when the year is not known. */
export const birthdayText = (b) => (b ? b.replaceAll('-', '/') : '');

/**
 * A phone number with hyphens added as it is typed: 01012345678 → 010-1234-5678,
 * 0212345678 → 02-1234-5678. Anything but digits is dropped.
 */
export function formatPhone(value) {
  const d = String(value ?? '').replace(/\D/g, '');
  if (d.startsWith('02')) {
    const x = d.slice(0, 10);
    if (x.length <= 2) return x;
    if (x.length <= 5) return `02-${x.slice(2)}`;
    if (x.length <= 9) return `02-${x.slice(2, 5)}-${x.slice(5)}`;
    return `02-${x.slice(2, 6)}-${x.slice(6)}`;
  }
  const x = d.slice(0, 11);
  if (x.length <= 3) return x;
  if (x.length <= 7) return `${x.slice(0, 3)}-${x.slice(3)}`;
  if (x.length <= 10) return `${x.slice(0, 3)}-${x.slice(3, 6)}-${x.slice(6)}`;
  return `${x.slice(0, 3)}-${x.slice(3, 7)}-${x.slice(7)}`;
}

/** A 셀 as people see it: '1교구 · 1셀' when the community has the 교구 level, else '1셀'. */
export const cellTitle = (cell, groupLabel) => (groupLabel && cell?.group_name ? `${cell.group_name} · ${cell.name}` : cell?.name ?? '');

/** Whether text holds the search word, big and small letters alike (Kim finds kim, KIM …). */
export function hasText(text, word) {
  const w = String(word ?? '').trim().toLowerCase();
  return !w || String(text ?? '').toLowerCase().includes(w);
}

/** 권한 in a community: memberships.role → its name and badge tone. */
const ROLES = {
  admin: { label: '관리자', tone: 'blue' },
  pastor: { label: '교역자', tone: 'purple' },
  member: { label: '구성원', tone: 'gray' },
};
export const roleOf = (role) => ROLES[role] || ROLES.member;

/** How someone shows in a community: 관리자, 교역자, 셀 리더 or 구성원. */
export function meLabel(me, cellLabel) {
  if (me.isAdmin) return '관리자';
  if (me.isPastor) return '교역자';
  return me.isLeader ? `${cellLabel} 리더` : '구성원';
}

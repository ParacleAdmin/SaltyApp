/**
 * Rules shared by every build for 아이디 accounts: what a username and password may be, the
 * fields of the "가입 정보 입력" form, and the lock after many failed logins.
 */
import { q } from './db.js';
import { fail, localDate, localStamp, required, str } from './util.js';

export const USERNAME_RULE = '영문 소문자로 시작하는 4~20자 (영문 소문자, 숫자, _)';
const USERNAME_RE = /^[a-z][a-z0-9_]{3,19}$/;
const RESERVED = new Set(['admin', 'administrator', 'operator', 'root', 'system', 'support', 'help', 'saltyapp', 'saltybank']);

export const normUsername = (v) => String(v ?? '').trim().toLowerCase();

/** Why `username` (already normalized) can't be taken, or '' when it can. */
export async function usernameProblem(username) {
  if (!USERNAME_RE.test(username)) return `아이디는 ${USERNAME_RULE}로 정해 주세요.`;
  if (RESERVED.has(username)) return '쓸 수 없는 아이디예요. 다른 아이디를 정해 주세요.';
  if (await q.get('SELECT 1 AS x FROM users WHERE username = ?', username)) return '이미 쓰고 있는 아이디예요.';
  return '';
}

export function passwordProblem(pw) {
  if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return '비밀번호는 영문과 숫자를 포함해 8자 이상이어야 해요.';
  if (pw.length > 72) return '비밀번호는 72자 이하로 정해 주세요.';
  return '';
}

/** 생년월일 (required): 'YYYY-MM-DD'; a date that can't be a birthday is an error. */
export function birthDate(v) {
  const s = str(v, 20);
  if (!s) fail(400, '생년월일을 입력해 주세요.');
  const m = /^(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})$/.exec(s);
  const date = m && `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const d = date && new Date(`${date}T00:00:00Z`);
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date || date < '1900-01-01' || date > localDate()) {
    fail(400, '생년월일을 확인해 주세요.');
  }
  return date;
}

/** 휴대폰 번호 (required): a Korean mobile number, kept as 010-1234-5678. */
export function phoneNumber(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d) fail(400, '휴대폰 번호를 입력해 주세요.');
  if (!/^01[016789]\d{7,8}$/.test(d)) fail(400, '휴대폰 번호를 확인해 주세요. 예: 010-1234-5678');
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

/** 성별 (required): '남' or '여'. */
export function genderValue(v) {
  const s = String(v ?? '').trim();
  if (s === '남' || s === '여') return s;
  fail(400, '성별을 골라 주세요.');
}

/** The "가입 정보 입력" fields: 아이디, 비밀번호, 이름, 생년월일, 성별, 휴대폰 and the terms. */
export async function accountFields(body, { needPassword = true } = {}) {
  const username = normUsername(body.username);
  const password = String(body.password ?? '');
  const name = required(body.name, '이름', 40);
  const birthday = birthDate(body.birthday);
  const gender = genderValue(body.gender);
  const phone = phoneNumber(body.phone);
  const problem = (await usernameProblem(username)) || (needPassword ? passwordProblem(password) : null);
  if (problem) fail(400, problem);
  if (!body.agree) fail(400, '이용약관과 개인정보 처리방침에 동의해 주세요.');
  return { username, password, name, birthday, gender, phone, agreedAt: localStamp() };
}

/** The account a login form's 아이디 (or e-mail) names. */
export const findLoginUser = (id) =>
  id ? q.get(`SELECT * FROM users WHERE ${id.includes('@') ? 'email' : 'username'} = ?`, id) : null;

export const WRONG_LOGIN = '아이디 또는 비밀번호가 맞지 않아요.';
const MAX_FAILS = 10;
const LOCK_MINUTES = 10;

/** After MAX_FAILS wrong passwords in a row an account takes no password for LOCK_MINUTES. */
export function assertNotLocked(row) {
  if (row.login_locked_until && new Date(row.login_locked_until) > new Date()) {
    fail(429, `비밀번호를 여러 번 틀려서 잠시 로그인을 막아 두었어요. ${LOCK_MINUTES}분 뒤에 다시 시도하거나 비밀번호 찾기를 해 주세요.`);
  }
}

export async function loginFailed(row) {
  await q.run('UPDATE users SET login_fails = login_fails + 1 WHERE id = ?', row.id);
  const { login_fails: fails } = await q.get('SELECT login_fails FROM users WHERE id = ?', row.id);
  if (fails >= MAX_FAILS) {
    const until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
    await q.run('UPDATE users SET login_fails = 0, login_locked_until = ? WHERE id = ?', until, row.id);
  }
}

export async function loginSucceeded(row) {
  if (row.login_fails || row.login_locked_until) {
    await q.run('UPDATE users SET login_fails = 0, login_locked_until = NULL WHERE id = ?', row.id);
  }
}

/** The user as the API hands it to the app. */
export const publicUser = (row) => ({
  id: row.id,
  email: row.email,
  username: row.username ?? null,
  name: row.name,
  phone: row.phone ?? null,
  birthday: row.birthday ?? null,
  gender: row.gender ?? null,
  provider: row.login_provider ?? null, // how they sign in: email, google, kakao, naver, apple
});

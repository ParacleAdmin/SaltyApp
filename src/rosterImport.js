/**
 * 명부 가져오기: turns a pasted table, a CSV file or an Excel (.xlsx) file into roster rows
 * { name, phone, birthday, gender, cell, group, units, teams, tags }. 역할 is set in the app.
 * `group` is the 교구: the 교구 column, else the sheet the row came from (an attendance file
 * often has one sheet per 교구); the server uses it to put the 셀 in that 교구, or to tell apart
 * cells of the same name on different sheets. units (단), teams (사역팀) and tags (태그) can
 * each come from several columns, and one cell can hold several names ('웰커밍 / 겨자씨').
 *
 * Column names are matched without what is in brackets: '셀(태그1-1)' is a 셀 column. A second
 * 셀 column holds 태그 (셀리더, 부셀리더 …), and 역할 / 직분 columns hold 태그 too.
 *
 * Church attendance sheets usually have a title and dates above the column names, so the
 * header row is looked for in the first rows instead of being assumed to be the first one.
 */
import { formatPhone, parseCsv } from './lib.js';

const HEADER_MAP = {
  name: ['이름', '성명', 'name'],
  phone: ['연락처', '전화', '전화번호', '휴대폰', '휴대폰번호', '휴대전화', '핸드폰', '핸드폰번호', 'phone'],
  birthday: ['생일', '생년월일', 'birthday'],
  gender: ['성별', 'gender'],
  cell: ['셀', '반', '목장', '구역', '조', '소그룹', 'cell'],
  group: ['교구'],
};
/** Columns that can repeat, each giving a list of names. */
const LIST_MAP = {
  units: ['단', '소속'],
  teams: ['사역팀', '팀', '사역'],
  tags: ['태그', '역할', '직분', '직책'],
};
const HEADER_ROWS = 20;

const norm = (h) =>
  String(h ?? '')
    .replace(/\s/g, '')
    .toLowerCase();
/** A column name without what is in brackets: '셀(태그1-1)' → '셀'. */
const headerKey = (h) => norm(h).replace(/\([^)]*\)/g, '');
/** '웰커밍 / 겨자씨' → ['웰커밍', '겨자씨'] */
const namesIn = (v) =>
  text(v)
    .split(/[/,]/)
    .map((n) => n.trim().slice(0, 20))
    .filter(Boolean);
const isoDate = (d) => d.toISOString().slice(0, 10);

function text(v) {
  if (v == null) return '';
  if (v instanceof Date) return isoDate(v);
  return String(v).trim();
}

/** Excel keeps dates as day counts from 1899-12-30; such a number in the 생년월일 column is one. */
function birthdayText(v) {
  const n = typeof v === 'number' ? v : /^\d{5}(\.0+)?$/.test(text(v)) ? Number(v) : null;
  if (n != null && n >= 10000 && n <= 60000) return isoDate(new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5));
  // A year alone (1995, '2003-') isn't a birthday the roster can keep.
  return /^\d{4}[-./]?$/.test(text(v)) ? '' : text(v);
}

function phoneText(v) {
  const s = text(v);
  return /^[\d\s().+-]+$/.test(s) ? formatPhone(s) : s;
}

/** One table (an array of rows, each an array of cells) → roster rows. */
export function rowsOfTable(table) {
  const hi = table.slice(0, HEADER_ROWS).findIndex((r) => r.some((c) => HEADER_MAP.name.includes(norm(c))));
  const header = hi >= 0 ? table[hi].map(headerKey) : [];
  const col = Object.fromEntries(Object.entries(HEADER_MAP).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))]));
  if (hi < 0) col.name = 0; // no column names: the first column is the name
  const all = (names) => header.flatMap((h, i) => (names.includes(h) ? [i] : []));
  const lists = Object.fromEntries(Object.entries(LIST_MAP).map(([k, names]) => [k, all(names)]));
  lists.tags.push(...all(HEADER_MAP.cell).filter((i) => i !== col.cell)); // a second 셀 column: 셀리더, 부셀리더 …
  const at = (r, i) => (i >= 0 ? r[i] : null);
  const listOf = (r, k) => [...new Set(lists[k].flatMap((i) => namesIn(r[i])))];
  return table
    .slice(hi + 1)
    .map((r) => ({
      name: text(at(r, col.name)),
      phone: phoneText(at(r, col.phone)),
      birthday: birthdayText(at(r, col.birthday)),
      gender: text(at(r, col.gender)),
      cell: text(at(r, col.cell)),
      group: text(at(r, col.group)),
      units: listOf(r, 'units'),
      teams: listOf(r, 'teams'),
      tags: listOf(r, 'tags'),
    }))
    .filter((r) => r.name && !HEADER_MAP.name.includes(norm(r.name)));
}

/** '1교구(27년도)' → '1교구', '부부셀 출석부' → '부부셀': the sheet name as a 교구 name. */
export function groupOfSheet(name) {
  const s = String(name ?? '')
    .replace(/\([^)]*\)/g, '')
    .replace(/(출석부|명단|명부)/g, '')
    .trim();
  return s || String(name ?? '').trim();
}

/** A pasted table or CSV text → [{ name: null, rows }] */
export const sheetsOfText = (raw) => [{ name: null, rows: rowsOfTable(parseCsv(raw)) }];

/** An .xlsx file (File or ArrayBuffer) → [{ name, rows }], sheets without anyone left out. */
export async function sheetsOfExcel(file) {
  const { default: readExcelFile } = await import('read-excel-file/universal-single-thread');
  const data = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  const sheets = await readExcelFile(data);
  return sheets
    .map(({ sheet, data: table }) => ({ name: sheet, rows: rowsOfTable(table).map((r) => ({ ...r, group: r.group || groupOfSheet(sheet) })) }))
    .filter((s) => s.rows.length);
}

const digits = (s) => String(s || '').replace(/\D/g, '');

/** The same person listed twice (same name and phone) is kept once. → { rows, duplicates } */
export function withoutDuplicates(rows) {
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const key = digits(r.phone) && `${r.name}|${digits(r.phone)}`;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(r);
  }
  return { rows: out, duplicates: rows.length - out.length };
}

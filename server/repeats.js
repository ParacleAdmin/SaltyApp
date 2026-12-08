/**
 * 반복 예배: weekly rules ("주일 예배 · 매주 일요일 · 11:00") that make each day's service when
 * that day comes, so nobody has to make the same service every week. Services are made up to
 * today only; future ones appear on their day.
 */
import { q } from './db.js';
import { addDays, fail, localDate, randomToken, required, str, weekdayOf } from './util.js';

/** At most this many days are filled in at once (a community nobody opened for a long time). */
const MAX_DAYS = 400;

/** [0, 3] → '03'. Throws when no day is chosen. */
export function weekdaysOf(v) {
  const days = [...new Set((Array.isArray(v) ? v : String(v ?? '').split('')).map(Number))]
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    .sort();
  if (!days.length) fail(400, '반복할 요일을 골라 주세요.');
  return days.join('');
}

/** The fields of a rule from a request body. */
export function repeatInput(body, cur = {}) {
  return {
    title: required(body.title ?? cur.title, '예배 이름', 40),
    weekdays: body.weekdays !== undefined ? weekdaysOf(body.weekdays) : cur.weekdays,
    time: body.time !== undefined ? str(body.time, 5) : cur.time ?? null,
    memo: body.memo !== undefined ? str(body.memo, 500) : cur.memo ?? null,
  };
}

/** Makes the services of every rule of the community that are due by today. */
export async function makeDueServices(communityId) {
  const today = localDate();
  const rules = await q.all(
    'SELECT * FROM service_repeats WHERE community_id = ? AND start_date <= ? AND (last_date IS NULL OR last_date < ?)',
    communityId,
    today,
    today,
  );
  for (const r of rules) {
    let day = r.last_date ? addDays(r.last_date, 1) : r.start_date;
    const oldest = addDays(today, -MAX_DAYS);
    if (day < oldest) day = oldest;
    for (; day <= today; day = addDays(day, 1)) {
      if (!r.weekdays.includes(String(weekdayOf(day)))) continue;
      await q.run(
        `INSERT INTO services (community_id, title, date, time, memo, checkin_token, repeat_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (repeat_id, date) DO NOTHING`,
        communityId,
        r.title,
        day,
        r.time,
        r.memo,
        randomToken(12),
        r.id,
        r.created_by,
      );
    }
    await q.run('UPDATE service_repeats SET last_date = ? WHERE id = ?', today, r.id);
  }
}

/** The next day (from today on) a rule makes a service. */
export function nextDate(rule, from = localDate()) {
  let day = rule.start_date > from ? rule.start_date : from;
  for (let i = 0; i < 7; i++, day = addDays(day, 1)) if (rule.weekdays.includes(String(weekdayOf(day)))) return day;
  return null;
}

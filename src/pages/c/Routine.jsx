import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Flame, Pencil, Plus, Repeat, Timer, Trash2, Users } from 'lucide-react';
import { Elapsed, PressButton, SessionsModal, fmtSeconds, hintTimer, startTimer, stopTimer } from '../../components/RoutineTimer.jsx';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, addDays, fmtDate, parseDate, today, useApi } from '../../lib.js';
import { Button, Empty, ErrorBox, Field, IconButton, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const COLORS = ['#4c6ef5', '#12b886', '#f59f00', '#e8590c', '#d6336c', '#7048e8'];
const TABS = [
  { value: 'today', label: '오늘' },
  { value: 'week', label: '이번 주' },
  { value: 'manage', label: '관리' },
];
const PEOPLE_TAB = { value: 'people', label: '구성원' }; // 관리자 only

const weekdayOf = (d) => parseDate(d).getDay();
const sundayOf = (d) => addDays(d, -weekdayOf(d));

/** '매일', '평일', '주말' or '월·수·금'. */
function daysLabel(days) {
  const set = new Set(days);
  if (set.size === 7) return '매일';
  if (set.size === 5 && [1, 2, 3, 4, 5].every((n) => set.has(n))) return '평일';
  if (set.size === 2 && set.has(0) && set.has(6)) return '주말';
  return WD.filter((_, i) => set.has(i)).join('·');
}

export default function Routine() {
  const { base, me } = useCommunity();
  const [tab, setTabState] = useState('today');
  const [weekStart, setWeekStart] = useState(() => sundayOf(today()));
  const [editing, setEditing] = useState(null); // {} new, or a routine
  const [sessionsFor, setSessionsFor] = useState(null); // a timed routine whose records are open
  const weekEnd = addDays(weekStart, 6);
  const { data, error, loading, reload, setData } = useApi(`${base}/routines?from=${weekStart}&to=${weekEnd}`);
  const routines = data?.routines || [];
  const now = today();

  const setTab = (t) => {
    if (t !== 'week') setWeekStart(sundayOf(now)); // 오늘 and 관리 look at this week
    setTabState(t);
  };

  /** Checks a day off (or takes it back) at once, then tells the server; a refusal puts it back. */
  const toggle = async (r, date) => {
    const done = !r.done.includes(date);
    setData((d) => ({
      ...d,
      routines: d.routines.map((x) => (x.id === r.id ? { ...x, done: done ? [...x.done, date].sort() : x.done.filter((y) => y !== date) } : x)),
    }));
    try {
      await api(`${base}/routines/${r.id}/check`, { method: 'PUT', body: { date, done } });
      reload();
    } catch (e) {
      toast(e.message, 'error');
      reload();
    }
  };

  const remove = async (r) => {
    if (!(await confirmDialog(`"${r.name}" 루틴을 지울까요?`, { okText: '지우기', danger: true, detail: '체크한 기록도 함께 지워져요.' }))) return;
    try {
      await api(`${base}/routines/${r.id}`, { method: 'DELETE' });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const running = data?.running || null;
  const secondsToday = (r) => (data?.sessions || []).filter((s) => s.routine_id === r.id && s.date === now).reduce((sum, s) => sum + s.seconds, 0);

  const scheduledToday = routines.filter((r) => r.days.includes(weekdayOf(now)));
  const doneToday = scheduledToday.filter((r) => r.done.includes(now));

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <PageHeader
        title="루틴"
        sub="매일 또는 정해진 요일에 하는 일을 관리하고, 오늘 한 일을 체크해요."
        actions={
          <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
            루틴 추가
          </Button>
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && !routines.length && !me.isAdmin && (
        <Empty icon={Repeat} title="아직 루틴이 없어요" action={<Button icon={Plus} onClick={() => setEditing({})}>첫 루틴 만들기</Button>}>
          말씀 읽기, 기도, 운동처럼 꾸준히 하고 싶은 일을 루틴으로 만들어 보세요.
        </Empty>
      )}
      {data && (routines.length > 0 || me.isAdmin) && (
        <>
          <div className="mb-12">
            <Segmented value={tab} onChange={setTab} options={me.isAdmin ? [...TABS, PEOPLE_TAB] : TABS} />
          </div>
          {!routines.length && tab !== 'people' && (
            <Empty icon={Repeat} title="아직 루틴이 없어요" action={<Button icon={Plus} onClick={() => setEditing({})}>첫 루틴 만들기</Button>}>
              말씀 읽기, 기도, 운동처럼 꾸준히 하고 싶은 일을 루틴으로 만들어 보세요.
            </Empty>
          )}

          {tab === 'people' && <PeopleView base={base} />}

          {tab === 'today' && routines.length > 0 && (
            <>
              <div className="card routine-sum">
                <div className="row between">
                  <strong>{fmtDate(now)}</strong>
                  <span className="muted">
                    {scheduledToday.length ? `${doneToday.length} / ${scheduledToday.length} 완료` : '오늘 할 루틴이 없어요'}
                  </span>
                </div>
                {scheduledToday.length > 0 && (
                  <div className="routine-bar">
                    <span style={{ width: `${(doneToday.length / scheduledToday.length) * 100}%` }} />
                  </div>
                )}
              </div>
              <div className="routine-list">
                {scheduledToday
                  .slice()
                  .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'))
                  .map((r) => {
                    const done = r.done.includes(now);
                    const isRunning = running?.routine_id === r.id;
                    const sec = secondsToday(r);
                    return (
                      <div key={r.id} className="routine-rowwrap">
                        <PressButton
                          className={`routine-row ${done ? 'done' : ''} ${isRunning ? 'running' : ''}`}
                          style={{ '--c': r.color }}
                          aria-pressed={done}
                          onTap={() => (!r.timed ? toggle(r, now) : isRunning ? stopTimer(base, r, running, reload) : hintTimer())}
                          onLong={r.timed ? () => startTimer(base, r, running, reload) : undefined}
                        >
                          <span className="routine-check">{done && <Check size={16} />}</span>
                          <span className="grow">
                            <strong>{r.name}</strong>
                            <small>
                              {r.timed && '⏱ '}
                              {r.time ? `${r.time} · ` : ''}
                              {daysLabel(r.days)}
                              {r.timed && !isRunning && !sec ? ' · 길게 눌러 시작' : ''}
                            </small>
                          </span>
                          {isRunning ? (
                            <span className="routine-timer">
                              <Elapsed key={running.id} seconds={running.seconds} /> <small>눌러서 종료</small>
                            </span>
                          ) : (
                            r.timed && sec > 0 && <span className="routine-timer done">{fmtSeconds(sec)}</span>
                          )}
                          {r.streak > 0 && (
                            <span className="routine-streak">
                              <Flame size={14} /> {r.streak}일
                            </span>
                          )}
                        </PressButton>
                        {r.timed && <IconButton icon={Timer} label="시간 기록 보기" onClick={() => setSessionsFor(r)} />}
                      </div>
                    );
                  })}
                {!scheduledToday.length && <div className="card muted">오늘은 쉬는 날이에요. 다른 요일의 루틴은 "이번 주"에서 볼 수 있어요.</div>}
              </div>
            </>
          )}

          {tab === 'week' && routines.length > 0 && (
            <>
              <WeekNav weekStart={weekStart} setWeekStart={setWeekStart} />
              <WeekCards routines={routines} weekStart={weekStart} onToggle={toggle} />
            </>
          )}

          {tab === 'manage' && routines.length > 0 && (
            <div className="routine-list">
              {routines.map((r) => (
                <div key={r.id} className="card routine-manage" style={{ '--c': r.color }}>
                  <i className="dot" />
                  <div className="grow">
                    <strong>{r.name}</strong>
                    <small className="muted">
                      {daysLabel(r.days)}
                      {r.time ? ` · ${r.time}` : ''}
                      {r.timed ? ' · ⏱ 시간 측정' : ''}
                      {r.streak > 0 ? ` · ${r.streak}일 연속` : ''}
                    </small>
                    {r.note && <p className="small muted mt-4">{r.note}</p>}
                  </div>
                  {r.timed && <IconButton icon={Timer} label="시간 기록" onClick={() => setSessionsFor(r)} />}
                  <IconButton icon={Pencil} label="수정" onClick={() => setEditing(r)} />
                  <IconButton icon={Trash2} label="삭제" onClick={() => remove(r)} />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {sessionsFor && <SessionsModal base={base} routine={sessionsFor} onClose={() => setSessionsFor(null)} onChanged={reload} />}
      {editing && (
        <RoutineModal
          routine={editing}
          base={base}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function RoutineModal({ routine, base, onClose, onSaved }) {
  const isNew = !routine.id;
  const [form, setForm] = useState({
    name: routine.name || '',
    days: routine.days || [0, 1, 2, 3, 4, 5, 6],
    time: routine.time || '',
    color: routine.color || COLORS[0],
    note: routine.note || '',
    timed: !!routine.timed,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleDay = (n) => set('days', form.days.includes(n) ? form.days.filter((d) => d !== n) : [...form.days, n].sort());

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { name: form.name, days: form.days, time: form.time || null, color: form.color, note: form.note, timed: form.timed };
      if (isNew) await api(`${base}/routines`, { method: 'POST', body });
      else await api(`${base}/routines/${routine.id}`, { method: 'PATCH', body });
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isNew ? '루틴 추가' : '루틴 수정'}
      onClose={onClose}
      small
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" form="routine-form" loading={busy}>
            저장
          </Button>
        </>
      }
    >
      <form id="routine-form" onSubmit={save}>
        <ErrorBox error={error} />
        <Field label="루틴 이름" required>
          <input className="input" value={form.name} maxLength={40} placeholder="예: 아침 말씀 읽기" onChange={(e) => set('name', e.target.value)} autoFocus={isNew} required />
        </Field>
        <Field label="반복 요일">
          <div className="routine-pick">
            {WD.map((w, i) => (
              <button key={w} type="button" className={form.days.includes(i) ? 'on' : ''} onClick={() => toggleDay(i)} aria-pressed={form.days.includes(i)}>
                {w}
              </button>
            ))}
          </div>
          <div className="row gap-8 mt-8">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('days', [0, 1, 2, 3, 4, 5, 6])}>
              매일
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('days', [1, 2, 3, 4, 5])}>
              평일
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('days', [0, 6])}>
              주말
            </button>
          </div>
        </Field>
        <Field label="시간" hint="정하지 않아도 돼요.">
          <TimeSelect value={form.time} onChange={(v) => set('time', v)} />
        </Field>
        <Field label="시간 측정" hint="켜면 길게 눌러 시작하고, 다시 눌러 끝내요. 잰 시간은 일정(일)에 기록돼요.">
          <label className="row gap-8">
            <input type="checkbox" checked={form.timed} onChange={(e) => set('timed', e.target.checked)} /> 시간을 재는 루틴이에요
          </label>
        </Field>
        <Field label="색">
          <div className="routine-colors">
            {COLORS.map((c) => (
              <button key={c} type="button" className={form.color === c ? 'on' : ''} style={{ background: c }} onClick={() => set('color', c)} aria-label={`색 ${c}`} aria-pressed={form.color === c} />
            ))}
          </div>
        </Field>
        <Field label="메모">
          <input className="input" value={form.note} maxLength={200} placeholder="선택" onChange={(e) => set('note', e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

/** The week's name and its previous / this / next buttons. */
function WeekNav({ weekStart, setWeekStart }) {
  const now = today();
  return (
    <div className="cal-head">
      <h2>
        {fmtDate(weekStart)} – {fmtDate(addDays(weekStart, 6))}
      </h2>
      <div className="row gap-4">
        <IconButton icon={ChevronLeft} label="이전 주" onClick={() => setWeekStart(addDays(weekStart, -7))} />
        <Button size="sm" variant="secondary" onClick={() => setWeekStart(sundayOf(now))}>
          이번 주
        </Button>
        <IconButton icon={ChevronRight} label="다음 주" onClick={() => setWeekStart(addDays(weekStart, 7))} />
      </div>
    </div>
  );
}

/** Each routine with its seven days of the week; without onToggle the days only show (someone else's). */
function WeekCards({ routines, weekStart, onToggle }) {
  const now = today();
  return (
    <div className="routine-list">
      {routines.map((r) => {
        const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
        const planned = week.filter((d) => r.days.includes(weekdayOf(d)) && d <= now);
        const doneCount = planned.filter((d) => r.done.includes(d)).length;
        return (
          <div key={r.id} className="card routine-week" style={{ '--c': r.color }}>
            <div className="row between gap-8">
              <span className="routine-name">
                <i className="dot" /> <strong>{r.name}</strong>
                {r.time && <small>{r.time}</small>}
              </span>
              <span className="muted small">
                {r.streak > 0 && (
                  <span className="routine-streak" style={{ marginRight: 8 }}>
                    <Flame size={14} /> {r.streak}일
                  </span>
                )}
                {planned.length ? `${doneCount}/${planned.length}` : '—'}
              </span>
            </div>
            <div className="routine-days">
              {week.map((d) => {
                const on = r.days.includes(weekdayOf(d));
                const done = r.done.includes(d);
                const future = d > now;
                return (
                  <button
                    key={d}
                    type="button"
                    className={`routine-day ${on ? 'on' : 'off'} ${done ? 'done' : ''} ${d === now ? 'today' : ''} ${on && !done && !future && d < now ? 'missed' : ''}`}
                    disabled={!on || future || !onToggle}
                    onClick={() => onToggle?.(r, d)}
                    aria-label={`${fmtDate(d)} ${r.name} ${done ? '완료' : '안 함'}`}
                    aria-pressed={done}
                  >
                    <small>{WD[weekdayOf(d)]}</small>
                    <span>{done ? <Check size={15} /> : parseDate(d).getDate()}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 관리자: everyone in the community, then one person's routines to read. */
function PeopleView({ base }) {
  const [person, setPerson] = useState(null);
  const { data, error, loading, reload } = useApi(`${base}/routines/people`);
  if (person) return <PersonView base={base} person={person} onBack={() => setPerson(null)} />;
  return (
    <>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      <p className="muted small mb-8">구성원의 루틴을 볼 수 있어요. 보기만 하고 바꿀 수는 없어요.</p>
      <div className="routine-list">
        {(data || []).map((p) => (
          <button key={p.id} type="button" className="card card-link routine-person" onClick={() => setPerson(p)}>
            <Users size={18} />
            <span className="grow">
              <strong>{p.name}</strong>
              <small className="muted">{p.routines ? `루틴 ${p.routines}개` : '루틴 없음'}</small>
            </span>
            {p.planned > 0 && <span className="muted small">이번 주 {p.done}/{p.planned}</span>}
            <ChevronRight size={18} color="var(--text-3)" />
          </button>
        ))}
      </div>
    </>
  );
}

function PersonView({ base, person, onBack }) {
  const [weekStart, setWeekStart] = useState(() => sundayOf(today()));
  const { data, error, loading, reload } = useApi(`${base}/routines/user/${person.id}?from=${weekStart}&to=${addDays(weekStart, 6)}`);
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm mb-8" onClick={onBack}>
        <ChevronLeft size={15} /> 구성원 목록
      </button>
      <h2 className="mb-8">{person.name}님의 루틴</h2>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && !data.routines.length && <div className="card muted">아직 루틴이 없어요.</div>}
      {data && data.routines.length > 0 && (
        <>
          <WeekNav weekStart={weekStart} setWeekStart={setWeekStart} />
          <WeekCards routines={data.routines} weekStart={weekStart} />
        </>
      )}
    </>
  );
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * 오전/오후 · 시 · 분 as three lists, the minutes 00 to 59 in order (the browser's own time picker
 * wraps its minutes around). value and onChange use 'HH:MM' (24 hours); '' is no time.
 */
function TimeSelect({ value, onChange }) {
  const set = /^\d{2}:\d{2}$/.test(value || '');
  const h24 = set ? Number(value.slice(0, 2)) : null;
  const min = set ? Number(value.slice(3)) : null;
  const pm = set ? h24 >= 12 : false;
  const h12 = set ? h24 % 12 || 12 : null;
  // A part picked while no time is set starts from 오전 6:00.
  const emit = (next) => {
    const t = { pm: false, h12: 6, min: 0, ...(set ? { pm, h12, min } : {}), ...next };
    onChange(`${pad((t.h12 % 12) + (t.pm ? 12 : 0))}:${pad(t.min)}`);
  };
  return (
    <div className="time-select">
      <select className="select" value={set ? (pm ? 'pm' : 'am') : ''} onChange={(e) => emit({ pm: e.target.value === 'pm' })} aria-label="오전 오후">
        {!set && <option value="">--</option>}
        <option value="am">오전</option>
        <option value="pm">오후</option>
      </select>
      <select className="select" value={set ? h12 : ''} onChange={(e) => emit({ h12: Number(e.target.value) })} aria-label="시">
        {!set && <option value="">--</option>}
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
          <option key={h} value={h}>
            {h}시
          </option>
        ))}
      </select>
      <select className="select" value={set ? min : ''} onChange={(e) => emit({ min: Number(e.target.value) })} aria-label="분">
        {!set && <option value="">--</option>}
        {Array.from({ length: 60 }, (_, i) => i).map((m) => (
          <option key={m} value={m}>
            {pad(m)}분
          </option>
        ))}
      </select>
      {set && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange('')}>
          지우기
        </button>
      )}
    </div>
  );
}

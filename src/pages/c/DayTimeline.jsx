import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Cake, ChevronLeft, ChevronRight, ExternalLink, Plus, Timer, ZoomIn } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import EventModal, { EventBadges } from '../../components/EventModal.jsx';
import { addDays, appUrl, fmtDate, fmtDuration, fromMinutes, isDateStr, today, toMinutes, useApi } from '../../lib.js';
import { Badge, Button, ErrorBox, IconButton, PageHeader } from '../../components/ui.jsx';
import { fmtSeconds } from '../../components/RoutineTimer.jsx';

const DAY = 24 * 60; // the timeline runs 00:00 – 23:59, one pixel per minute
const SNAP = 30; // tapping an empty spot starts a new event on the half hour
const POPUP = 'saltybank-day';
const ZOOM_KEY = 'saltybank-day-zoom';
const ZOOM_IN = 5; // pixels per minute when zoomed in (normally 1)

/** The part of each timed event that falls on `day`, in minutes (multi-day events are clipped). */
function segmentsOn(events, day) {
  return events
    .filter((e) => e.start_time && e.start_date <= day && e.end_date >= day)
    .map((e) => ({
      e,
      start: e.start_date === day ? toMinutes(e.start_time) : 0,
      end: e.end_date === day && e.end_time ? toMinutes(e.end_time) : DAY,
      fromBefore: e.start_date < day,
      toAfter: e.end_date > day,
    }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Puts overlapping segments side by side: each gets `col` and `cols` (columns in its overlap group). */
function layoutColumns(segments) {
  const out = [];
  let group = [];
  let groupEnd = -1;
  let colEnds = [];
  const flush = () => {
    for (const s of group) s.cols = colEnds.length;
    out.push(...group);
    group = [];
    colEnds = [];
  };
  for (const seg of segments) {
    const s = { ...seg };
    if (group.length && s.start >= groupEnd) flush();
    let col = colEnds.findIndex((end) => end <= s.start);
    if (col === -1) col = colEnds.push(s.end) - 1;
    else colEnds[col] = s.end;
    s.col = col;
    group.push(s);
    groupEnd = group.length === 1 ? s.end : Math.max(groupEnd, s.end);
  }
  if (group.length) flush();
  return out;
}

/** Stacks segments into rows for the 24-hour overview bar. */
function layoutLanes(segments) {
  const laneEnds = [];
  return segments.map((s) => {
    let lane = laneEnds.findIndex((end) => end <= s.start);
    if (lane === -1) lane = laneEnds.push(s.end) - 1;
    else laneEnds[lane] = s.end;
    return { ...s, lane };
  });
}

/** Total minutes covered by at least one event. */
function busyMinutes(segments) {
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const s of segments) {
    if (s.start > curEnd) {
      total += curEnd - curStart;
      curStart = s.start;
      curEnd = s.end;
    } else curEnd = Math.max(curEnd, s.end);
  }
  return total + (curEnd - curStart);
}

const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/**
 * 하루 일정. On its own page the day is in the address (?date=); inside 일정's 일 view (embedded) the
 * calendar gives the day (date) and takes the change (onDate), and the page header is left to it.
 */
export default function DayTimeline({ embedded = false, date: givenDate, onDate }) {
  const { base, community } = useCommunity();
  const [params, setParams] = useSearchParams();
  const date = embedded ? givenDate : isDateStr(params.get('date')) ? params.get('date') : today();
  const setDate = embedded ? onDate : (d) => setParams(d === today() ? {} : { date: d }, { replace: true });

  const { data, error, loading, reload } = useApi(`${base}/events?from=${date}&to=${date}`);
  // 루틴 I measured this day (시간 측정): shown with the events, read only here.
  const routinesApi = useApi(`${base}/routines?from=${date}&to=${date}`);
  const [editing, setEditing] = useState(null);
  const [hover, setHover] = useState(null);
  // 분 단위로 보기: zoomed in, every minute is a few pixels tall so a short 루틴 run shows at its true length.
  const [zoomed, setZoomed] = useState(() => localStorage.getItem(ZOOM_KEY) === '1');
  const Z = zoomed ? ZOOM_IN : 1;
  const toggleZoom = () =>
    setZoomed((z) => {
      localStorage.setItem(ZOOM_KEY, z ? '0' : '1');
      return !z;
    });
  const [now, setNow] = useState(nowMinutes);
  const isToday = date === today();
  const inPopup = window.name.startsWith(POPUP);

  // Keep the "now" line moving, and pick up changes made in another window when coming back.
  useEffect(() => {
    const t = setInterval(() => setNow(nowMinutes()), 30_000);
    return () => clearInterval(t);
  }, []);
  const reloadRef = useRef(() => {});
  reloadRef.current = () => {
    reload();
    routinesApi.reload();
  };
  useEffect(() => {
    const onFocus = () => reloadRef.current();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const events = data?.events || [];
  const allDay = events.filter((e) => !e.start_time);
  const birthdays = data?.birthdays || [];
  const segments = useMemo(() => segmentsOn(events, date), [events, date]);
  const routineRuns = useMemo(() => {
    const byId = new Map((routinesApi.data?.routines || []).map((r) => [r.id, r]));
    return (routinesApi.data?.sessions || [])
      .filter((s) => s.date === date && byId.has(s.routine_id))
      .map((s) => {
        const start = toMinutes(s.started_at.slice(11, 16)) + Number(s.started_at.slice(17, 19) || 0) / 60;
        return { ...s, name: byId.get(s.routine_id).name, color: byId.get(s.routine_id).color, start, end: Math.min(DAY, start + s.seconds / 60) };
      });
  }, [routinesApi.data, date]);
  // 루틴 runs sit in the timeline like events (side by side where they overlap), but are not editable here.
  const placed = useMemo(
    () =>
      [...segments, ...routineRuns.map((s) => ({ e: { id: `r${s.id}`, title: s.name, color: s.color, routine: s }, start: s.start, end: s.end }))].sort(
        (a, b) => a.start - b.start || b.end - a.end,
      ),
    [segments, routineRuns],
  );
  const columns = useMemo(() => layoutColumns(placed), [placed]);
  const lanes = useMemo(() => layoutLanes(placed), [placed]);
  const laneCount = Math.max(1, ...lanes.map((s) => s.lane + 1));
  const busy = segments.length ? busyMinutes(segments) : 0;
  // 루틴 only checked off that day (no measured time): listed too, but there is no time to draw.
  const quickRoutines = (routinesApi.data?.routines || []).filter((r) => r.done.includes(date) && !routineRuns.some((s) => s.routine_id === r.id));
  const routineSeconds = routineRuns.reduce((sum, s) => sum + s.seconds, 0);
  const next = isToday ? segments.find((s) => s.start >= now) : null;

  // Scroll the timeline to "now" (today) or to the first event, once per day shown.
  const scrollRef = useRef(null);
  const scrolledFor = useRef(null);
  useLayoutEffect(() => {
    if (!data || loading || scrolledFor.current === date || !scrollRef.current) return;
    scrolledFor.current = date;
    const target = isToday ? now - 90 : segments.length ? segments[0].start - 30 : 8 * 60;
    scrollRef.current.scrollTop = Math.max(0, target * Z);
  }, [data, loading, date, isToday, now, segments, Z]);

  const startNew = (startMin) => {
    const start = Math.min(startMin, DAY - SNAP);
    setEditing({
      start_date: date,
      end_date: date,
      start_time: fromMinutes(start),
      end_time: fromMinutes(Math.min(start + 60, DAY - 1)),
    });
  };
  const newFromHeader = () => startNew(isToday ? Math.min(Math.ceil((now + 1) / 60) * 60, DAY - 60) : 9 * 60);

  const minuteAt = (e) => {
    const y = (e.clientY - e.currentTarget.getBoundingClientRect().top) / Z;
    return Math.max(0, Math.min(DAY - SNAP, Math.floor(y / SNAP) * SNAP));
  };

  const dateRef = useRef(null);
  const openPicker = () => {
    try {
      dateRef.current.showPicker();
    } catch {
      dateRef.current.focus();
    }
  };

  // A small separate window; if the browser refuses popups, the link opens a new tab instead.
  const windowName = `${POPUP}-${community.id}`;
  const windowUrl = appUrl(`${base}/day?date=${date}`);
  const openWindow = (e) => {
    const w = window.open(windowUrl, windowName, 'popup=yes,width=480,height=860');
    if (w) {
      e.preventDefault();
      w.focus();
    }
  };

  return (
    <div className={embedded ? undefined : 'page'} style={embedded ? undefined : { maxWidth: 820 }}>
      {!embedded && (
        <PageHeader
          title="하루 일정"
          sub="00:00부터 23:59까지, 하루를 시간 막대로 봐요."
          actions={
            <>
              {!inPopup && (
                <a className="btn btn-secondary btn-sm" href={windowUrl} target={windowName} onClick={openWindow}>
                  <ExternalLink size={15} /> 새 창
                </a>
              )}
              <Button size="sm" icon={Plus} onClick={newFromHeader}>
                일정 추가
              </Button>
            </>
          }
        />
      )}

      <div className="day-nav">
        <IconButton icon={ChevronLeft} label="전날" onClick={() => setDate(addDays(date, -1))} />
        <span className="day-nav-datewrap">
          <button type="button" className="day-nav-date" onClick={openPicker} aria-label="날짜 고르기">
            <strong>{fmtDate(date, { year: true })}</strong>
            {isToday && <Badge tone="blue">오늘</Badge>}
          </button>
          <input
            ref={dateRef}
            type="date"
            className="day-nav-input"
            tabIndex={-1}
            aria-hidden="true"
            value={date}
            onChange={(e) => isDateStr(e.target.value) && setDate(e.target.value)}
          />
        </span>
        <IconButton icon={ChevronRight} label="다음 날" onClick={() => setDate(addDays(date, 1))} />
        {!isToday && (
          <Button size="sm" variant="ghost" onClick={() => setDate(today())}>
            오늘
          </Button>
        )}
        {!embedded && (
          <Link to={`${base}/calendar`} className="btn btn-ghost btn-sm day-nav-month">
            달력
          </Link>
        )}
      </div>

      <ErrorBox error={error} onRetry={reload} />

      {/* 24-hour overview */}
      <div className="card day-overview">
        <div className="row between wrap gap-8 mb-12">
          <p className="strong">하루 한눈에</p>
          <p className="muted small">
            {segments.length ? `시간 일정 ${segments.length}개 · 일정 있는 시간 ${fmtDuration(busy)}` : '시간이 정해진 일정이 없어요'}
            {next && ` · 다음: ${fromMinutes(next.start)} ${next.e.title}`}
          </p>
        </div>
        <div className="dov-track" style={{ height: laneCount * 26 + 6 }}>
          {[6, 12, 18].map((h) => (
            <span key={h} className="dov-grid" style={{ left: `${(h / 24) * 100}%` }} />
          ))}
          {lanes.map((s) => (
            <button
              key={s.e.id}
              type="button"
              className={`dov-seg ${s.e.routine ? 'routine' : ''}`}
              style={{
                left: `${(s.start / DAY) * 100}%`,
                width: `${((s.end - s.start) / DAY) * 100}%`,
                top: 3 + s.lane * 26,
                '--ev': s.e.color || 'var(--primary)',
              }}
              title={`${fromMinutes(s.start)}–${s.end === DAY ? '24:00' : fromMinutes(s.end)} ${s.e.title}`}
              onClick={() => !s.e.routine && setEditing(s.e)}
            >
              <span>{s.e.title}</span>
            </button>
          ))}
          {isToday && <span className="dov-now" style={{ left: `${(now / DAY) * 100}%` }} />}
        </div>
        <div className="dov-ticks">
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
            <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
              {h === 24 ? '24시' : `${h}시`}
            </span>
          ))}
        </div>
      </div>

      {/* 루틴 measured this day */}
      {(routineRuns.length > 0 || quickRoutines.length > 0) && (
        <div className="card day-routines">
          <div className="row between wrap gap-8 mb-8">
            <p className="strong">
              <Timer size={15} style={{ verticalAlign: -2 }} /> {isToday ? "오늘" : "이날"} 한 루틴
            </p>
            <p className="muted small">
              {routineRuns.length > 0 && `잰 시간 ${fmtSeconds(routineSeconds)} · `}
              {routineRuns.length + quickRoutines.length}개
            </p>
          </div>
          {routineRuns.map((s) => (
            <div key={s.id} className="day-routine" style={{ '--ev': s.color }}>
              <i className="dot" />
              <strong className="grow">{s.name}</strong>
              <span className="muted small">
                {s.started_at.slice(11, 16)} – {s.ended_at.slice(11, 16)}
              </span>
              <b>{fmtSeconds(s.seconds)}</b>
            </div>
          ))}
          {quickRoutines.map((r) => (
            <div key={`q${r.id}`} className="day-routine" style={{ '--ev': r.color }}>
              <i className="dot" />
              <strong className="grow">{r.name}</strong>
              <span className="muted small">체크</span>
              <b>✓ 했어요</b>
            </div>
          ))}
        </div>
      )}

      {/* all-day events and birthdays */}
      {(allDay.length > 0 || birthdays.length > 0) && (
        <div className="day-allday">
          <span className="day-allday-label">하루 종일</span>
          <div className="row wrap gap-6 grow">
            {allDay.map((e) => (
              <button key={e.id} type="button" className="day-chip" style={{ '--ev': e.color || 'var(--primary)' }} onClick={() => setEditing(e)}>
                {e.title}
                <EventBadges event={e} />
              </button>
            ))}
            {birthdays.map((b) => (
              <span key={b.id} className="day-chip bd">
                <Cake size={13} /> {b.name} 생일
              </span>
            ))}
          </div>
        </div>
      )}

      {/* hour-by-hour timeline */}
      <div className="row between mb-8">
        <span className="muted small">{zoomed ? '1분이 크게 보여요' : '하루를 한 화면에 가깝게 봐요'}</span>
        <Button size="sm" variant={zoomed ? 'primary' : 'secondary'} icon={ZoomIn} onClick={toggleZoom} aria-pressed={zoomed}>
          분 단위로 보기
        </Button>
      </div>
      <div className="card tl-card">
        <div className="tl-scroll" ref={scrollRef}>
          <div className="tl" style={{ height: DAY * Z }}>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="tl-hour" style={{ top: h * 60 * Z }}>
                <span>{fromMinutes(h * 60)}</span>
              </div>
            ))}
            <div className="tl-hour tl-last" style={{ top: DAY * Z - 1 }}>
              <span>23:59</span>
            </div>
            <div
              className="tl-area"
              onClick={(e) => e.target === e.currentTarget && startNew(minuteAt(e))}
              onMouseMove={(e) => setHover(e.target === e.currentTarget ? minuteAt(e) : null)}
              onMouseLeave={() => setHover(null)}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <span key={h} className="tl-half" style={{ top: (h * 60 + 30) * Z }} />
              ))}
              {zoomed &&
                Array.from({ length: 144 }, (_, i) => (i % 3 === 0 ? null : <span key={`m${i}`} className="tl-min" style={{ top: i * 10 * Z }} />))}
              {hover !== null && (
                <span className="tl-ghost" style={{ top: hover * Z, height: Math.min(60, DAY - hover) * Z }}>
                  <Plus size={13} /> {fromMinutes(hover)} 일정 추가
                </span>
              )}
              {columns.map((s) => {
                const mins = s.end - s.start;
                const height = mins * Z; // pixels
                return (
                  <button
                    key={s.e.id}
                    type="button"
                    className={`tl-ev ${s.e.routine ? 'routine' : ''} ${height < 40 ? 'short' : ''} ${s.fromBefore ? 'from-before' : ''} ${s.toAfter ? 'to-after' : ''}`}
                    style={{
                      top: s.start * Z,
                      height: Math.max(height, s.e.routine ? 3 : 20),
                      left: `calc(${(s.col / s.cols) * 100}% + 2px)`,
                      width: `calc(${100 / s.cols}% - 4px)`,
                      '--ev': s.e.color || 'var(--primary)',
                    }}
                    title={s.e.routine ? `${s.e.title} · ${s.e.routine.started_at.slice(11, 16)} – ${s.e.routine.ended_at.slice(11, 16)} · ${fmtSeconds(s.e.routine.seconds)}` : undefined}
                    onClick={() => !s.e.routine && setEditing(s.e)}
                    onMouseMove={() => setHover(null)}
                  >
                    <strong>{s.e.routine ? `⏱ ${s.e.title}` : s.e.title}</strong>
                    {s.e.routine ? (
                      <span className="tl-ev-time">
                        {s.e.routine.started_at.slice(11, 16)} – {s.e.routine.ended_at.slice(11, 16)} · {fmtSeconds(s.e.routine.seconds)}
                      </span>
                    ) : (
                      <span className="tl-ev-time">
                        {s.fromBefore ? '전날부터' : fromMinutes(s.start)} – {s.toAfter ? '다음 날까지' : fromMinutes(s.end)}
                        {height >= 40 && ` · ${fmtDuration(mins)}`}
                      </span>
                    )}
                    {height >= 60 && s.e.location && <span className="tl-ev-loc">{s.e.location}</span>}
                    {height >= 60 && (
                      <span className="tl-ev-badges">
                        <EventBadges event={s.e} />
                      </span>
                    )}
                  </button>
                );
              })}
              {isToday && (
                <div className="tl-now" style={{ top: now * Z }}>
                  <span>{fromMinutes(now)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="muted small mt-8">빈 시간을 누르면 그 시간에 일정을 추가할 수 있어요. 일정 막대를 누르면 내용을 보거나 고칠 수 있어요.</p>

      {editing && <EventModal event={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

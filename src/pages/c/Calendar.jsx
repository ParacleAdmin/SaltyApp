import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cake, CalendarClock, ChevronLeft, ChevronRight, Clock, MapPin, Plus } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import EventModal, { EventBadges } from '../../components/EventModal.jsx';
import { addDays, eventWhen, fmtDate, parseDate, today, toDateStr, useApi } from '../../lib.js';
import { Button, ErrorBox, IconButton, PageHeader, Segmented } from '../../components/ui.jsx';
import DayTimeline from './DayTimeline.jsx';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const VIEWS = [
  { value: 'month', label: '월' },
  { value: 'week', label: '주' },
  { value: 'day', label: '일' },
];
const VIEW_KEY = 'saltybank-calendar-view';

/** What a hovered day holds: every 일정 and every 생일 (the cell itself only has room for a few). */
function DayPopup({ date, pos, events, birthdays }) {
  return (
    <div className="cal-pop" style={{ left: pos.x, top: pos.y ?? undefined, bottom: pos.bottom ?? undefined }} role="tooltip">
      <strong>{fmtDate(date)}</strong>
      {birthdays.length > 0 && (
        <div className="cal-pop-sec">
          <span className="cal-pop-h">
            <Cake size={13} /> 생일 {birthdays.length}명
          </span>
          <span className="cal-pop-names">{birthdays.map((b) => b.name).join(', ')}</span>
        </div>
      )}
      {events.map((e) => (
        <div key={e.id} className="cal-pop-ev">
          <span className="dot" style={{ background: e.color || 'var(--primary)' }} />
          <span>
            {e.title}
            <small>{eventWhen(e, { dates: false })}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Calendar() {
  const { base } = useCommunity();
  const [view, setViewState] = useState(() => (VIEWS.some((v) => v.value === localStorage.getItem(VIEW_KEY)) ? localStorage.getItem(VIEW_KEY) : 'month'));
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [selected, setSelected] = useState(today());
  const [editing, setEditing] = useState(null);
  const [hover, setHover] = useState(null); // { date, x, y } where the pointer popup opens

  const first = parseDate(`${month}-01`);
  const gridStart = addDays(`${month}-01`, -first.getDay());
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  // 주: the Sunday–Saturday week of the selected day.
  const weekStart = addDays(selected, -parseDate(selected).getDay());
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const range = view === 'week' ? [weekDays[0], weekDays[6]] : [days[0], days[41]];
  // 일 shows the timeline, which loads its own day.
  const { data, error, reload } = useApi(view === 'day' ? null : `${base}/events?from=${range[0]}&to=${range[1]}`);
  const setView = (v) => {
    localStorage.setItem(VIEW_KEY, v);
    setMonth(selected.slice(0, 7));
    setViewState(v);
  };
  const goTo = (d) => {
    setSelected(d);
    setMonth(d.slice(0, 7));
  };

  const eventsOn = (d) => (data?.events || []).filter((e) => e.start_date <= d && e.end_date >= d);
  const birthdaysOn = (d) => (data?.birthdays || []).filter((b) => b.date === d);

  const shift = (n) => {
    const d = new Date(first);
    d.setMonth(d.getMonth() + n);
    setMonth(toDateStr(d).slice(0, 7));
  };

  const showHover = (d, el) => {
    const r = el.getBoundingClientRect();
    const w = 260;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const below = r.bottom + 8;
    const flip = below + 220 > window.innerHeight; // not enough room under the day: open above it
    setHover({ date: d, x, y: flip ? null : below, bottom: flip ? window.innerHeight - r.top + 8 : null });
  };

  const viewSwitch = <Segmented value={view} onChange={setView} options={VIEWS} />;
  const selEvents = eventsOn(selected);
  const selBirthdays = birthdaysOn(selected);

  return (
    <div className="page page-wide" style={{ maxWidth: 960 }}>
      <PageHeader
        title="일정"
        sub="공동체 행사와 구성원 생일을 한눈에."
        actions={
          <Button size="sm" icon={Plus} onClick={() => setEditing({ start_date: selected, end_date: selected })}>
            일정 추가
          </Button>
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {view === 'day' && (
        <>
          <div className="cal-switch-solo">{viewSwitch}</div>
          <DayTimeline embedded date={selected} onDate={goTo} />
          {editing && <EventModal event={editing} onClose={() => setEditing(null)} onSaved={reload} />}
        </>
      )}
      {view === 'week' && (
        <>
          <div className="cal-head">
            <h2>
              <span className="cal-long">
                {fmtDate(weekDays[0])} – {fmtDate(weekDays[6])}
              </span>
              <span className="cal-short">{[weekDays[0], weekDays[6]].map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`).join(' – ')}</span>
            </h2>
            {viewSwitch}
            <div className="row gap-4">
              <IconButton icon={ChevronLeft} label="이전 주" onClick={() => goTo(addDays(selected, -7))} />
              <Button size="sm" variant="secondary" onClick={() => goTo(today())}>
                오늘
              </Button>
              <IconButton icon={ChevronRight} label="다음 주" onClick={() => goTo(addDays(selected, 7))} />
            </div>
          </div>
          <div className="cal-week">
            {weekDays.map((d) => {
              const evs = eventsOn(d);
              const bds = birthdaysOn(d);
              const dow = parseDate(d).getDay();
              return (
                <div key={d} className={`cal-wcol ${d === today() ? 'today' : ''} ${d === selected ? 'sel' : ''}`}>
                  <button type="button" className={`cal-whead ${dow === 0 ? 'sun' : dow === 6 ? 'sat' : ''}`} onClick={() => (goTo(d), setView('day'))} aria-label={`${fmtDate(d)} 하루 일정 보기`}>
                    <span>{WD[dow]}</span>
                    <strong>{parseDate(d).getDate()}</strong>
                  </button>
                  <div className="cal-wlist">
                    {bds.length > 0 && (
                      <div className="cal-wbd">
                        <Cake size={13} /> {bds.map((b) => b.name).join(', ')}
                      </div>
                    )}
                    {evs.map((e) => (
                      <button key={e.id} type="button" className="cal-wev" style={{ '--ev': e.color || 'var(--primary)' }} onClick={() => setEditing(e)}>
                        <small>{e.start_date !== e.end_date && !e.start_time ? `${e.start_date.slice(5).replace("-", "/")} ~ ${e.end_date.slice(5).replace("-", "/")}` : eventWhen(e, { dates: false })}</small>
                        <strong>{e.title}</strong>
                        {e.location && <small>{e.location}</small>}
                      </button>
                    ))}
                    {!evs.length && !bds.length && <span className="cal-wnone">일정 없음</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {editing && <EventModal event={editing} onClose={() => setEditing(null)} onSaved={reload} />}
        </>
      )}
      {view === 'month' && (
      <>
      <div className="cal-head">
        <h2>
          <span className="cal-long">
            {first.getFullYear()}년 {first.getMonth() + 1}월
          </span>
          <span className="cal-short">
            {String(first.getFullYear()).slice(2)}년 {first.getMonth() + 1}월
          </span>
        </h2>
        {viewSwitch}
        <div className="row gap-4">
          <IconButton icon={ChevronLeft} label="이전 달" onClick={() => shift(-1)} />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setMonth(today().slice(0, 7));
              setSelected(today());
            }}
          >
            오늘
          </Button>
          <IconButton icon={ChevronRight} label="다음 달" onClick={() => shift(1)} />
        </div>
      </div>
      <div className="cal-grid">
        {WD.map((w) => (
          <div key={w} className="cal-wd">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const dow = parseDate(d).getDay();
          const evs = eventsOn(d);
          const bds = birthdaysOn(d);
          return (
            <button
              key={d}
              className={`cal-day ${d.slice(0, 7) !== month ? 'other' : ''} ${d === today() ? 'today' : ''} ${d === selected ? 'sel' : ''} ${dow === 0 ? 'sun' : dow === 6 ? 'sat' : ''}`}
              onClick={() => setSelected(d)}
              onMouseEnter={(e) => (evs.length + bds.length ? showHover(d, e.currentTarget) : setHover(null))}
              onMouseLeave={() => setHover(null)}
              aria-label={`${fmtDate(d)} 일정 ${evs.length + bds.length}개`}
            >
              <span className="dn-row">
                <span className="dn">{parseDate(d).getDate()}</span>
                {bds.length > 0 && (
                  <span className="cal-bd" title={`생일 ${bds.length}명`}>
                    <Cake size={13} /> {bds.length}
                  </span>
                )}
              </span>
              {evs.slice(0, 2).map((e) => (
                <span key={e.id} className="cal-ev" style={{ background: e.color || 'var(--primary)' }}>
                  {e.start_time && e.start_date === d ? `${e.start_time} ` : ''}
                  {e.title}
                </span>
              ))}
              {evs.length > 2 && (
                <span className="muted" style={{ fontSize: 10 }}>
                  +{evs.length - 2}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {hover && <DayPopup date={hover.date} pos={hover} events={eventsOn(hover.date)} birthdays={birthdaysOn(hover.date)} />}

      <div className="section-title">
        <h2>{fmtDate(selected)}</h2>
        <Link to={`${base}/day?date=${selected}`} className="row gap-4">
          <CalendarClock size={15} /> 시간표로 보기
        </Link>
      </div>
      <div className="list">
        {selBirthdays.map((b) => (
          <div key={`b${b.id}`} className="list-item">
            <Cake size={18} color="#c2255c" />
            <div className="grow list-title">{b.name}님 생일</div>
          </div>
        ))}
        {selEvents.map((e) => (
          <button key={e.id} className="list-item" onClick={() => setEditing(e)}>
            <span className="dot" style={{ background: e.color || 'var(--primary)', width: 10, height: 10 }} />
            <div className="grow">
              <div className="list-title">
                {e.title} <EventBadges event={e} />
              </div>
              <div className="list-sub row gap-8 wrap">
                <span>
                  <Clock size={12} style={{ verticalAlign: -1 }} /> {eventWhen(e, { dates: false })}
                </span>
                {e.location && (
                  <span>
                    <MapPin size={12} style={{ verticalAlign: -1 }} /> {e.location}
                  </span>
                )}
              </div>
              {e.memo && <p className="small mt-4 pre" style={{ color: 'var(--text-2)' }}>{e.memo}</p>}
            </div>
          </button>
        ))}
        {!selEvents.length && !selBirthdays.length && <div className="list-item muted">일정이 없어요.</div>}
      </div>

      {editing && <EventModal event={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      </>
      )}
    </div>
  );
}

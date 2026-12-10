import { Link } from 'react-router-dom';
import { Check, ChevronRight, Repeat } from 'lucide-react';
import { useCommunity } from './CommunityLayout.jsx';
import { api, parseDate, today, useApi } from '../lib.js';
import { toast } from './ui.jsx';
import { Elapsed, PressButton, fmtSeconds, hintTimer, startTimer, stopTimer } from './RoutineTimer.jsx';

/**
 * 홈's 오늘의 루틴: my routines set for today's weekday, to check off right there. Nothing shows
 * when none is due today (the whole list is on the 루틴 page).
 */
export default function HomeRoutines() {
  const { base } = useCommunity();
  const now = today();
  const { data, reload, setData } = useApi(`${base}/routines?from=${now}&to=${now}`);
  const running = data?.running || null;
  const due = (data?.routines || [])
    .filter((r) => r.days.includes(parseDate(now).getDay()) || running?.routine_id === r.id)
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
  if (!due.length) return null;
  const doneCount = due.filter((r) => r.done.includes(now)).length;

  const secondsToday = (r) => (data?.sessions || []).filter((s) => s.routine_id === r.id && s.date === now).reduce((sum, s) => sum + s.seconds, 0);

  const toggle = async (r) => {
    const done = !r.done.includes(now);
    setData((d) => ({ ...d, routines: d.routines.map((x) => (x.id === r.id ? { ...x, done: done ? [now] : [] } : x)) }));
    try {
      await api(`${base}/routines/${r.id}/check`, { method: 'PUT', body: { date: now, done } });
    } catch (e) {
      toast(e.message, 'error');
    }
    reload();
  };

  return (
    <div className="card home-routines mt-12 mb-12">
      <div className="row between">
        <span className="label-sm">
          <Repeat size={15} /> 오늘의 루틴
        </span>
        <Link to={`${base}/routine`} className="row gap-4 small">
          {doneCount} / {due.length} 완료 <ChevronRight size={14} />
        </Link>
      </div>
      <div className="routine-tiles mt-8">
        {due.map((r) => {
          const done = r.done.includes(now);
          const isRunning = running?.routine_id === r.id;
          const sec = secondsToday(r);
          return (
            <PressButton
              key={r.id}
              className={`routine-tile ${done ? 'done' : ''} ${isRunning ? 'running' : ''}`}
              style={{ '--c': r.color }}
              aria-pressed={done}
              onTap={() => (!r.timed ? toggle(r) : isRunning ? stopTimer(base, r, running, reload) : hintTimer())}
              onLong={r.timed ? () => startTimer(base, r, running, reload) : undefined}
            >
              <span className="routine-check">{done && <Check size={18} />}</span>
              <strong>{r.name}</strong>
              <small>
                {isRunning ? (
                  <Elapsed key={running.id} seconds={running.seconds} />
                ) : r.timed && sec > 0 ? (
                  `⏱ ${fmtSeconds(sec)}`
                ) : r.timed ? (
                  '⏱ 길게 눌러 시작'
                ) : (
                  <>
                    {r.time || ''}
                    {r.time && r.streak > 0 ? ' · ' : ''}
                    {r.streak > 0 ? `🔥 ${r.streak}일` : ''}
                  </>
                )}
              </small>
            </PressButton>
          );
        })}
      </div>
    </div>
  );
}

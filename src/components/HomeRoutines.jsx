import { Link } from 'react-router-dom';
import { Check, ChevronRight, Flame, Repeat } from 'lucide-react';
import { useCommunity } from './CommunityLayout.jsx';
import { api, parseDate, today, useApi } from '../lib.js';
import { toast } from './ui.jsx';

/**
 * 홈's 오늘의 루틴: my routines set for today's weekday, to check off right there. Nothing shows
 * when none is due today (the whole list is on the 루틴 page).
 */
export default function HomeRoutines() {
  const { base } = useCommunity();
  const now = today();
  const { data, reload, setData } = useApi(`${base}/routines?from=${now}&to=${now}`);
  const due = (data?.routines || [])
    .filter((r) => r.days.includes(parseDate(now).getDay()))
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
  if (!due.length) return null;
  const doneCount = due.filter((r) => r.done.includes(now)).length;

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
    <div className="card home-routines mb-12">
      <div className="row between">
        <span className="label-sm">
          <Repeat size={15} /> 오늘의 루틴
        </span>
        <Link to={`${base}/routine`} className="row gap-4 small">
          {doneCount} / {due.length} 완료 <ChevronRight size={14} />
        </Link>
      </div>
      <div className="routine-list mt-8">
        {due.map((r) => {
          const done = r.done.includes(now);
          return (
            <button key={r.id} type="button" className={`routine-row compact ${done ? 'done' : ''}`} style={{ '--c': r.color }} onClick={() => toggle(r)} aria-pressed={done}>
              <span className="routine-check">{done && <Check size={16} />}</span>
              <span className="grow">
                <strong>{r.name}</strong>
                {r.time && <small>{r.time}</small>}
              </span>
              {r.streak > 0 && (
                <span className="routine-streak">
                  <Flame size={14} /> {r.streak}일
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

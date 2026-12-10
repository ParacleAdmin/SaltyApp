import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, addDays, fmtDate, fmtDuration, today, useApi } from '../lib.js';
import { Button, ErrorBox, IconButton, Loading, Modal, confirmDialog, toast } from './ui.jsx';

/* 시간 측정 루틴: hold to start, tap to finish. Shared by 홈 and 루틴. */

/** '1시간 5분', '12분' or '1분 미만' for a number of seconds. */
export const fmtSeconds = (sec) => (sec < 60 ? '1분 미만' : fmtDuration(Math.floor(sec / 60)));

/** '05:07' or '1:05:07'. */
export function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** The running time, ticking every second from `seconds` (what the server said when it was loaded). */
export function Elapsed({ seconds }) {
  const [from] = useState(() => ({ seconds, at: Date.now() }));
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="elapsed">{fmtClock(from.seconds + (Date.now() - from.at) / 1000)}</span>;
}

const HOLD_MS = 600;

/** A button that does `onTap` on a tap and `onLong` when held for a little over half a second. */
export function PressButton({ onTap, onLong, className = '', children, ...rest }) {
  const timer = useRef(null);
  const fired = useRef(false);
  const clear = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  return (
    <button
      type="button"
      className={`press ${className}`}
      onPointerDown={() => {
        fired.current = false;
        clear();
        if (onLong) {
          timer.current = setTimeout(() => {
            fired.current = true;
            timer.current = null;
            onLong();
          }, HOLD_MS);
        }
      }}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onContextMenu={(e) => e.preventDefault()} // a long press must not open the phone's menu
      onClick={() => {
        if (fired.current) {
          fired.current = false;
          return;
        }
        onTap?.();
      }}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Long press on a timed routine: ask, then start measuring. */
export async function startTimer(base, r, running, reload) {
  if (running) {
    toast(running.routine_id === r.id ? '이미 측정 중이에요. 눌러서 끝낼 수 있어요.' : '다른 루틴을 측정 중이에요. 먼저 끝내 주세요.', 'error');
    return;
  }
  if (!(await confirmDialog(`"${r.name}" 시간 측정을 시작하시겠습니까?`, { okText: '시작' }))) return;
  try {
    await api(`${base}/routines/${r.id}/timer/start`, { method: 'POST' });
    toast('시간 측정을 시작했어요');
  } catch (e) {
    toast(e.message, 'error');
  }
  reload();
}

/** Tap on a running routine: ask, then stop and record. */
export async function stopTimer(base, r, running, reload) {
  const sec = running.seconds + 0; // the clock shows more, this is only for the message
  if (!(await confirmDialog(`"${r.name}" 시간 측정을 종료하시겠습니까?`, { okText: '종료', detail: '끝내면 오늘 한 것으로 기록돼요.' }))) return;
  try {
    const res = await api(`${base}/routines/${r.id}/timer/stop`, { method: 'POST' });
    toast(`${fmtSeconds(res.seconds ?? sec)} 기록했어요`);
  } catch (e) {
    toast(e.message, 'error');
  }
  reload();
}

/** A tap on a timed routine that is not running: it only explains how to start. */
export const hintTimer = () => toast('길게 눌러서 시간 측정을 시작해요');

/** The recorded times of a timed routine (last 60 days): fix a time or remove a record. */
export function SessionsModal({ base, routine, onClose, onChanged }) {
  const now = today();
  const { data, error, loading, reload } = useApi(`${base}/routines?from=${addDays(now, -59)}&to=${now}`);
  const list = (data?.sessions || []).filter((s) => s.routine_id === routine.id).sort((a, b) => b.started_at.localeCompare(a.started_at));
  const [editId, setEditId] = useState(null);
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);

  const changed = () => {
    reload();
    onChanged?.();
  };
  const save = async (s) => {
    setBusy(true);
    try {
      await api(`${base}/routines/${routine.id}/sessions/${s.id}`, { method: 'PATCH', body: { minutes: Number(minutes) } });
      setEditId(null);
      toast('시간을 고쳤어요');
      changed();
    } catch (e) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };
  const remove = async (s) => {
    if (!(await confirmDialog('이 기록을 지울까요?', { okText: '지우기', danger: true, detail: `${fmtDate(s.date)} · ${fmtSeconds(s.seconds)}` }))) return;
    try {
      await api(`${base}/routines/${routine.id}/sessions/${s.id}`, { method: 'DELETE' });
      changed();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Modal title={`${routine.name} · 시간 기록`} onClose={onClose} small>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !list.length ? (
        <p className="muted">아직 측정한 기록이 없어요. 루틴을 길게 눌러 시작해 보세요.</p>
      ) : (
        <div className="session-list">
          {list.map((s) => (
            <div key={s.id} className="session-row">
              <div className="grow">
                <strong>{fmtDate(s.date)}</strong>
                <small className="muted">
                  {s.started_at.slice(11, 16)} – {s.ended_at.slice(11, 16)}
                </small>
              </div>
              {editId === s.id ? (
                <>
                  <input className="input session-min" type="number" min="1" max="1440" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} autoFocus />
                  <span className="muted">분</span>
                  <Button size="sm" onClick={() => save(s)} loading={busy}>
                    저장
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditId(null)}>
                    취소
                  </Button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="session-time"
                    onClick={() => {
                      setEditId(s.id);
                      setMinutes(String(Math.max(1, Math.round(s.seconds / 60))));
                    }}
                    title="눌러서 시간 고치기"
                  >
                    {fmtSeconds(s.seconds)}
                  </button>
                  <IconButton icon={Trash2} label="기록 지우기" size={16} onClick={() => remove(s)} />
                </>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="muted small mt-12">시간을 누르면 분 단위로 고칠 수 있어요.</p>
    </Modal>
  );
}

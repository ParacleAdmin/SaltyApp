import { useState } from 'react';
import { Clock, Lock, MapPin } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useCommunity } from './CommunityLayout.jsx';
import { api, eventWhen, fmtDuration, fromMinutes, toMinutes } from '../lib.js';
import { Badge, Button, ErrorBox, Field, Modal, confirmDialog, toast } from './ui.jsx';

export const EVENT_COLORS = ['#2b6cee', '#12a37f', '#e8890c', '#7c5cf0', '#e5484d', '#1798b5'];

const VISIBILITY = [
  ['all', '공동체 전체'],
  ['leaders', '관리자 · 리더만'],
  ['private', '나만 보기'],
];

/** Private events belong to their author; community events are edited by admins. */
export function useCanEditEvent() {
  const { user } = useAuth();
  const { me } = useCommunity();
  return (e) => (!e.id ? true : e.private ? e.created_by === user.id : me.isAdmin);
}

export function EventBadges({ event: e }) {
  return (
    <>
      {e.leaders_only ? <Badge tone="purple">리더만</Badge> : null}
      {e.private ? (
        <Badge tone="gray">
          <Lock size={11} style={{ verticalAlign: -1 }} /> 나만
        </Badge>
      ) : null}
    </>
  );
}

/**
 * Add / edit form for an event, or a read-only view when the caller can't edit it.
 * `event` without an id starts a new one; pass start_time/end_time to start it as a timed event.
 */
export default function EventModal({ event, onClose, onSaved }) {
  const canEdit = useCanEditEvent()(event);
  if (!canEdit) return <EventDetail event={event} onClose={onClose} />;
  return <EventForm event={event} onClose={onClose} onSaved={onSaved} />;
}

function EventDetail({ event: e, onClose }) {
  return (
    <Modal title={e.title} onClose={onClose} small>
      <div className="col gap-8">
        <div className="row gap-8">
          <span className="dot" style={{ background: e.color || 'var(--primary)', width: 10, height: 10 }} />
          <EventBadges event={e} />
        </div>
        <p className="row gap-8">
          <Clock size={16} color="var(--text-3)" /> {eventWhen(e)}
        </p>
        {e.location && (
          <p className="row gap-8">
            <MapPin size={16} color="var(--text-3)" /> {e.location}
          </p>
        )}
        {e.memo && <p className="pre small" style={{ color: 'var(--text-2)' }}>{e.memo}</p>}
      </div>
    </Modal>
  );
}

function EventForm({ event, onClose, onSaved }) {
  const { base, me } = useCommunity();
  const [form, setForm] = useState(() => ({
    title: event.title || '',
    start_date: event.start_date,
    end_date: event.end_date || event.start_date,
    allDay: !event.start_time,
    start_time: event.start_time || '09:00',
    end_time: event.end_time || '10:00',
    location: event.location || '',
    memo: event.memo || '',
    color: event.color || EVENT_COLORS[0],
    visibility: !me.isAdmin || event.private ? 'private' : event.leaders_only ? 'leaders' : 'all',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const oneDay = form.end_date === form.start_date;
  const duration = !form.allDay && oneDay ? toMinutes(form.end_time) - toMinutes(form.start_time) : null;

  /** Moving the start keeps the length of a one-day event. */
  const setStart = (e) => {
    const start = e.target.value;
    if (!start) return;
    let end = form.end_time;
    if (oneDay && duration > 0) end = fromMinutes(Math.min(toMinutes(start) + duration, 23 * 60 + 59));
    setForm({ ...form, start_time: start, end_time: end });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (duration !== null && duration <= 0) return setError(new Error('끝나는 시간이 시작 시간보다 늦어야 해요.'));
    setBusy(true);
    setError(null);
    const body = {
      title: form.title,
      start_date: form.start_date,
      end_date: form.end_date < form.start_date ? form.start_date : form.end_date,
      time: event.time || null,
      start_time: form.allDay ? null : form.start_time,
      end_time: form.allDay ? null : form.end_time,
      location: form.location,
      memo: form.memo,
      color: form.color,
      leaders_only: form.visibility === 'leaders',
      private: form.visibility === 'private',
    };
    try {
      if (event.id) await api(`${base}/events/${event.id}`, { method: 'PATCH', body });
      else await api(`${base}/events`, { method: 'POST', body });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmDialog('일정을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
    try {
      await api(`${base}/events/${event.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal title={event.id ? '일정 수정' : '일정 추가'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="일정 이름" required>
          <input className="input" value={form.title} onChange={set('title')} placeholder="예) 셀 모임, 찬양팀 연습" required autoFocus />
        </Field>
        <div className="grid-2">
          <Field label="시작일" required>
            <input className="input" type="date" value={form.start_date} onChange={set('start_date')} required />
          </Field>
          <Field label="종료일">
            <input className="input" type="date" value={form.end_date} min={form.start_date} onChange={set('end_date')} />
          </Field>
        </div>
        <label className="check mb-12">
          <input type="checkbox" checked={form.allDay} onChange={(e) => setForm({ ...form, allDay: e.target.checked })} />
          하루 종일
        </label>
        {!form.allDay && (
          <>
            <div className="grid-2">
              <Field label={oneDay ? '시작 시간' : '시작 시간 (첫날)'} required>
                <input className="input" type="time" step={300} value={form.start_time} onChange={setStart} required />
              </Field>
              <Field label={oneDay ? '끝나는 시간' : '끝나는 시간 (마지막 날)'} required>
                <input className="input" type="time" step={300} value={form.end_time} onChange={set('end_time')} required />
              </Field>
            </div>
            {duration !== null && (
              <p className={`small mb-12 ${duration > 0 ? 'muted' : 'text-danger'}`}>
                {duration > 0 ? `${fmtDuration(duration)} 동안` : '끝나는 시간이 시작 시간보다 늦어야 해요.'}
              </p>
            )}
          </>
        )}
        <Field label="장소">
          <input className="input" value={form.location} onChange={set('location')} placeholder="예) 본당 3층" />
        </Field>
        <Field label="메모">
          <textarea className="textarea" rows={3} value={form.memo} onChange={set('memo')} />
        </Field>
        <Field label="색상">
          <div className="color-dots">
            {EVENT_COLORS.map((c) => (
              <span
                key={c}
                role="button"
                tabIndex={0}
                aria-label={`색상 ${c}`}
                className={`color-dot ${form.color === c ? 'active' : ''}`}
                style={{ background: c }}
                onClick={() => setForm({ ...form, color: c })}
                onKeyDown={(e) => e.key === 'Enter' && setForm({ ...form, color: c })}
              />
            ))}
          </div>
        </Field>
        {me.isAdmin ? (
          <Field label="공개 범위">
            <div className="chips">
              {VISIBILITY.map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  className={`chip ${form.visibility === v ? 'active' : ''}`}
                  onClick={() => setForm({ ...form, visibility: v })}
                >
                  {l}
                </button>
              ))}
            </div>
          </Field>
        ) : (
          <p className="muted small mb-16">
            <Lock size={12} style={{ verticalAlign: -1 }} /> 나만 보는 일정이에요. 공동체 일정은 관리자가 올릴 수 있어요.
          </p>
        )}
        <div className="row gap-8">
          {event.id && (
            <Button type="button" variant="danger-ghost" onClick={remove}>
              삭제
            </Button>
          )}
          <Button type="submit" block loading={busy}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  );
}

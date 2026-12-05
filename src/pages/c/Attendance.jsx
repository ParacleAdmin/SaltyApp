import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChartColumn, ChevronRight, ClipboardCheck, Plus, QrCode, Table2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, ATTENDED, fmtDate, parseDate, pct, STATUS, statusLabel, today, useApi, weekday } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../../components/ui.jsx';

export default function Attendance() {
  const { me } = useCommunity();
  return me.isAdmin || me.isLeader ? <ServiceList /> : <MyAttendance />;
}

function ServiceList() {
  const { base, me } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/services?limit=60`);
  const [creating, setCreating] = useState(false);

  return (
    <div className="page">
      <PageHeader
        title="출석"
        sub={me.isAdmin ? '예배를 만들고 이름을 눌러 출석을 체크하세요.' : '담당 셀 구성원의 출석을 체크할 수 있어요.'}
        actions={
          <>
            <Link to={`${base}/attendance/stats`} className="btn btn-secondary btn-sm">
              <ChartColumn size={15} /> 통계
            </Link>
            <Link to={`${base}/attendance/sheet`} className="btn btn-secondary btn-sm">
              <Table2 size={15} /> 출석 시트
            </Link>
            {me.isAdmin && (
              <Button size="sm" icon={Plus} onClick={() => setCreating(true)}>
                예배 만들기
              </Button>
            )}
          </>
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && !data.length ? (
        <Empty
          icon={ClipboardCheck}
          title="아직 예배가 없어요"
          action={
            me.isAdmin && (
              <Button icon={Plus} onClick={() => setCreating(true)}>
                첫 예배 만들기
              </Button>
            )
          }
        >
          예배를 만들면 출석부가 생겨요. 매주 같은 예배는 템플릿으로 빠르게 만들 수 있어요.
        </Empty>
      ) : (
        <div className="list">
          {data?.map((s) => {
            const attended = (s.present || 0) + (s.late || 0) + (s.online || 0);
            return (
              <Link key={s.id} to={`${base}/attendance/${s.id}`} className="list-item service-card">
                <div className="service-date">
                  <b>{parseDate(s.date).getDate()}</b>
                  <small>
                    {parseDate(s.date).getMonth() + 1}월 · {weekday(s.date)}
                  </small>
                </div>
                <div className="grow">
                  <div className="list-title">
                    {s.title} {s.date === today() && <Badge tone="blue">오늘</Badge>}
                  </div>
                  <div className="stat-chips">
                    <span className="stat-chip">
                      <span className="dot" style={{ background: STATUS.present.color }} />
                      출석 {attended}
                    </span>
                    {s.late > 0 && <span className="stat-chip">지각 {s.late}</span>}
                    {s.online > 0 && <span className="stat-chip">온라인 {s.online}</span>}
                    {s.absent > 0 && (
                      <span className="stat-chip">
                        <span className="dot" style={{ background: STATUS.absent.color }} />
                        결석 {s.absent}
                      </span>
                    )}
                    {s.guests > 0 && <span className="stat-chip">새 얼굴 {s.guests}</span>}
                    {s.time && <span className="stat-chip muted">{s.time}</span>}
                  </div>
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </Link>
            );
          })}
        </div>
      )}
      {creating && <ServiceModal onClose={() => setCreating(false)} />}
    </div>
  );
}

const DEFAULT_TEMPLATES = [
  { title: '주일 예배', time: '11:00' },
  { title: '수요 예배', time: '19:30' },
  { title: '금요 기도회', time: '21:00' },
  { title: '셀 모임', time: '' },
];

export function ServiceModal({ onClose, service, onSaved }) {
  const { base } = useCommunity();
  const navigate = useNavigate();
  const { data: templates } = useApi(service ? null : `${base}/services/templates`);
  const [form, setForm] = useState({
    title: service?.title || '주일 예배',
    date: service?.date || today(),
    time: service?.time || '11:00',
    memo: service?.memo || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const tpl = [...(templates || []), ...DEFAULT_TEMPLATES].filter(
    (t, i, arr) => arr.findIndex((x) => x.title === t.title) === i,
  ).slice(0, 6);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (service) {
        const s = await api(`${base}/services/${service.id}`, { method: 'PATCH', body: form });
        onSaved?.(s);
        onClose();
      } else {
        const s = await api(`${base}/services`, { method: 'POST', body: form });
        navigate(`${base}/attendance/${s.id}`);
      }
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Modal title={service ? '예배 정보 수정' : '예배 만들기'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        {!service && (
          <Field label="자주 쓰는 예배">
            <div className="chips wrap">
              {tpl.map((t) => (
                <button
                  type="button"
                  key={t.title}
                  className={`chip ${form.title === t.title ? 'active' : ''}`}
                  onClick={() => setForm({ ...form, title: t.title, time: t.time || '' })}
                >
                  {t.title}
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label="예배 이름" required>
          <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={40} />
        </Field>
        <div className="grid-2">
          <Field label="날짜" required>
            <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
          </Field>
          <Field label="시작 시간" hint="QR 출석 시 10분 뒤부터 지각">
            <input className="input" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
          </Field>
        </div>
        <Field label="메모">
          <input className="input" value={form.memo} onChange={(e) => setForm({ ...form, memo: e.target.value })} placeholder="예) 연합 예배, 장소 변경" />
        </Field>
        <Button type="submit" block size="lg" loading={busy}>
          {service ? '저장' : '만들고 출석 체크하기'}
        </Button>
      </form>
    </Modal>
  );
}

function MyAttendance() {
  const { base, cellLabel } = useCommunity();
  const { data, error, loading } = useApi(`${base}/my-attendance`);
  if (loading && !data) return <Loading />;
  const items = data?.items || [];
  const counted = items.filter((i) => i.status);
  const rate = counted.length ? counted.filter((i) => ATTENDED.has(i.status)).length / items.length : null;
  return (
    <div className="page">
      <PageHeader title="내 출석" sub="최근 예배 출석 기록이에요." />
      <ErrorBox error={error} />
      <div className="card mb-12 row gap-12">
        <div className="choice-icon">
          <QrCode size={20} />
        </div>
        <p className="grow">예배당에 있는 QR 코드를 휴대폰 카메라로 찍으면 바로 출석할 수 있어요.</p>
      </div>
      {data && !data.linked ? (
        <Empty icon={ClipboardCheck} title="명부와 연결되지 않았어요">
          관리자에게 내 계정을 명부와 연결해 달라고 요청해 주세요.
        </Empty>
      ) : (
        <>
          <div className="kpis mb-12">
            <div className="kpi">
              <div className="kpi-label">출석률</div>
              <div className="kpi-value">{pct(rate)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">출석</div>
              <div className="kpi-value">
                {items.filter((i) => ATTENDED.has(i.status)).length}
                <small>회</small>
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-label">예배</div>
              <div className="kpi-value">
                {items.length}
                <small>회</small>
              </div>
            </div>
          </div>
          <div className="list">
            {items.map((i) => (
              <div key={i.id} className="list-item">
                <div className="grow">
                  <div className="list-title">{i.title}</div>
                  <div className="list-sub">{fmtDate(i.date)}</div>
                </div>
                {i.status ? (
                  <span className="badge" style={{ background: STATUS[i.status].color, color: '#fff' }}>
                    {statusLabel(i.status, cellLabel)}
                  </span>
                ) : (
                  <Badge>기록 없음</Badge>
                )}
              </div>
            ))}
            {!items.length && <div className="list-item muted">아직 출석 기록이 없어요.</div>}
          </div>
        </>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { api, timeAgo } from '../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Logo, Modal, PageHeader, Segmented, confirmDialog, toast } from '../components/ui.jsx';
import { REPORT_STATUS, deviceName } from '../components/ReportProblem.jsx';

/** How long since anything happened in a community. */
const STATUS = [
  { key: 'active', label: '활동 중', tone: 'green', test: (d) => d <= 30 },
  { key: 'quiet', label: '뜸함', tone: 'orange', test: (d) => d > 30 && d <= 90 },
  { key: 'idle', label: '쉬는 중', tone: 'gray', test: (d) => d > 90 },
];
const statusOf = (days) => STATUS.find((s) => s.test(days));
const ago = (days) => (days === 0 ? '오늘' : days === 1 ? '어제' : `${days}일 전`);

/**
 * /operator: the service operator's list of communities, with their size, admins and last
 * activity, to see which churches use the app. Nothing from inside a community is shown.
 */
export default function Operator() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [tab, setTab] = useState('communities');
  const [reports, setReports] = useState(null);
  const [removing, setRemoving] = useState(null); // the community being deleted
  const [typed, setTyped] = useState('');

  const load = () => {
    setError(null);
    api('/operator/overview').then(setData, setError);
  };
  const loadReports = () => api('/operator/reports').then(setReports, setError);
  useEffect(() => {
    load();
    loadReports();
  }, []);

  const act = async (fn, done) => {
    try {
      await fn();
      if (done) toast(done);
      load();
      loadReports();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const setting = (key, value) => act(() => api('/operator/settings', { method: 'PUT', body: { [key]: value } }));
  const approve = (c) => act(() => api(`/operator/communities/${c.id}/approve`, { method: 'POST' }), `'${c.name}' 승인했어요.`);
  const reject = async (c) => {
    if (!(await confirmDialog(`'${c.name}' 신청을 거절할까요?`, { danger: true, okText: '거절하기', detail: '공동체가 지워져요.' }))) return;
    act(() => api(`/operator/communities/${c.id}`, { method: 'DELETE' }), '거절했어요.');
  };
  const removeCommunity = async () => {
    try {
      await api(`/operator/communities/${removing.id}/delete`, { method: 'POST', body: { name: typed } });
      toast(`'${removing.name}' 공동체를 지웠어요.`);
      setRemoving(null);
      setTyped('');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const setReport = (r, status) => act(() => api(`/operator/reports/${r.id}`, { method: 'PATCH', body: { status } }));
  const removeReport = async (r) => {
    if (!(await confirmDialog('이 알림을 지울까요?', { danger: true, okText: '지우기' }))) return;
    act(() => api(`/operator/reports/${r.id}`, { method: 'DELETE' }));
  };
  const freshReports = (reports || []).filter((r) => r.status === 'new').length;

  const count = (key) => data.communities.filter((c) => statusOf(c.idle_days).key === key).length;
  const shown = data ? data.communities.filter((c) => filter === 'all' || statusOf(c.idle_days).key === filter) : [];

  return (
    <div style={{ minHeight: '100vh' }}>
      <div className="landing-nav">
        <Link to="/">
          <Logo />
        </Link>
      </div>
      <div className="page">
        <PageHeader title="운영자 현황" sub="공동체 목록과 활동 시기, 가입 승인, 문제 알림을 봐요. 공동체 안의 내용은 볼 수 없어요." back="/me" />
        {error && <ErrorBox error={error} onRetry={error.status === 403 ? undefined : load} />}
        {!data && !error && <Loading />}
        {data && (
          <>
            <div className="card mb-16">
              <p className="card-title">공동체 가입</p>
              <label className="row between gap-12 mt-8">
                <span>
                  새 공동체 만들기 받기
                  <small className="muted" style={{ display: 'block' }}>
                    끄면 새 공동체를 만들 수 없어요. (운영자는 만들 수 있어요)
                  </small>
                </span>
                <input type="checkbox" checked={data.settings.signup_open} onChange={(e) => setting('signup_open', e.target.checked)} />
              </label>
              <label className="row between gap-12 mt-12">
                <span>
                  만들 때 운영자 승인 받기
                  <small className="muted" style={{ display: 'block' }}>
                    켜면 새 공동체는 승인할 때까지 쓸 수 없어요.
                  </small>
                </span>
                <input type="checkbox" checked={data.settings.signup_approval} onChange={(e) => setting('signup_approval', e.target.checked)} />
              </label>
            </div>

            <div className="card mb-16">
              <p className="card-title">메일 알림</p>
              <p className="muted small mt-4">
                문제 알림과 새 공동체 신청이 오면 메일로도 알려요.{' '}
                {data.mail.key && data.mail.to ? '메일 설정이 되어 있어요.' : '아직 메일 설정이 비어 있어요 (RESEND_API_KEY, OPERATOR_EMAILS).'}
              </p>
              <Button
                className="mt-8"
                size="sm"
                variant="secondary"
                onClick={async () => {
                  try {
                    const r = await api('/operator/test-mail', { method: 'POST' });
                    if (r.ok) toast(`테스트 메일을 보냈어요: ${r.to.join(', ')}`);
                    else toast(r.error, 'error');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                }}
              >
                테스트 메일 보내기
              </Button>
            </div>

            {data.communities.some((c) => c.status === 'pending') && (
              <div className="card mb-16">
                <p className="card-title">
                  승인 대기 <Badge tone="red">{data.communities.filter((c) => c.status === 'pending').length}</Badge>
                </p>
                {data.communities
                  .filter((c) => c.status === 'pending')
                  .map((c) => (
                    <div key={c.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
                      <div className="grow">
                        <div className="list-title">{c.name}</div>
                        <div className="list-sub">{[c.church_name, c.kind, `${c.created_at.slice(0, 16)} 신청`].filter(Boolean).join(' · ')}</div>
                        {c.admins.map((a) => (
                          <div key={a.email} className="list-sub">
                            {a.name} <a href={`mailto:${a.email}`}>{a.email}</a>
                          </div>
                        ))}
                      </div>
                      <div className="row gap-8">
                        <Button size="sm" onClick={() => approve(c)}>
                          승인
                        </Button>
                        <Button size="sm" variant="danger-ghost" onClick={() => reject(c)}>
                          거절
                        </Button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'communities', label: '공동체' },
                { value: 'reports', label: freshReports ? `문제 알림 ${freshReports}` : '문제 알림' },
              ]}
            />

            {tab === 'reports' && (
              <div className="report-list mt-12">
                {reports && !reports.length && <Empty title="받은 문제 알림이 없어요" />}
                {(reports || []).map((r) => (
                  <div key={r.id} className={`report-item ${r.status === 'done' ? 'done' : ''}`}>
                    <div className="row between gap-8">
                      <span className="strong">
                        {r.community || '(지워진 공동체)'} · {r.author || '(탈퇴한 사용자)'}
                      </span>
                      <Badge tone={REPORT_STATUS[r.status]?.tone || 'gray'}>{REPORT_STATUS[r.status]?.label || r.status}</Badge>
                    </div>
                    <p className="muted small">
                      {timeAgo(r.created_at)} · {r.created_at.slice(0, 16)} · {deviceName(r.device)}
                      {r.page ? ` · ${r.page}` : ''}
                      {r.author_email ? ` · ${r.author_email}` : ''}
                    </p>
                    <p className="report-body">{r.body}</p>
                    {(r.images || []).map((u, i) => (
                      <a key={i} href={u} target="_blank" rel="noreferrer">
                        <img className="report-img" src={u} alt={`보낸 화면 캡처 ${i + 1}`} />
                      </a>
                    ))}
                    <div className="row gap-8 mt-8 wrap">
                      {r.status !== 'seen' && (
                        <Button size="sm" variant="secondary" onClick={() => setReport(r, 'seen')}>
                          확인함
                        </Button>
                      )}
                      {r.status !== 'done' && (
                        <Button size="sm" variant="secondary" onClick={() => setReport(r, 'done')}>
                          해결됨
                        </Button>
                      )}
                      <Button size="sm" variant="danger-ghost" onClick={() => removeReport(r)}>
                        지우기
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'communities' && (
              <>
            <div className="kpis mb-16 mt-16">
              <div className="kpi">
                <div className="kpi-label">공동체</div>
                <div className="kpi-value">
                  {data.totals.communities}
                  <small>곳</small>
                </div>
              </div>
              <div className="kpi">
                <div className="kpi-label">30일 안에 활동</div>
                <div className="kpi-value">
                  {data.totals.active_30d}
                  <small>곳</small>
                </div>
              </div>
              <div className="kpi">
                <div className="kpi-label">회원</div>
                <div className="kpi-value">
                  {data.totals.users}
                  <small>명</small>
                </div>
                <div className="small muted">최근 30일 +{data.totals.new_users_30d}</div>
              </div>
            </div>

            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `전체 ${data.communities.length}` },
                ...STATUS.map((s) => ({ value: s.key, label: `${s.label} ${count(s.key)}` })),
              ]}
            />

            <div className="list mt-12">
              {shown.map((c) => {
                const s = statusOf(c.idle_days);
                return (
                  <div key={c.id} className="list-item">
                    <div className="grow">
                      <div className="list-title">{c.name}</div>
                      <div className="list-sub">
                        {[c.church_name, c.kind, `${c.created_at.slice(0, 10)} 시작`].filter(Boolean).join(' · ')}
                      </div>
                      <div className="list-sub">
                        계정 {c.accounts}명 · 명부 {c.members}명
                      </div>
                      {c.admins.map((a) => (
                        <div key={a.email} className="list-sub">
                          관리자 {a.name}{' '}
                          <a href={`mailto:${a.email}`}>
                            <Mail size={12} style={{ verticalAlign: -1 }} /> {a.email}
                          </a>
                        </div>
                      ))}
                      {!c.admins.length && <div className="list-sub">관리자가 없어요</div>}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <Button size="sm" variant="danger-ghost" onClick={() => (setTyped(''), setRemoving(c))}>
                        삭제
                      </Button>
                      {c.status === 'pending' ? <Badge tone="red">승인 대기</Badge> : <Badge tone={s.tone}>{s.label}</Badge>}
                      <div className="list-sub mt-4">{ago(c.idle_days)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            {!shown.length && <Empty title={data.communities.length ? '해당하는 공동체가 없어요' : '아직 만들어진 공동체가 없어요'} />}
            <p className="small muted mt-16">
              활동은 구성원 가입, 출석, 주보, 묵상, 나눔, 기도제목, 일정, 재정 기록 중 가장 최근 것이에요. 30일 넘게 없으면 뜸함, 90일 넘게 없으면
              쉬는 중으로 보여요.
            </p>
              </>
            )}
          </>
        )}
      </div>
      {removing && (
        <Modal title="공동체 삭제" onClose={() => setRemoving(null)}>
          <p className="strong">'{removing.name}'을(를) 지울까요?</p>
          <p className="muted small mt-8">
            명부 {removing.members}명과 출석, 글, 기도제목, 재정 등 이 공동체의 모든 기록이 지워지고 되돌릴 수 없어요. 계정(로그인)은 그대로 남아요.
          </p>
          <Field label="확인을 위해 공동체 이름을 그대로 입력해 주세요">
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={removing.name} />
          </Field>
          <div className="row gap-8 mt-12" style={{ justifyContent: 'flex-end' }}>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              취소
            </Button>
            <Button variant="danger" disabled={typed.trim() !== removing.name} onClick={removeCommunity}>
              지우기
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

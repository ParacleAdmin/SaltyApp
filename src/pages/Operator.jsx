import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { api } from '../lib.js';
import { Badge, Empty, ErrorBox, Loading, Logo, PageHeader, Segmented } from '../components/ui.jsx';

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

  const load = () => {
    setError(null);
    api('/operator/overview').then(setData, setError);
  };
  useEffect(load, []);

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
        <PageHeader title="운영자 현황" sub="공동체 목록과 활동 시기만 보여요. 공동체 안의 내용은 볼 수 없어요." back="/me" />
        {error && <ErrorBox error={error} onRetry={error.status === 403 ? undefined : load} />}
        {!data && !error && <Loading />}
        {data && (
          <>
            <div className="kpis mb-16">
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
                      <Badge tone={s.tone}>{s.label}</Badge>
                      <div className="list-sub mt-4">{ago(c.idle_days)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            {!shown.length && <Empty title={data.communities.length ? '해당하는 공동체가 없어요' : '아직 만들어진 공동체가 없어요'} />}
            <p className="small muted mt-16">
              활동은 구성원 가입, 출석, 주보, 큐티, 나눔, 기도제목, 일정, 재정 기록 중 가장 최근 것이에요. 30일 넘게 없으면 뜸함, 90일 넘게 없으면
              쉬는 중으로 보여요.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

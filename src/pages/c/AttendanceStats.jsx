import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { copyText, fmtDate, fmtShort, pct, useApi } from '../../lib.js';
import { Badge, Button, ErrorBox, Loading, PageHeader, Progress, Segmented, toast } from '../../components/ui.jsx';

export default function AttendanceStats() {
  const { base, me, cellLabel, community } = useCommunity();
  const [weeks, setWeeks] = useState(12);
  const [cellId, setCellId] = useState('');
  const { data: cells } = useApi(`${base}/cells`);
  const { data, error, loading, reload } = useApi(`${base}/attendance/stats?weeks=${weeks}${cellId ? `&cell_id=${cellId}` : ''}`);

  const myCells = (cells || []).filter((c) => me.isAdmin || me.leaderCellIds.includes(c.id));
  // 조직도 칸 (회장단, 총무단 …) the caller may see; their people are counted there, not in their 셀.
  const [units, setUnits] = useState([]);
  useEffect(() => {
    if (data?.units) setUnits(data.units);
  }, [data]);
  const maxAttended = Math.max(1, ...(data?.services || []).map((s) => s.eligible || 0));

  const copyLongAbsent = async () => {
    const text = [
      `[장기 결석자] 최근 ${weeks}주 기준`,
      ...data.longAbsent.map(
        (m) => `- ${m.name}: ${m.absentStreak}주 연속${m.lastAttended ? ` (마지막 출석 ${fmtDate(m.lastAttended, { weekday: false })})` : ' (기간 내 출석 없음)'}`,
      ),
    ].join('\n');
    await copyText(text);
    toast('복사했어요');
  };

  return (
    <div className="page">
      <PageHeader back={`${base}/attendance`} title="출석 통계" sub={data ? `${fmtDate(data.from)} ~ ${fmtDate(data.to)}` : null} />
      <div className="row between wrap gap-8 mb-16">
        <Segmented
          value={weeks}
          onChange={setWeeks}
          options={[
            { value: 4, label: '4주' },
            { value: 8, label: '8주' },
            { value: 12, label: '12주' },
            { value: 26, label: '6개월' },
          ]}
        />
        {units.length + myCells.length > 1 && (
          <select className="select input-sm" style={{ width: 'auto' }} value={cellId} onChange={(e) => setCellId(e.target.value)}>
            <option value="">{me.isAdmin ? '전체' : '담당 전체'}</option>
            {units.map((u) => (
              <option key={`u${u.id}`} value={`u${u.id}`}>
                {u.name}
              </option>
            ))}
            {myCells.map((c) => (
              <option key={c.id} value={c.id}>
                {community.group_label && c.group_name ? `${c.group_name} ${c.name}` : c.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {!data ? (
        loading && <Loading />
      ) : (
        <>
          <div className="kpis">
            <div className="kpi">
              <div className="kpi-label">평균 출석률</div>
              <div className="kpi-value">{pct(data.avgRate)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">평균 출석</div>
              <div className="kpi-value">
                {data.avgAttended == null ? '-' : Math.round(data.avgAttended * 10) / 10}
                <small>명</small>
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-label">체크한 예배</div>
              <div className="kpi-value">
                {data.serviceCount}
                <small>회</small>
              </div>
            </div>
          </div>

          <div className="section-title">
            <h2>예배별 출석</h2>
          </div>
          <div className="card">
            {data.services.length ? (
              <div className="bars" role="img" aria-label="예배별 출석 인원 막대 그래프">
                {data.services.slice(-16).map((s) => (
                  <div className="bar-col" key={s.id} title={`${s.title} ${fmtDate(s.date)} · 출석 ${s.attended}/${s.eligible} (${pct(s.rate)})`}>
                    <span className="bar-val">{s.attended}</span>
                    <div className="bar" style={{ height: `${(s.attended / maxAttended) * 100}%`, opacity: s.attended ? 1 : 0.3 }} />
                    <small>{fmtShort(s.date)}</small>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">이 기간에 예배가 없어요.</p>
            )}
          </div>

          {data.byCell.length > 0 && (
            <>
              <div className="section-title">
                <h2>{units.length ? `조직도·${cellLabel}별 출석률` : `${cellLabel}별 출석률`}</h2>
              </div>
              <div className="card col gap-12">
                {data.byCell.map((c) => (
                  <div key={c.id}>
                    <div className="row between small">
                      <span className="strong">
                        {c.name} <span className="muted">{c.members}명</span>
                      </span>
                      <span className="strong num">{pct(c.rate)}</span>
                    </div>
                    <div className="mt-4">
                      <Progress value={c.rate} />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="section-title">
            <h2>
              장기 결석자 <span className="muted">3주 이상 연속</span>
            </h2>
            {data.longAbsent.length > 0 && (
              <Button size="sm" variant="ghost" icon={Copy} onClick={copyLongAbsent}>
                복사
              </Button>
            )}
          </div>
          <div className="list">
            {data.longAbsent.map((m) => (
              <div key={m.id} className="list-item">
                <div className="grow">
                  <div className="list-title">{m.name}</div>
                  <div className="list-sub">
                    {m.lastAttended ? `마지막 출석 ${fmtDate(m.lastAttended)}` : '기간 내 출석 기록 없음'}
                  </div>
                </div>
                <Badge tone="red">{m.absentStreak}주 연속</Badge>
              </div>
            ))}
            {!data.longAbsent.length && <div className="list-item muted">장기 결석자가 없어요. 🙌</div>}
          </div>

          <div className="section-title">
            <h2>성실 출석자 TOP 10</h2>
          </div>
          <div className="list">
            {data.regulars.map((m, i) => (
              <div key={m.id} className="list-item">
                <span className="strong num" style={{ width: 22, color: i < 3 ? 'var(--primary)' : 'var(--text-3)' }}>
                  {i + 1}
                </span>
                <div className="grow list-title">{m.name}</div>
                <span className="muted small num">
                  {m.attended}/{m.eligible}회
                </span>
                <Badge tone="green">{pct(m.rate)}</Badge>
              </div>
            ))}
            {!data.regulars.length && <div className="list-item muted">아직 출석 기록이 없어요.</div>}
          </div>
        </>
      )}
    </div>
  );
}

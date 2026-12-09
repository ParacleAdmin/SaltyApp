import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, ATTENDED, downloadCsv, fmtShort, STATUS, STATUS_ORDER, statusLabel, useApi } from '../../lib.js';
import { Button, ErrorBox, Loading, PageHeader, Segmented, toast } from '../../components/ui.jsx';

const CYCLE = [undefined, 'present', 'both', 'cell', 'absent'];

export default function AttendanceSheet() {
  const { base, cellLabel, community } = useCommunity();
  const groupLabel = community.group_label;
  const [weeks, setWeeks] = useState(8);
  const { data, error, loading, reload, setData } = useApi(`${base}/attendance/sheet?weeks=${weeks}`);
  const { data: cells } = useApi(`${base}/cells`);

  const cellName = useMemo(() => new Map((cells || []).map((c) => [c.id, c.name])), [cells]);
  const groupName = useMemo(() => new Map((cells || []).map((c) => [c.id, c.group_name || ''])), [cells]);
  const members = useMemo(
    () =>
      [...(data?.members || [])].sort(
        (a, b) =>
          (groupLabel ? (groupName.get(a.cell_id) || '힣').localeCompare(groupName.get(b.cell_id) || '힣', 'ko', { numeric: true }) : 0) ||
          (cellName.get(a.cell_id) || '힣').localeCompare(cellName.get(b.cell_id) || '힣', 'ko', { numeric: true }) ||
          a.name.localeCompare(b.name, 'ko'),
      ),
    [data, cellName, groupName, groupLabel],
  );

  const editable = (m) => data.editableCellIds === 'all' || data.editableCellIds.includes(m.cell_id);

  const cycle = async (s, m) => {
    const key = `${s.id}:${m.id}`;
    const cur = data.matrix[key];
    // An old 지각·온라인 goes on as if it were 출석.
    const at = CYCLE.indexOf(cur === 'late' || cur === 'online' ? 'present' : cur);
    const next = CYCLE[(at + 1) % CYCLE.length] ?? null;
    setData((d) => {
      const matrix = { ...d.matrix };
      if (next) matrix[key] = next;
      else delete matrix[key];
      return { ...d, matrix };
    });
    try {
      await api(`${base}/services/${s.id}/attendance/${m.id}`, { method: 'PUT', body: { status: next } });
    } catch (e) {
      toast(e.message, 'error');
      reload();
    }
  };

  const exportCsv = () => {
    const rows = [
      ['이름', ...(groupLabel ? [groupLabel] : []), cellLabel, ...data.services.map((s) => `${s.date} ${s.title}`), '출석 횟수'],
      ...members.map((m) => {
        const marks = data.services.map((s) => statusLabel(data.matrix[`${s.id}:${m.id}`], cellLabel) || '');
        const n = data.services.filter((s) => ATTENDED.has(data.matrix[`${s.id}:${m.id}`])).length;
        return [m.name, ...(groupLabel ? [groupName.get(m.cell_id) || ''] : []), cellName.get(m.cell_id) || '', ...marks, n];
      }),
    ];
    downloadCsv(`출석시트_${data.from}_${data.to}.csv`, rows);
  };

  return (
    <div className="page page-wide">
      <PageHeader
        back={`${base}/attendance`}
        title="출석 시트"
        sub={`칸을 누르면 출석 → 출석+${cellLabel} → ${cellLabel} 모임만 → 결석 순으로 바뀌어요.`}
        actions={
          data && (
            <Button size="sm" variant="secondary" icon={Download} onClick={exportCsv}>
              CSV 내보내기
            </Button>
          )
        }
      />
      <div className="row between wrap gap-8 mb-12">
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
        <div className="stat-chips">
          {STATUS_ORDER.map((k) => [k, STATUS[k]]).map(([k, v]) => (
            <span key={k} className="stat-chip">
              <span className="dot" style={{ background: v.color }} />
              {statusLabel(k, cellLabel)}
            </span>
          ))}
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {!data ? (
        loading && <Loading />
      ) : !data.services.length ? (
        <p className="muted">
          이 기간에 예배가 없어요.{' '}
          <Link to={`${base}/attendance`} className="text-primary">
            예배 만들기
          </Link>
        </p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="sticky-col">이름</th>
                {groupLabel && <th>{groupLabel}</th>}
                <th>{cellLabel}</th>
                {data.services.map((s) => (
                  <th key={s.id} className="center" title={s.title}>
                    {fmtShort(s.date)}
                    <br />
                    <span style={{ fontWeight: 500 }}>{s.title.slice(0, 4)}</span>
                  </th>
                ))}
                <th className="center">출석</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const n = data.services.filter((s) => ATTENDED.has(data.matrix[`${s.id}:${m.id}`])).length;
                return (
                  <tr key={m.id}>
                    <td className="sticky-col">{m.name}</td>
                    {groupLabel && <td className="muted small">{groupName.get(m.cell_id) || '-'}</td>}
                    <td className="muted small">{cellName.get(m.cell_id) || '-'}</td>
                    {data.services.map((s) => {
                      const st = data.matrix[`${s.id}:${m.id}`];
                      return (
                        <td key={s.id} className="cellmark">
                          <button
                            className={`mark ${st ? '' : 'none'}`}
                            style={st ? { background: STATUS[st].color } : undefined}
                            disabled={!editable(m)}
                            onClick={() => cycle(s, m)}
                            aria-label={`${m.name} ${s.date} ${st ? statusLabel(st, cellLabel) : '미체크'}`}
                          >
                            {st ? STATUS[st].short : '·'}
                          </button>
                        </td>
                      );
                    })}
                    <td className="center strong num">{n}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

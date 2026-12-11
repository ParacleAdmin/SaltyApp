import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Download } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, ATTENDED, downloadCsv, fmtShort, STATUS, STATUS_ORDER, statusLabel, useApi } from '../../lib.js';
import { Button, ErrorBox, Loading, PageHeader, Segmented, toast } from '../../components/ui.jsx';

// 셀장, then 부셀장, then 셀원 within a 셀.
const roleRank = (m) => (m.role === 'leader' ? 0 : m.role === 'deputy' ? 1 : 2);
const CYCLE = [undefined, 'present', 'both', 'cell', 'absent'];
// 체크박스 보기: each 예배 has a box for 예배 and one for 셀 모임; the two make the status.
const WORSHIP = new Set(['present', 'both', 'late', 'online']);
const MEETING = new Set(['both', 'cell']);
const statusOf = (worship, meeting) => (worship ? (meeting ? 'both' : 'present') : meeting ? 'cell' : 'absent');
const VIEW_KEY = 'attendanceSheetView';

export default function AttendanceSheet() {
  const { base, cellLabel, community } = useCommunity();
  const groupLabel = community.group_label;
  const [weeks, setWeeks] = useState(8);
  const [view, setViewState] = useState(() => localStorage.getItem(VIEW_KEY) || 'check');
  const setView = (v) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const { data, error, loading, reload, setData } = useApi(`${base}/attendance/sheet?weeks=${weeks}`);
  const { data: cells } = useApi(`${base}/cells`);

  const cellName = useMemo(() => new Map((cells || []).map((c) => [c.id, c.name])), [cells]);
  const groupName = useMemo(() => new Map((cells || []).map((c) => [c.id, c.group_name || ''])), [cells]);
  // 조직도 칸 (회장단, 총무단 …): their people come first, each 칸 as its own band, not in their 셀.
  const unitOrder = useMemo(() => new Map((data?.units || []).map((u, i) => [u.id, { i, name: u.name }])), [data]);
  const unitRank = (m) => (m.unit_id != null && unitOrder.has(m.unit_id) ? unitOrder.get(m.unit_id).i : Infinity);
  // The band each person is in: u12 for a 칸, else their 셀 (or none).
  const band_ = (m) => (m.unit_id != null ? `u${m.unit_id}` : (m.cell_id ?? 'none'));
  const members = useMemo(
    () =>
      [...(data?.members || [])].sort(
        (a, b) =>
          (unitRank(a) === unitRank(b) ? 0 : unitRank(a) < unitRank(b) ? -1 : 1) ||
          (groupLabel ? (groupName.get(a.cell_id) || '힣').localeCompare(groupName.get(b.cell_id) || '힣', 'ko', { numeric: true }) : 0) ||
          (cellName.get(a.cell_id) || '힣').localeCompare(cellName.get(b.cell_id) || '힣', 'ko', { numeric: true }) ||
          (a.cell_id === b.cell_id ? roleRank(a) - roleRank(b) : 0) ||
          a.name.localeCompare(b.name, 'ko'),
      ),
    [data, cellName, groupName, groupLabel, unitOrder],
  );

  const editable = (m) =>
    m.unit_id != null
      ? data.editableUnitIds === 'all' || !!data.editableUnitIds?.includes(m.unit_id)
      : data.editableCellIds === 'all' || data.editableCellIds.includes(m.cell_id);

  const save = async (s, m, next) => {
    const key = `${s.id}:${m.id}`;
    setData((d) => {
      const matrix = { ...d.matrix };
      if (next) matrix[key] = next;
      else delete matrix[key];
      return { ...d, matrix };
    });
    try {
      await api(`${base}/services/${s.id}/attendance/${m.id}`, {
        method: 'PUT',
        body: { status: next },
      });
    } catch (e) {
      toast(e.message, 'error');
      reload();
    }
  };

  const cycle = (s, m) => {
    const cur = data.matrix[`${s.id}:${m.id}`];
    // An old 지각·온라인 goes on as if it were 출석.
    const at = CYCLE.indexOf(cur === 'late' || cur === 'online' ? 'present' : cur);
    save(s, m, CYCLE[(at + 1) % CYCLE.length] ?? null);
  };

  /** Ticks or clears the 예배 ('worship') or 셀 모임 ('meeting') box. */
  const toggle = (s, m, part) => {
    const cur = data.matrix[`${s.id}:${m.id}`];
    const worship = WORSHIP.has(cur) !== (part === 'worship');
    const meeting = MEETING.has(cur) !== (part === 'meeting');
    save(s, m, statusOf(worship, meeting));
  };

  // 셀 by 셀, each in its own band of colour, as on a paper roster.
  const band = useMemo(() => {
    const out = new Map();
    let i = -1;
    let prev;
    for (const m of members) {
      if (band_(m) !== prev || i < 0) i++;
      prev = band_(m);
      out.set(m.id, i % 2);
    }
    return out;
  }, [members]);
  // 교구 · 셀 go in a row of their own above their people, so the name is the only column on the left.
  const groupTitle = (m) => {
    if (m.unit_id != null) return unitOrder.get(m.unit_id)?.name || '조직도';
    const cell = cellName.get(m.cell_id);
    if (!cell) return `${cellLabel} 미배정`;
    const group = groupLabel && groupName.get(m.cell_id);
    return group ? `${group} ${cell}` : cell;
  };
  // 내 셀 (the 셀 I lead) first, then everyone: the same people, so a tick in one shows in the other.
  const myIds = useMemo(() => new Set(data?.myCellIds || []), [data]);
  const listing = useMemo(() => {
    const mine = members.filter((m) => m.cell_id != null && myIds.has(m.cell_id));
    return [...mine.map((m) => ({ m, part: 'mine' })), ...members.map((m) => ({ m, part: 'all' }))];
  }, [members, myIds]);
  const hasMine = listing.length > members.length;
  const bandKey = ({ m, part }) => `${part}:${band_(m)}`;
  const groupSize = useMemo(() => {
    const out = new Map();
    for (const e of listing) out.set(bandKey(e), (out.get(bandKey(e)) || 0) + 1);
    return out;
  }, [listing]);
  const groupRow = (list, i, span) => {
    const e = list[i];
    const { m, part } = e;
    const head =
      hasMine && part === 'all' && (i === 0 || list[i - 1].part !== 'all') ? (
        <tr key="all-head" className="group-row">
          <td colSpan={span}>
            <span>전체 {cellLabel}</span>
          </td>
        </tr>
      ) : null;
    const row =
      i === 0 || bandKey(list[i - 1]) !== bandKey(e) ? (
        <tr key={`g${bandKey(e)}`} className="group-row">
          <td colSpan={span}>
            <span>
              {part === 'mine' ? '내 ' : ''}
              {groupTitle(m)} <small>{groupSize.get(bandKey(e))}명</small>
            </span>
          </td>
        </tr>
      ) : null;
    return [head, row];
  };
  const ticks = (s, set) => members.filter((m) => set.has(data.matrix[`${s.id}:${m.id}`])).length;

  const exportCsv = () => {
    const rows = [
      ['이름', '조직도', ...(groupLabel ? [groupLabel] : []), cellLabel, ...data.services.map((s) => `${s.date} ${s.title}`), '출석 횟수'],
      ...members.map((m) => {
        const marks = data.services.map((s) => statusLabel(data.matrix[`${s.id}:${m.id}`], cellLabel) || '');
        const n = data.services.filter((s) => ATTENDED.has(data.matrix[`${s.id}:${m.id}`])).length;
        return [
          m.name,
          m.unit_id != null ? unitOrder.get(m.unit_id)?.name || '' : '',
          ...(groupLabel ? [groupName.get(m.cell_id) || ''] : []),
          cellName.get(m.cell_id) || '',
          ...marks,
          n,
        ];
      }),
    ];
    downloadCsv(`출석시트_${data.from}_${data.to}.csv`, rows);
  };

  return (
    <div className="page page-wide">
      <PageHeader
        back={`${base}/attendance`}
        title="출석 시트"
        sub={
          view === 'check'
            ? `예배와 ${cellLabel} 모임을 따로 체크해요. 둘 다 체크하면 출석+${cellLabel}이에요.`
            : `칸을 누르면 출석 → 출석+${cellLabel} → ${cellLabel} 모임만 → 결석 순으로 바뀌어요.`
        }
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
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'check', label: '체크박스' },
            { value: 'color', label: '색' },
          ]}
        />
        {view === 'color' && (
          <div className="stat-chips">
            {STATUS_ORDER.map((k) => [k, STATUS[k]]).map(([k, v]) => (
              <span key={k} className="stat-chip">
                <span className="dot" style={{ background: v.color }} />
                {statusLabel(k, cellLabel)}
              </span>
            ))}
          </div>
        )}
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
      ) : view === 'check' ? (
        <div className="table-wrap">
          <table className={`table sheet sheet-check`}>
            <thead>
              <tr>
                <th className="lc lc-n" rowSpan={2}>
                  이름
                </th>
                {data.services.map((s) => (
                  <th key={s.id} colSpan={2} className="center svc" title={s.title}>
                    <span className="svc-date">{fmtShort(s.date)}</span>
                    <span className="svc-title">{s.title}</span>
                  </th>
                ))}
                <th className="center" rowSpan={2}>
                  출석
                </th>
                <th className="center" rowSpan={2}>
                  {cellLabel}
                </th>
              </tr>
              <tr>
                {data.services.map((s) => [
                  <th key={`${s.id}w`} className="center sub svc">
                    예배
                    <b>{ticks(s, WORSHIP)}</b>
                  </th>,
                  <th key={`${s.id}m`} className="center sub">
                    {cellLabel}
                    <b>{ticks(s, MEETING)}</b>
                  </th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {listing.map(({ m, part }, idx) => {
                const sts = data.services.map((s) => data.matrix[`${s.id}:${m.id}`]);
                return [
                  groupRow(listing, idx, data.services.length * 2 + 3),
                  <tr key={`${part}${m.id}`} className={band.get(m.id) ? 'band' : ''}>
                    <td className="lc lc-n">
                      {m.name}
                      {m.role && m.unit_id == null && <span className={`role-tag role-${m.role}`}>{m.role === 'leader' ? `${cellLabel}장` : `부${cellLabel}장`}</span>}
                    </td>
                    {data.services.map((s, i) => {
                      const st = sts[i];
                      const box = (part, on, label) => (
                        <td key={part} className={`boxcell ${part === 'worship' ? 'svc' : ''}`}>
                          <button
                            className={`tick ${part} ${on ? 'on' : ''}`}
                            disabled={!editable(m)}
                            onClick={() => toggle(s, m, part)}
                            aria-pressed={on}
                            aria-label={`${m.name} ${s.date} ${label}`}
                          >
                            {on && <Check size={14} strokeWidth={3.5} />}
                          </button>
                        </td>
                      );
                      return [box('worship', WORSHIP.has(st), '예배'), box('meeting', MEETING.has(st), `${cellLabel} 모임`)];
                    })}
                    <td className="center strong num">{sts.filter((st) => WORSHIP.has(st)).length}</td>
                    <td className="center strong num">{sts.filter((st) => MEETING.has(st)).length}</td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table className={`table sheet`}>
            <thead>
              <tr>
                <th className="lc lc-n">이름</th>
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
              {listing.map(({ m, part }, idx) => {
                const n = data.services.filter((s) => ATTENDED.has(data.matrix[`${s.id}:${m.id}`])).length;
                return [
                  groupRow(listing, idx, data.services.length + 2),
                  <tr key={`${part}${m.id}`}>
                    <td className="lc lc-n">
                      {m.name}
                      {m.role && m.unit_id == null && <span className={`role-tag role-${m.role}`}>{m.role === 'leader' ? `${cellLabel}장` : `부${cellLabel}장`}</span>}
                    </td>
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
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

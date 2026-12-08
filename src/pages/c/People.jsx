import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { useApi } from '../../lib.js';
import { Badge, Empty, ErrorBox, Loading, PageHeader } from '../../components/ui.jsx';

/** '1999-03-12' → '1999.03.12', '03-12' → '03.12'. */
const birthdayText = (b) => (b ? b.replaceAll('-', '.') : '');

/** 소속: everyone of the community in one table (이름 · 생년월일 · 교구 · 소속 · 사역팀 · 태그). */
export default function People() {
  const { base, cellLabel, community } = useCommunity();
  const groupLabel = community.group_label;
  const { data: members, error, loading, reload } = useApi(`${base}/members`);
  const { data: cells } = useApi(`${base}/cells`);
  const { data: teams } = useApi(`${base}/teams`);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [team, setTeam] = useState('');

  const cellById = useMemo(() => new Map((cells || []).map((c) => [c.id, c])), [cells]);
  const teamById = useMemo(() => new Map((teams || []).map((t) => [t.id, t.name])), [teams]);
  const groups = useMemo(
    () => [...new Set((cells || []).map((c) => c.group_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true })),
    [cells],
  );

  const rows = useMemo(() => {
    const word = q.trim();
    return (members || [])
      .map((m) => {
        const cell = cellById.get(m.cell_id);
        return {
          ...m,
          groupName: cell?.group_name || '',
          cellName: cell?.name || m.cell_name || '',
          teamNames: (m.team_ids || []).map((id) => teamById.get(id)).filter(Boolean),
        };
      })
      .filter((m) => !group || m.groupName === group)
      .filter((m) => !team || (m.team_ids || []).includes(Number(team)))
      .filter((m) => !word || [m.name, m.groupName, m.cellName, ...m.teamNames].some((t) => t.includes(word)))
      .sort(
        (a, b) =>
          (a.groupName || '힣').localeCompare(b.groupName || '힣', 'ko', { numeric: true }) ||
          (a.cellName || '힣').localeCompare(b.cellName || '힣', 'ko', { numeric: true }) ||
          a.name.localeCompare(b.name, 'ko'),
      );
  }, [members, cellById, teamById, q, group, team]);

  return (
    <div className="page page-wide">
      <PageHeader title="소속" sub={`공동체 사람들을 ${groupLabel ? `${groupLabel}·` : ''}${cellLabel}별로 한눈에 봐요.`} />
      <div className="row between wrap gap-8 mb-12">
        <div className="search" style={{ flex: '1 1 220px', maxWidth: 320 }}>
          <Search size={16} />
          <input className="input input-sm" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" />
        </div>
        <div className="row gap-8 wrap">
          {groupLabel && groups.length > 0 && (
            <select className="select input-sm" style={{ width: 'auto' }} value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">{groupLabel} 전체</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
          {teams?.length > 0 && (
            <select className="select input-sm" style={{ width: 'auto' }} value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value="">사역팀 전체</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          {members && <span className="muted small">{rows.length}명</span>}
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {!members ? (
        loading && <Loading />
      ) : !rows.length ? (
        <Empty icon={Users} title={members.length ? '찾는 사람이 없어요' : '아직 명부에 사람이 없어요'} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="sticky-col">이름</th>
                <th>생년월일</th>
                {groupLabel && <th>{groupLabel}</th>}
                <th>소속</th>
                <th>사역팀</th>
                <th>태그</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td className="sticky-col strong">{m.name}</td>
                  <td className="num">{birthdayText(m.birthday) || <span className="muted">-</span>}</td>
                  {groupLabel && <td>{m.groupName || <span className="muted">-</span>}</td>}
                  <td>{m.cellName || <span className="muted">-</span>}</td>
                  <td>
                    {m.teamNames.length ? (
                      <div className="row gap-4 wrap">
                        {m.teamNames.map((n) => (
                          <Badge key={n}>{n}</Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>
                  <td>
                    <span className="muted">-</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Layers, LayoutGrid, List, MapPin, Search, Tag, UserPlus, Users } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { useApi, hasText } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Loading, PageHeader } from '../../components/ui.jsx';

/** '1999-03-12' → '1999.03.12', '03-12' → '03.12'. */
const birthdayText = (b) => (b ? b.replaceAll('-', '.') : '');
const byName = (a, b) => a.localeCompare(b, 'ko', { numeric: true });
const NEW_FAMILY = '새가족';

/**
 * 구성원: everyone of the community in one table (이름 · 생년월일 · 교구 · 셀 · 소속 · 사역팀 · 태그).
 * 소속 is the 단 (회장단, 총무단 …), kept apart from the 셀. The list on the left picks the view:
 * everyone, 새가족 only, or grouped by 교구 / 셀 / 소속 / 역할.
 */
/** 구성원 is for admins and 셀 리더; others opening its address see a note instead. */
export default function People() {
  const { me } = useCommunity();
  if (me.can.people.view) return <PeopleTable />;
  return (
    <div className="page">
      <PageHeader title="구성원" />
      <Empty icon={Users} title="볼 권한이 없어요">
        관리자가 조직도의 메뉴 권한에서 정한 사람에게만 열려 있는 화면이에요.
      </Empty>
    </div>
  );
}

function PeopleTable() {
  const { base, cellLabel, community } = useCommunity();
  const groupLabel = community.group_label;
  const { data: members, error, loading, reload } = useApi(`${base}/members?mine=1`);
  const { data: cells } = useApi(`${base}/cells`);
  const { data: teams } = useApi(`${base}/teams`);
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const [team, setTeam] = useState('');
  const [expanded, setExpanded] = useState(true); // the grouped view's list on the left is open
  const [pick, setPick] = useState(null); // the one 교구 / 셀 / 소속 / 역할 picked on the left, null = all ('' is 미배정)
  const [closed, setClosed] = useState(() => new Set());

  const cellById = useMemo(() => new Map((cells || []).map((c) => [c.id, c])), [cells]);
  const teamById = useMemo(() => new Map((teams || []).map((t) => [t.id, t.name])), [teams]);
  const teamLeaders = useMemo(() => new Set((teams || []).map((t) => t.leader_member_id).filter(Boolean)), [teams]);

  const people = useMemo(
    () =>
      (members || [])
        .map((m) => {
          const cell = cellById.get(m.cell_id);
          const also = cellById.get(m.also_cell_id); // 겸 셀 (총무단 겸 3셀)
          const units = m.units || [];
          // 태그: 셀장·부셀장 and 팀장 from 셀 관리 and 사역팀, 직책 from the 조직도 and 사역팀, then the ones an admin gave.
          const auto = [
            cell && cell.leader_member_id === m.id && `${cellLabel}장`,
            m.deputy && `부${cellLabel}장`,
            teamLeaders.has(m.id) && '팀장',
            m.cell_title, // 직책 in a 관리자 셀
            ...(m.org || []).map((x) => x.title),
            ...(m.team_titles || []).map((x) => x.title),
          ].filter(Boolean);
          return {
            ...m,
            units,
            groupName: cell?.group_name || m.group_name || '',
            plainCell: cell?.name || m.cell_name || '',
            cellName: (cell?.name || m.cell_name || '') + (also ? ` (${also.name})` : ''),
            also,
            teamNames: (m.team_ids || []).map((id) => teamById.get(id)).filter(Boolean),
            allTags: [...new Set([...auto, ...(m.tags || [])])],
          };
        })
        .sort((a, b) => byName(a.groupName || '힣', b.groupName || '힣') || byName(a.cellName || '힣', b.cellName || '힣') || byName(a.name, b.name)),
    [members, cellById, teamById, teamLeaders, cellLabel],
  );

  /*
   * Where a person sits in each grouped view: [{ key, title, order }]. Someone in several 단 is in
   * each of their groups of 소속. key '' is the "none" group (미배정, 역할 없음 …), shown last.
   */
  const slotsOf = useMemo(() => {
    const unitOrder = new Map((community.units || []).map((u, i) => [u, i]));
    const positionOrder = new Map((community.positions || []).map((p, i) => [p, i]));
    const none = (title) => ({ key: '', title, order: 0 });
    return {
      group: (m) => [m.groupName ? { key: m.groupName, title: m.groupName, order: 0 } : none(`${groupLabel} 없음`)],
      unit: (m) => (m.units.length ? m.units.map((u) => ({ key: u, title: u, order: unitOrder.get(u) ?? 99 })) : [none('소속 없음')]),
      cell: (m) => [
        m.cell_id ? { key: String(m.cell_id), title: groupLabel && m.groupName ? `${m.groupName} · ${m.plainCell}` : m.plainCell, order: 0 } : none('미배정'),
        // 겸 셀: in that 셀's group too.
        ...(m.cell_id && m.also
          ? [{ key: String(m.also.id), title: groupLabel && m.also.group_name ? `${m.also.group_name} · ${m.also.name}` : m.also.name, order: 0 }]
          : []),
      ],
      position: (m) => [m.position ? { key: m.position, title: m.position, order: positionOrder.get(m.position) ?? 99 } : none('역할 없음')],
    };
  }, [community.units, community.positions, groupLabel]);

  // [{ key, none, title, rows }] for the given people and view, in order.
  const groupBy = (list, key) => {
    const map = new Map();
    for (const m of list) {
      for (const slot of slotsOf[key](m)) {
        if (!map.has(slot.key)) map.set(slot.key, { ...slot, none: !slot.key, rows: [] });
        map.get(slot.key).rows.push(m);
      }
    }
    return [...map.values()].sort((a, b) => a.none - b.none || a.order - b.order || byName(a.title, b.title));
  };

  // The views on the left, with their counts.
  const views = useMemo(() => {
    const groups = (key) => `${groupBy(people, key).filter((s) => !s.none).length}개`;
    return [
      { key: 'all', label: '전체', icon: List, count: `${people.length}` },
      { key: 'new', label: NEW_FAMILY, icon: UserPlus, count: `${people.filter((m) => m.position === NEW_FAMILY).length}` },
      groupLabel && { key: 'group', label: groupLabel, icon: MapPin, count: groups('group'), grouped: true },
      { key: 'cell', label: cellLabel, icon: LayoutGrid, count: groups('cell'), grouped: true },
      { key: 'unit', label: '소속', icon: Layers, count: groups('unit'), grouped: true },
      { key: 'position', label: '역할', icon: Tag, count: groups('position'), grouped: true },
    ].filter(Boolean);
  }, [people, groupLabel, cellLabel, slotsOf]);
  const current = views.find((v) => v.key === view) || views[0];
  const pickable = !!current.grouped; // a grouped view can be narrowed to one 교구 / 셀 / 소속 / 역할

  // The choices under the view on the left (a dropdown on phones), whatever the search.
  const choices = useMemo(() => (pickable ? groupBy(people, current.key) : []), [pickable, people, current.key, slotsOf]);
  const picked = pickable && pick !== null && choices.some((c) => c.key === pick) ? pick : null;

  const rows = useMemo(() => {
    const word = q.trim();
    // 전체 lists everyone by name (가나다); the other views keep the 교구 · 셀 order.
    const list = current.key === 'all' ? [...people].sort((a, b) => byName(a.name, b.name)) : people;
    return list
      .filter((m) => current.key !== 'new' || m.position === NEW_FAMILY)
      .filter((m) => !team || (m.team_ids || []).includes(Number(team)))
      .filter((m) => !word || [m.name, m.groupName, m.cellName, m.position || '', ...m.units, ...m.teamNames, ...m.allTags].some((t) => hasText(t, word)));
  }, [people, current.key, q, team]);

  // Grouped views: the groups of the rows; with one picked, only that group.
  const sections = useMemo(
    () =>
      current.grouped
        ? groupBy(rows, current.key)
            .filter((s) => picked === null || s.key === picked)
            .map((s) => ({ ...s, key: `${current.key}:${s.key}` }))
        : null,
    [rows, current, picked, slotsOf],
  );
  const shown = sections ? new Set(sections.flatMap((s) => s.rows)).size : rows.length;

  const toggle = (key) =>
    setClosed((s) => {
      const n = new Set(s);
      n.has(key) ? n.delete(key) : n.add(key);
      return n;
    });
  const allClosed = sections?.length > 0 && sections.every((s) => closed.has(s.key));
  const toggleAll = () => setClosed(allClosed ? new Set() : new Set(sections.map((s) => s.key)));

  const cols = groupLabel ? 7 : 6; // 이름 · 생년월일 · (교구) · 소속 · 셀 · 사역팀 · 태그
  const row = (m) => (
    <tr key={m.id}>
      <td className="sticky-col strong">{m.name}</td>
      <td className={`num pc-birthday ${m.birthday ? '' : 'blank'}`}>{birthdayText(m.birthday) || <span className="muted">-</span>}</td>
      {groupLabel && <td className={m.groupName ? '' : 'blank'}>{m.groupName || <span className="muted">-</span>}</td>}
      <td className={m.cellName ? '' : 'blank'}>{m.cellName || <span className="muted">-</span>}</td>
      <td className={m.units.length ? '' : 'blank'}>{m.units.join(', ') || <span className="muted">-</span>}</td>
      <td className={`pc-team ${m.teamNames.length ? '' : 'blank'}`}>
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
      <td className={`pc-tags ${m.allTags.length ? '' : 'blank'}`}>
        {m.allTags.length ? (
          <div className="row gap-4 wrap">
            {m.allTags.map((n) => (
              <Badge key={n} tone="blue">
                {n}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="muted">-</span>
        )}
      </td>
    </tr>
  );

  return (
    <div className="page page-wide people-page">
      <PageHeader title="구성원" sub={`공동체 사람들을 한눈에 보고 ${groupLabel ? `${groupLabel}·` : ''}${cellLabel}·소속·역할별로 묶어 봐요.`} />
      <div className="people-layout">
        <nav className="people-nav" aria-label="구성원 보기">
          {views.map((v) => {
            const isOpen = v.grouped && current.key === v.key && expanded;
            return (
              <Fragment key={v.key}>
                <button
                  type="button"
                  className={`people-nav-item ${current.key === v.key ? 'active' : ''}`}
                  aria-expanded={v.grouped ? isOpen : undefined}
                  onClick={() => {
                    if (current.key === v.key && v.grouped) return setExpanded((e) => !e);
                    setView(v.key);
                    setPick(null);
                    setExpanded(true);
                  }}
                >
                  <v.icon size={17} />
                  <span className="grow">{v.label}</span>
                  <span className="people-nav-count">{v.count}</span>
                  {v.grouped && (isOpen ? <ChevronDown size={15} className="people-nav-arrow" /> : <ChevronRight size={15} className="people-nav-arrow" />)}
                </button>
                {isOpen && (
                  <div className="people-subnav">
                    <button type="button" className={`people-subnav-item ${picked === null ? 'active' : ''}`} onClick={() => setPick(null)}>
                      <span className="grow">전체</span>
                      <span className="people-nav-count">{people.length}</span>
                    </button>
                    {choices.map((c) => (
                      <button key={c.key} type="button" className={`people-subnav-item ${picked === c.key ? 'active' : ''}`} onClick={() => setPick(c.key)}>
                        <span className={`grow ${c.none ? 'muted' : ''}`}>{c.title}</span>
                        <span className="people-nav-count">{c.rows.length}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Fragment>
            );
          })}
        </nav>

        <div className="people-main">
          <div className="toolbar">
            {pickable && (
              <select
                className="select people-pick"
                style={{ width: 'auto' }}
                value={picked === null ? '*' : `k:${picked}`}
                onChange={(e) => setPick(e.target.value === '*' ? null : e.target.value.slice(2))}
                aria-label={`${current.label} 고르기`}
              >
                <option value="*">{current.label} 전체</option>
                {choices.map((c) => (
                  <option key={c.key} value={`k:${c.key}`}>
                    {c.title} ({c.rows.length}명)
                  </option>
                ))}
              </select>
            )}
            <div className="search">
              <Search size={17} />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`이름, ${cellLabel}, 소속, 역할, 사역팀으로 찾기`} />
            </div>
            {teams?.length > 0 && (
              <select className="select" style={{ width: 'auto' }} value={team} onChange={(e) => setTeam(e.target.value)} aria-label="사역팀으로 보기">
                <option value="">사역팀 전체</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="row between mb-12">
            <div>
              <h2 className="people-title">
                {picked !== null ? choices.find((c) => c.key === picked).title : current.grouped ? `${current.label}별` : current.label}
              </h2>
              {members && (
                <p className="muted small">
                  {shown}명{sections ? ` · ${current.label} ${sections.filter((s) => !s.none).length}개` : ''}
                </p>
              )}
            </div>
            {sections?.length > 0 && (
              <Button size="sm" variant="secondary" onClick={toggleAll}>
                {allClosed ? '모두 펼치기' : '모두 접기'}
              </Button>
            )}
          </div>

          <ErrorBox error={error} onRetry={reload} />
          {!members ? (
            loading && <Loading />
          ) : !shown ? (
            <Empty
              icon={Users}
              title={!members.length ? '아직 명부에 사람이 없어요' : current.key === 'new' && !q && !team ? '새가족이 없어요' : '찾는 사람이 없어요'}
            >
              {current.key === 'new' && !q && !team && `명부에서 역할을 '${NEW_FAMILY}'로 정한 사람이 여기에 모여요.`}
            </Empty>
          ) : (
            <div className="table-wrap">
              <table className="table people-table">
                <thead>
                  <tr>
                    <th className="sticky-col">이름</th>
                    <th>생년월일</th>
                    {groupLabel && <th>{groupLabel}</th>}
                    <th>{cellLabel}</th>
                    <th>소속</th>
                    <th>사역팀</th>
                    <th>태그</th>
                  </tr>
                </thead>
                <tbody>
                  {sections
                    ? sections.map((s) => <Section key={s.key} section={s} cols={cols} open={!closed.has(s.key)} onToggle={() => toggle(s.key)} row={row} />)
                    : rows.map(row)}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ section, cols, open, onToggle, row }) {
  return (
    <>
      <tr className="group-row">
        <td colSpan={cols}>
          <button type="button" className="group-toggle" onClick={onToggle} aria-expanded={open}>
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <span className={section.none ? 'muted' : ''}>{section.title}</span>
            <span className="muted small">{section.rows.length}명</span>
          </button>
        </td>
      </tr>
      {open && section.rows.map(row)}
    </>
  );
}

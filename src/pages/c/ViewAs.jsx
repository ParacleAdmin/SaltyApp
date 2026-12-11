import { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { appUrl, useApi } from '../../lib.js';
import { setViewAs } from '../../viewAs.js';
import { Badge, ErrorBox, Loading, PageHeader } from '../../components/ui.jsx';

/** The roles a member has, as short tags: 셀장, 부셀장, 칸 (회장단, 총무단 …), 교역자 … */
const rolesOf = (m, cellLabel) => [
  m.role === 'pastor' && '교역자',
  m.leader && `${cellLabel}장`,
  m.deputy && `부${cellLabel}장`,
  ...m.units,
  m.cell && !m.leader && !m.deputy && `${cellLabel}원`,
  !m.cell && !m.units.length && !m.role && '배정 없음',
];

/** 역할 보기 (관리자): pick a member and see the app the way they see it. Read only. */
export default function ViewAs() {
  const { base, cellLabel } = useCommunity();
  const { data, error } = useApi(`${base}/view-as/members`);
  const [kind, setKind] = useState('all');
  const [query, setQuery] = useState('');

  const KINDS = [
    { key: 'all', label: '전체', test: () => true },
    { key: 'member', label: `${cellLabel}원`, test: (m) => !!m.cell && !m.leader && !m.deputy && !m.units.length && m.role !== 'pastor' },
    { key: 'leader', label: `${cellLabel}장·부${cellLabel}장`, test: (m) => m.leader || m.deputy },
    { key: 'unit', label: '조직도 칸 (총무단·사역팀 …)', test: (m) => m.units.length > 0 },
    { key: 'both', label: `${cellLabel}장 + 칸`, test: (m) => (m.leader || m.deputy) && m.units.length > 0 },
    { key: 'pastor', label: '교역자', test: (m) => m.role === 'pastor' },
  ];
  const test = KINDS.find((k) => k.key === kind).test;
  const list = useMemo(() => (data || []).filter((m) => test(m) && (!query.trim() || m.name.includes(query.trim()))), [data, kind, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (m) => {
    setViewAs(m.id);
    window.location.assign(appUrl(base)); // a fresh load, so every page asks again as that person
  };

  return (
    <div className="page">
      <PageHeader title="역할 보기" sub="구성원을 골라 그 사람에게 보이는 화면을 미리 볼 수 있어요. 보기만 할 수 있고 수정은 되지 않아요." />
      <ErrorBox error={error} />
      {!data && !error ? (
        <Loading />
      ) : (
        <>
          <div className="chips mb-12" style={{ flexWrap: 'wrap' }}>
            {KINDS.map((k) => (
              <button key={k.key} type="button" className={`chip ${kind === k.key ? 'active' : ''}`} onClick={() => setKind(k.key)}>
                {k.label} <small>{(data || []).filter(k.test).length}</small>
              </button>
            ))}
          </div>
          <input className="input mb-12" placeholder="이름 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="list">
            {list.map((m) => (
              <button key={m.id} type="button" className="list-item" onClick={() => start(m)} style={{ textAlign: 'left', width: '100%' }}>
                <div className="grow">
                  <div className="list-title">
                    {m.name} {m.cell && <span className="muted small">{m.cell}</span>}
                  </div>
                  <div className="stat-chips">
                    {rolesOf(m, cellLabel)
                      .filter(Boolean)
                      .map((t) => (
                        <Badge key={t}>{t}</Badge>
                      ))}
                  </div>
                </div>
                <Eye size={18} color="var(--text-3)" />
              </button>
            ))}
            {!list.length && <p className="muted">해당하는 사람이 없어요.</p>}
          </div>
        </>
      )}
    </div>
  );
}

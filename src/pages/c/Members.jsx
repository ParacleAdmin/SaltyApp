import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Download, Phone, Search, Smartphone, Upload, UserPlus, Users, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, cellTitle, downloadCsv, formatPhone, josa, useApi } from '../../lib.js';
import { sheetsOfExcel, sheetsOfText, withoutDuplicates } from '../../rosterImport.js';
import { Avatar, Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';

/** Toggle chips for picking 사역팀 (several allowed). */
export function TeamChips({ teams, value, onChange, disabled }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="chips wrap">
      {teams.map((t) => (
        <button type="button" key={t.id} className={`chip ${value.includes(t.id) ? 'active' : ''}`} disabled={disabled} onClick={() => toggle(t.id)}>
          {t.name}
        </button>
      ))}
    </div>
  );
}

/** Toggle chips for picking names from a list, such as 단 or 태그 (several allowed, or with single just one). */
function NameChips({ names, value, onChange, single }) {
  const toggle = (n) => onChange(value.includes(n) ? (single ? [] : value.filter((v) => v !== n)) : single ? [n] : [...value, n]);
  return (
    <div className="chips wrap">
      {names.map((n) => (
        <button type="button" key={n} className={`chip ${value.includes(n) ? 'active' : ''}`} onClick={() => toggle(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}

/** A member's 직책 from the 조직도 and the 사역팀 (회장, 총무 …), shown as tags by the name. */
const titlesOf = (m) => [...new Set([...(m.org || []), ...(m.team_titles || [])].map((x) => x.title).filter(Boolean))];

/** The 조직도 칸 a member is in, each with an optional 직책: [{ unit_id, title }]. */
function OrgRows({ units, value, onChange }) {
  const set = (i, patch) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const free = units.filter((u) => !value.some((x) => x.unit_id === u.id));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      {value.map((x, i) => (
        <div key={x.unit_id} className="row gap-8" style={{ width: '100%' }}>
          <select className="select grow" value={x.unit_id} onChange={(e) => set(i, { unit_id: Number(e.target.value) })}>
            {units
              .filter((u) => u.id === x.unit_id || free.includes(u))
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {'\u00a0\u00a0'.repeat(u.depth - 1)}
                  {u.name}
                </option>
              ))}
          </select>
          <input
            className="input"
            style={{ width: 120 }}
            value={x.title}
            onChange={(e) => set(i, { title: e.target.value })}
            maxLength={20}
            placeholder="직책 (선택)"
          />
          <button type="button" className="icon-btn" aria-label="빼기" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X size={16} />
          </button>
        </div>
      ))}
      {free.length > 0 && (
        <button type="button" className="chip" onClick={() => onChange([...value, { unit_id: free[0].id, title: '' }])}>
          + 칸 넣기
        </button>
      )}
    </div>
  );
}

export default function Members() {
  const { base, me, cellLabel, community, reload: reloadCommunity } = useCommunity();
  const [archived, setArchived] = useState(false);
  const { data, error, loading, reload } = useApi(`${base}/members${archived ? '?archived=1' : ''}`);
  const { data: cells, reload: reloadCells } = useApi(`${base}/cells`);
  // '1교구 · 1셀' when the community has the 교구 level.
  // 셀장·부셀장 by the name, like the 조직도 직책.
  const leaderOf = useMemo(() => new Set((cells || []).map((c) => c.leader_member_id).filter(Boolean)), [cells]);
  const cellRoles = (m) => [leaderOf.has(m.id) && `${cellLabel}장`, m.deputy && `부${cellLabel}장`].filter(Boolean);
  const cellNames = useMemo(() => new Map((cells || []).map((c) => [c.id, cellTitle(c, community.group_label)])), [cells, community.group_label]);
  const cellOf = (m) => cellNames.get(m.cell_id) || m.cell_name;
  const { data: teams } = useApi(`${base}/teams`);
  const teamNames = useMemo(() => new Map((teams || []).map((t) => [t.id, t.name])), [teams]);
  const [q, setQ] = useState('');
  const [cellFilter, setCellFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);

  const list = useMemo(() => {
    let l = data || [];
    if (cellFilter === 'none') l = l.filter((m) => !m.cell_id);
    else if (cellFilter !== 'all') l = l.filter((m) => m.cell_id === cellFilter);
    const s = q.trim();
    if (s)
      l = l.filter((m) =>
        [m.name, m.phone, m.position, cellOf(m), ...titlesOf(m), ...(m.team_ids || []).map((id) => teamNames.get(id))].some((v) => v && v.includes(s)),
      );
    return l;
  }, [data, cellFilter, q, cellNames, teamNames]);

  const refresh = () => {
    reload();
    reloadCells();
    reloadCommunity();
  };

  const exportCsv = () =>
    downloadCsv('명부.csv', [
      ['이름', '연락처', '생일', '성별', '역할', cellLabel, '메모', '앱 연결'],
      ...list.map((m) => [m.name, m.phone, m.birthday, m.gender, m.position, cellOf(m), m.memo, m.user_id ? 'O' : '']),
    ]);

  return (
    <div className="page">
      <PageHeader
        title="명부"
        sub={me.can.members.edit ? '앱을 쓰지 않는 구성원도 이름만으로 관리할 수 있어요.' : '공동체 구성원 목록이에요.'}
        actions={
          me.can.members.edit && (
            <>
              <Button size="sm" variant="secondary" icon={Upload} onClick={() => setImporting(true)}>
                가져오기
              </Button>
              <Button size="sm" icon={UserPlus} onClick={() => setEditing({})}>
                추가
              </Button>
            </>
          )
        }
      />
      <div className="toolbar">
        <div className="search">
          <Search size={17} />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름, 연락처, 역할, 사역팀으로 찾기" />
        </div>
        {me.can.members.edit && (
          <Segmented
            value={archived}
            onChange={setArchived}
            options={[
              { value: false, label: '구성원' },
              { value: true, label: '보관함' },
            ]}
          />
        )}
      </div>
      {cells?.length > 0 && (
        <div className="chips mb-12">
          {[{ id: 'all', name: '전체' }, ...cells, { id: 'none', name: '미배정' }].map((c) => (
            <button key={c.id} className={`chip ${cellFilter === c.id ? 'active' : ''}`} onClick={() => setCellFilter(c.id)}>
              {cellNames.get(c.id) || c.name}
            </button>
          ))}
        </div>
      )}
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Empty
          icon={Users}
          title={archived ? '보관된 구성원이 없어요' : '명부가 비어 있어요'}
          action={
            me.can.members.edit &&
            !archived && (
              <div className="row gap-8" style={{ justifyContent: 'center' }}>
                <Button variant="secondary" icon={Upload} onClick={() => setImporting(true)}>
                  CSV로 가져오기
                </Button>
                <Button icon={UserPlus} onClick={() => setEditing({})}>
                  한 명씩 추가
                </Button>
              </div>
            )
          }
        >
          {!archived && '엑셀 명단을 CSV로 저장해 한 번에 가져올 수 있어요.'}
        </Empty>
      ) : (
        <>
          <div className="row between mb-12">
            <span className="muted small">{list.length}명</span>
            {me.can.members.edit && (
              <Button size="sm" variant="ghost" icon={Download} onClick={exportCsv}>
                CSV 내보내기
              </Button>
            )}
          </div>
          <div className="list">
            {list.map((m) => (
              <div
                key={m.id}
                className="list-item member-row"
                role={me.can.members.edit ? 'button' : undefined}
                tabIndex={me.can.members.edit ? 0 : undefined}
                onClick={() => me.can.members.edit && setEditing(m)}
                onKeyDown={(e) => me.can.members.edit && e.key === 'Enter' && setEditing(m)}
                style={{ cursor: me.can.members.edit ? 'pointer' : 'default' }}
              >
                <Avatar name={m.name} />
                <div className="grow">
                  <div className="list-title">
                    {m.name}
                    {[...cellRoles(m), ...titlesOf(m)].map((t) => (
                      <Badge key={t} tone="blue">
                        {t}
                      </Badge>
                    ))}
                    {m.position && <Badge>{m.position}</Badge>}
                    {m.user_id && (
                      <span title="앱 사용 중" style={{ color: 'var(--primary)', display: 'inline-flex' }}>
                        <Smartphone size={14} />
                      </span>
                    )}
                  </div>
                  <div className="list-sub">
                    {[cellOf(m), m.phone, m.birthday && `🎂 ${m.birthday.slice(-5).replace('-', '/')}`].filter(Boolean).join(' · ') || `${cellLabel} 미배정`}
                  </div>
                </div>
                {m.phone && (
                  <a className="icon-btn touch-only" href={`tel:${m.phone}`} onClick={(e) => e.stopPropagation()} aria-label={`${m.name}에게 전화`}>
                    <Phone size={17} />
                  </a>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {editing && <MemberModal member={editing} cells={cells || []} onClose={() => setEditing(null)} onSaved={refresh} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={refresh} />}
    </div>
  );
}

function MemberModal({ member, cells, onClose, onSaved }) {
  const { base, cellLabel, community } = useCommunity();
  const [form, setForm] = useState({
    name: member.name || '',
    phone: member.phone || '',
    birthday: member.birthday || '',
    gender: member.gender || '',
    position: member.position || '',
    cell_id: member.cell_id || '',
    memo: member.memo || '',
    team_ids: member.team_ids || [],
    org: (member.org || []).map((x) => ({ unit_id: x.unit_id, title: x.title || '' })),
    tags: member.tags || [],
  });
  const orgUnits = community.org_units || [];
  const tags = community.tags || [];
  const { data: teams } = useApi(`${base}/teams`);
  // 팀장 of which teams: from the teams list until the admin changes it here.
  const [picked, setLeads] = useState(null);
  const leads = picked ?? (teams || []).filter((t) => member.id && t.leader_member_id === member.id).map((t) => t.id);
  const setTeams = (team_ids) => {
    setForm({ ...form, team_ids });
    setLeads(leads.filter((id) => team_ids.includes(id)));
  };
  const toggleLead = (id) => setLeads(leads.includes(id) ? leads.filter((v) => v !== id) : [...leads, id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  // 교구 then 셀 ('none' = cells without a 교구). The 교구 is saved even with no 셀 picked.
  const groupLabel = community.group_label;
  const { data: groupList } = useApi(groupLabel ? `${base}/groups` : null);
  const groups = useMemo(() => {
    const list = (groupList || []).map((g) => ({ id: String(g.id), name: g.name }));
    // A 교구 that is only known from the cells (the list is still loading) is shown too.
    for (const c of cells) if (c.group_id && !list.some((g) => g.id === String(c.group_id))) list.push({ id: String(c.group_id), name: c.group_name || '' });
    if (cells.some((c) => !c.group_id)) list.push({ id: 'none', name: `${groupLabel} 없음` });
    return list;
  }, [groupList, cells, groupLabel]);
  const groupOfCell = (id) => {
    const c = cells.find((x) => String(x.id) === String(id));
    return c ? (c.group_id ? String(c.group_id) : 'none') : '';
  };
  const [groupId, setGroupId] = useState(() => (member.cell_id ? groupOfCell(member.cell_id) : member.group_id ? String(member.group_id) : ''));
  const cellsOfGroup = groupId ? cells.filter((c) => (c.group_id ? String(c.group_id) : 'none') === groupId) : cells;
  const pickGroup = (id) => {
    setGroupId(id);
    // A 셀 of another 교구 is let go.
    if (id && form.cell_id && groupOfCell(form.cell_id) !== id) setForm({ ...form, cell_id: '' });
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const group_id = groupId && groupId !== 'none' ? groupId : null; // with a 셀, the server takes the 셀's
      const body = teams ? { ...form, group_id, leader_team_ids: leads } : { ...form, group_id };
      if (member.id) await api(`${base}/members/${member.id}`, { method: 'PATCH', body });
      else await api(`${base}/members`, { method: 'POST', body });
      toast(member.id ? '저장했어요' : `${form.name}님을 추가했어요`);
      onSaved();
      if (member.id) onClose();
      else setForm({ ...form, name: '', phone: '', birthday: '', memo: '', team_ids: [], org: [], tags: [] });
      if (!member.id) setLeads([]);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const toggleArchive = async () => {
    await api(`${base}/members/${member.id}`, { method: 'PATCH', body: { archived: !member.archived } });
    toast(member.archived ? '구성원으로 복원했어요' : '보관함으로 옮겼어요');
    onSaved();
    onClose();
  };
  const remove = async () => {
    if (
      !(await confirmDialog(`${member.name}님을 명부에서 삭제할까요?`, {
        danger: true,
        okText: '삭제',
        detail: '출석 기록도 함께 삭제돼요. 기록을 남기려면 보관을 이용하세요.',
      }))
    )
      return;
    try {
      await api(`${base}/members/${member.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal title={member.id ? '구성원 정보' : '구성원 추가'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        {groupLabel ? (
          <>
            <Field label="이름" required hint={member.user_id ? '앱에 연결된 사람은 본인이 내 정보에서 이름을 바꿔요.' : undefined}>
              <input
                className="input"
                value={form.name}
                onChange={set('name')}
                required
                autoFocus={!member.user_id}
                maxLength={40}
                readOnly={!!member.user_id}
              />
            </Field>
            <div className="grid-2">
              <Field label={groupLabel}>
                <select className="select" value={groupId} onChange={(e) => pickGroup(e.target.value)}>
                  <option value="">선택 안 함</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={cellLabel}>
                <select className="select" value={form.cell_id} onChange={set('cell_id')}>
                  <option value="">미배정</option>
                  {cellsOfGroup.map((c) => (
                    <option key={c.id} value={c.id}>
                      {groupId ? c.name : cellTitle(c, groupLabel)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </>
        ) : (
          <div className="grid-2">
            <Field label="이름" required hint={member.user_id ? '앱에 연결된 사람은 본인이 내 정보에서 이름을 바꿔요.' : undefined}>
              <input
                className="input"
                value={form.name}
                onChange={set('name')}
                required
                autoFocus={!member.user_id}
                maxLength={40}
                readOnly={!!member.user_id}
              />
            </Field>
            <Field label={cellLabel}>
              <select className="select" value={form.cell_id} onChange={set('cell_id')}>
                <option value="">미배정</option>
                {cells.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <Field label="역할">
          <div className="chips wrap">
            {[...new Set([...(community.positions || []), ...(member.position ? [member.position] : [])])].map((p) => (
              <button
                type="button"
                key={p}
                className={`chip ${form.position === p ? 'active' : ''}`}
                onClick={() => setForm({ ...form, position: form.position === p ? '' : p })}
              >
                {p}
              </button>
            ))}
          </div>
        </Field>
        {orgUnits.length > 0 && (
          <Field label="조직도" hint="들어갈 칸과 직책(예: 회장, 총무)을 골라요. 직책은 태그로도 보여요.">
            <OrgRows units={orgUnits} value={form.org} onChange={(org) => setForm({ ...form, org })} />
          </Field>
        )}
        {teams?.length > 0 && (
          <Field label="사역팀" hint="여러 개를 고를 수 있어요.">
            <TeamChips teams={teams} value={form.team_ids} onChange={setTeams} />
            {teams
              .filter((t) => form.team_ids.includes(t.id))
              .map((t) => {
                const other = t.leader_member_id && t.leader_member_id !== member.id ? t.leader_name : null;
                return (
                  <label key={t.id} className="row gap-8 mt-8 small" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={leads.includes(t.id)} onChange={() => toggleLead(t.id)} />
                    <span>
                      {t.name} 팀장
                      {other && <span className="muted"> · 지금 팀장 {other}님 (고르면 바뀌어요)</span>}
                    </span>
                  </label>
                );
              })}
          </Field>
        )}
        {tags.length > 0 && (
          <Field label="태그" hint={`여러 개를 붙일 수 있어요. ${cellLabel}장·부${cellLabel}장·팀장과 조직도 직책은 자동으로 붙어요.`}>
            <NameChips names={tags} value={form.tags} onChange={(v) => setForm({ ...form, tags: v })} />
          </Field>
        )}
        <div className="grid-2">
          <Field label="연락처">
            <input
              className="input"
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: formatPhone(e.target.value) })}
              placeholder="010-0000-0000"
            />
          </Field>
          <Field label="생일" hint="2010-03-15 또는 03-15">
            <input className="input" value={form.birthday} onChange={set('birthday')} placeholder="YYYY-MM-DD" />
          </Field>
        </div>
        <Field label="성별">
          <div className="chips">
            {['남', '여'].map((g) => (
              <button
                type="button"
                key={g}
                className={`chip ${form.gender === g ? 'active' : ''}`}
                onClick={() => setForm({ ...form, gender: form.gender === g ? '' : g })}
              >
                {g}
              </button>
            ))}
          </div>
        </Field>
        <Field label="메모" hint="명부를 편집할 수 있는 사람에게만 보여요.">
          <textarea className="textarea" rows={2} value={form.memo} onChange={set('memo')} />
        </Field>
        <Button type="submit" block loading={busy}>
          {member.id ? '저장' : '추가하기'}
        </Button>
        {member.id && (
          <div className="row gap-8 mt-12">
            <Button type="button" variant="ghost" block icon={member.archived ? ArchiveRestore : Archive} onClick={toggleArchive}>
              {member.archived ? '구성원으로 복원' : '보관하기'}
            </Button>
            {!member.user_id && (
              <Button type="button" variant="danger-ghost" block onClick={remove}>
                삭제
              </Button>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

function ImportModal({ onClose, onDone }) {
  const { base, cellLabel, community } = useCommunity();
  const [sheets, setSheets] = useState(null); // [{ name, rows }]
  const [off, setOff] = useState(() => new Set()); // sheet names left out
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);

  const picked = useMemo(() => withoutDuplicates((sheets || []).filter((s) => !off.has(s.name)).flatMap((s) => s.rows)), [sheets, off]);
  const rows = picked.rows;

  // What the import will do, worked out by the server without keeping anything.
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    setPreview(null);
    if (!rows.length) return;
    let live = true;
    const t = setTimeout(() => {
      api(`${base}/members/import`, { method: 'POST', body: { rows, preview: true } })
        .then((r) => live && setPreview(r))
        .catch((e) => live && setPreview({ error: e }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [rows, base]);

  const show = (next) => {
    setError(null);
    // A sheet whose people are all on an earlier sheet (an example or a summary) starts left out.
    const earlier = new Set();
    const repeats = new Set();
    for (const s of next) {
      if (s.name && s.rows.length && s.rows.every((r) => earlier.has(r.name))) repeats.add(s.name);
      for (const r of s.rows) earlier.add(r.name);
    }
    setOff(repeats);
    setSheets(next.some((s) => s.rows.length) ? next : null);
  };

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError(null);
    if (/\.xls$/i.test(f.name))
      return setError(new Error('예전 엑셀 파일(.xls)은 읽을 수 없어요. 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 저장해 올려 주세요.'));
    setFileName(f.name);
    setText('');
    if (/\.xlsx$/i.test(f.name)) {
      setReading(true);
      try {
        const next = await sheetsOfExcel(f);
        if (!next.length) throw new Error('파일에서 이름(성명) 칸을 찾지 못했어요.');
        show(next);
      } catch (err) {
        setSheets(null);
        setError(err.message?.includes('이름') ? err : new Error('엑셀 파일을 읽지 못했어요. 파일을 확인해 주세요.'));
      } finally {
        setReading(false);
      }
      return;
    }
    const buf = await f.arrayBuffer();
    let raw = new TextDecoder('utf-8').decode(buf);
    if (raw.includes('�')) raw = new TextDecoder('euc-kr').decode(buf);
    show(sheetsOfText(raw));
  };

  const toggleSheet = (name) =>
    setOff((s) => {
      const n = new Set(s);
      n.has(name) ? n.delete(name) : n.add(name);
      return n;
    });

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api(`${base}/members/import`, { method: 'POST', body: { rows } });
      const notes = [r.updated && `이미 있던 ${r.updated}명 정보 합침`, r.unclear.length && `이름이 겹친 ${r.unclear.length}명은 건너뜀`].filter(Boolean);
      toast(`${r.created}명을 새로 넣었어요${notes.length ? ` · ${notes.join(' · ')}` : ''}`);
      onDone();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const named = sheets?.some((s) => s.name);
  // The 셀 as the server will name it (see importCells in server/community.js).
  const sheetsOfCell = new Map();
  for (const r of rows) if (r.cell) sheetsOfCell.set(r.cell, (sheetsOfCell.get(r.cell) || new Set()).add(r.group || ''));
  const clashing = new Set(
    [...sheetsOfCell.values()]
      .filter((s) => s.size > 1)
      .flatMap((s) => [...s])
      .filter(Boolean),
  );
  // 단 · 사역팀 · 태그 columns, shown when the file has them.
  const extra = [
    { key: 'units', label: '단(조직도)' },
    { key: 'teams', label: '사역팀' },
    { key: 'tags', label: '태그' },
  ].filter((c) => rows.some((r) => r[c.key]?.length));
  const cellShown = (r) =>
    !r.cell ? '' : community.group_label && r.group ? `${r.group} · ${r.cell}` : clashing.has(r.group) ? `${r.group} ${r.cell}` : r.cell;
  return (
    <Modal title="명부 가져오기" onClose={onClose} wide>
      <ErrorBox error={error} />
      <p className="muted mb-12">
        엑셀 파일(.xlsx)이나 CSV 파일을 올리거나, 엑셀에서 표를 복사해 붙여 넣으세요.{' '}
        <b>
          이름(성명), 연락처, 생년월일, 성별, {community.group_label ? `${community.group_label}, ` : ''}
          {cellLabel}, 단(소속), 사역팀, 태그(역할)
        </b>{' '}
        칸을 가져와요. 위쪽에 제목이나 날짜 줄이 있어도 괜찮고, 시트가 여러 개면 모두 읽어요. 없는 {cellLabel}·단·사역팀·태그는 새로 만들어요. 이미 명부에 있는
        사람은 새로 넣지 않고 합쳐요: {josa(cellLabel, '은/는')} 파일대로 바꾸고, 단(소속)은 조직도의 같은 이름 칸에 넣고(없으면 만들어요), 사역팀·태그는
        더하고, 연락처·생일·성별은 비어 있을 때만 채워요. 한 번에 1,000명까지 가능해요.
      </p>
      <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.txt,.tsv" hidden onChange={onFile} />
      <div className="row gap-8 mb-12 wrap">
        <Button variant="secondary" icon={Upload} loading={reading} onClick={() => fileRef.current.click()}>
          파일 선택 (엑셀·CSV)
        </Button>
        <Button
          variant="ghost"
          icon={Download}
          onClick={() =>
            downloadCsv('명부_양식.csv', [
              ['이름', '연락처', '생일', '성별', cellLabel],
              ['홍길동', '010-1234-5678', '2010-03-15', '남', `1${cellLabel}`],
            ])
          }
        >
          양식 받기
        </Button>
      </div>
      {fileName && named ? (
        <p className="small mb-12">
          <b>{fileName}</b>
        </p>
      ) : (
        <textarea
          className="textarea"
          rows={5}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setFileName('');
            show(sheetsOfText(e.target.value));
          }}
          placeholder={'이름,연락처,생일,성별\n홍길동,010-1234-5678,2010-03-15,남'}
        />
      )}
      {named && sheets.length > 1 && (
        <div className="row gap-8 wrap mb-12">
          {sheets.map((s) => (
            <label key={s.name} className="check" style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '6px 10px' }}>
              <input type="checkbox" checked={!off.has(s.name)} onChange={() => toggleSheet(s.name)} />
              {s.name} · {s.rows.length}명
            </label>
          ))}
        </div>
      )}
      {sheets && (
        <>
          <div className="import-table">
            <table className="table">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>연락처</th>
                  <th>생일</th>
                  <th>성별</th>
                  <th>{cellLabel}</th>
                  {extra.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 100).map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.phone}</td>
                    <td>{r.birthday}</td>
                    <td>{r.gender}</td>
                    <td>{cellShown(r)}</td>
                    {extra.map((c) => (
                      <td key={c.key}>{(r[c.key] || []).join(', ')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 100 && <p className="muted small mt-4">외 {rows.length - 100}명</p>}
          {picked.duplicates > 0 && <p className="muted small mt-4">같은 이름·연락처로 두 번 나온 {picked.duplicates}명은 한 번만 넣어요.</p>}
          <ImportPreview preview={preview} cellLabel={cellLabel} groupLabel={community.group_label} />
          <Button block size="lg" className="mt-16" loading={busy || (!!rows.length && !preview)} disabled={!rows.length || !!preview?.error} onClick={submit}>
            가져오기
          </Button>
        </>
      )}
    </Modal>
  );
}

/** What an import will do, from the server's preview: who is added, merged or left out, and what gets made. */
function ImportPreview({ preview, cellLabel, groupLabel }) {
  if (!preview) return <p className="muted small mt-12">무엇이 바뀌는지 확인하는 중…</p>;
  if (preview.error) return <ErrorBox error={preview.error} />;
  const p = preview;
  const made = [
    [groupLabel, p.newGroups],
    [cellLabel, p.newCells],
    ['단', p.newUnits.length, p.newUnits],
    ['사역팀', p.newTeams.length, p.newTeams],
    ['태그', p.newTags.length, p.newTags],
  ].filter(([label, n]) => label && n);
  return (
    <div className="card card-notice mt-12">
      <p className="card-title">가져오면 이렇게 돼요</p>
      <ul className="small mt-8" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
        <li>
          새로 넣을 사람 <b>{p.created}명</b>
          {p.noCell > 0 && ` · 그중 ${p.noCell}명은 ${josa(cellLabel, '이/가')} 없어 미배정이 돼요`}
        </li>
        <li>
          이미 명부에 있어 합칠 사람 <b>{p.updated}명</b>
          {p.cellsChanged > 0 && ` · 그중 ${p.cellsChanged}명은 ${josa(cellLabel, '이/가')} 바뀌어요`}
          {p.unchanged > 0 && ` · 바뀔 게 없는 ${p.unchanged}명`}
        </li>
        <li>이미 있던 생일·연락처는 그대로 두고, 비어 있는 것만 채워요{p.birthdaysFilled > 0 && ` (생일 ${p.birthdaysFilled}명 채움)`}.</li>
        {made.map(([label, n, names]) => (
          <li key={label}>
            새로 만들 {label} {n}개{names ? `: ${names.join(', ')}` : ''}
          </li>
        ))}
      </ul>
      {p.unclear.length > 0 && (
        <p className="small mt-8">
          <b>같은 이름이 둘 이상이라 건너뛸 {p.unclear.length}명:</b> {p.unclear.join(', ')}
          <br />
          <span className="muted">누구인지 알 수 없어서 넣지 않아요. 가져온 뒤 명부에서 직접 정해 주세요.</span>
        </p>
      )}
    </div>
  );
}

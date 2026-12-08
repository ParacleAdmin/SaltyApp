import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowDown, ArrowUp, Copy, Hash, Layers, LogOut, Plus, QrCode, RefreshCw, Tag, Users, X } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, appUrl, copyText, josa, useApi } from '../../lib.js';
import { Avatar, Badge, Button, ErrorBox, Field, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

const KINDS = ['교육부', '중고등부', '청년부', '장년부', '찬양팀', '기타'];

export default function Settings() {
  const { base, me, community, reload } = useCommunity();
  const { user, refresh } = useAuth();
  const navigate = useNavigate();

  const leave = async () => {
    if (!(await confirmDialog(`'${community.name}' 공동체에서 나갈까요?`, { danger: true, okText: '나가기', detail: '명부 기록은 공동체에 남아요.' }))) return;
    try {
      await api(`${base}/leave`, { method: 'POST' });
      await refresh();
      navigate('/', { replace: true });
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader title="공동체 설정" sub={me.isAdmin ? '공동체 정보, 참여 방식, 사역팀·역할·단·태그, 권한을 관리해요.' : '이 공동체에서 나갈 수 있어요.'} />
      {me.isAdmin && (
        <>
          <InfoForm community={community} onSaved={() => (reload(), refresh())} />
          <JoinForm community={community} onSaved={reload} />
          <TeamsCard />
          <NamesCard kind="positions" onChanged={reload} />
          <NamesCard kind="units" onChanged={reload} />
          <NamesCard kind="tags" onChanged={reload} />
          <AccessCard key={JSON.stringify(community.access)} community={community} onSaved={reload} />
          <InviteCard community={community} onChanged={reload} />
          <UsersCard me={user} />
        </>
      )}
      <div className="section-title">
        <h2>공동체 나가기</h2>
      </div>
      <div className="card row between gap-12">
        <p className="muted grow">나가면 이 공동체의 큐티·나눔·출석 화면을 볼 수 없어요.</p>
        <Button variant="danger-ghost" icon={LogOut} onClick={leave}>
          나가기
        </Button>
      </div>
    </div>
  );
}

function InfoForm({ community, onSaved }) {
  const { base } = useCommunity();
  const [form, setForm] = useState({
    name: community.name,
    church_name: community.church_name || '',
    kind: community.kind || '기타',
    cell_label: community.cell_label || '셀',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(base, { method: 'PATCH', body: form });
      toast('저장했어요');
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card" onSubmit={submit}>
      <p className="card-title mb-16">기본 정보</p>
      <ErrorBox error={error} />
      <div className="grid-2">
        <Field label="교회 이름">
          <input className="input" value={form.church_name} onChange={set('church_name')} />
        </Field>
        <Field label="공동체 이름" required>
          <input className="input" value={form.name} onChange={set('name')} required />
        </Field>
        <Field label="유형">
          <select className="select" value={form.kind} onChange={set('kind')}>
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        <Field label="소그룹 이름" hint="예) 셀, 반, 목장, 조">
          <input className="input" value={form.cell_label} onChange={set('cell_label')} maxLength={12} />
        </Field>
      </div>
      <Button type="submit" loading={busy}>
        저장
      </Button>
    </form>
  );
}

/** The optional level above cells (교구) and what people choose when they join by invite. */
function JoinForm({ community, onSaved }) {
  const { base, cellLabel } = useCommunity();
  const [useGroups, setUseGroups] = useState(!!community.group_label);
  const [groupLabel, setGroupLabel] = useState(community.group_label || '교구');
  const [pick, setPick] = useState(community.join_pick || 'none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const label = groupLabel.trim() || '교구';
  const picks = [
    { value: 'none', title: '고르지 않음', text: `참여만 하고, ${josa(cellLabel, '은/는')} 관리자가 나중에 정해요.` },
    ...(useGroups ? [{ value: 'group', title: `${label}까지`, text: `${josa(label, '을/를')} 고르고, ${josa(cellLabel, '은/는')} 관리자가 정해요.` }] : []),
    {
      value: 'cell',
      title: `${cellLabel}까지`,
      text: `${useGroups ? `${label} → ` : ''}${josa(cellLabel, '을/를')} ${cellLabel}장 이름으로 골라요. ${cellLabel}장이나 관리자가 승인하면 확정돼요.`,
    },
  ];
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(base, {
        method: 'PATCH',
        body: {
          name: community.name,
          church_name: community.church_name,
          kind: community.kind,
          cell_label: community.cell_label,
          group_label: useGroups ? label : null,
          join_pick: !useGroups && pick === 'group' ? 'none' : pick,
        },
      });
      toast('저장했어요');
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card" onSubmit={submit}>
      <p className="card-title">소그룹 구성 · 참여할 때 고르기</p>
      <p className="muted mb-16">초대 코드로 들어오는 사람이 무엇을 고르고 들어올지 정해요.</p>
      <ErrorBox error={error} />
      <label className="pick-item mb-16" style={{ border: '1px solid var(--line)', borderRadius: 12 }}>
        <input type="checkbox" checked={useGroups} onChange={(e) => setUseGroups(e.target.checked)} />
        <span className="grow">
          {cellLabel} 위에 한 단계 더 두기 <span className="muted small">(예: 교구 → {cellLabel})</span>
        </span>
      </label>
      {useGroups && (
        <Field label="윗 단계 이름" hint={`예) 교구, 부서, 구역. 만들기와 편성은 ${cellLabel} 관리에서 해요.`}>
          <input className="input" value={groupLabel} onChange={(e) => setGroupLabel(e.target.value)} maxLength={12} />
        </Field>
      )}
      <Field label="참여할 때 고르기">
        <div className="choice-grid">
          {picks.map((o) => (
            <button key={o.value} type="button" className={`choice${pick === o.value ? ' active' : ''}`} onClick={() => setPick(o.value)}>
              <span className="grow">
                <h3>{o.title}</h3>
                <p>{o.text}</p>
              </span>
            </button>
          ))}
        </div>
      </Field>
      {pick === 'cell' && (
        <p className="muted small mb-16">
          {cellLabel}마다 '참여할 때 고를 수 있게' 켜고 끌 수 있어요 ({cellLabel} 관리 → {cellLabel} 편집).
        </p>
      )}
      <Button type="submit" loading={busy}>
        저장
      </Button>
    </form>
  );
}

function TeamsCard() {
  const { base } = useCommunity();
  const { data, error, reload } = useApi(`${base}/teams`);
  const [editing, setEditing] = useState(null);
  return (
    <div className="card">
      <div className="row between">
        <p className="card-title">사역팀</p>
        <Button size="sm" variant="secondary" icon={Plus} onClick={() => setEditing({})}>
          사역팀 만들기
        </Button>
      </div>
      <p className="muted mt-4">
        구성원이 내 정보에서 가입 신청을 하면 팀장(팀장이 없으면 관리자)이 홈에서 승인해요. 관리자는 명부의 구성원 정보에서 바로 넣을 수도 있어요.
      </p>
      <ErrorBox error={error} onRetry={reload} />
      <div className="row gap-8 wrap mt-12">
        {(data || []).map((t) => (
          <button key={t.id} type="button" className="tag-btn" onClick={() => setEditing(t)}>
            <Users size={12} /> {t.name} · {t.leader_name ? `팀장 ${t.leader_name} · ` : ''}
            {t.member_count}명
          </button>
        ))}
        {data && !data.length && <p className="muted small">아직 사역팀이 없어요. 예) 찬양팀, 미디어팀, 새가족팀</p>}
      </div>
      {editing && <TeamModal team={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

const LEVEL_KINDS = { position: '역할', unit: '단', tag: '태그' };

/**
 * 권한: 단계 in order (highest first), each made of a 역할, 단 or 태그, or the 셀 리더; then for each
 * menu, down to which 단계 people may see it and edit it. Admins can always do everything.
 */
function AccessCard({ community, onSaved }) {
  const { base, cellLabel } = useCommunity();
  const [levels, setLevels] = useState(() => community.access.levels.map((l) => ({ ...l })));
  const [menus, setMenus] = useState(() => JSON.parse(JSON.stringify(community.access.menus)));
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const nameOf = (l) => (l.kind === 'leader' ? `${cellLabel}리더` : l.name);
  const kindOf = (l) => (l.kind === 'leader' ? `${cellLabel}의 리더` : LEVEL_KINDS[l.kind]);
  const has = (kind, name) => levels.some((l) => l.kind === kind && (kind === 'leader' || l.name === name));
  const choices = [
    ...(!has('leader') ? [{ value: 'leader:', label: `${cellLabel}리더 (${cellLabel}의 리더)` }] : []),
    ...[
      ['position', community.positions],
      ['unit', community.units],
      ['tag', community.tags],
    ].flatMap(([kind, names]) => (names || []).filter((n) => !has(kind, n)).map((n) => ({ value: `${kind}:${n}`, label: `${n} (${LEVEL_KINDS[kind]})` }))),
  ];
  const add = () => {
    if (!adding) return;
    const [kind, ...rest] = adding.split(':');
    setLevels([...levels, { id: Math.random().toString(36).slice(2, 10), kind, name: rest.join(':') }]);
    setAdding('');
  };
  const move = (i, d) => {
    const next = [...levels];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setLevels(next);
  };
  const remove = (i) => {
    const gone = levels[i].id;
    setLevels(levels.filter((_, j) => j !== i));
    setMenus(
      Object.fromEntries(Object.entries(menus).map(([k, a]) => [k, Object.fromEntries(Object.entries(a).map(([x, v]) => [x, v === gone ? 'admin' : v]))])),
    );
  };
  const setMenu = (menu, action, v) => setMenus({ ...menus, [menu]: { ...menus[menu], [action]: v } });

  const rows = [
    { key: 'members', label: '명부', actions: ['view', 'edit'] },
    { key: 'people', label: '구성원', actions: ['view'] },
    { key: 'cells', label: `${cellLabel} 관리`, actions: ['view', 'edit'] },
    { key: 'finance', label: '재정', actions: ['view', 'edit'] },
  ];
  const optionsFor = (menu, action) => [
    { value: 'admin', label: '관리자만' },
    ...levels.map((l, i) => ({ value: l.id, label: i === 0 ? `${nameOf(l)}까지` : `${nameOf(levels[0])} ~ ${nameOf(l)}까지` })),
    ...(action === 'view' ? [{ value: 'all', label: menu === 'members' ? '모든 구성원 (간단한 정보만)' : '모든 구성원' }] : []),
  ];

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/access`, { method: 'PUT', body: { levels, menus } });
      toast('저장했어요');
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <p className="card-title">권한</p>
      <p className="muted mt-4">
        위에 있는 단계일수록 높아요. 메뉴마다 어느 단계까지 보고 바꿀 수 있는지 정해요. 관리자는 언제나 모든 메뉴를 보고 바꿀 수 있고, 바꿀 수 있는 사람은 볼
        수도 있어요.
      </p>
      <ErrorBox error={error} />
      <p className="small mt-12" style={{ fontWeight: 600 }}>
        단계
      </p>
      <div className="pick-list mt-8">
        {levels.map((l, i) => (
          <div key={l.id} className="pick-item">
            <span className="muted small" style={{ width: 18 }}>
              {i + 1}
            </span>
            <span className="grow">
              {nameOf(l)} <span className="muted small">· {kindOf(l)}</span>
            </span>
            <button type="button" className="icon-btn" aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp size={15} />
            </button>
            <button type="button" className="icon-btn" aria-label="아래로" disabled={i === levels.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown size={15} />
            </button>
            <button type="button" className="icon-btn" aria-label="빼기" onClick={() => remove(i)}>
              <X size={15} />
            </button>
          </div>
        ))}
        {!levels.length && (
          <p className="muted small" style={{ padding: 12 }}>
            아직 단계가 없어요. 아래에서 역할·단·태그를 골라 넣어 주세요.
          </p>
        )}
      </div>
      <div className="row gap-8 mt-8">
        <select className="select grow" value={adding} onChange={(e) => setAdding(e.target.value)}>
          <option value="">단계 고르기 (역할·단·태그)</option>
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" variant="secondary" icon={Plus} onClick={add} disabled={!adding}>
          넣기
        </Button>
      </div>
      <p className="small mt-16" style={{ fontWeight: 600 }}>
        메뉴
      </p>
      {rows.map((r) => (
        <div key={r.key} className="row gap-8 mt-8 wrap" style={{ alignItems: 'center' }}>
          <span style={{ width: 72, fontWeight: 600 }}>{r.label}</span>
          {r.actions.map((a) => (
            <label key={a} className="row gap-8 grow" style={{ alignItems: 'center', minWidth: 200 }}>
              <span className="muted small">{a === 'view' ? '보기' : '편집'}</span>
              <select className="select grow" value={menus[r.key][a]} onChange={(e) => setMenu(r.key, a, e.target.value)}>
                {optionsFor(r.key, a).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ))}
      <Button className="mt-16" onClick={save} loading={busy}>
        저장
      </Button>
    </div>
  );
}

/** The name lists admins keep here: 역할 (one per member), 단 and 태그 (several per member). */
const NAME_LISTS = {
  positions: {
    title: '역할',
    icon: Tag,
    help: '명부의 구성원 정보에서 고르는 역할이에요. 이름을 바꾸면 그 역할을 가진 사람도 함께 바뀌어요.',
    example: '예) 사역자, 교사, 임원',
    placeholder: '예) 임원',
  },
  units: {
    title: '단',
    icon: Layers,
    help: '회장단·총무단처럼 셀과 함께 속하는 모임이에요. 구성원 정보에서 하나만 고를 수 있고, 구성원 페이지의 소속에 셀과 같이 보여요.',
    example: '예) 회장단, 1교구 총무단',
    placeholder: '예) 회장단',
  },
  tags: {
    title: '태그',
    icon: Hash,
    help: '회장·총무·군입대처럼 사람에게 붙이는 표시예요. 구성원 정보에서 여러 개 붙일 수 있어요. 셀리더와 팀장은 셀·사역팀에 정한 대로 자동으로 붙어요.',
    example: '예) 회장, 총무, 부셀리더, 군입대',
    placeholder: '예) 총무',
  },
};

function NamesCard({ kind, onChanged }) {
  const { base } = useCommunity();
  const cfg = NAME_LISTS[kind];
  const { data, error, reload, setData } = useApi(`${base}/${kind}`);
  const [editing, setEditing] = useState(null);
  const saved = (list) => {
    setData(list);
    onChanged();
  };
  return (
    <div className="card">
      <div className="row between">
        <p className="card-title">{cfg.title}</p>
        <Button size="sm" variant="secondary" icon={Plus} onClick={() => setEditing({})}>
          {cfg.title} 만들기
        </Button>
      </div>
      <p className="muted mt-4">{cfg.help}</p>
      <ErrorBox error={error} onRetry={reload} />
      <div className="row gap-8 wrap mt-12">
        {(data || []).map((p) => (
          <button key={p.name} type="button" className="tag-btn" onClick={() => setEditing(p)}>
            <cfg.icon size={12} /> {p.name} · {p.count}명
          </button>
        ))}
        {data && !data.length && (
          <p className="muted small">
            {josa(cfg.title, '이/가')} 없어요. {cfg.example}
          </p>
        )}
      </div>
      {editing && <NameModal kind={kind} item={editing} onClose={() => setEditing(null)} onSaved={saved} />}
    </div>
  );
}

function NameModal({ kind, item, onClose, onSaved }) {
  const { base } = useCommunity();
  const cfg = NAME_LISTS[kind];
  const [name, setName] = useState(item.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const list = item.name
        ? await api(`${base}/${kind}`, { method: 'PATCH', body: { from: item.name, to: name } })
        : await api(`${base}/${kind}`, { method: 'POST', body: { name } });
      toast('저장했어요');
      onSaved(list);
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    const detail = item.count ? (kind === 'positions' ? `${item.count}명의 역할이 비워져요.` : `${item.count}명에게서 빠져요.`) : undefined;
    if (!(await confirmDialog(`'${item.name}' ${josa(cfg.title, '을/를')} 삭제할까요?`, { danger: true, okText: '삭제', detail }))) return;
    try {
      onSaved(await api(`${base}/${kind}/${encodeURIComponent(item.name)}`, { method: 'DELETE' }));
      onClose();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <Modal title={item.name ? `${cfg.title} 편집` : `${cfg.title} 만들기`} onClose={onClose} small>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="이름" required>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={20} placeholder={cfg.placeholder} autoFocus />
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
        {item.name && (
          <Button type="button" variant="danger-ghost" block className="mt-12" onClick={remove}>
            삭제
          </Button>
        )}
      </form>
    </Modal>
  );
}

function TeamModal({ team, onClose, onSaved }) {
  const { base } = useCommunity();
  const [name, setName] = useState(team.name || '');
  const [leader, setLeader] = useState(team.leader_member_id || '');
  const { data: members } = useApi(`${base}/members`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { name, leader_member_id: leader ? Number(leader) : null };
      if (team.id) await api(`${base}/teams/${team.id}`, { method: 'PATCH', body });
      else await api(`${base}/teams`, { method: 'POST', body });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    const detail = team.member_count ? `${team.member_count}명이 이 사역팀에서 빠져요.` : undefined;
    if (!(await confirmDialog(`'${team.name}'${josa(team.name, '을/를').slice(team.name.length)} 삭제할까요?`, { danger: true, okText: '삭제', detail })))
      return;
    await api(`${base}/teams/${team.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };
  return (
    <Modal title={team.id ? '사역팀 편집' : '사역팀 만들기'} onClose={onClose} small>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="이름" required>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder="예) 찬양팀" autoFocus />
        </Field>
        <Field label="팀장" hint="팀장이 가입 신청을 승인해요. 비워 두면 관리자가 승인해요.">
          <select className="select" value={leader} onChange={(e) => setLeader(e.target.value)}>
            <option value="">없음</option>
            {(members || []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.user_id ? '' : ' (앱 미가입)'}
              </option>
            ))}
          </select>
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
        {team.id && (
          <Button type="button" variant="danger-ghost" block className="mt-12" onClick={remove}>
            삭제
          </Button>
        )}
      </form>
    </Modal>
  );
}

function InviteCard({ community, onChanged }) {
  const { base } = useCommunity();
  const [qr, setQr] = useState(null);
  const url = appUrl(`/join/${community.invite_code}`);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => {
    if (showQr) QRCode.toDataURL(url, { width: 640, margin: 1 }).then(setQr);
  }, [showQr, url]);

  const regenerate = async () => {
    if (!(await confirmDialog('초대 코드를 새로 만들까요?', { detail: '이전 코드와 링크로는 더 이상 참여할 수 없어요.' }))) return;
    await api(`${base}/invite-code`, { method: 'POST' });
    onChanged();
    toast('새 초대 코드를 만들었어요');
  };

  return (
    <div className="card">
      <p className="card-title">구성원 초대</p>
      <p className="muted mb-16">코드나 링크를 단체방에 공유하세요. 가입한 사람은 명부의 같은 이름(+연락처)과 자동으로 연결돼요.</p>
      <div className="code-box">{community.invite_code}</div>
      <div className="row gap-8 wrap mt-12">
        <Button
          icon={Copy}
          onClick={async () => {
            await copyText(`[${community.name}] 공동체에 초대합니다.\n초대 코드: ${community.invite_code}\n${url}`);
            toast('초대 메시지를 복사했어요');
          }}
        >
          초대 메시지 복사
        </Button>
        <Button variant="secondary" icon={QrCode} onClick={() => setShowQr(true)}>
          QR
        </Button>
        <Button variant="ghost" icon={RefreshCw} onClick={regenerate}>
          코드 새로 만들기
        </Button>
      </div>
      {showQr && (
        <Modal title="초대 QR" onClose={() => setShowQr(false)}>
          <div className="qr-wrap">{qr && <img src={qr} alt="초대 QR 코드" />}</div>
        </Modal>
      )}
    </div>
  );
}

function UsersCard({ me }) {
  const { base, reload: reloadCommunity } = useCommunity();
  const { data, error, reload } = useApi(`${base}/users`);
  const { data: members } = useApi(`${base}/members`);
  const [editing, setEditing] = useState(null);

  return (
    <>
      <div className="section-title">
        <h2>앱 사용자 · 권한 {data && <span className="muted">{data.length}명</span>}</h2>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="list">
        {data?.map((u) => (
          <button key={u.id} className="list-item" onClick={() => setEditing(u)}>
            <Avatar name={u.name} />
            <div className="grow">
              <div className="list-title">
                {u.name} {u.id === me.id && <span className="muted small">(나)</span>}
              </div>
              <div className="list-sub">
                {u.email}
                {u.member_name ? ` · 명부: ${u.member_name}` : ' · 명부 연결 안 됨'}
              </div>
            </div>
            <Badge tone={u.role === 'admin' ? 'blue' : 'gray'}>{u.role === 'admin' ? '관리자' : '구성원'}</Badge>
          </button>
        ))}
      </div>
      <p className="muted small mt-8">셀 리더는 셀 관리에서 리더로 지정하면 자동으로 담당 셀의 출석을 체크할 수 있어요.</p>
      {editing && (
        <UserModal
          user={editing}
          isSelf={editing.id === me.id}
          members={members || []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            reload();
            reloadCommunity();
          }}
        />
      )}
    </>
  );
}

function UserModal({ user, isSelf, members, onClose, onSaved }) {
  const { base } = useCommunity();
  const [role, setRole] = useState(user.role);
  const [memberId, setMemberId] = useState(user.member_id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const candidates = members.filter((m) => !m.user_id || m.id === user.member_id);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/users/${user.id}`, { method: 'PATCH', body: { role, member_id: memberId || null } });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const kick = async () => {
    if (!(await confirmDialog(`${user.name}님을 공동체에서 내보낼까요?`, { danger: true, okText: '내보내기' }))) return;
    await api(`${base}/users/${user.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };

  return (
    <Modal title={user.name} onClose={onClose}>
      <ErrorBox error={error} />
      <p className="muted mb-16">{user.email}</p>
      <Field label="권한">
        <div className="chips">
          {[
            ['admin', '관리자'],
            ['member', '구성원'],
          ].map(([v, l]) => (
            <button key={v} type="button" className={`chip ${role === v ? 'active' : ''}`} onClick={() => setRole(v)}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      <Field label="명부 연결" hint="출석·QR 체크인·기도제목 공개 범위에 쓰여요.">
        <select className="select" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
          <option value="">연결 안 함</option>
          {candidates.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.cell_name ? ` · ${m.cell_name}` : ''}
              {m.phone ? ` · ${m.phone}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <Button block loading={busy} onClick={save}>
        저장
      </Button>
      {!isSelf && (
        <Button variant="danger-ghost" block className="mt-8" onClick={kick}>
          공동체에서 내보내기
        </Button>
      )}
    </Modal>
  );
}

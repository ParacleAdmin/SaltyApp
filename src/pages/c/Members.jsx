import { useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Download, Phone, Search, Smartphone, Upload, UserPlus, Users } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, downloadCsv, parseCsv, useApi } from '../../lib.js';
import { Avatar, Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';

const POSITIONS = ['사역자', '교사', '임원', '리더', '청년', '학생', '어린이', '새가족'];

export default function Members() {
  const { base, me, cellLabel, reload: reloadCommunity } = useCommunity();
  const [archived, setArchived] = useState(false);
  const { data, error, loading, reload } = useApi(`${base}/members${archived ? '?archived=1' : ''}`);
  const { data: cells, reload: reloadCells } = useApi(`${base}/cells`);
  const [q, setQ] = useState('');
  const [cellFilter, setCellFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);

  const list = useMemo(() => {
    let l = data || [];
    if (cellFilter === 'none') l = l.filter((m) => !m.cell_id);
    else if (cellFilter !== 'all') l = l.filter((m) => m.cell_id === cellFilter);
    const s = q.trim();
    if (s) l = l.filter((m) => [m.name, m.phone, m.position, m.cell_name].some((v) => v && v.includes(s)));
    return l;
  }, [data, cellFilter, q]);

  const refresh = () => {
    reload();
    reloadCells();
    reloadCommunity();
  };

  const exportCsv = () =>
    downloadCsv('명부.csv', [
      ['이름', '연락처', '생일', '성별', '역할', cellLabel, '메모', '앱 연결'],
      ...list.map((m) => [m.name, m.phone, m.birthday, m.gender, m.position, m.cell_name, m.memo, m.user_id ? 'O' : '']),
    ]);

  return (
    <div className="page">
      <PageHeader
        title="명부"
        sub={me.isAdmin ? '앱을 쓰지 않는 구성원도 이름만으로 관리할 수 있어요.' : '공동체 구성원 목록이에요.'}
        actions={
          me.isAdmin && (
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
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름, 연락처, 역할로 찾기" />
        </div>
        {me.isAdmin && (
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
              {c.name}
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
            me.isAdmin &&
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
            {me.isAdmin && (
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
                role={me.isAdmin ? 'button' : undefined}
                tabIndex={me.isAdmin ? 0 : undefined}
                onClick={() => me.isAdmin && setEditing(m)}
                onKeyDown={(e) => me.isAdmin && e.key === 'Enter' && setEditing(m)}
                style={{ cursor: me.isAdmin ? 'pointer' : 'default' }}
              >
                <Avatar name={m.name} />
                <div className="grow">
                  <div className="list-title">
                    {m.name}
                    {m.position && <Badge>{m.position}</Badge>}
                    {m.user_id && (
                      <span title="앱 사용 중" style={{ color: 'var(--primary)', display: 'inline-flex' }}>
                        <Smartphone size={14} />
                      </span>
                    )}
                  </div>
                  <div className="list-sub">
                    {[m.cell_name, m.phone, m.birthday && `🎂 ${m.birthday.slice(-5).replace('-', '/')}`].filter(Boolean).join(' · ') ||
                      `${cellLabel} 미배정`}
                  </div>
                </div>
                {m.phone && (
                  <a className="icon-btn" href={`tel:${m.phone}`} onClick={(e) => e.stopPropagation()} aria-label={`${m.name}에게 전화`}>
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
  const { base, cellLabel } = useCommunity();
  const [form, setForm] = useState({
    name: member.name || '',
    phone: member.phone || '',
    birthday: member.birthday || '',
    gender: member.gender || '',
    position: member.position || '',
    cell_id: member.cell_id || '',
    memo: member.memo || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (member.id) await api(`${base}/members/${member.id}`, { method: 'PATCH', body: form });
      else await api(`${base}/members`, { method: 'POST', body: form });
      toast(member.id ? '저장했어요' : `${form.name}님을 추가했어요`);
      onSaved();
      if (member.id) onClose();
      else setForm({ ...form, name: '', phone: '', birthday: '', memo: '' });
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
    if (!(await confirmDialog(`${member.name}님을 명부에서 삭제할까요?`, { danger: true, okText: '삭제', detail: '출석 기록도 함께 삭제돼요. 기록을 남기려면 보관을 이용하세요.' })))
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
        <div className="grid-2">
          <Field label="이름" required>
            <input className="input" value={form.name} onChange={set('name')} required autoFocus maxLength={40} />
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
        <Field label="역할">
          <div className="chips wrap">
            {POSITIONS.map((p) => (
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
        <div className="grid-2">
          <Field label="연락처">
            <input className="input" type="tel" value={form.phone} onChange={set('phone')} placeholder="010-0000-0000" />
          </Field>
          <Field label="생일" hint="2010-03-15 또는 03-15">
            <input className="input" value={form.birthday} onChange={set('birthday')} placeholder="YYYY-MM-DD" />
          </Field>
        </div>
        <Field label="성별">
          <div className="chips">
            {['남', '여'].map((g) => (
              <button type="button" key={g} className={`chip ${form.gender === g ? 'active' : ''}`} onClick={() => setForm({ ...form, gender: form.gender === g ? '' : g })}>
                {g}
              </button>
            ))}
          </div>
        </Field>
        <Field label="메모" hint="관리자에게만 보여요.">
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

const HEADER_MAP = {
  name: ['이름', '성명', 'name'],
  phone: ['연락처', '전화', '전화번호', '휴대폰', '핸드폰', 'phone'],
  birthday: ['생일', '생년월일', 'birthday'],
  gender: ['성별', 'gender'],
  position: ['역할', '직분', '구분', 'position'],
  cell: ['셀', '반', '목장', '구역', '조', '팀', '소그룹', 'cell'],
  memo: ['메모', '비고', 'memo'],
};

function ImportModal({ onClose, onDone }) {
  const { base, cellLabel } = useCommunity();
  const [rows, setRows] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);

  const parse = (raw) => {
    setError(null);
    const table = parseCsv(raw);
    if (!table.length) return setRows(null);
    const header = table[0].map((h) => h.trim().toLowerCase());
    const idx = {};
    for (const [key, names] of Object.entries(HEADER_MAP)) idx[key] = header.findIndex((h) => names.includes(h));
    const hasHeader = idx.name >= 0;
    if (!hasHeader) idx.name = 0;
    const body = hasHeader ? table.slice(1) : table;
    setRows(
      body
        .map((r) => Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, i >= 0 ? (r[i] || '').trim() : ''])))
        .filter((r) => r.name),
    );
  };

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) return setError(new Error('엑셀에서 "다른 이름으로 저장 → CSV UTF-8"로 저장한 파일을 올려 주세요.'));
    const buf = await f.arrayBuffer();
    let raw = new TextDecoder('utf-8').decode(buf);
    if (raw.includes('�')) raw = new TextDecoder('euc-kr').decode(buf);
    setText(raw);
    parse(raw);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api(`${base}/members/import`, { method: 'POST', body: { rows } });
      toast(`${r.created}명을 가져왔어요${r.newCells ? ` (${cellLabel} ${r.newCells}개 생성)` : ''}`);
      onDone();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Modal title="명부 가져오기" onClose={onClose} wide>
      <ErrorBox error={error} />
      <p className="muted mb-12">
        첫 줄에 <b>이름, 연락처, 생일, 성별, 역할, {cellLabel}</b> 같은 제목이 있는 CSV 파일을 올리거나, 엑셀에서 표를 복사해 붙여 넣으세요. {cellLabel} 이름이
        없으면 새로 만들어져요. 한 번에 1,000명까지 가능해요.
      </p>
      <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,.xlsx,.xls" hidden onChange={onFile} />
      <div className="row gap-8 mb-12">
        <Button variant="secondary" icon={Upload} onClick={() => fileRef.current.click()}>
          CSV 파일 선택
        </Button>
        <Button
          variant="ghost"
          icon={Download}
          onClick={() => downloadCsv('명부_양식.csv', [['이름', '연락처', '생일', '성별', '역할', cellLabel], ['홍길동', '010-1234-5678', '2010-03-15', '남', '학생', `1${cellLabel}`]])}
        >
          양식 받기
        </Button>
      </div>
      <textarea
        className="textarea"
        rows={5}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          parse(e.target.value);
        }}
        placeholder={`이름,연락처,생일,${cellLabel}\n홍길동,010-1234-5678,2010-03-15,1${cellLabel}`}
      />
      {rows && (
        <>
          <div className="import-table">
            <table className="table">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>연락처</th>
                  <th>생일</th>
                  <th>성별</th>
                  <th>역할</th>
                  <th>{cellLabel}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 100).map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.phone}</td>
                    <td>{r.birthday}</td>
                    <td>{r.gender}</td>
                    <td>{r.position}</td>
                    <td>{r.cell}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 100 && <p className="muted small mt-4">외 {rows.length - 100}명</p>}
          <Button block size="lg" className="mt-16" loading={busy} disabled={!rows.length} onClick={submit}>
            {rows.length}명 가져오기
          </Button>
        </>
      )}
    </Modal>
  );
}

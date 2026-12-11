import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Coins, Gift, Send, Settings2, Sparkles } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, fmtDate, josa, useApi } from '../../lib.js';
import { Avatar, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, toast } from '../../components/ui.jsx';

/*
 * 달란트: my bankbook (balance, how I got each, sending to someone) and, for the 관리자, its name,
 * how it is earned and giving it out. Shown everywhere by the name the 관리자 chose.
 */
export default function Talent() {
  const { base, me, community, cellLabel } = useCommunity();
  const name = community.talent?.name || '달란트';
  const [tab, setTab] = useState('mine');
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <PageHeader title={name} sub={`활동하며 모은 ${josa(name, '을/를')} 통장처럼 보고, 다른 사람에게 보낼 수 있어요.`} />
      {me.isAdmin && (
        <div className="mb-16">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'mine', label: '내 통장' },
              { value: 'admin', label: '관리' },
            ]}
          />
        </div>
      )}
      {tab === 'admin' && me.isAdmin ? <TalentAdmin base={base} name={name} cellLabel={cellLabel} /> : <Bankbook base={base} name={name} cellLabel={cellLabel} />}
    </div>
  );
}

/** How a row came about, in words. */
function rowLabel(t, labels, cellLabel) {
  if (t.kind === 'rule') return (labels[t.rule] || '활동').replace(/ \(하루 한 번\)$/, '').replace('셀', cellLabel);
  if (t.kind === 'send') return `${t.other_name || '알 수 없음'}님에게 보냄${Number(t.rule) > 0 ? ` (수수료 ${t.rule})` : ''}`;
  if (t.kind === 'receive') return `${t.other_name || '알 수 없음'}님에게서 받음`;
  return t.amount > 0 ? '관리자가 줌' : '관리자가 차감';
}

const RowIcon = ({ kind }) => {
  const Icon = kind === 'send' ? ArrowUpRight : kind === 'receive' ? ArrowDownLeft : kind === 'grant' ? Gift : Sparkles;
  return (
    <span className={`talent-ico talent-ico-${kind}`}>
      <Icon size={17} />
    </span>
  );
};

function Bankbook({ base, name, cellLabel }) {
  const { data, error, loading, reload } = useApi(`${base}/talent`);
  const [sending, setSending] = useState(false);
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  const { balance, history, labels, settings, people } = data;
  const on = Object.entries(settings.rules).filter(([, n]) => n > 0);

  // History by day, newest first.
  const days = [];
  for (const t of history) {
    const d = t.created_at.slice(0, 10);
    if (!days.length || days[days.length - 1].date !== d) days.push({ date: d, rows: [] });
    days[days.length - 1].rows.push(t);
  }

  return (
    <>
      <div className="card talent-balance">
        <p className="label-sm">
          <Coins size={15} /> 내 {name}
        </p>
        <p className="talent-amount">
          {balance.toLocaleString()} <small>{name}</small>
        </p>
        {settings.transfer ? (
          <Button icon={Send} variant="secondary" onClick={() => setSending(true)} disabled={balance <= 0 || !people.length}>
            보내기
          </Button>
        ) : (
          <p className="talent-note">지금은 서로 주고받을 수 없어요.</p>
        )}
      </div>

      {on.length > 0 && (
        <div className="card mt-12">
          <p className="card-title">이렇게 모을 수 있어요</p>
          <div className="chips wrap mt-8">
            {on.map(([k, n]) => (
              <span key={k} className="chip">
                {labels[k].replace('셀', cellLabel)} · +{n}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="section-title">
        <h2>내역</h2>
      </div>
      {!history.length ? (
        <Empty icon={Coins} title={`아직 ${josa(name, '이/가')} 없어요`}>
          출석하고 활동하면 {josa(name, '이/가')} 쌓여요.
        </Empty>
      ) : (
        <div className="card talent-list">
          {days.map((d) => (
            <div key={d.date}>
              <p className="talent-day">{fmtDate(d.date)}</p>
              {d.rows.map((t) => (
                <div key={t.id} className="talent-row">
                  <RowIcon kind={t.kind} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <p className="strong">{rowLabel(t, labels, cellLabel)}</p>
                    {t.memo && <p className="muted small">{t.memo}</p>}
                  </div>
                  <span className={`talent-delta ${t.amount > 0 ? 'plus' : 'minus'}`}>
                    {t.amount > 0 ? '+' : ''}
                    {t.amount.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {sending && settings.transfer && (
        <SendModal
          base={base}
          name={name}
          fee={settings.fee}
          balance={balance}
          people={people}
          onClose={() => setSending(false)}
          onSent={() => {
            setSending(false);
            reload();
          }}
        />
      )}
    </>
  );
}

const personLabel = (p) => (p.cell_name ? `${p.name} · ${p.cell_name}` : p.name);

function SendModal({ base, name, fee, balance, people, onClose, onSent }) {
  const [query, setQuery] = useState('');
  const [to, setTo] = useState(null);
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const found = useMemo(() => {
    const qy = query.trim();
    return qy ? people.filter((p) => personLabel(p).includes(qy)).slice(0, 30) : people.slice(0, 30);
  }, [people, query]);
  const n = Number(amount);
  const kept = Math.ceil((n * fee) / 100); // the fee, rounded up
  const got = n - kept;
  const ok = to && Number.isInteger(n) && n > 0 && n <= balance && got >= 1;

  const send = async () => {
    setBusy(true);
    try {
      await api(`${base}/talent/send`, { method: 'POST', body: { to: to.id, amount: n, memo } });
      toast(`${to.name}님에게 ${n.toLocaleString()} ${josa(name, '을/를')} 보냈어요`);
      onSent();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${name} 보내기`}
      onClose={onClose}
      footer={
        <Button block onClick={send} disabled={!ok} loading={busy} icon={Send}>
          {to && n > 0 ? `${to.name}님에게 ${n.toLocaleString()} 보내기` : '보내기'}
        </Button>
      }
    >
      <Field label="받는 사람" required>
        {to ? (
          <div className="row gap-8">
            <Avatar name={to.name} size={32} />
            <span className="grow strong">{personLabel(to)}</span>
            <Button size="sm" variant="ghost" onClick={() => setTo(null)}>
              바꾸기
            </Button>
          </div>
        ) : (
          <>
            <input className="input" placeholder="이름이나 소속 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="talent-pick mt-8">
              {found.map((p) => (
                <button key={p.id} type="button" className="talent-pick-row" onClick={() => setTo(p)}>
                  <Avatar name={p.name} size={28} /> {personLabel(p)}
                </button>
              ))}
              {!found.length && <p className="muted small">찾는 사람이 없어요.</p>}
            </div>
          </>
        )}
      </Field>
      <Field label={`보낼 ${name}`} hint={`보낼 수 있는 ${name}: ${balance.toLocaleString()}`} required>
        <input className="input" type="number" inputMode="numeric" min={1} max={balance} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
 {fee > 0 && n > 0 && (
        <p className="talent-fee">
          수수료 {fee}%({kept.toLocaleString()})를 빼고, 받는 사람은 <b>{Math.max(got, 0).toLocaleString()}</b> {josa(name, '을/를')} 받아요.
        </p>
      )}
      <Field label="메모">
        <input className="input" maxLength={60} placeholder="예) 생일 축하해요" value={memo} onChange={(e) => setMemo(e.target.value)} />
      </Field>
    </Modal>
  );
}

function TalentAdmin({ base, name, cellLabel }) {
  const { reload: reloadCommunity } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/talent/admin`);
  const [form, setForm] = useState(null); // settings being edited
  const [picked, setPicked] = useState(() => new Set());
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  const f = form || data.settings;
  const setRule = (k, v) => setForm({ ...f, rules: { ...f.rules, [k]: v } });

  const save = async () => {
    setBusy(true);
    try {
      const rules = Object.fromEntries(Object.entries(f.rules).map(([k, v]) => [k, Number(v) || 0]));
      await api(`${base}/talent/settings`, { method: 'PUT', body: { name: f.name, rules, transfer: f.transfer, fee: Number(f.fee) || 0 } });
      toast('저장했어요');
      setForm(null);
      reload();
      reloadCommunity(); // the menu and the page take the new name
    } catch (e) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };

  const people = data.people.filter((p) => !query.trim() || personLabel(p).includes(query.trim()));
  const toggle = (id) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const n = Number(amount);
  const grant = async (sign) => {
    setBusy(true);
    try {
      const r = await api(`${base}/talent/grant`, { method: 'POST', body: { user_ids: [...picked], amount: sign * n, memo } });
      toast(`${r.count}명에게 ${n.toLocaleString()} ${josa(name, '을/를')} ${sign > 0 ? '줬어요' : '차감했어요'}`);
      setPicked(new Set());
      setAmount('');
      setMemo('');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };

  return (
    <>
      <div className="card">
        <p className="card-title row gap-6">
          <Settings2 size={17} /> 설정
        </p>
        <Field label="이름" hint="메뉴와 이 화면에 이 이름으로 보여요. 예) 달란트, 포인트, 씨앗">
          <input className="input" maxLength={10} value={f.name} onChange={(e) => setForm({ ...f, name: e.target.value })} />
        </Field>
        <p className="field-label mt-8">주고받기</p>
        <label className="talent-switch">
          <input type="checkbox" checked={f.transfer} onChange={(e) => setForm({ ...f, transfer: e.target.checked })} />
          <span className="grow">
            <b>사람들끼리 {josa(f.name || name, '을/를')} 주고받을 수 있어요</b>
            <span className="muted small"> 끄면 보내기 버튼이 사라지고, 관리자만 줄 수 있어요.</span>
          </span>
        </label>
        <div className={`talent-rule ${f.transfer ? '' : 'off'}`}>
          <span className="grow">보낼 때 수수료</span>
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={f.fee}
            disabled={!f.transfer}
            onChange={(e) => setForm({ ...f, fee: e.target.value })}
            aria-label="수수료 퍼센트"
          />
          <span className="muted small">%</span>
        </div>
        <p className="muted small mb-8">예) 10%이면 100 {f.name || name}을 보낼 때 받는 사람은 90을 받아요. 0이면 수수료가 없어요.</p>
        <p className="field-label mt-8">이럴 때 지급해요</p>
        <p className="muted small mb-8">0이면 지급하지 않아요. 출석은 체크를 풀면 다시 빠져요. 앱 계정이 연결된 사람만 받아요.</p>
        {Object.entries(data.labels).map(([k, label]) => (
          <div key={k} className="talent-rule">
            <span className="grow">{label.replace('셀', cellLabel)}</span>
            <input
              className="input"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000}
              value={f.rules[k]}
              onChange={(e) => setRule(k, e.target.value)}
              aria-label={`${label} 지급량`}
            />
            <span className="muted small">{f.name || name}</span>
          </div>
        ))}
        <Button className="mt-12" onClick={save} loading={busy} disabled={!form || !f.name.trim()}>
          저장
        </Button>
      </div>

      <div className="section-title">
        <h2>
          모두의 {name} <span className="muted small">{data.people.length}명</span>
        </h2>
      </div>
      <div className="card">
        <p className="muted small mb-8">사람을 골라 {josa(name, '을/를')} 주거나 차감할 수 있어요.</p>
        <div className="row gap-8 wrap">
          <input className="input grow" style={{ minWidth: 120 }} type="number" inputMode="numeric" min={1} placeholder="개수" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input className="input grow" style={{ minWidth: 160 }} maxLength={60} placeholder="메모 (예: 수련회 참석)" value={memo} onChange={(e) => setMemo(e.target.value)} />
        </div>
        <div className="row gap-8 mt-8">
          <Button icon={Gift} onClick={() => grant(1)} disabled={busy || !picked.size || !(n > 0)}>
            {picked.size}명에게 주기
          </Button>
          <Button variant="secondary" onClick={() => grant(-1)} disabled={busy || !picked.size || !(n > 0)}>
            차감
          </Button>
        </div>
        <input className="input mt-12" placeholder="이름이나 소속 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="talent-people mt-8">
          {people.length > 0 && (
            <label className="talent-person">
              <input
                type="checkbox"
                checked={people.every((p) => picked.has(p.id))}
                onChange={(e) => setPicked(e.target.checked ? new Set([...picked, ...people.map((p) => p.id)]) : new Set([...picked].filter((id) => !people.some((p) => p.id === id))))}
              />
              <span className="grow muted">전체 선택 · {people.length}명</span>
            </label>
          )}
          {people.map((p) => (
            <label key={p.id} className="talent-person">
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              <span className="grow">{personLabel(p)}</span>
              <span className="strong num">{p.balance.toLocaleString()}</span>
            </label>
          ))}
        </div>
      </div>
    </>
  );
}

import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowDownLeft, ArrowUpRight, Coins, Gift, Plus, QrCode, Send, Settings2, Sparkles, X } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, appUrl, fmtDate, josa, useApi } from '../../lib.js';
import { Avatar, Button, Empty, ErrorBox, Field, IconButton, Loading, Modal, PageHeader, Segmented, toast } from '../../components/ui.jsx';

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
  const [showQr, setShowQr] = useState(false);
  const [params, setParams] = useSearchParams();
  const toId = Number(params.get('to')) || null; // someone's QR was scanned: send to them
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  const { balance, history, labels, settings, me } = data;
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
        {settings.transfer && (
          <>
            <Button icon={QrCode} variant="secondary" onClick={() => setShowQr(true)}>
              내 QR 보여주기
            </Button>
            <p className="talent-note">받을 때는 내 QR을 보여 주고, 줄 때는 상대의 QR을 휴대폰 카메라로 찍어요.</p>
          </>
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

      {showQr && settings.transfer && <MyQr base={base} name={name} me={me} onClose={() => setShowQr(false)} />}
      {toId && settings.transfer && (
        <SendModal
          base={base}
          name={name}
          fee={settings.fee}
          balance={balance}
          toId={toId}
          me={me}
          onClose={() => setParams({}, { replace: true })}
          onSent={() => {
            setParams({}, { replace: true });
            reload();
          }}
        />
      )}
    </>
  );
}

const personLabel = (p) => (p.cell_name ? `${p.name} · ${p.cell_name}` : p.name);

/** My QR: whoever scans it opens the send window for me. */
function MyQr({ base, name, me, onClose }) {
  const { user } = useAuth();
  const [img, setImg] = useState(null);
  const url = appUrl(`${base}/talent?to=${me}`);
  useEffect(() => {
    QRCode.toDataURL(url, { width: 640, margin: 1 }).then(setImg);
  }, [url]);
  return (
    <Modal title={`내 QR · ${name} 받기`} onClose={onClose} small>
      <div className="qr-wrap">
        <p className="muted">상대가 휴대폰 카메라로 이 QR을 찍으면, 몇 {josa(name, '을/를')} 줄지 정해서 보내요.</p>
        {img && <img src={img} alt={`${name} 받기 QR 코드`} />}
        <p className="strong">{user.name}</p>
      </div>
    </Modal>
  );
}

/** Opened by scanning someone's QR: who it goes to is fixed, only how many is chosen. */
function SendModal({ base, name, fee, balance, toId, me, onClose, onSent }) {
  const { data: to, error, loading } = useApi(toId === me ? null : `${base}/talent/person/${toId}`);
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const kept = Math.ceil((n * fee) / 100); // the fee, rounded up
  const got = n - kept;
  const ok = to && Number.isInteger(n) && n > 0 && n <= balance && got >= 1;
  const self = toId === me; // one's own QR

  const send = async () => {
    setBusy(true);
    try {
      await api(`${base}/talent/send`, { method: 'POST', body: { to: toId, amount: n, memo } });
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
        error || loading || self ? null : (
          <Button block onClick={send} disabled={!ok || self} loading={busy} icon={Send}>
            {n > 0 ? `${to.name}님에게 ${n.toLocaleString()} 보내기` : '보내기'}
          </Button>
        )
      }
    >
      {self ? (
        <p className="muted">내 QR이에요. 다른 사람의 QR을 찍어 주세요.</p>
      ) : loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <>
          <div className="talent-to">
            <Avatar name={to.name} size={44} />
            <div>
              <p className="strong">{to.name}님</p>
              {to.cell_name && <p className="muted small">{to.cell_name}</p>}
            </div>
          </div>
          <Field label={`보낼 ${name}`} hint={`내 ${name}: ${balance.toLocaleString()}`} required>
            <input className="input" type="number" inputMode="numeric" min={1} max={balance} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <div className="chips wrap mb-12">
            {[1, 5, 10, 50].filter((v) => v <= balance).map((v) => (
              <button key={v} type="button" className="chip" onClick={() => setAmount(String(v))}>
                {v}
              </button>
            ))}
            {balance > 0 && (
              <button type="button" className="chip" onClick={() => setAmount(String(balance))}>
                모두
              </button>
            )}
          </div>
          {fee > 0 && n > 0 && (
            <p className="talent-fee">
              수수료 {fee}%({kept.toLocaleString()})를 빼고, 받는 사람은 <b>{Math.max(got, 0).toLocaleString()}</b> {josa(name, '을/를')} 받아요.
            </p>
          )}
          <Field label="메모">
            <input className="input" maxLength={60} placeholder="예) 생일 축하해요" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </Field>
        </>
      )}
    </Modal>
  );
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const asMin = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));

/**
 * The QR 출석 time settings drawn on a line: 정시 (full points), 늦음 (the late points) and the
 * time outside which it is not received, with real clock times for an example 예배 time.
 */
function QrTimeline({ qr, point, name, services = [] }) {
  const [pick, setPick] = useState(services[0] ? String(services[0].id) : 'custom'); // a 예배 from 출석, or a time typed in
  const [typed, setTyped] = useState('13:30');
  const svc = services.find((x) => String(x.id) === pick);
  const at = svc ? svc.time : typed;
  const before = asMin(qr.before);
  const after = asMin(qr.after);
  const late = asMin(qr.late);
  const [h, m] = /^\d{2}:\d{2}$/.test(at) ? at.split(':').map(Number) : [13, 30];
  const clock = (min) => {
    const t = (((h * 60 + m + min) % 1440) + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };

  // Minutes on the line: 0 is the start. Unlimited ends run to the edge of the line.
  const lead = before ?? 60;
  const tail = after ?? 120;
  const pad = Math.max(10, Math.round((lead + tail) * 0.12));
  const lo = -lead - pad;
  const hi = tail + pad;
  const pct = (min) => `${((clamp(min, lo, hi) - lo) / (hi - lo)) * 100}%`;
  const seg = (from, to, cls, text) =>
    to > from && (
      <div className={`qrt-seg ${cls}`} style={{ left: pct(from), width: `${((clamp(to, lo, hi) - clamp(from, lo, hi)) / (hi - lo)) * 100}%` }}>
        {text}
      </div>
    );
  const okFrom = before === null ? lo : -before;
  const okTo = after === null ? hi : after;
  const onTimeEnd = Math.min(0, okTo);
  const marks = [
    before !== null && { min: -before, label: clock(-before), sub: '받기 시작' },
    { min: 0, label: clock(0), sub: '예배 시작', strong: true },
    after !== null && { min: after, label: clock(after), sub: '마감' },
  ]
    .filter(Boolean)
    .sort((a, b) => a.min - b.min);
  // Labels too close to the one before go on a second row, so they do not print over each other.
  const where = (min) => ((clamp(min, lo, hi) - lo) / (hi - lo)) * 100;
  let prev = null;
  for (const k of marks) {
    k.row = prev && where(k.min) - where(prev.min) < 17 ? 1 - prev.row : 0;
    prev = k;
  }

  return (
    <div className="qrt">
      <div className="qrt-head">
        <span className="muted small">{services.length ? '출석에 만든 예배로 보기' : '출석에 만든 예배가 없어서 예시로 보여요'}</span>
        {services.length > 0 && (
          <select className="input qrt-time" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="예배 선택">
            {services.map((x) => (
              <option key={x.id} value={x.id}>
                {x.date.slice(5).replace('-', '/')} {x.title} {x.time}
              </option>
            ))}
            <option value="custom">직접 시간 입력</option>
          </select>
        )}
        {!svc && <input className="input qrt-time" type="time" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="예시 예배 시간" />}
      </div>
      <div className="qrt-bar" aria-hidden="true">
        {before !== null && seg(lo, -before, 'out', '')}
        {seg(okFrom, onTimeEnd, 'ok', '정시')}
        {seg(onTimeEnd, okTo, 'late', '늦음')}
        {after !== null && seg(after, hi, 'out', '')}
        <div className="qrt-start" style={{ left: pct(0) }} />
      </div>
      <div className="qrt-marks" style={{ height: marks.some((k) => k.row) ? 78 : 40 }}>
        {marks.map((k) => (
          <div key={k.min} className={`qrt-mark ${k.strong ? 'strong' : ''}`} style={{ left: pct(k.min), top: k.row ? 38 : 0 }}>
            <b>{k.label}</b>
            <span>{k.sub}</span>
          </div>
        ))}
      </div>
      <p className="qrt-legend small">
        <span className="qrt-dot ok" /> 정시 {point !== undefined ? `· ${point} ${name}` : ''}
        <span className="qrt-dot late" /> 늦음 {point !== undefined ? `· ${late ?? point} ${name}` : ''}
        <span className="qrt-dot out" /> 받지 않음
      </p>
      <p className="muted small">
        {before === null ? '시작 전에는 언제든 ' : `${clock(-before)}부터 `}
        {after === null ? '끝나는 시간 없이 받아요.' : `${clock(after)}까지 받아요.`}
        {` 예배 시작(${clock(0)})까지는 정시, 그 뒤는 늦게 온 것으로 봐요.`}
      </p>
    </div>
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
  const dropRule = (k) => setForm({ ...f, rules: Object.fromEntries(Object.entries(f.rules).filter(([x]) => x !== k)) });
  const setQr = (k, v) => setForm({ ...f, qr: { ...f.qr, [k]: v } });
  const labelOf = (k) => data.labels[k].replace('셀', cellLabel);
  const added = Object.keys(data.labels).filter((k) => f.rules[k] !== undefined); // the ones turned on
  const suggested = Object.keys(data.labels).filter((k) => f.rules[k] === undefined);

  const save = async () => {
    setBusy(true);
    try {
      const rules = Object.fromEntries(Object.entries(f.rules).map(([k, v]) => [k, Number(v) || 1]));
      await api(`${base}/talent/settings`, { method: 'PUT', body: { name: f.name, rules, transfer: f.transfer, fee: Number(f.fee) || 0, qr: f.qr } });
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
        <p className="muted small mb-8">추가한 것만 지급하고, 이 목록과 사용자 화면에도 추가한 것만 보여요. 출석은 체크를 풀면 다시 빠져요. 앱 계정이 연결된 사람만 받아요.</p>
        {added.length === 0 && <p className="muted small mb-8">아직 없어요. 아래 추천에서 골라 추가해 보세요.</p>}
        {added.map((k) => (
          <div key={k} className="talent-rule">
            <span className="grow">{labelOf(k)}</span>
            <input
              className="input"
              type="number"
              inputMode="numeric"
              min={1}
              max={1000}
              value={f.rules[k]}
              onChange={(e) => setRule(k, e.target.value)}
              aria-label={`${labelOf(k)} 지급량`}
            />
            <span className="muted small">{f.name || name}</span>
            <IconButton icon={X} size={16} label={`${labelOf(k)} 빼기`} onClick={() => dropRule(k)} />
          </div>
        ))}
        {suggested.length > 0 && (
          <>
            <p className="field-label mt-12">추천 · 앱에서 이런 활동에도 줄 수 있어요</p>
            <select className="input mt-8" value="" onChange={(e) => e.target.value && setRule(e.target.value, 1)} aria-label="지급 항목 추가">
              <option value="">+ 항목 고르기 ({suggested.length}개)</option>
              {suggested.map((k) => (
                <option key={k} value={k}>
                  {labelOf(k)}
                </option>
              ))}
            </select>
          </>
        )}
        <p className="field-label mt-12">QR 출석 시간</p>
        <p className="muted small mb-8">QR 출석은 예배 시간을 기준으로 받아요. 늦게 찍어도 출석으로 기록되고, 지급하는 {josa(f.name || name, '이/가')} 달라질 뿐이에요. 칸을 비워 두면 제한 없이 받아요. 예배 시간을 적지 않은 예배에는 적용되지 않아요.</p>
        <QrTimeline qr={f.qr} point={f.rules.qr} name={f.name || name} services={data.services} />
        {[
          ['before', '예배 시작 몇 분 전부터 받기', '제한 없음', '분 전'],
          ['after', '예배 시작 몇 분 후까지 받기', '제한 없음', '분 후'],
        ].map(([k, label, ph, unit]) => (
          <div key={k} className="talent-rule">
            <span className="grow">{label}</span>
            <input className="input" type="number" inputMode="numeric" min={0} value={f.qr[k] ?? ''} placeholder={ph} onChange={(e) => setQr(k, e.target.value)} aria-label={label} />
            <span className="muted small">{unit}</span>
          </div>
        ))}
        <div className={`talent-rule ${f.rules.qr === undefined ? 'off' : ''}`}>
          <span className="grow">예배 시작 뒤에 찍으면 지급</span>
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min={0}
            max={1000}
            value={f.qr.late ?? ''}
            placeholder="같게"
            disabled={f.rules.qr === undefined}
            onChange={(e) => setQr('late', e.target.value)}
            aria-label="예배 시작 뒤에 찍으면 지급"
          />
          <span className="muted small">{f.name || name}</span>
        </div>
        <p className="muted small mb-8">
          {f.rules.qr === undefined
            ? `위에서 'QR로 직접 출석'을 추가하면 늦게 찍은 사람의 지급량을 따로 정할 수 있어요.`
            : `시작 전까지 찍으면 'QR로 직접 출석'에 정한 ${f.rules.qr}, 시작 뒤에 찍으면 여기에 적은 만큼 지급해요. 비우면 같게 지급해요.`}
        </p>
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

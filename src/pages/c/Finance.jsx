import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ImagePlus, PiggyBank, Plus, Receipt, Wallet, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, downloadCsv, fmtDate, imageToDataUrl, today, toDateStr, useApi, won } from '../../lib.js';
import {
  Badge,
  Button,
  Empty,
  ErrorBox,
  Field,
  IconButton,
  Loading,
  Modal,
  PageHeader,
  Progress,
  Segmented,
  confirmDialog,
  toast,
} from '../../components/ui.jsx';

const INCOME_CATS = ['헌금', '회비', '후원', '지원금', '기타'];
const EXPENSE_CATS = ['식비', '간식', '교재', '행사', '선물', '교통', '비품', '기타'];

export default function Finance() {
  const [tab, setTab] = useState('ledger');
  return (
    <div className="page">
      <PageHeader title="재정" sub="수입과 지출, 예산을 기록해요. 관리자만 볼 수 있어요." />
      <div className="mb-16">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'ledger', label: '수입 · 지출' },
            { value: 'budget', label: '예산' },
          ]}
        />
      </div>
      {tab === 'ledger' ? <Ledger /> : <Budgets />}
    </div>
  );
}

function Ledger() {
  const { base, me } = useCommunity();
  const canEdit = me.can.finance.edit; // 공동체 설정 > 권한
  const [month, setMonth] = useState(today().slice(0, 7));
  const { data, error, loading, reload } = useApi(`${base}/finance?month=${month}`);
  const { data: budgets } = useApi(`${base}/budgets?year=${month.slice(0, 4)}`);
  const [editing, setEditing] = useState(null);
  const [receipt, setReceipt] = useState(null);

  const shift = (n) => {
    const [y, m] = month.split('-').map(Number);
    setMonth(toDateStr(new Date(y, m - 1 + n, 1)).slice(0, 7));
  };
  const [y, m] = month.split('-').map(Number);

  const exportCsv = () =>
    downloadCsv(`재정_${month}.csv`, [
      ['날짜', '구분', '분류', '금액', '예산', '메모'],
      ...data.entries.map((e) => [e.date, e.type === 'income' ? '수입' : '지출', e.category, e.amount, e.budget_name, e.memo]),
    ]);

  return (
    <>
      <div className="row between mb-12">
        <div className="month-nav">
          <IconButton icon={ChevronLeft} label="이전 달" onClick={() => shift(-1)} />
          {y}년 {m}월
          <IconButton icon={ChevronRight} label="다음 달" onClick={() => shift(1)} />
        </div>
        <div className="row gap-6">
          {data?.entries.length > 0 && <IconButton icon={Download} label="CSV 내보내기" onClick={exportCsv} />}
          {canEdit && (
            <Button size="sm" icon={Plus} onClick={() => setEditing({ type: 'expense', date: month === today().slice(0, 7) ? today() : `${month}-01` })}>
              기록하기
            </Button>
          )}
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="kpis">
              <div className="kpi">
                <div className="kpi-label">수입</div>
                <div className="kpi-value money-in" style={{ fontSize: 'clamp(14px, 3.8vw, 18px)', whiteSpace: 'nowrap' }}>
                  {won(data.income)}
                </div>
              </div>
              <div className="kpi">
                <div className="kpi-label">지출</div>
                <div className="kpi-value" style={{ fontSize: 'clamp(14px, 3.8vw, 18px)', whiteSpace: 'nowrap' }}>
                  {won(data.expense)}
                </div>
              </div>
              <div className="kpi">
                <div className="kpi-label">전체 잔액</div>
                <div className="kpi-value" style={{ fontSize: 'clamp(14px, 3.8vw, 18px)', whiteSpace: 'nowrap' }}>
                  {won(data.balance)}
                </div>
              </div>
            </div>

            {data.categories.length > 0 && (
              <div className="chips wrap mt-12">
                {data.categories.map((c) => (
                  <span key={`${c.type}${c.category}`} className="badge badge-gray" style={{ padding: '5px 10px' }}>
                    {c.type === 'income' ? '수입' : '지출'} · {c.category} <b>{won(c.amount)}</b>
                  </span>
                ))}
              </div>
            )}

            <div className="section-title">
              <h2>내역</h2>
            </div>
            {!data.entries.length ? (
              <Empty icon={Wallet} title="이번 달 기록이 없어요">
                헌금, 회비, 간식비 같은 수입과 지출을 기록해 보세요.
              </Empty>
            ) : (
              <div className="list">
                {data.entries.map((e) => (
                  <button key={e.id} className="list-item" onClick={() => canEdit && setEditing(e)} style={canEdit ? undefined : { cursor: 'default' }}>
                    {e.receipt ? (
                      <img
                        className="receipt-thumb"
                        src={e.receipt}
                        alt="영수증"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setReceipt(e.receipt);
                        }}
                      />
                    ) : (
                      <span className="receipt-thumb row" style={{ justifyContent: 'center', color: 'var(--text-3)' }}>
                        <Receipt size={18} />
                      </span>
                    )}
                    <div className="grow">
                      <div className="list-title">
                        {e.category || (e.type === 'income' ? '수입' : '지출')}
                        {e.budget_name && (
                          <Badge tone="blue" style={{ marginLeft: 6 }}>
                            {e.budget_name}
                          </Badge>
                        )}
                      </div>
                      <div className="list-sub">
                        {fmtDate(e.date, { weekday: false })}
                        {e.memo && ` · ${e.memo}`}
                      </div>
                    </div>
                    <span className={`strong num ${e.type === 'income' ? 'money-in' : 'money-out'}`}>
                      {e.type === 'income' ? '+' : '-'}
                      {won(e.amount)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )
      )}
      {editing && <EntryModal entry={editing} budgets={budgets || []} onClose={() => setEditing(null)} onSaved={reload} />}
      {receipt && (
        <Modal title="영수증" onClose={() => setReceipt(null)}>
          <img src={receipt} alt="영수증" style={{ width: '100%', borderRadius: 12 }} />
          <a className="btn btn-secondary btn-block mt-12" href={receipt} download>
            <Download size={17} /> 저장
          </a>
        </Modal>
      )}
    </>
  );
}

function EntryModal({ entry, budgets, onClose, onSaved }) {
  const { base } = useCommunity();
  const [form, setForm] = useState({
    type: entry.type || 'expense',
    date: entry.date || today(),
    amount: entry.amount ? String(entry.amount) : '',
    category: entry.category || '',
    budget_id: entry.budget_id || '',
    memo: entry.memo || '',
    receipt: entry.receipt || null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const cats = form.type === 'income' ? INCOME_CATS : EXPENSE_CATS;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, amount: form.amount.replace(/[^\d]/g, '') };
      if (entry.id) await api(`${base}/finance/${entry.id}`, { method: 'PATCH', body });
      else await api(`${base}/finance`, { method: 'POST', body });
      toast('기록했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirmDialog('이 기록을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
    await api(`${base}/finance/${entry.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };

  return (
    <Modal title={entry.id ? '기록 수정' : '수입 · 지출 기록'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="mb-16">
          <Segmented
            value={form.type}
            onChange={(type) => setForm({ ...form, type, category: '', budget_id: type === 'income' ? '' : form.budget_id })}
            options={[
              { value: 'expense', label: '지출' },
              { value: 'income', label: '수입' },
            ]}
          />
        </div>
        <div className="grid-2">
          <Field label="금액" required>
            <input
              className="input num"
              inputMode="numeric"
              value={form.amount ? Number(form.amount.replace(/[^\d]/g, '') || 0).toLocaleString('ko-KR') : ''}
              onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^\d]/g, '') })}
              placeholder="0"
              required
              autoFocus
            />
          </Field>
          <Field label="날짜" required>
            <input className="input" type="date" value={form.date} onChange={set('date')} required />
          </Field>
        </div>
        <Field label="분류">
          <div className="chips wrap">
            {cats.map((c) => (
              <button type="button" key={c} className={`chip ${form.category === c ? 'active' : ''}`} onClick={() => setForm({ ...form, category: c })}>
                {c}
              </button>
            ))}
          </div>
        </Field>
        {form.type === 'expense' && budgets.length > 0 && (
          <Field label="예산">
            <select className="select" value={form.budget_id} onChange={set('budget_id')}>
              <option value="">연결 안 함</option>
              {budgets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="메모">
          <input className="input" value={form.memo} onChange={set('memo')} placeholder="예) 주일 간식 (빵 30개)" />
        </Field>
        <Field label="영수증">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) setForm({ ...form, receipt: await imageToDataUrl(f) });
            }}
          />
          {form.receipt ? (
            <div className="thumb-preview">
              <img src={form.receipt} alt="영수증 미리보기" />
              <button type="button" className="icon-btn" aria-label="영수증 삭제" onClick={() => setForm({ ...form, receipt: null })}>
                <X size={14} />
              </button>
            </div>
          ) : (
            <Button type="button" variant="secondary" size="sm" icon={ImagePlus} onClick={() => fileRef.current.click()}>
              사진 첨부
            </Button>
          )}
        </Field>
        <div className="row gap-8">
          {entry.id && (
            <Button type="button" variant="danger-ghost" onClick={remove}>
              삭제
            </Button>
          )}
          <Button type="submit" block loading={busy}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Budgets() {
  const { base, me } = useCommunity();
  const canEdit = me.can.finance.edit;
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error, loading, reload } = useApi(`${base}/budgets?year=${year}`);
  const [editing, setEditing] = useState(null);
  const total = (data || []).reduce((a, b) => a + b.amount, 0);
  const spent = (data || []).reduce((a, b) => a + b.spent, 0);

  return (
    <>
      <div className="row between mb-12">
        <div className="month-nav">
          <IconButton icon={ChevronLeft} label="이전 해" onClick={() => setYear(year - 1)} />
          {year}년 예산
          <IconButton icon={ChevronRight} label="다음 해" onClick={() => setYear(year + 1)} />
        </div>
        <Button size="sm" icon={Plus} onClick={() => setEditing({ year })} style={canEdit ? undefined : { display: 'none' }}>
          예산 추가
        </Button>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Empty icon={PiggyBank} title={`${year}년 예산이 없어요`}>
          부서·행사별 예산을 만들고 지출을 연결하면 사용률을 볼 수 있어요.
        </Empty>
      ) : (
        <>
          <div className="card mb-12">
            <div className="row between">
              <span className="strong">전체 사용</span>
              <span className="num">
                <b>{won(spent)}</b> <span className="muted">/ {won(total)}</span>
              </span>
            </div>
            <div className="mt-8">
              <Progress value={total ? spent / total : 0} tone={spent > total ? 'danger' : undefined} />
            </div>
          </div>
          <div className="list">
            {data.map((b) => {
              const r = b.amount ? b.spent / b.amount : 0;
              return (
                <button
                  key={b.id}
                  className="list-item"
                  onClick={() => canEdit && setEditing(b)}
                  style={{ display: 'block', cursor: canEdit ? undefined : 'default' }}
                >
                  <div className="row between">
                    <span className="list-title">{b.name}</span>
                    <span className="small num">
                      <b>{won(b.spent)}</b> <span className="muted">/ {won(b.amount)}</span>
                    </span>
                  </div>
                  <div className="row gap-8 mt-8">
                    <div className="grow">
                      <Progress value={r} tone={r > 1 ? 'danger' : r > 0.85 ? 'warn' : undefined} />
                    </div>
                    <span className={`small strong num ${r > 1 ? 'text-danger' : ''}`} style={{ width: 40, textAlign: 'right' }}>
                      {Math.round(r * 100)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
      {editing && <BudgetModal budget={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

function BudgetModal({ budget, onClose, onSaved }) {
  const { base } = useCommunity();
  const [name, setName] = useState(budget.name || '');
  const [amount, setAmount] = useState(budget.amount ? String(budget.amount) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (budget.id) await api(`${base}/budgets/${budget.id}`, { method: 'PATCH', body: { name, amount } });
      else await api(`${base}/budgets`, { method: 'POST', body: { name, amount, year: budget.year } });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirmDialog('예산을 삭제할까요?', { danger: true, okText: '삭제', detail: '연결된 지출 기록은 남아 있어요.' }))) return;
    await api(`${base}/budgets/${budget.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };
  return (
    <Modal title={budget.id ? '예산 수정' : '예산 추가'} onClose={onClose} small>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="예산 이름" required>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="예) 여름 수련회, 간식비" required autoFocus />
        </Field>
        <Field label="금액">
          <input
            className="input num"
            inputMode="numeric"
            value={amount ? Number(amount).toLocaleString('ko-KR') : ''}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="0"
          />
        </Field>
        <div className="row gap-8">
          {budget.id && (
            <Button type="button" variant="danger-ghost" onClick={remove}>
              삭제
            </Button>
          )}
          <Button type="submit" block loading={busy}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  );
}

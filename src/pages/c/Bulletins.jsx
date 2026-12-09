import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Newspaper, Plus, Search } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, fmtDate, nextSunday, useApi, hasText } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../../components/ui.jsx';

export default function Bulletins() {
  const { base, me } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/bulletins`);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');

  const list = (data || []).filter(
    (b) => !q || [b.title, b.sermonTitle, b.reference, b.date].some((v) => v && hasText(v, q)),
  );

  return (
    <div className="page">
      <PageHeader
        title="주보"
        sub={me.isAdmin ? '블록을 조립해 모바일 주보를 만들고 링크로 나눠요.' : '지난 주보와 말씀을 다시 볼 수 있어요.'}
        actions={
          me.isAdmin && (
            <Button size="sm" icon={Plus} onClick={() => setCreating(true)}>
              새 주보
            </Button>
          )
        }
      />
      {data?.length > 3 && (
        <div className="search mb-12">
          <Search size={17} />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="설교 제목, 본문, 날짜로 찾기" />
        </div>
      )}
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Empty
          icon={Newspaper}
          title="아직 주보가 없어요"
          action={
            me.isAdmin && (
              <Button icon={Plus} onClick={() => setCreating(true)}>
                첫 주보 만들기
              </Button>
            )
          }
        >
          {me.isAdmin ? '말씀, 예배 순서, 찬양 콘티, 광고를 담은 주보를 만들어 보세요.' : '발행된 주보가 여기에 쌓여요.'}
        </Empty>
      ) : (
        <div className="list">
          {list.map((b) => (
            <Link key={b.id} to={`${base}/bulletins/${b.id}`} className="list-item">
              <div className="grow">
                <div className="list-title">
                  {b.title} {me.isAdmin && (b.published ? <Badge tone="green">발행됨</Badge> : <Badge>임시저장</Badge>)}
                </div>
                <div className="list-sub">
                  {fmtDate(b.date, { year: true })}
                  {b.sermonTitle && ` · ${b.sermonTitle}`}
                  {b.reference && ` · ${b.reference}`}
                </div>
              </div>
              <ChevronRight size={18} color="var(--text-3)" />
            </Link>
          ))}
          {!list.length && <div className="list-item muted">검색 결과가 없어요.</div>}
        </div>
      )}
      {creating && <NewBulletinModal latest={data?.[0]} onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewBulletinModal({ latest, onClose }) {
  const { base } = useCommunity();
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: latest?.title || '주일 예배', date: nextSunday(), copy: !!latest });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api(`${base}/bulletins`, {
        method: 'POST',
        body: { title: form.title, date: form.date, copy_from: form.copy ? latest.id : undefined },
      });
      navigate(`${base}/bulletins/${r.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal title="새 주보" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="예배 이름" required>
          <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
        </Field>
        <Field label="날짜" required>
          <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
        </Field>
        {latest && (
          <label className="check mb-16">
            <input type="checkbox" checked={form.copy} onChange={(e) => setForm({ ...form, copy: e.target.checked })} />
            지난 주보({fmtDate(latest.date, { weekday: false })}) 내용 복사해서 시작
          </label>
        )}
        <Button type="submit" block size="lg" loading={busy}>
          만들기
        </Button>
      </form>
    </Modal>
  );
}

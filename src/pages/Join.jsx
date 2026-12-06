import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Users } from 'lucide-react';
import { completePath, useAuth } from '../auth.jsx';
import { api, useApi } from '../lib.js';
import { Button, ErrorBox, Loading, Logo } from '../components/ui.jsx';

export default function Join() {
  const { code } = useParams();
  const { user, ready, refresh } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading } = useApi(ready ? `/invite/${encodeURIComponent(code)}` : null);
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState(null);
  const next = encodeURIComponent(`/join/${code}`);

  const join = async () => {
    setBusy(true);
    setJoinError(null);
    try {
      const r = await api(`/invite/${encodeURIComponent(code)}/join`, { method: 'POST' });
      await refresh();
      navigate(`/c/${r.community.id}`, { replace: true });
    } catch (err) {
      setJoinError(err);
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <Link to="/">
          <Logo />
        </Link>
        {loading || !ready ? (
          <Loading />
        ) : error ? (
          <div className="mt-24">
            <ErrorBox error={error} />
            <Link to={user ? '/start' : '/'} className="btn btn-secondary btn-block">
              돌아가기
            </Link>
          </div>
        ) : (
          <div className="center" style={{ paddingTop: 32 }}>
            <div className="success-mark" style={{ background: 'var(--primary-weak)', color: 'var(--primary)' }}>
              <Users size={30} />
            </div>
            <p className="muted">{data.community.church_name || '공동체 초대'}</p>
            <h1 style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>{data.community.name}</h1>
            <p className="muted mt-8">현재 {data.memberCount}명이 함께하고 있어요.</p>
            <div className="mt-24">
              <ErrorBox error={joinError} />
              {!user ? (
                <div className="col gap-8">
                  <Link to={`/signup?next=${next}`} className="btn btn-primary btn-lg btn-block">
                    회원가입하고 참여하기
                  </Link>
                  <Link to={`/login?next=${next}`} className="btn btn-secondary btn-lg btn-block">
                    로그인하고 참여하기
                  </Link>
                </div>
              ) : !user.username ? (
                <Link to={completePath(`/join/${code}`)} className="btn btn-primary btn-lg btn-block">
                  가입 마무리하고 참여하기
                </Link>
              ) : data.joined ? (
                <Link to={`/c/${data.community.id}`} className="btn btn-primary btn-lg btn-block">
                  이미 참여 중이에요 · 이동하기
                </Link>
              ) : (
                <Button block size="lg" loading={busy} onClick={join}>
                  {user.name}님으로 참여하기
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

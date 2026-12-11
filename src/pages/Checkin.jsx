import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, QrCode } from 'lucide-react';
import { api, fmtDate, STATUS, useApi } from '../lib.js';
import { Button, ErrorBox, Loading, Logo } from '../components/ui.jsx';

export default function Checkin() {
  const { token } = useParams();
  const { data, error, loading } = useApi(`/checkin/${encodeURIComponent(token)}`);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const checkin = async () => {
    setBusy(true);
    setErr(null);
    try {
      setResult(await api(`/checkin/${encodeURIComponent(token)}`, { method: 'POST' }));
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const status = result?.status || (data?.record?.status !== 'absent' ? data?.record?.status : null);

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <Logo />
        {loading ? (
          <Loading />
        ) : error ? (
          <div className="mt-24">
            <ErrorBox error={error} />
            <Link to="/" className="btn btn-secondary btn-block">
              홈으로
            </Link>
          </div>
        ) : (
          <div className="center" style={{ paddingTop: 32 }}>
            {status ? (
              <>
                <div className="success-mark">
                  <Check size={34} />
                </div>
                <h1 style={{ fontSize: 24, fontWeight: 800 }}>{STATUS[status]?.label} 완료!</h1>
                <p className="muted mt-8">
                  {data.community.name} · {data.service.title}
                  <br />
                  {fmtDate(data.service.date)}
                </p>
                <Link to={`/c/${data.community.id}`} className="btn btn-secondary btn-block btn-lg mt-24">
                  공동체 홈으로
                </Link>
              </>
            ) : (
              <>
                <div className="success-mark" style={{ background: 'var(--primary-weak)', color: 'var(--primary)' }}>
                  <QrCode size={30} />
                </div>
                <p className="muted">{data.community.name}</p>
                <h1 style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{data.service.title}</h1>
                <p className="muted mt-4">
                  {fmtDate(data.service.date)}
                  {data.service.time && ` · ${data.service.time}`}
                </p>
                <div className="mt-24">
                  <ErrorBox error={err} />
                  {!data.isMember ? (
                    <ErrorBox error={new Error('이 공동체에 가입되어 있지 않아요. 관리자에게 초대 코드를 받아 주세요.')} />
                  ) : !data.open ? (
                    <ErrorBox error={new Error('지금은 QR 출석을 받지 않아요.')} />
                  ) : !data.isToday ? (
                    <ErrorBox error={new Error('오늘 예배의 QR 코드가 아니에요.')} />
                  ) : data.timing?.state && data.timing.state !== 'ok' ? (
                    <ErrorBox error={new Error(data.timing.message)} />
                  ) : (
                    <Button block size="lg" loading={busy} onClick={checkin} icon={Check}>
                      출석하기
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

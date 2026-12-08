import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, MapPin, UserRound, Users } from 'lucide-react';
import { completePath, useAuth } from '../auth.jsx';
import { api, josa, useApi } from '../lib.js';
import { Button, ErrorBox, Loading, Logo, toast } from '../components/ui.jsx';

export default function Join() {
  const { code } = useParams();
  const { user, ready, refresh } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading } = useApi(ready ? `/invite/${encodeURIComponent(code)}` : null);
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState(null);
  // Choosing a 교구/셀 after pressing 참여하기, when the community asks for it.
  const [step, setStep] = useState(null); // null | 'group' | 'cell'
  const next = encodeURIComponent(`/join/${code}`);

  const join = async (choice = {}) => {
    setBusy(true);
    setJoinError(null);
    try {
      const r = await api(`/invite/${encodeURIComponent(code)}/join`, { method: 'POST', body: choice });
      await refresh();
      if (r.pending) toast('참여했어요. 리더가 승인하면 소그룹 글도 볼 수 있어요.');
      navigate(`/c/${r.community.id}`, { replace: true });
    } catch (err) {
      setJoinError(err);
      setBusy(false);
    }
  };

  const opts = data?.join;
  const start = () => {
    if (!opts || opts.pick === 'none') return join();
    setStep(opts.groups.length ? 'group' : 'cell');
  };

  if (step && data && !error) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <Logo />
          <PickGroupCell
            opts={opts}
            step={step}
            setStep={setStep}
            busy={busy}
            error={joinError}
            onJoin={join}
            communityName={data.community.name}
          />
        </div>
      </div>
    );
  }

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
                <Button block size="lg" loading={busy} onClick={start}>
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

/**
 * After 참여하기: pick the 교구 (when the community has that level), then the 셀 by its leader's
 * name. The choice waits for that leader or an admin to approve it.
 */
function PickGroupCell({ opts, step, setStep, busy, error, onJoin, communityName }) {
  const { pick, groupLabel, cellLabel, groups, cells } = opts;
  const [groupId, setGroupId] = useState(null); // number, 0 = cells outside any 교구
  const [cellId, setCellId] = useState(null);
  const leaderTitle = `${cellLabel}장`;
  const ungrouped = cells.filter((c) => c.group_id == null);
  const shownCells = groups.length ? cells.filter((c) => (c.group_id ?? 0) === groupId) : cells;
  const groupName = groups.find((g) => g.id === groupId)?.name || `그 밖의 ${cellLabel}`;

  const chooseGroup = (id) => {
    setGroupId(id);
    setCellId(null);
    if (pick === 'cell') setStep('cell');
  };
  const back = () => (step === 'cell' && groups.length ? setStep('group') : setStep(null));
  const submit = () =>
    step === 'group' ? onJoin({ group_id: groupId || null }) : onJoin({ group_id: groupId || null, cell_id: cellId });

  return (
    <div className="mt-24">
      <button type="button" className="link-btn row gap-4 mb-12" onClick={back} disabled={busy}>
        <ChevronLeft size={16} /> 뒤로
      </button>
      <p className="muted">{communityName}</p>
      {step === 'group' ? (
        <>
          <h1 className="join-pick-title">{josa(groupLabel, '을/를')} 골라 주세요</h1>
          <p className="muted mt-4">
            {pick === 'cell' ? `${josa(groupLabel, '을/를')} 고르면 그 안의 ${josa(cellLabel, '이/가')} 나와요.` : `리더가 확인한 뒤 ${josa(cellLabel, '을/를')} 정해 드려요.`}
          </p>
          <div className="choice-grid mt-16">
            {groups.map((g) => (
              <button key={g.id} type="button" className={`choice${groupId === g.id ? ' active' : ''}`} onClick={() => chooseGroup(g.id)}>
                <span className="choice-icon">
                  <MapPin size={20} />
                </span>
                <span className="grow">
                  <h3>{g.name}</h3>
                </span>
              </button>
            ))}
            {pick === 'cell' && ungrouped.length > 0 && (
              <button type="button" className="choice" onClick={() => chooseGroup(0)}>
                <span className="choice-icon">
                  <MapPin size={20} />
                </span>
                <span className="grow">
                  <h3>그 밖의 {cellLabel}</h3>
                </span>
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <h1 className="join-pick-title">{josa(cellLabel, '을/를')} 골라 주세요</h1>
          <p className="muted mt-4">
            {groups.length ? `${groupName} · ` : ''}
            {leaderTitle} 이름으로 찾아보세요.
          </p>
          <div className="choice-grid mt-16">
            {shownCells.map((c) => (
              <button key={c.id} type="button" className={`choice${cellId === c.id ? ' active' : ''}`} onClick={() => setCellId(c.id)}>
                <span className="choice-icon">
                  <UserRound size={20} />
                </span>
                <span className="grow">
                  <h3>{c.leader_name ? `${c.leader_name} ${leaderTitle}` : c.name}</h3>
                  <p>{c.leader_name ? c.name : `${leaderTitle} 미정`}</p>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mt-24">
        <ErrorBox error={error} />
        {(step === 'group' ? pick === 'group' : true) && (
          <Button block size="lg" loading={busy} disabled={step === 'group' ? !groupId : !cellId} onClick={submit}>
            참여 신청하기
          </Button>
        )}
        <button type="button" className="link-btn mt-12" style={{ width: '100%' }} onClick={() => onJoin({})} disabled={busy}>
          아직 잘 모르겠어요 · 그냥 참여하기
        </button>
        {(step === 'cell' || pick === 'group') && (
          <p className="muted small mt-12 center">고른 {josa(step === 'group' ? groupLabel : cellLabel, '은/는')} 리더가 승인하면 확정돼요.</p>
        )}
      </div>
    </div>
  );
}

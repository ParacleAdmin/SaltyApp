import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookOpen, ChevronLeft, MapPin, Network, UserRound, Users } from 'lucide-react';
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
  const [step, setStep] = useState(null); // null | 'kind' | 'group' | 'cell'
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
  // First 교역자 or 청년; 청년 then go on to the 교구/셀 when the community asks for it.
  const start = () => setStep('kind');
  const asMember = () => {
    if (!opts || opts.pick === 'none') return join();
    setStep(opts.groups.length ? 'group' : 'cell');
  };

  if (step && data && !error) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <Logo />
          {step === 'kind' ? (
            <PickKind
              busy={busy}
              error={joinError}
              memberLabel={data.community.kind === '청년부' ? '청년' : '구성원'}
              topUnits={opts?.topUnits || []}
              onPastor={() => join({ as: 'pastor' })}
              onUnit={(id) => join({ unit_id: id })}
              onMember={asMember}
              onBack={() => setStep(null)}
              communityName={data.community.name}
            />
          ) : (
          <PickGroupCell
            opts={opts}
            step={step}
            setStep={setStep}
            busy={busy}
            error={joinError}
            onJoin={join}
            communityName={data.community.name}
          />
          )}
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

/** After 참여하기: 교역자 (an admin approves it) or 청년 (on to the 교구 and 셀). */
function PickKind({ busy, error, memberLabel, topUnits, onPastor, onUnit, onMember, onBack, communityName }) {
  return (
    <div className="mt-24">
      <button type="button" className="link-btn row gap-4 mb-12" onClick={onBack} disabled={busy}>
        <ChevronLeft size={16} /> 뒤로
      </button>
      <p className="muted">{communityName}</p>
      <h1 className="join-pick-title">어떻게 참여하시나요?</h1>
      <div className="choice-grid mt-16">
        <button type="button" className="choice" onClick={onPastor} disabled={busy}>
          <span className="choice-icon">
            <BookOpen size={20} />
          </span>
          <span className="grow">
            <h3>교역자</h3>
            <p>목사님·전도사님 등. 관리자가 승인하면 교역자로 정해져요.</p>
          </span>
        </button>
        {topUnits.map((u) => (
          <button key={u.id} type="button" className="choice" onClick={() => onUnit(u.id)} disabled={busy}>
            <span className="choice-icon">
              <Network size={20} />
            </span>
            <span className="grow">
              <h3>{u.name}</h3>
              <p>관리자나 교역자가 승인하면 함께해요.</p>
            </span>
          </button>
        ))}
        <button type="button" className="choice" onClick={onMember} disabled={busy}>
          <span className="choice-icon">
            <UserRound size={20} />
          </span>
          <span className="grow">
            <h3>{memberLabel}</h3>
            <p>교구·셀을 골라 함께해요.</p>
          </span>
        </button>
      </div>
      <div className="mt-24">
        <ErrorBox error={error} />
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
  const units = opts.units || [];
  const [groupId, setGroupId] = useState(null); // number, 0 = cells outside any 교구
  const [cellId, setCellId] = useState(null);
  const [unitId, setUnitId] = useState(null); // the 교구's 총무단, offered above its 셀
  const shownUnits = units.filter((u) => u.group_id === groupId);
  const leaderTitle = `${cellLabel}장`;
  const ungrouped = cells.filter((c) => c.group_id == null);
  // A 관리자 셀 tied to no 교구 (회장단): offered right next to the 교구.
  const adminCells = ungrouped.filter((c) => c.dual);
  const rest = ungrouped.filter((c) => !c.dual);
  const shownCells = groups.length ? cells.filter((c) => (c.group_id ?? 0) === groupId) : cells;
  const groupName = groups.find((g) => g.id === groupId)?.name || `그 밖의 ${cellLabel}`;

  const chooseGroup = (id) => {
    setGroupId(id);
    setCellId(null);
    setUnitId(null);
    if (pick === 'cell') setStep('cell');
  };
  const chooseAdminCell = (id) => {
    setGroupId(0);
    setUnitId(null);
    setCellId(id);
    setStep('cell');
  };
  const back = () => (step === 'cell' && groups.length ? setStep('group') : setStep('kind'));
  const submit = () =>
    step === 'group'
      ? onJoin({ group_id: groupId || null })
      : unitId
        ? onJoin({ unit_id: unitId })
        : onJoin({ group_id: groupId || null, cell_id: cellId });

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
            {adminCells.map((c) => (
              <button key={`a${c.id}`} type="button" className="choice" onClick={() => chooseAdminCell(c.id)}>
                <span className="choice-icon">
                  <Network size={20} />
                </span>
                <span className="grow">
                  <h3>{c.name}</h3>
                  <p>관리자 {cellLabel}</p>
                </span>
              </button>
            ))}
            {pick === 'cell' && rest.length > 0 && (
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
            {shownUnits.map((u) => (
              <button
                key={`u${u.id}`}
                type="button"
                className={`choice${unitId === u.id ? ' active' : ''}`}
                onClick={() => (setUnitId(u.id), setCellId(null))}
              >
                <span className="choice-icon">
                  <Network size={20} />
                </span>
                <span className="grow">
                  <h3>{u.name}</h3>
                  <p>{groupName} 임원으로 함께해요</p>
                </span>
              </button>
            ))}
            {shownCells.map((c) => (
              <button key={c.id} type="button" className={`choice${cellId === c.id ? ' active' : ''}`} onClick={() => (setCellId(c.id), setUnitId(null))}>
                <span className="choice-icon">
                  <UserRound size={20} />
                </span>
                <span className="grow">
                  <h3>{c.leader_name ? `${c.leader_name} ${leaderTitle}` : c.name}</h3>
                  <p>{c.leader_name ? c.name : c.dual ? `관리자 ${cellLabel}` : `${leaderTitle} 미정`}</p>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mt-24">
        <ErrorBox error={error} />
        {(step === 'group' ? pick === 'group' : true) && (
          <Button block size="lg" loading={busy} disabled={step === 'group' ? !groupId : !cellId && !unitId} onClick={submit}>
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

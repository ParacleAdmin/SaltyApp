import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { ChevronRight, Download, LogOut, MessageSquareWarning, Plus, UserPlus, UserRound } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { navItems, useCommunity } from '../../components/CommunityLayout.jsx';
import { Avatar, PageHeader } from '../../components/ui.jsx';
import { meLabel } from '../../lib.js';
import { ReportModal } from '../../components/ReportProblem.jsx';
import { InviteModal } from '../../components/InviteShare.jsx';
import { useInstallAction } from '../../components/InstallApp.jsx';

export default function More() {
  const ctx = useCommunity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [reporting, setReporting] = useState(false);
  const [inviting, setInviting] = useState(false);
  const install = useInstallAction();
  const items = navItems(ctx);
  const main = items.filter((i) => i.group === 'main' && !i.end);
  const manage = items.filter((i) => i.group === 'manage');

  return (
    <div className="page">
      <PageHeader title="더보기" />
      <Link to="/me" className="card card-link row gap-12 mb-16">
        <Avatar name={user.name} size={44} />
        <div className="grow">
          <p className="strong">{user.name}</p>
          <p className="muted small">
            {meLabel(ctx.me, ctx.cellLabel)} · {user.email}
          </p>
        </div>
        <ChevronRight size={18} color="var(--text-3)" />
      </Link>

      {main.length > 0 && (
        <div className="more-group">
          <h2>공동체</h2>
          <div className="list">
            {main.map((i) => (
              <Link key={i.to} to={i.to} className="more-item">
                <i.icon size={20} />
                {i.label}
                <ChevronRight size={18} className="chev" />
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="more-group mt-16">
        <h2>관리</h2>
        <div className="list">
          {manage.map((i) => (
            <Link key={i.to} to={i.to} className="more-item">
              <i.icon size={20} />
              {i.label}
              {i.badge > 0 && <span className="nav-badge">{i.badge > 99 ? '99+' : i.badge}</span>}
              <ChevronRight size={18} className="chev" />
            </Link>
          ))}
          {!ctx.me.isAdmin && (
            <Link to={`${ctx.base}/settings`} className="more-item">
              <UserRound size={20} />
              공동체 나가기
              <ChevronRight size={18} className="chev" />
            </Link>
          )}
        </div>
      </div>

      <div className="more-group mt-16">
        <h2>계정</h2>
        <div className="list">
          {!install.installed && (
            <button
              className="more-item"
              style={{ width: '100%', border: 'none', background: 'none', textAlign: 'left' }}
              onClick={install.start}
            >
              <Download size={20} />
              앱 설치하기
              <ChevronRight size={18} className="chev" />
            </button>
          )}
          {ctx.community.invite_code && (
            <button
              className="more-item"
              style={{ width: '100%', border: 'none', background: 'none', textAlign: 'left' }}
              onClick={() => setInviting(true)}
            >
              <UserPlus size={20} />
              구성원 초대
              <ChevronRight size={18} className="chev" />
            </button>
          )}
          <Link to="/start" className="more-item">
            <Plus size={20} />
            다른 공동체 만들기 · 참여하기
            <ChevronRight size={18} className="chev" />
          </Link>
          <button
            className="more-item"
            style={{ width: '100%', border: 'none', background: 'none', textAlign: 'left' }}
            onClick={() => setReporting(true)}
          >
            <MessageSquareWarning size={20} />
            문제 알리기
            <ChevronRight size={18} className="chev" />
          </button>
          <button
            className="more-item"
            style={{ width: '100%', border: 'none', background: 'none', textAlign: 'left' }}
            onClick={() => navigate('/logout')}
          >
            <LogOut size={20} />
            로그아웃
          </button>
        </div>
      </div>
      {reporting && <ReportModal base={ctx.base} onClose={() => setReporting(false)} />}
      {inviting && <InviteModal community={ctx.community} onClose={() => setInviting(false)} />}
      {install.modal}
    </div>
  );
}

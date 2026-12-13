import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { setViewAs } from '../viewAs.js';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Coins,
  Eye,
  Lock,
  Repeat,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardCheck,
  Contact,
  Download,
  House,
  LayoutGrid,
  Menu,
  MessageSquareWarning,
  MessageCircle,
  MessagesSquare,
  Plus,
  Settings,
  Network,
  UserPlus,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { rememberCommunity, useAuth } from '../auth.jsx';
import { api, appUrl, meLabel, useApi } from '../lib.js';
import { Avatar, Empty, ErrorBox, Loading, Logo } from './ui.jsx';
import { ReportModal } from './ReportProblem.jsx';
import { InviteModal } from './InviteShare.jsx';
import { PROVIDER_NAMES, ProviderMark } from './ProviderMark.jsx';
import { useInstallAction } from './InstallApp.jsx';

const CommunityCtx = createContext(null);
/** { community, me: {role, isAdmin, isPastor, isLeader, member, cellId, leaderCellIds}, counts, base, cellLabel, reload } */
/**
 * A page only some may open (the menu hides it from the rest). Opened by its address anyway,
 * it says so and shows nothing; the server refuses its data as well.
 */
export function Gate({ allow, children }) {
  const { me } = useCommunity();
  if (allow(me)) return children;
  return (
    <div className="page">
      <Empty icon={Lock} title="볼 권한이 없어요">
        관리자가 정한 사람에게만 열려 있는 화면이에요.
      </Empty>
    </div>
  );
}

export const useCommunity = () => useContext(CommunityCtx);

/** What 그냥 참여하기 people may open: 홈, the 오늘의 묵상 it shows, 더보기 and 공동체 나가기. */
const plainPaths = (base) => [base, `${base}/more`, `${base}/settings`];

/** A menu link is lit on its own page and on the pages it holds as tabs (`also`). */
function NavItem({ item, className, children }) {
  const { pathname } = useLocation();
  const held = (item.also || []).some((p) => pathname.startsWith(`${item.to.replace(/[/]sermons$/, '')}/${p}`));
  return (
    <NavLink to={item.to} end={item.end} className={({ isActive }) => `${className} ${isActive || held ? 'active' : ''}`}>
      {children}
    </NavLink>
  );
}

export function navItems(ctx) {
  const { base, me, cellLabel } = ctx;
  // 그냥 참여하기: only 홈 for now.
  if (me.plain) return [{ to: base, label: '홈', icon: House, end: true, group: 'main' }];
  const items = [
    { to: base, label: '홈', icon: House, end: true, group: 'main' },
    // 구성원: for admins and 셀 리더 only (a leader always has a 셀).
    me.can.people.view && { to: `${base}/people`, label: '구성원', icon: Contact, group: 'main', noTab: true },
    { to: `${base}/attendance`, label: '출석', icon: ClipboardCheck, group: 'main' },
    // 나눔 holds 설교 · 기도제목 · 묵상 as tabs of its own, so they are one entry here (it opens on 설교).
    { to: `${base}/sermons`, label: '나눔', icon: MessageCircle, group: 'main', also: ['board', 'prayers', 'qt'] },
    { to: `${base}/calendar`, label: '일정', icon: CalendarDays, group: 'main' },
    { to: `${base}/routine`, label: '루틴', icon: Repeat, group: 'main' },
    // 달란트: called whatever the 관리자 named it (포인트, 씨앗 …).
    { to: `${base}/talent`, label: ctx.community?.talent?.name || '달란트', icon: Coins, group: 'main' },
    // 명부 · 구성원 · 셀 관리 · 재정 follow 조직도 > 메뉴 권한.
    me.can.members.view && { to: `${base}/members`, label: '명부', icon: Users, group: 'manage' },
    me.can.cells.view && { to: `${base}/cells`, label: `${cellLabel} 관리`, icon: LayoutGrid, group: 'manage' },
    me.can.finance.view && { to: `${base}/finance`, label: '재정', icon: Wallet, group: 'manage' },
    me.can.org.view && { to: `${base}/org`, label: '조직도', icon: Network, group: 'manage' },
    me.isAdmin && { to: `${base}/chat`, label: '관리자 메신저', icon: MessagesSquare, group: 'manage', badge: ctx.chatUnread },
    me.realAdmin && !me.viewAs && { to: `${base}/view-as`, label: '역할 보기', icon: Eye, group: 'manage' },
    me.isAdmin && { to: `${base}/settings`, label: '공동체 설정', icon: Settings, group: 'manage' },
  ].filter(Boolean);
  return items;
}

function CommunitySwitcher({ community }) {
  const { communities } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="switcher" ref={ref}>
      <button className="switcher-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="switcher-name">
          <strong>{community.name}</strong>
          {community.church_name && <small>{community.church_name}</small>}
        </span>
        <ChevronDown size={18} />
      </button>
      {open && (
        <div className="switcher-menu">
          {communities.map((c) => (
            <Link key={c.id} to={`/c/${c.id}`} className="switcher-item" onClick={() => setOpen(false)}>
              <span>
                {c.name}
                {c.church_name && <small> · {c.church_name}</small>}
              </span>
              {c.id === community.id && <Check size={16} />}
            </Link>
          ))}
          <Link to="/start" className="switcher-item switcher-add" onClick={() => setOpen(false)}>
            <Plus size={16} /> 공동체 만들기 · 참여하기
          </Link>
        </div>
      )}
    </div>
  );
}

/** Phone header, right side: who is signed in (name; the e-mail and sign-in method only once opened). */
function AccountChip() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="account-chip" ref={ref}>
      <button type="button" className="account-chip-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="내 계정">
        <Avatar name={user.name} size={30} />
        <span className="account-chip-name">{user.name}</span>
      </button>
      {open && (
        <div className="switcher-menu account-chip-menu">
          <div className="account-chip-who">
            <strong>{user.name}</strong>
            <small>{user.email}</small>
            {user.provider && (
              <small className="row gap-8">
                <ProviderMark provider={user.provider} size={16} /> {PROVIDER_NAMES[user.provider] || user.provider} 인증
              </small>
            )}
          </div>
          <Link to="/me" className="switcher-item" onClick={() => setOpen(false)}>
            내 정보
          </Link>
          <Link to="/logout" className="switcher-item" onClick={() => setOpen(false)}>
            로그아웃
          </Link>
        </div>
      )}
    </div>
  );
}

export default function CommunityLayout() {
  const { cid } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { data, error, loading, reload } = useApi(`/c/${cid}`);
  const [reporting, setReporting] = useState(false);
  const [inviting, setInviting] = useState(false);
  const install = useInstallAction();
  // 관리자 메신저: my unread messages, for the badge on its menu (checked every half minute).
  const [chatUnread, setChatUnread] = useState(0);
  const isAdmin = !!data?.me?.isAdmin && data.community.id === Number(cid);
  const refreshChatUnread = useRef(null);
  refreshChatUnread.current = async () => {
    if (!isAdmin) return setChatUnread(0);
    try {
      setChatUnread((await api(`/c/${cid}/chat/unread`)).unread);
    } catch {
      /* next time */
    }
  };
  useEffect(() => {
    refreshChatUnread.current();
    if (!isAdmin) return undefined;
    const t = setInterval(() => document.visibilityState === 'visible' && refreshChatUnread.current(), 30000);
    return () => clearInterval(t);
  }, [isAdmin, cid]);

  useEffect(() => {
    if (data) rememberCommunity(cid);
  }, [data, cid]);
  useEffect(() => {
    if (error?.status === 403 || error?.status === 404) {
      localStorage.removeItem('sb:lastCommunity');
      navigate('/', { replace: true });
    }
  }, [error, navigate]);

  if (error && !loading)
    return (
      <div className="page">
        <ErrorBox error={error} onRetry={reload} />
      </div>
    );
  // Wait for the community that matches the URL (also when switching communities).
  if (!data || data.community.id !== Number(cid)) return <Loading />;

  const base = `/c/${cid}`;
  // 준회원 reach nothing but the waiting page of 홈 (and leaving) until they are placed.
  if (data.me.plain && !plainPaths(base).includes(location.pathname.replace(/[/]+$/, ''))) return <Navigate to={base} replace />;
  const ctx = { ...data, base, cellLabel: data.community.cell_label || '셀', reload, chatUnread, refreshChatUnread: () => refreshChatUnread.current() };
  const items = navItems(ctx);
  const mobileTabs = items.filter((i) => !i.noTab).slice(0, 4);

  return (
    <CommunityCtx.Provider value={ctx}>
      <div className="shell">
        <aside className="sidebar">
          <div className="sidebar-top">
            <Link to="/" className="sidebar-logo">
              <Logo size={26} />
            </Link>
            <CommunitySwitcher community={data.community} />
          </div>
          <nav className="side-nav">
            {items
              .filter((i) => i.group === 'main')
              .map((i) => (
                <NavItem key={i.to} item={i} className="side-link">
                  <i.icon size={19} /> {i.label}
                </NavItem>
              ))}
            {items.some((i) => i.group === 'manage') && <div className="side-section">관리</div>}
            {items
              .filter((i) => i.group === 'manage')
              .map((i) => (
                <NavLink key={i.to} to={i.to} className="side-link">
                  <i.icon size={19} /> {i.label}
                  {i.badge > 0 && <span className="nav-badge">{i.badge > 99 ? '99+' : i.badge}</span>}
                </NavLink>
              ))}
          </nav>
          {data.community.invite_code && (
            <button type="button" className="side-link side-report" onClick={() => setInviting(true)}>
              <UserPlus size={19} /> 구성원 초대
            </button>
          )}
          {!install.installed && (
            <button type="button" className="side-link side-report" onClick={install.start}>
              <Download size={19} /> 앱 설치하기
            </button>
          )}
          <button type="button" className="side-link side-report" onClick={() => setReporting(true)}>
            <MessageSquareWarning size={19} /> 문제 알리기
          </button>
          <Link to="/me" className="side-user">
            <UserRound size={18} />
            <span>
              {user.name}
              <small>{meLabel(data.me, ctx.cellLabel)}</small>
            </span>
          </Link>
        </aside>

        <header className="mobile-top">
          <CommunitySwitcher community={data.community} />
          <AccountChip />
        </header>

        <main className="main">
          {data.me.viewAs && (
            <div className="viewas-bar">
              <Eye size={16} />
              <span className="grow">
                <b>{data.me.viewAs.name}</b>님이 보는 화면이에요 (보기만 가능)
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setViewAs(null);
                  window.location.assign(appUrl(`${ctx.base}/view-as`));
                }}
              >
                끝내기
              </button>
            </div>
          )}
          {data.community.status === 'pending' ? (
            <div className="page">
              <div className="card center" style={{ padding: 28 }}>
                <p className="strong" style={{ fontSize: 18 }}>
                  승인을 기다리고 있어요
                </p>
                <p className="muted mt-8">
                  '{data.community.name}' 공동체는 운영자가 확인한 뒤에 쓸 수 있어요. 승인되면 이 화면이 바로 열려요. 조금만 기다려 주세요.
                </p>
              </div>
            </div>
          ) : (
            <Outlet />
          )}
        </main>

        <nav className="tabbar">
          {mobileTabs.map((i) => (
            <NavItem key={i.to} item={i} className="tab">
              <i.icon size={22} />
              <span>{i.label}</span>
            </NavItem>
          ))}
          <NavLink to={`${base}/more`} className="tab">
            <span className="tab-icon">
              <Menu size={22} />
              {chatUnread > 0 && <span className="tab-dot" aria-label="읽지 않은 메시지" />}
            </span>
            <span>더보기</span>
          </NavLink>
        </nav>
        {reporting && <ReportModal base={base} onClose={() => setReporting(false)} />}
        {inviting && <InviteModal community={data.community} onClose={() => setInviting(false)} />}
        {install.modal}
      </div>
    </CommunityCtx.Provider>
  );
}

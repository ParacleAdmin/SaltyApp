import { Navigate, Route, Routes } from 'react-router-dom';
import { Logout, RequireAuth, homePath, useAuth } from './auth.jsx';
import { Loading } from './components/ui.jsx';
import CommunityLayout, { Gate } from './components/CommunityLayout.jsx';
import Landing from './pages/Landing.jsx';
import { CompleteSignup, EmailConfirm, FindId, ForgotPassword, Login, NaverCallback, PolicyPage, ResetPassword, Signup } from './pages/Auth.jsx';
import Start from './pages/Start.jsx';
import Join from './pages/Join.jsx';
import Checkin from './pages/Checkin.jsx';
import PublicBulletin from './pages/PublicBulletin.jsx';
import Me from './pages/Me.jsx';
import NotFound from './pages/NotFound.jsx';
import Operator from './pages/Operator.jsx';
import Home from './pages/c/Home.jsx';
import People from './pages/c/People.jsx';
import Attendance from './pages/c/Attendance.jsx';
import ServiceCheck from './pages/c/ServiceCheck.jsx';
import AttendanceStats from './pages/c/AttendanceStats.jsx';
import AttendanceSheet from './pages/c/AttendanceSheet.jsx';
import Qt from './pages/c/Qt.jsx';
import Board from './pages/c/Board.jsx';
import Sermons from './pages/c/Sermons.jsx';
import Chat from './pages/c/Chat.jsx';
import Routine from './pages/c/Routine.jsx';
import Talent from './pages/c/Talent.jsx';
import ViewAs from './pages/c/ViewAs.jsx';
import Prayers from './pages/c/Prayers.jsx';
import Calendar from './pages/c/Calendar.jsx';
import DayTimeline from './pages/c/DayTimeline.jsx';
import Bulletins from './pages/c/Bulletins.jsx';
import BulletinEdit from './pages/c/BulletinEdit.jsx';
import Members from './pages/c/Members.jsx';
import Cells from './pages/c/Cells.jsx';
import Finance from './pages/c/Finance.jsx';
import Settings from './pages/c/Settings.jsx';
import Org from './pages/c/Org.jsx';
import More from './pages/c/More.jsx';
import Notices from './pages/c/Notices.jsx';

function Root() {
  const { user, communities, ready } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Landing />;
  return <Navigate to={homePath(communities)} replace />;
}

/** 출석 통계·시트: 관리자 and those who lead a 셀 (the server's requireStaff). */
const staff = (me) => me.isAdmin || me.isLeader;

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Root />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route
        path="/signup/complete"
        element={
          <RequireAuth allowIncomplete>
            <CompleteSignup />
          </RequireAuth>
        }
      />
      <Route path="/find-id" element={<FindId />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/auth/confirm" element={<EmailConfirm />} />
      <Route path="/oauth/naver" element={<NaverCallback />} />
      <Route path="/logout" element={<Logout />} />
      <Route path="/terms" element={<PolicyPage kind="terms" />} />
      <Route path="/privacy" element={<PolicyPage kind="privacy" />} />
      <Route path="/join/:code" element={<Join />} />
      <Route path="/b/:slug" element={<PublicBulletin />} />
      <Route
        path="/start"
        element={
          <RequireAuth>
            <Start />
          </RequireAuth>
        }
      />
      <Route
        path="/checkin/:token"
        element={
          <RequireAuth>
            <Checkin />
          </RequireAuth>
        }
      />
      <Route
        path="/me"
        element={
          <RequireAuth>
            <Me />
          </RequireAuth>
        }
      />
      <Route
        path="/operator"
        element={
          <RequireAuth>
            <Operator />
          </RequireAuth>
        }
      />
      <Route
        path="/c/:cid"
        element={
          <RequireAuth>
            <CommunityLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Home />} />
        <Route path="people" element={<People />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="attendance/stats" element={<Gate allow={staff}><AttendanceStats /></Gate>} />
        <Route path="attendance/sheet" element={<Gate allow={staff}><AttendanceSheet /></Gate>} />
        <Route path="attendance/:sid" element={<ServiceCheck />} />
        <Route path="qt" element={<Qt />} />
        <Route path="board" element={<Board />} />
        <Route path="sermons" element={<Sermons />} />
        <Route path="prayers" element={<Prayers />} />
        <Route path="calendar" element={<Calendar />} />
        <Route path="day" element={<DayTimeline />} />
        <Route path="routine" element={<Routine />} />
        <Route path="talent" element={<Talent />} />
        <Route path="notices" element={<Notices />} />
        <Route path="bulletins" element={<Bulletins />} />
        <Route path="bulletins/:bid" element={<BulletinEdit />} />
        <Route path="members" element={<Gate allow={(me) => me.can.members.view}><Members /></Gate>} />
        <Route path="cells" element={<Gate allow={(me) => me.can.cells.view}><Cells /></Gate>} />
        <Route path="finance" element={<Gate allow={(me) => me.can.finance.view}><Finance /></Gate>} />
        <Route path="org" element={<Org />} />
        <Route path="access" element={<Org />} />
        <Route path="settings" element={<Settings />} />
        <Route path="chat" element={<Gate allow={(me) => me.isAdmin}><Chat /></Gate>} />
        <Route path="view-as" element={<Gate allow={(me) => me.realAdmin && !me.viewAs}><ViewAs /></Gate>} />
        <Route path="more" element={<More />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Database schema, shared by the Node server (node:sqlite) and the browser demo (sql.js). */
import { DEMO_ACCOUNTS } from './demoAccounts.js';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  username TEXT,
  birthday TEXT,
  gender TEXT,
  agreed_at TEXT,
  login_fails INTEGER NOT NULL DEFAULT 0,
  login_locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  church_name TEXT,
  kind TEXT,
  cell_label TEXT NOT NULL DEFAULT '셀',
  group_label TEXT,
  join_pick TEXT NOT NULL DEFAULT 'none',
  positions TEXT, -- 역할 list as a JSON array; NULL = the default list
  units TEXT, -- 단 list as a JSON array
  tags TEXT, -- 태그 list as a JSON array
  access TEXT, -- 권한 단계 and who sees or edits which menu, as JSON; NULL = the defaults
  invite_code TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS cell_groups (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS cells (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  leader_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  group_id INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL,
  join_open INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  birthday TEXT,
  gender TEXT,
  position TEXT,
  cell_id INTEGER REFERENCES cells(id) ON DELETE SET NULL,
  group_id INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL, -- 교구 when there is no 셀 (else the 셀's)
  memo TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  req_group_id INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL,
  req_cell_id INTEGER REFERENCES cells(id) ON DELETE SET NULL,
  requested_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_members_c ON members(community_id);

-- 사역팀 (찬양팀, 미디어팀 …): made by admins; a member can be in several. A member asks
-- to join in 내 정보 (pending = 1) and the 팀장 or an admin approves.
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  leader_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_teams_c ON teams(community_id);

CREATE TABLE IF NOT EXISTS member_teams (
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  pending INTEGER NOT NULL DEFAULT 0,
  requested_at TEXT,
  title TEXT,
  PRIMARY KEY (member_id, team_id)
);
CREATE INDEX IF NOT EXISTS idx_member_teams_team ON member_teams(team_id);

-- 단 (회장단, 총무단 …) and 태그 (회장, 총무, 군입대 …) of a member: names from the community's
-- lists (communities.units / .tags), several per member.
CREATE TABLE IF NOT EXISTS member_units (
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  PRIMARY KEY (member_id, name)
);
CREATE TABLE IF NOT EXISTS member_tags (
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  PRIMARY KEY (member_id, name)
);

-- 조직도: 칸 (사역자, 회장단, 총무단 …) in a tree, and who is in each with their 직책 (회장,
-- 총무 …), which shows as a tag. The old 단 list (communities.units / member_units) moved here.
CREATE TABLE IF NOT EXISTS org_units (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES org_units(id) ON DELETE SET NULL,
  group_id INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL, -- the 교구 whose 셀 hang under this 칸
  manages INTEGER NOT NULL DEFAULT 0, -- unused: every 칸's people look after the 교구 · 셀 below it
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS org_members (
  unit_id INTEGER NOT NULL REFERENCES org_units(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (unit_id, member_id)
);

CREATE TABLE IF NOT EXISTS memberships (
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  joined_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS service_repeats (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  weekdays TEXT NOT NULL,
  time TEXT,
  memo TEXT,
  start_date TEXT NOT NULL,
  last_date TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT,
  memo TEXT,
  checkin_token TEXT UNIQUE,
  checkin_open INTEGER NOT NULL DEFAULT 1,
  repeat_id INTEGER REFERENCES service_repeats(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_services_c ON services(community_id, date);

CREATE TABLE IF NOT EXISTS attendance (
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'manual',
  checked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (service_id, member_id)
);

CREATE TABLE IF NOT EXISTS guests (
  id INTEGER PRIMARY KEY,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS bulletins (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  blocks TEXT NOT NULL DEFAULT '[]',
  published INTEGER NOT NULL DEFAULT 0,
  slug TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS qts (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  title TEXT,
  passage TEXT,
  body TEXT,
  question TEXT,
  images TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (community_id, date)
);

CREATE TABLE IF NOT EXISTS qt_notes (
  id INTEGER PRIMARY KEY,
  qt_id INTEGER NOT NULL REFERENCES qts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  prayer TEXT,
  shared INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (qt_id, user_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  image TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- 문제 알리기: what someone ran into while using the app, for the community's admins to read.
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  image TEXT,
  page TEXT,
  device TEXT,
  status TEXT NOT NULL DEFAULT 'new', -- new · seen · done
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- 설교: posted by 교역자 and 관리자 (video link, 말씀 요약), and each member's own 설교 노트 on it (private).
CREATE TABLE IF NOT EXISTS sermons (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  passage TEXT,
  preacher TEXT,
  video_url TEXT,
  summary TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS sermons_community ON sermons (community_id, date);

CREATE TABLE IF NOT EXISTS sermon_notes (
  id INTEGER PRIMARY KEY,
  sermon_id INTEGER NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (sermon_id, user_id)
);

-- 관리자 메신저: channels and messages only the community's 관리자 use; chat_reads is how far each has read.
CREATE TABLE IF NOT EXISTS chat_channels (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  topic TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS chat_channels_community ON chat_channels (community_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  edited_at TEXT
);
CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages (channel_id, id);

CREATE TABLE IF NOT EXISTS chat_reads (
  channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_id, user_id)
);

-- 루틴: what each person does regularly (their own) and the days they checked it off.
CREATE TABLE IF NOT EXISTS routines (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
  time TEXT,
  color TEXT,
  note TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS routines_user ON routines (user_id, community_id);

CREATE TABLE IF NOT EXISTS routine_sessions (
  id INTEGER PRIMARY KEY,
  routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  seconds INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS routine_logs (
  routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  PRIMARY KEY (routine_id, date)
);

-- 달란트: each change to someone's points (+ or −); the balance is their sum.
-- kind: rule (earned by a 관리자's rule, once per rule + ref), grant (a 관리자 gave or took), send, receive.
CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS talent_tx (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL,
  rule TEXT,
  ref TEXT,
  other_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  memo TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS talent_tx_user ON talent_tx (community_id, user_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS talent_tx_rule ON talent_tx (community_id, user_id, rule, ref);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS reactions (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS prayers (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cell_id INTEGER REFERENCES cells(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'all',
  anonymous INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS prayer_marks (
  prayer_id INTEGER NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (prayer_id, user_id)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  time TEXT,                -- old free-text time ("저녁 8시"); new events use start_time/end_time
  start_time TEXT,          -- HH:MM on start_date; NULL = all-day
  end_time TEXT,            -- HH:MM on end_date
  location TEXT,
  memo TEXT,
  leaders_only INTEGER NOT NULL DEFAULT 0,
  private INTEGER NOT NULL DEFAULT 0, -- only visible to created_by
  color TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- 일정 공유 범위: who a "선택한 범위" event is shared with (교구 · 셀 · 조직도 칸 · 팀).
CREATE TABLE IF NOT EXISTS event_audience (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  PRIMARY KEY (event_id, kind, ref_id)
);

CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  year INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS finance (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  category TEXT,
  budget_id INTEGER REFERENCES budgets(id) ON DELETE SET NULL,
  memo TEXT,
  receipt TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_finance_c ON finance(community_id, date);
`;

/** Columns added after the first release: [table, column, definition]. */
const ADDED_COLUMNS = [
  ['communities', 'sermon_channel', 'TEXT'],
  ['communities', 'status', "TEXT NOT NULL DEFAULT 'active'"], // 'pending' until the operator approves a new community
  ['communities', 'talent', 'TEXT'], // 달란트: its name and how it is earned (JSON, see talent.js)
  ['routines', 'timed', 'INTEGER NOT NULL DEFAULT 0'], // 시간 측정 루틴
  ['cells', 'dual', 'INTEGER NOT NULL DEFAULT 0'], // 겸 셀: its people may keep another 셀 (총무단)
  ['members', 'also_cell_id', 'INTEGER REFERENCES cells(id) ON DELETE SET NULL'], // that 겸 셀
  ['members', 'cell_title', 'TEXT'], // 직책 in a 관리자 셀 (총무, 회계 …)
  ['members', 'cell_sort', 'INTEGER'], // order in a 관리자 셀
  ['events', 'ranged', 'INTEGER NOT NULL DEFAULT 0'], // shared with chosen 교구 · 셀 · 칸 · 팀 only (event_audience)
  ['communities', 'home_notice', 'TEXT'], // 홈 welcome card: the 관리자's message for everyone
  ['users', 'login_provider', 'TEXT'],
  ['qts', 'images', 'TEXT'],
  ['qt_notes', 'prayer', 'TEXT'],
  ['teams', 'leader_member_id', 'INTEGER REFERENCES members(id) ON DELETE SET NULL'],
  ['member_teams', 'pending', 'INTEGER NOT NULL DEFAULT 0'],
  ['member_teams', 'requested_at', 'TEXT'],
  ['member_teams', 'title', 'TEXT'],
  ['events', 'start_time', 'TEXT'],
  ['events', 'end_time', 'TEXT'],
  ['events', 'private', 'INTEGER NOT NULL DEFAULT 0'],
  // 아이디: accounts made before it was asked for have none until they finish sign-up.
  ['users', 'username', 'TEXT'],
  ['users', 'birthday', 'TEXT'],
  ['users', 'gender', 'TEXT'],
  ['users', 'agreed_at', 'TEXT'],
  ['users', 'login_fails', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'login_locked_until', 'TEXT'],
  // 교구 (an optional level above cells) and choosing a cell when joining by invite.
  // 반복 예배: services made from a weekly rule.
  ['services', 'repeat_id', 'INTEGER REFERENCES service_repeats(id) ON DELETE SET NULL'],
  ['communities', 'group_label', 'TEXT'],
  ['communities', 'join_pick', "TEXT NOT NULL DEFAULT 'none'"],
  ['communities', 'positions', 'TEXT'],
  ['communities', 'units', 'TEXT'],
  ['members', 'group_id', 'INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL'],
  ['communities', 'tags', 'TEXT'],
  ['communities', 'access', 'TEXT'],
  ['org_units', 'group_id', 'INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL'],
  ['org_members', 'sort', 'INTEGER NOT NULL DEFAULT 0'],
  ['cells', 'group_id', 'INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL'],
  ['cells', 'join_open', 'INTEGER NOT NULL DEFAULT 1'],
  ['members', 'req_group_id', 'INTEGER REFERENCES cell_groups(id) ON DELETE SET NULL'],
  ['members', 'req_cell_id', 'INTEGER REFERENCES cells(id) ON DELETE SET NULL'],
  ['members', 'requested_at', 'TEXT'],
  // 부셀장: the 셀 they are 부셀장 of, counted only while they are in it.
  ['members', 'deputy_cell_id', 'INTEGER REFERENCES cells(id) ON DELETE SET NULL'],
  // 기도제목 for someone on the 명부, written by their leader (user_id stays the writer).
  ['prayers', 'member_id', 'INTEGER REFERENCES members(id) ON DELETE SET NULL'],
  // 공동체 전체 기도제목 wait for a 관리자 or 교역자 (0 = waiting).
  ['prayers', 'approved', 'INTEGER NOT NULL DEFAULT 1'],
  // 근황 written with a 기도제목 for someone from 출석.
  ['prayers', 'news', 'TEXT'],
  // 관리자 메신저: pictures sent with a message (JSON list of addresses).
  ['chat_messages', 'images', 'TEXT'],
  // Unused since every 칸 looks after what is below it (see access.js managedCells); kept to match the DB.
  ['org_units', 'manages', 'INTEGER NOT NULL DEFAULT 0'],
  // Joining as 교역자, or into a 교구's 총무단 (the 칸 linked to it), waiting for approval.
  ['members', 'req_pastor', 'INTEGER NOT NULL DEFAULT 0'],
  ['members', 'req_unit_id', 'INTEGER REFERENCES org_units(id) ON DELETE SET NULL'],
];

/** Brings an existing database up to date. `q` is the db.js helper (Node or browser). */
export async function migrate(q) {
  for (const [table, column, def] of ADDED_COLUMNS) {
    if (!(await q.all(`PRAGMA table_info(${table})`)).some((c) => c.name === column)) {
      await q.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
    }
  }
  await q.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)');
  // 단 became the 조직도: each community's 단 turn into top 칸, keeping who was in them.
  for (const c of await q.all("SELECT id, units FROM communities WHERE units IS NOT NULL AND units <> '[]'")) {
    let names = [];
    try {
      names = JSON.parse(c.units) || [];
    } catch {
      names = [];
    }
    for (const [i, name] of names.entries()) {
      const { id } = await q.run('INSERT INTO org_units (community_id, name, sort) VALUES (?, ?, ?)', c.id, name, i);
      await q.run(
        'INSERT INTO org_members (unit_id, member_id) SELECT ?, mu.member_id FROM member_units mu JOIN members m ON m.id = mu.member_id WHERE m.community_id = ? AND mu.name = ?',
        id,
        c.id,
        name,
      );
    }
    await q.run('UPDATE communities SET units = NULL WHERE id = ?', c.id);
  }
  await q.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_services_repeat ON services(repeat_id, date)');
  // The 역할 사역자 became 교역자 (as supabase/migrations/20261226000000_pastor.sql).
  await q.run("UPDATE members SET position = '교역자' WHERE position = '사역자'");
  await q.run(
    "UPDATE communities SET positions = replace(positions, '\"사역자\"', '\"교역자\"') WHERE positions IS NOT NULL AND positions NOT LIKE '%\"교역자\"%'",
  );
  // Demo data seeded before usernames existed.
  for (const a of DEMO_ACCOUNTS) {
    if (await q.get('SELECT 1 AS x FROM users WHERE username = ?', a.username)) continue;
    await q.run('UPDATE users SET username = ? WHERE email = ? AND username IS NULL', a.username, a.email);
  }
}

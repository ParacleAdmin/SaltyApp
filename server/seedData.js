/**
 * Demo data, used by `npm run seed` (server/seed.js) and by the browser demo on first visit.
 *
 * Creates one community ("소금교회 청년부") with cells, a roster, ~10 weeks of attendance,
 * Q.T, board posts, prayer requests, events, a published bulletin and finance records.
 *
 * Demo accounts (local test data only):
 *   관리자   demo@saltybank.test    / demo1234
 *   셀 리더  leader@saltybank.test  / demo1234
 *   구성원   member@saltybank.test  / demo1234
 */
import { q, tx } from './db.js';
import { hashPassword } from './platform.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demoAccounts.js';
import { addDays, localDate, randomCode, randomToken, weekdayOf } from './util.js';

export { DEMO_ACCOUNTS, DEMO_PASSWORD };

/** Creates the demo community. Returns false when it already exists. */
export async function seedDemo() {
  if (await q.get("SELECT 1 FROM users WHERE email = 'demo@saltybank.test'")) return false;
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const today = localDate();
  const since = addDays(today, -150) + ' 09:00:00';

  await tx(async () => {
    const user = async (email, name, phone) => {
      const username = DEMO_ACCOUNTS.find((a) => a.email === email).username;
      return (await q.run(
        'INSERT INTO users (email, username, password_hash, name, phone, agreed_at) VALUES (?, ?, ?, ?, ?, ?)',
        email,
        username,
        passwordHash,
        name,
        phone,
        since,
      )).id;
    };
    const adminId = await user('demo@saltybank.test', '김사랑', '010-1000-0001');
    const leaderId = await user('leader@saltybank.test', '이믿음', '010-1000-0002');
    const memberId = await user('member@saltybank.test', '박소망', '010-1000-0003');

    const cid = (await q.run(
      "INSERT INTO communities (name, church_name, kind, cell_label, invite_code, created_by) VALUES ('청년부', '소금교회', '청년부', '셀', ?, ?)",
      randomCode(6),
      adminId,
    )).id;

    const cells = [];
    for (const [i, name] of ['사랑셀', '희락셀', '화평셀', '오래참음셀'].entries()) {
      cells.push((await q.run('INSERT INTO cells (community_id, name, sort, created_at) VALUES (?, ?, ?, ?)', cid, name, i + 1, since)).id);
    }

    const names = [
      ['김사랑', '교역자', null, '010-1000-0001', adminId],
      ['이믿음', '리더', 0, '010-1000-0002', leaderId],
      ['박소망', '청년', 0, '010-1000-0003', memberId],
      ['최은혜', '리더', 1],
      ['정기쁨', '리더', 2],
      ['한평안', '리더', 3],
      ['윤온유', '청년', 0],
      ['강충성', '청년', 0],
      ['서절제', '청년', 0],
      ['조양선', '청년', 1],
      ['임자비', '청년', 1],
      ['오하늘', '청년', 1],
      ['신바다', '청년', 1],
      ['배다솜', '청년', 2],
      ['홍가람', '청년', 2],
      ['문한결', '청년', 2],
      ['유새벽', '새가족', 2],
      ['장누리', '청년', 3],
      ['권하람', '청년', 3],
      ['송이슬', '청년', 3],
      ['안별', '청년', 3],
      ['고은빛', '새가족', 3],
    ];
    const memberIds = [];
    for (const [i, [name, position, cellIdx, phone, userId]] of names.entries()) {
      const month = String((i % 12) + 1).padStart(2, '0');
      const day = String(((i * 7) % 27) + 1).padStart(2, '0');
      // Give one person a birthday this week so the home screen shows it.
      const birthday = i === 6 ? `1999-${addDays(today, 3).slice(5)}` : `199${i % 10}-${month}-${day}`;
      memberIds.push((await q.run(
        `INSERT INTO members (community_id, name, phone, birthday, gender, position, cell_id, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cid,
        name,
        phone || `010-${2000 + i}-${String(1000 + i * 37).slice(-4)}`,
        birthday,
        i % 2 ? '여' : '남',
        position,
        cellIdx == null ? null : cells[cellIdx],
        userId || null,
        since,
      )).id);
    }
    // Cell leaders: 이믿음 → 사랑셀, 최은혜 → 희락셀, 정기쁨 → 화평셀, 한평안 → 오래참음셀
    for (const [ci, mi] of [1, 3, 4, 5].entries()) await q.run('UPDATE cells SET leader_member_id = ? WHERE id = ?', memberIds[mi], cells[ci]);

    await q.run("INSERT INTO memberships (community_id, user_id, role, member_id) VALUES (?, ?, 'admin', ?)", cid, adminId, memberIds[0]);
    await q.run("INSERT INTO memberships (community_id, user_id, role, member_id) VALUES (?, ?, 'member', ?)", cid, leaderId, memberIds[1]);
    await q.run("INSERT INTO memberships (community_id, user_id, role, member_id) VALUES (?, ?, 'member', ?)", cid, memberId, memberIds[2]);

    // Sundays over the last 10 weeks, plus today's service if today is not Sunday.
    const lastSunday = addDays(today, -weekdayOf(today));
    const sundays = Array.from({ length: 10 }, (_, i) => addDays(lastSunday, -7 * (9 - i)));
    // Habits: most come often; two drift away over the last weeks (long-absence demo).
    const habit = memberIds.map((_, i) => (i === 17 || i === 20 ? 'fading' : i % 5 === 0 ? 0.65 : 0.88));
    for (const [si, date] of sundays.entries()) {
      const sid = (await q.run(
        "INSERT INTO services (community_id, title, date, time, checkin_token, created_by) VALUES (?, '주일 예배', ?, '13:30', ?, ?)",
        cid,
        date,
        randomToken(12),
        adminId,
      )).id;
      if (date === today) continue; // leave today's service for live checking
      for (const [i, mid] of memberIds.entries()) {
        const h = habit[i];
        const p = h === 'fading' ? (si < 5 ? 0.85 : 0) : h;
        const r = rand();
        const status = r < p ? (rand() < 0.1 ? 'late' : rand() < 0.06 ? 'online' : 'present') : rand() < 0.15 ? 'cell' : 'absent';
        await q.run('INSERT INTO attendance (service_id, member_id, status, checked_by) VALUES (?, ?, ?, ?)', sid, mid, status, adminId);
      }
      if (si % 3 === 1)
        await q.run('INSERT INTO guests (service_id, name, note) VALUES (?, ?, ?)', sid, pick(['김새롬', '이다온', '박하랑']), '친구 초대');
    }
    if (!sundays.includes(today)) {
      await q.run(
        "INSERT INTO services (community_id, title, date, time, checkin_token, created_by) VALUES (?, '청년 기도회', ?, '20:00', ?, ?)",
        cid,
        today,
        randomToken(12),
        adminId,
      );
    }

    // Q.T: today and the 4 previous days.
    const qts = [
      [
        '마태복음 5:13-16',
        '세상의 소금과 빛',
        '너희는 세상의 소금이니 소금이 만일 그 맛을 잃으면 무엇으로 짜게 하리요 후에는 아무 쓸 데 없어 다만 밖에 버려져 사람에게 밟힐 뿐이니라\n너희는 세상의 빛이라 산 위에 있는 동네가 숨겨지지 못할 것이요',
        '오늘 내가 맛을 내야 할 자리는 어디인가요?',
      ],
      [
        '시편 23:1-6',
        '나의 목자',
        '여호와는 나의 목자시니 내게 부족함이 없으리로다\n그가 나를 푸른 풀밭에 누이시며 쉴 만한 물 가로 인도하시는도다',
        '요즘 나를 쉬게 하시는 하나님의 손길을 어디에서 느꼈나요?',
      ],
      [
        '요한복음 15:1-8',
        '포도나무와 가지',
        '나는 참포도나무요 내 아버지는 농부라\n내 안에 거하라 나도 너희 안에 거하리라',
        '주님 안에 거한다는 것은 내 일상에서 어떤 모습일까요?',
      ],
      [
        '빌립보서 4:4-7',
        '항상 기뻐하라',
        '주 안에서 항상 기뻐하라 내가 다시 말하노니 기뻐하라\n아무 것도 염려하지 말고 다만 모든 일에 기도와 간구로',
        '염려 대신 기도로 맡길 것은 무엇인가요?',
      ],
      [
        '로마서 12:9-13',
        '사랑에는 거짓이 없나니',
        '사랑에는 거짓이 없나니 악을 미워하고 선에 속하라\n형제를 사랑하여 서로 우애하고 존경하기를 서로 먼저 하며',
        '이번 주 먼저 존경을 표현할 사람은 누구인가요?',
      ],
    ];
    for (const [i, [passage, title, body, question]] of qts.entries()) {
      const qid = (await q.run(
        'INSERT INTO qts (community_id, date, title, passage, body, question, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        cid,
        addDays(today, -i),
        title,
        passage,
        body,
        question,
        adminId,
      )).id;
      if (i > 0) {
        await q.run(
          'INSERT INTO qt_notes (qt_id, user_id, body) VALUES (?, ?, ?)',
          qid,
          leaderId,
          '말씀을 붙들고 하루를 시작합니다. 작은 순종부터 해 보려고 해요.',
        );
        await q.run(
          'INSERT INTO qt_notes (qt_id, user_id, body) VALUES (?, ?, ?)',
          qid,
          adminId,
          '함께 묵상해 주셔서 감사해요. 오늘도 주님 안에서 평안하길!',
        );
      } else {
        await q.run(
          'INSERT INTO qt_notes (qt_id, user_id, body) VALUES (?, ?, ?)',
          qid,
          leaderId,
          '회사에서 내가 소금이 되어야 할 자리를 생각해 봤어요. 불평 대신 감사를 먼저 말하기!',
        );
      }
    }

    // Board
    const p1 = (await q.run(
      'INSERT INTO posts (community_id, user_id, body) VALUES (?, ?, ?)',
      cid,
      adminId,
      '이번 주 주보 올라갔어요! 다음 달 수련회 신청도 곧 시작합니다. 많이 기도해 주세요 🙏',
    )).id;
    const p2 = (await q.run(
      'INSERT INTO posts (community_id, user_id, body) VALUES (?, ?, ?)',
      cid,
      leaderId,
      '사랑셀 모임 너무 은혜로웠어요. 다들 이번 주도 힘내요!',
    )).id;
    await q.run('INSERT INTO comments (post_id, user_id, body) VALUES (?, ?, ?)', p2, memberId, '아멘! 다음 모임도 기대돼요');
    await q.run('INSERT INTO reactions (post_id, user_id) VALUES (?, ?)', p1, leaderId);
    await q.run('INSERT INTO reactions (post_id, user_id) VALUES (?, ?)', p1, memberId);
    await q.run('INSERT INTO reactions (post_id, user_id) VALUES (?, ?)', p2, adminId);

    // Prayers
    const pr1 = (await q.run(
      "INSERT INTO prayers (community_id, user_id, cell_id, body, scope) VALUES (?, ?, ?, ?, 'all')",
      cid,
      memberId,
      cells[0],
      '이직 준비 중이에요. 주님이 인도하시는 길로 가도록 기도 부탁드려요.',
    )).id;
    await q.run(
      "INSERT INTO prayers (community_id, user_id, cell_id, body, scope) VALUES (?, ?, ?, ?, 'cell')",
      cid,
      leaderId,
      cells[0],
      '셀 모임이 서로를 깊이 알아가는 시간이 되도록.',
    );
    await q.run(
      "INSERT INTO prayers (community_id, user_id, cell_id, body, scope, anonymous) VALUES (?, ?, ?, ?, 'all', 1)",
      cid,
      leaderId,
      cells[0],
      '가족의 건강을 위해 기도해 주세요.',
    );
    await q.run('INSERT INTO prayer_marks (prayer_id, user_id) VALUES (?, ?)', pr1, adminId);
    await q.run('INSERT INTO prayer_marks (prayer_id, user_id) VALUES (?, ?)', pr1, leaderId);

    // Events: [title, start, end, start_time, end_time, location, color, leaders_only, private]
    const events = [
      ['청년부 수련회', addDays(today, 12), addDays(today, 14), '14:00', '15:00', '양평 수양관', '#e8890c', 0, 0],
      ['새가족 환영회', addDays(today, 5), addDays(today, 5), '15:00', '16:30', '교육관 2층', '#12a37f', 0, 0],
      ['리더 모임', addDays(today, 2), addDays(today, 2), '20:00', '21:30', '카페 소금', '#7c5cf0', 1, 0],
      ['교회 대청소', addDays(today, 1), addDays(today, 1), null, null, '본당 · 교육관', '#1798b5', 0, 0],
      ['설교 준비', today, today, '09:00', '11:30', '사무실', '#e5484d', 0, 1],
      ['임원 점심 모임', today, today, '12:30', '13:30', '교회 앞 식당', '#12a37f', 1, 0],
      ['찬양팀 연습', today, today, '18:30', '19:50', '본당', '#e8890c', 0, 0],
      ['중보기도 모임', today, today, '19:00', '19:50', '기도실', '#7c5cf0', 0, 0],
      ['청년 기도회', today, today, '20:00', '21:30', '본당', '#2b6cee', 0, 0],
    ];
    for (const [title, start, end, st, et, location, color, leadersOnly, isPrivate] of events) {
      await q.run(
        `INSERT INTO events (community_id, title, start_date, end_date, start_time, end_time, location, color, leaders_only, private, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cid,
        title,
        start,
        end,
        st,
        et,
        location,
        color,
        leadersOnly,
        isPrivate,
        adminId,
      );
    }

    // Bulletin
    const blocks = [
      {
        id: 'b1',
        type: 'sermon',
        title: '말씀',
        sermonTitle: '세상의 소금과 빛',
        preacher: '김사랑 전도사',
        reference: '마태복음 5:13-16',
      },
      { id: 'b2', type: 'scripture', title: '본문 말씀', reference: '마태복음 5:13-16', text: qts[0][2] },
      {
        id: 'b3',
        type: 'order',
        title: '예배 순서',
        items: [
          { label: '찬양', person: '찬양팀' },
          { label: '대표기도', person: '최은혜' },
          { label: '성경봉독', person: '정기쁨' },
          { label: '설교', person: '김사랑 전도사' },
          { label: '봉헌기도', person: '한평안' },
          { label: '광고', person: '이믿음' },
        ],
      },
      {
        id: 'b4',
        type: 'songs',
        title: '찬양 콘티',
        items: [
          { title: '주님의 손으로', key: 'G', note: '' },
          { title: '세상의 소금', key: 'A', note: '후렴 2번 반복' },
          { title: '은혜 아니면', key: 'D', note: '' },
        ],
      },
      {
        id: 'b5',
        type: 'notice',
        title: '광고',
        items: [
          '청년부 수련회 신청을 받습니다. 셀 리더에게 신청해 주세요.',
          '새가족 환영회가 있습니다. 예배 후 교육관 2층으로 모여 주세요.',
        ],
      },
    ];
    await q.run(
      'INSERT INTO bulletins (community_id, title, date, blocks, published, slug, created_by) VALUES (?, ?, ?, ?, 1, ?, ?)',
      cid,
      '주일 예배',
      sundays[sundays.length - 1],
      JSON.stringify(blocks),
      randomToken(9),
      adminId,
    );

    // Finance
    const year = Number(today.slice(0, 4));
    const b1 = (await q.run('INSERT INTO budgets (community_id, name, amount, year) VALUES (?, ?, ?, ?)', cid, '간식비', 600000, year)).id;
    const b2 = (await q.run('INSERT INTO budgets (community_id, name, amount, year) VALUES (?, ?, ?, ?)', cid, '수련회', 2000000, year)).id;
    const fin = async (type, date, amount, category, budget, memo) =>
      await q.run(
        'INSERT INTO finance (community_id, type, date, amount, category, budget_id, memo, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        cid,
        type,
        date,
        amount,
        category,
        budget,
        memo,
        adminId,
      );
    await fin('income', addDays(today, -20), 450000, '회비', null, '11월 청년부 회비');
    await fin('income', addDays(today, -6), 300000, '후원', null, '수련회 후원');
    await fin('expense', addDays(today, -13), 86000, '간식', b1, '주일 간식');
    await fin('expense', addDays(today, -6), 92000, '간식', b1, '주일 간식');
    await fin('expense', addDays(today, -3), 500000, '행사', b2, '수련회 장소 예약금');
    await fin('expense', addDays(today, -1), 38000, '교재', null, '큐티 책');
  });

  return true;
}

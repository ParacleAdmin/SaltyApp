/**
 * Demo accounts created by seedData.js. Kept free of imports so the browser demo's
 * quick-login buttons can use the list without pulling in the backend.
 * These are throwaway test accounts that only exist in the demo data.
 */
export const DEMO_PASSWORD = 'demo1234';
export const DEMO_ACCOUNTS = [
  { role: '관리자', username: 'demo', email: 'demo@saltybank.test', desc: '모든 메뉴 · 재정 · 설정' },
  { role: '셀 리더', username: 'leader', email: 'leader@saltybank.test', desc: '담당 셀 출석 체크' },
  { role: '구성원', username: 'member', email: 'member@saltybank.test', desc: '큐티 · 나눔 · 내 출석' },
];

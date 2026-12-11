/** 역할 보기: the member a 관리자 is looking at the app as (kept per browser tab), sent with every request. */
const KEY = 'sb:viewAs';

export const viewAs = () => sessionStorage.getItem(KEY) || '';

export function setViewAs(id) {
  if (id) sessionStorage.setItem(KEY, String(id));
  else sessionStorage.removeItem(KEY);
}

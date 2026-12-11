/**
 * In-browser backend for the GitHub Pages demo: runs the real server/ routes against
 * sql.js. The frontend's api() calls demoRequest() instead of fetch() in the demo build.
 */
import { createApi } from '../../server/api.js';
import { seedDemo } from '../../server/seedData.js';
import { persistSoon, resetDemoData, syncFromOtherWindows } from './db.js';

import { viewAs } from '../viewAs.js';

const SID_KEY = 'sb:demo:sid';
const api = createApi();

const ready = (async () => {
  if (await seedDemo()) persistSoon();
})();

function makeRes(resolve) {
  return {
    statusCode: 200,
    cookies: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      resolve({ status: this.statusCode, data, cookies: this.cookies });
      return this;
    },
    cookie(name, value) {
      this.cookies[name] = value;
      return this;
    },
    clearCookie(name) {
      this.cookies[name] = null;
      return this;
    },
  };
}

// One request at a time: the routes await between queries, and a request running
// in the middle of another one's transaction would see (or roll back) its writes.
let queue = Promise.resolve();
export function demoRequest(path, options) {
  const result = queue.then(() => handle(path, options));
  queue = result.catch(() => {});
  return result;
}

async function handle(path, { method = 'GET', body } = {}) {
  await ready;
  await syncFromOtherWindows();
  const url = new URL(path, 'http://demo.local');
  const sid = localStorage.getItem(SID_KEY);
  const req = {
    method,
    url: path,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    body: body === undefined ? {} : JSON.parse(JSON.stringify(body)),
    headers: { cookie: sid ? `sid=${encodeURIComponent(sid)}` : '', ...(viewAs() ? { 'x-view-as': viewAs() } : {}) },
    params: {},
  };
  const result = await new Promise((resolve) => {
    api(req, makeRes(resolve), (err) =>
      resolve({ status: err?.status || 404, data: { error: err?.message || '요청한 주소를 찾을 수 없어요.' }, cookies: {} }),
    );
  });
  if ('sid' in result.cookies) {
    if (result.cookies.sid) localStorage.setItem(SID_KEY, result.cookies.sid);
    else localStorage.removeItem(SID_KEY);
  }
  if (method !== 'GET') persistSoon();
  return result;
}

/** Wipes the demo data in this browser; the next load starts from fresh demo data. */
export async function resetDemo() {
  localStorage.removeItem(SID_KEY);
  await resetDemoData();
}

/**
 * Entry of the Supabase Edge Function "api": turns a fetch Request into the request/response
 * objects the server/ routes expect (see src/demo/express.js) and back.
 * Built into supabase/functions/api/app.js by `npm run build:api`.
 */
import { createApi } from '../api.js';

const api = createApi();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-view-as',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const json = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

export async function handle(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  // The function sees /api/... (or /functions/v1/api/... when called locally).
  const path = url.pathname.replace(/^(\/functions\/v1)?\/api(?=\/|$)/, '') || '/';

  let body = {};
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const text = await request.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        return json(400, { error: '요청 형식이 올바르지 않아요.' });
      }
    }
  }

  const req = {
    method: request.method,
    url: path + url.search,
    path,
    query: Object.fromEntries(url.searchParams),
    body,
    headers: Object.fromEntries(request.headers),
    params: {},
  };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        resolve(json(this.statusCode, data));
        return this;
      },
      cookie() {
        return this;
      },
      clearCookie() {
        return this;
      },
    };
    api(req, res, (err) => {
      if (err) console.error(err);
      resolve(json(err?.status || 500, { error: '서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' }));
    });
  });
}

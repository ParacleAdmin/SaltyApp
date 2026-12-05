/** Reads an environment variable on Deno (Supabase Edge Functions) or Node (local tests). */
export const env = (name) => globalThis.Deno?.env.get(name) ?? globalThis.process?.env[name];

/**
 * The project's 'secret' (service role) or 'publishable' (anon) API key. Functions get the new
 * keys as JSON maps (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS) and the legacy JWT keys
 * as SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY, which a project can turn off.
 */
export function supabaseKey(kind) {
  const [map, legacy] = kind === 'secret' ? ['SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'] : ['SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'];
  try {
    const keys = JSON.parse(env(map) || '{}');
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return key;
  } catch {
    /* not JSON: use the legacy key */
  }
  return env(legacy);
}

/** Headers that call Supabase services (Storage, the Auth admin API) as the service role. */
export function serviceHeaders() {
  const key = supabaseKey('secret');
  // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys only in apikey.
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

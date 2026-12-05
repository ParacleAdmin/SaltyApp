/**
 * Supabase client for the Supabase build (`--mode supabase`). Only loaded in that build:
 * lib.js and account.js import it dynamically behind IS_SUPABASE.
 */
import { createClient } from '@supabase/supabase-js';
import { ApiError, SUPABASE_KEY, SUPABASE_URL } from './lib.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** The current access token, refreshed when needed; null when logged out. */
export async function accessToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

const MESSAGES = {
  invalid_credentials: [401, '이메일 또는 비밀번호가 맞지 않아요.'],
  email_not_confirmed: [403, '이메일 인증을 먼저 마쳐 주세요. 가입할 때 받은 메일(스팸함 포함)의 링크를 눌러 주세요.'],
  user_already_exists: [409, '이미 가입된 이메일이에요. 로그인해 주세요.'],
  email_exists: [409, '이미 가입된 이메일이에요. 로그인해 주세요.'],
  weak_password: [400, '비밀번호가 너무 쉬워요. 영문과 숫자를 섞어 8자 이상으로 정해 주세요.'],
  same_password: [400, '지금 쓰는 비밀번호와 다른 비밀번호를 정해 주세요.'],
  over_email_send_rate_limit: [429, '메일을 너무 자주 보냈어요. 잠시 후 다시 시도해 주세요.'],
  over_request_rate_limit: [429, '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.'],
  email_address_invalid: [400, '이메일 주소를 확인해 주세요.'],
  signup_disabled: [403, '지금은 회원가입을 받지 않아요.'],
  // The project still sends mail with Supabase's built-in service, which only mails its own team.
  email_address_not_authorized: [503, '지금은 이 주소로 메일을 보낼 수 없어요. 관리자에게 문의해 주세요.'],
  otp_expired: [400, '링크가 만료되었거나 이미 사용되었어요. 다시 받아 주세요.'],
  email_provider_disabled: [403, '지금은 이메일 가입을 받지 않아요.'],
  provider_disabled: [403, '이 로그인 방법은 아직 준비되지 않았어요.'],
  validation_failed: [400, '입력한 내용을 확인해 주세요.'],
  user_banned: [403, '사용이 중지된 계정이에요. 관리자에게 문의해 주세요.'],
};

/** Supabase Auth error → ApiError with a Korean message; `code` keeps Supabase's error code. */
export function authError(error) {
  const [status, message] = MESSAGES[error?.code] || [error?.status || 400, '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'];
  return Object.assign(new ApiError(status, message), { code: error?.code });
}

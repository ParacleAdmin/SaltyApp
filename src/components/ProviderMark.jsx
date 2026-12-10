import { Mail } from 'lucide-react';

export const PROVIDER_NAMES = { email: '이메일', google: '구글', kakao: '카카오', naver: '네이버', apple: '애플' };

export function SocialIcon({ provider }) {
  if (provider === 'kakao')
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#000"
          d="M12 3.2c-5.3 0-9.6 3.4-9.6 7.6 0 2.7 1.8 5.1 4.5 6.4-.2.7-.7 2.6-.8 3-.1.5.2.5.4.4.2-.1 2.6-1.8 3.7-2.5.6.1 1.2.1 1.8.1 5.3 0 9.6-3.4 9.6-7.6S17.3 3.2 12 3.2z"
        />
      </svg>
    );
  if (provider === 'naver')
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#fff" d="M14.9 12.4 8.8 3.6H3.6v16.8h5.5v-8.8l6.1 8.8h5.2V3.6h-5.5z" />
      </svg>
    );
  if (provider === 'google')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#fff"
        d="M16.4 12.7c0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.3.8 1.4 0 2.3-1.2 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.8-1.1-2.8-4.1zM13.9 5.2c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z"
      />
    </svg>
  );
}

/** The brand's mark for how someone signs in (Naver, Kakao, Google, Apple), a mail icon for e-mail. */
export function ProviderMark({ provider, size = 20 }) {
  if (!provider) return null;
  return (
    <span className={`provider-mark provider-${provider}`} style={{ width: size, height: size }} title={`${PROVIDER_NAMES[provider] || provider} 인증`}>
      {provider === 'email' ? <Mail size={Math.round(size * 0.62)} /> : <SocialIcon provider={provider} />}
    </span>
  );
}

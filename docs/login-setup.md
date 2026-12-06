# 로그인 설정 가이드 (이메일 인증 · 비밀번호 찾기 · 소셜 로그인)

앱 코드는 준비되어 있고, 아래는 **각 서비스의 계정이 있어야 하는 설정**입니다. 하나씩 켤 때마다 로그인 화면에 버튼이 저절로 나타납니다 (최대 1분).

이 프로젝트에서 쓰는 주소

| 이름 | 값 |
| --- | --- |
| 앱 주소 | `https://paracleadmin.github.io/SaltyApp/` |
| Supabase 콜백 (Google · 카카오 · Apple) | `https://pcwygwkpjtjoxrkkkueo.supabase.co/auth/v1/callback` |
| 네이버 콜백 | `https://paracleadmin.github.io/SaltyApp/oauth/naver` |
| Supabase 대시보드 | https://supabase.com/dashboard/project/pcwygwkpjtjoxrkkkueo |

비밀번호 · Client Secret · 앱 비밀번호 같은 **비밀 값은 대시보드에 직접 입력**하고, 채팅이나 저장소에는 올리지 마세요. Client ID는 공개되어도 괜찮습니다.

---

## 1. 메일 발송 (SMTP) — 이메일 인증 · 비밀번호 찾기에 필요

Supabase 기본 메일은 프로젝트 팀원에게만 보내지기 때문에, 다른 사람에게 인증 메일·비밀번호 찾기 메일을 보내려면 메일 서비스를 연결해야 합니다. 처음에는 **Gmail** 이 가장 간단합니다 (하루 약 500통).

1. 보낼 Gmail 계정에서 **2단계 인증**을 켭니다 → https://myaccount.google.com/security
2. **앱 비밀번호**를 만듭니다 → https://myaccount.google.com/apppasswords (이름: SaltyApp). 16자리 비밀번호가 나옵니다.
3. Supabase 대시보드 → **Authentication → Emails → SMTP Settings** → Enable custom SMTP
   - Sender email: 그 Gmail 주소 / Sender name: `SaltyApp`
   - Host: `smtp.gmail.com` / Port: `465`
   - Username: 그 Gmail 주소 / Password: 2번의 앱 비밀번호
4. **Authentication → Rate Limits** 에서 시간당 메일 수(기본 30)를 필요하면 늘립니다.
5. **Authentication → Sign In / Providers → Email → Confirm email** 을 다시 **켭니다.**
6. 끝나면 알려 주세요. 한국어 메일 템플릿(`supabase/templates/`)을 올립니다 (`npx supabase@3 config push`). 무료 플랜은 SMTP를 연결해야 템플릿을 바꿀 수 있어서 그 전에는 영어 기본 메일이 갑니다. 링크는 어느 쪽이든 동작합니다.

> 나중에 사람이 많아지면 Resend · Brevo 같은 메일 서비스와 교회 도메인으로 바꾸는 것을 권합니다 (스팸함에 덜 들어감).

---

## 2. Google 로그인

1. https://console.cloud.google.com → 새 프로젝트 (이름: SaltyApp)
2. **Google 인증 플랫폼(OAuth 동의 화면)** → 시작하기
   - 앱 이름 `SaltyApp`, 사용자 지원 이메일, 대상 **외부**, 연락처 이메일
3. **클라이언트 → 클라이언트 만들기** → 애플리케이션 유형 **웹 애플리케이션**
   - 승인된 JavaScript 원본: `https://paracleadmin.github.io`
   - 승인된 리디렉션 URI: `https://pcwygwkpjtjoxrkkkueo.supabase.co/auth/v1/callback`
   - 만들면 나오는 **클라이언트 ID / 클라이언트 보안 비밀**을 복사 (보안 비밀은 이 창에서만 보이니 창을 닫기 전에 4번을 하세요)
4. Supabase → **Authentication → Sign In / Providers → Google** → Enable, Client ID와 Client Secret 붙여넣기 → Save
5. **브랜딩** → 앱 도메인 (게시하려면 필요해요. 로고는 올리지 마세요: 올리면 Google 심사가 필요해요)
   - 애플리케이션 홈페이지: `https://paracleadmin.github.io/SaltyApp/`
   - 개인정보처리방침 링크: `https://paracleadmin.github.io/SaltyApp/privacy/`
   - 서비스 약관 링크: `https://paracleadmin.github.io/SaltyApp/terms/`
6. **대상 → 앱 게시** (게시하지 않으면 테스트 사용자로 등록한 사람만 로그인할 수 있어요. 기본 정보만 받기 때문에 심사 없이 바로 게시돼요)

---

## 3. 카카오 로그인

1. https://developers.kakao.com → 내 애플리케이션 → **애플리케이션 추가** (앱 이름 `SaltyApp`)
2. **앱 키**의 **REST API 키**가 Client ID 입니다.
3. **플랫폼 → Web** 사이트 도메인: `https://paracleadmin.github.io`
4. **카카오 로그인** → 활성화 **ON**, Redirect URI: `https://pcwygwkpjtjoxrkkkueo.supabase.co/auth/v1/callback`
5. **카카오 로그인 → 보안 → Client Secret** 코드 생성, 활성화 상태 **사용함**
6. **동의항목**: 닉네임(필수), 프로필 사진(선택), **카카오계정(이메일)** — 이메일은 **비즈 앱**이어야 받을 수 있습니다.
   앱 설정 → 비즈니스에서 **개인 개발자 비즈 앱 전환**을 하면 됩니다 (사업자 등록 없이 가능). 이메일을 받지 못하면 앱이 가입을 막고 이유를 안내합니다.
7. Supabase → **Kakao** → Enable, Client ID = REST API 키, Client Secret = 5번 값 → Save

(카카오 개발자 사이트의 메뉴 이름은 조금씩 바뀔 수 있어요.)

---

## 4. 네이버 로그인

네이버는 Supabase가 직접 지원하지 않아서, 앱 서버(Edge Function `api`)가 처리합니다.

1. https://developers.naver.com → Application → **애플리케이션 등록**
   - 애플리케이션 이름: `SaltyApp`
   - 사용 API: **네이버 로그인** — 제공 정보: **이메일 주소(필수)**, 이름(또는 별명), 휴대전화번호(선택)
   - 로그인 오픈 API 서비스 환경: **PC 웹**
     - 서비스 URL: `https://paracleadmin.github.io`
     - 네이버 로그인 Callback URL: `https://paracleadmin.github.io/SaltyApp/oauth/naver` (로컬 시험용으로 `http://localhost:5173/SaltyApp/oauth/naver` 도 추가)
2. 등록하면 나오는 **Client ID / Client Secret** 을 Supabase 대시보드 → **Edge Functions → Secrets** 에 추가
   - `NAVER_CLIENT_ID` = Client ID
   - `NAVER_CLIENT_SECRET` = Client Secret
3. 처음에는 "개발 중" 상태라 **멤버관리**에 등록한 네이버 아이디만 로그인할 수 있습니다. 모두가 쓰려면 **검수 요청**을 해서 승인을 받아야 합니다 (서비스 화면 캡처 등 필요).

같은 이메일로 이미 가입한 계정이 있으면 네이버 로그인은 그 계정으로 들어갑니다.

---

## 5. Apple 로그인

**Apple Developer Program (연 $99)** 가입이 필요합니다. 비용이 들기 때문에 꼭 필요할 때 켜는 것을 권합니다.

1. https://developer.apple.com/account → Certificates, Identifiers & Profiles
2. **Identifiers → App IDs** 에 Sign in with Apple 을 켠 App ID 를 만들고,
   **Services IDs** 를 하나 만듭니다 (예: `io.github.paracleadmin.saltyapp`). Sign in with Apple → Configure
   - Domains: `pcwygwkpjtjoxrkkkueo.supabase.co`
   - Return URLs: `https://pcwygwkpjtjoxrkkkueo.supabase.co/auth/v1/callback`
3. **Keys** 에서 Sign in with Apple 키를 만들고 `.p8` 파일을 받습니다 (Key ID, Team ID 메모).
4. Supabase 문서의 Apple 로그인 안내에 있는 도구로 **Client Secret(JWT)** 을 만듭니다 (Services ID, Team ID, Key ID, .p8 필요).
5. Supabase → **Apple** → Enable, Client IDs = Services ID, Secret Key = 4번 값 → Save
6. 이 Secret 은 **최대 6개월마다 다시 만들어 넣어야** 합니다.

Apple 의 "이메일 가리기"를 고른 사람은 `@privaterelay.appleid.com` 주소로 가입되고, 이름은 이메일 앞부분으로 들어갑니다 (내 정보에서 바꿀 수 있어요).

---

## 확인

- 로그인 화면(https://paracleadmin.github.io/SaltyApp/login)에 켠 서비스의 버튼이 보이면 설정이 반영된 것입니다.
- 소셜 로그인으로 가입한 사람은 **내 정보 → 비밀번호 변경**에서 현재 비밀번호 없이 비밀번호를 만들 수 있고, 그 뒤로는 이메일로도 로그인할 수 있습니다. **비밀번호 찾기** 메일로도 만들 수 있습니다.

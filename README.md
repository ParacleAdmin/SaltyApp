# SaltyApp

교회 공동체(교육부·청년부·셀) 운영 웹앱입니다. 회원가입부터 명부, 출석(QR 체크인 포함), 모바일 주보, 큐티, 나눔, 기도제목, 일정, 재정까지 한 곳에서 관리합니다. 휴대폰 화면에 맞춘 모바일 우선 UI이고, PC에서는 왼쪽 사이드바 레이아웃으로 바뀝니다.

**주소:** https://paracleadmin.github.io/SaltyApp/

같은 코드를 세 가지 방식으로 돌릴 수 있습니다.

| 방식 | 계정 · 데이터 | 용도 |
| --- | --- | --- |
| **Supabase** (`--mode supabase`) | Supabase Auth 회원가입, Postgres에 저장 → **여러 사람이 같이 씀** | 실제 운영 (GitHub Pages + Supabase) |
| 브라우저 데모 (`--mode demo`) | 각자 브라우저(IndexedDB)에만 저장 | 체험용 |
| Node 서버 (`npm run dev`) | 내 PC의 SQLite 파일 | 개발 · 자체 서버 |

## Supabase (회원가입 · 데이터 공유)

- 화면은 GitHub Pages에 올리고, 서버는 **Supabase Edge Function `api` 하나**입니다. `server/` 의 API 코드를 그대로 묶어서(`npm run build:api`) 올립니다.
  - DB: Supabase Postgres (`supabase/migrations/`). 테이블은 RLS를 켜고 정책을 두지 않아서, 공개 키(anon)로는 직접 못 읽고 Edge Function을 거쳐야만 읽고 씁니다. 권한 검사는 Node 서버와 같은 코드(`server/access.js` 등)가 합니다.
  - 회원가입은 두 단계입니다. ① 본인 확인: 소셜 로그인, 또는 이메일로 받은 인증번호 (Supabase Auth, 브라우저에서 `@supabase/supabase-js`). 이때 앱 계정(`users`)이 아이디 없이 만들어집니다. ② 가입 정보 입력: 아이디 · 비밀번호 · 이름 · 생년월일 · 성별 · 휴대폰 · 약관 동의 (`/auth/complete`). 아이디가 없는 계정은 앱을 쓰기 전에 ②로 보내집니다.
  - 아이디 로그인: Supabase Auth 는 아이디를 모르기 때문에 Edge Function 이 아이디로 이메일을 찾아 대신 로그인하고 세션을 돌려줍니다 (`/auth/login`, 브라우저는 다른 사람의 이메일을 알 수 없음). 비밀번호를 10번 틀리면 그 계정은 10분 동안 비밀번호 로그인이 막힙니다.
  - 아이디 찾기는 가입한 이메일로 받은 인증번호, 비밀번호 찾기는 이메일 링크입니다.
  - 소셜 로그인: 카카오 · Google · Apple 은 Supabase Auth, 네이버는 Supabase에 없어서 Edge Function 이 처리합니다 (`/auth/naver` 가 네이버 프로필로 Supabase 사용자를 만들고 일회용 로그인 토큰을 돌려줌). 대시보드에서 켠 것만 버튼으로 보입니다 (`/auth/providers`).
  - 인증 · 비밀번호 찾기 메일의 링크는 앱의 `/auth/confirm` 을 엽니다 (메일 검사기가 링크를 미리 열어도 소모되지 않도록). 한국어 템플릿: `supabase/templates/`.
  - 사진: Supabase Storage 공개 버킷 `uploads`.
  - 날짜·시간은 한국 시간 기준입니다(`server/util.js` 의 `APP_TZ`).
- `server/` 에서 바뀌는 부분만 `server/edge/` 로 바꿔 끼웁니다: `db.js`(Postgres), `platform.js`(Storage), `identity.js`(Supabase 토큰 확인).

### 처음 설정

1. [supabase.com](https://supabase.com) 에서 프로젝트를 만듭니다 (Region: Seoul 권장).
2. 프로젝트 주소와 공개 키를 `.env.supabase` 에 넣습니다 (Project Settings → API). 둘 다 브라우저에 공개되는 값이라 저장소에 올려도 됩니다.
   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon 또는 publishable 키>
   ```
3. 터미널에서 Supabase CLI 로그인 · 연결 후 DB와 서버를 올립니다.
   ```powershell
   npx supabase@3 login
   npx supabase@3 link --project-ref <project-ref>
   npm run deploy:db    # supabase/migrations → 테이블 만들기 (DB 비밀번호를 물어봄)
   npm run deploy:api   # server/ → Edge Function "api"
   ```
4. Auth 설정(Site URL · Redirect URLs · 메일 템플릿)은 `supabase/config.jsonc` 에 있습니다. `npx supabase@3 config diff` 로 확인하고 `npx supabase@3 config push` 로 올립니다 (파일에 적힌 항목만 바뀜). 메일 템플릿은 무료 플랜에서 SMTP를 연결해야 올라갑니다.
5. 메일 발송(SMTP) · 이메일 인증 · 소셜 로그인(카카오 · 네이버 · Google · Apple) 설정은 **[docs/login-setup.md](docs/login-setup.md)** 를 따라 대시보드에서 합니다.
   - Supabase 기본 메일은 **프로젝트 팀원 주소로만** 보내져서, SMTP를 연결하기 전에는 Confirm email 을 꺼 두어야 다른 사람이 가입할 수 있습니다.
6. `.env.supabase` 를 커밋해서 `main` 에 push하면 Pages 워크플로가 Supabase 버전으로 빌드합니다 (`.env.supabase` 가 없으면 브라우저 데모로 빌드).

```powershell
npm run dev:supabase     # 로컬 화면 + 실제 Supabase (http://localhost:5173/SaltyApp/)
npm run build:supabase   # dist/ 에 Pages용 빌드
```

서버 코드(`server/`)를 고치면 `npm run deploy:api`, 테이블을 바꾸면 `supabase/migrations/` 에 새 SQL 파일을 추가하고 `npm run deploy:db` 를 실행합니다 (SQLite 쪽은 `server/schema.js` 도 같이).

## GitHub Pages 데모

GitHub Pages는 정적 파일만 올릴 수 있어서, 데모 빌드는 `server/` 의 API 코드를 **브라우저 안에서** 그대로 실행합니다.

- `vite build --mode demo` 가 `server/` 에서 쓰는 `express`, `./db.js`, `./platform.js` 를 `src/demo/` 의 브라우저용 파일로 바꿔 끼웁니다.
  - DB: SQLite WebAssembly(sql.js) → 변경할 때마다 브라우저 IndexedDB에 저장
  - 로그인 세션: localStorage, 비밀번호 해시: Web Crypto PBKDF2, 이미지: data URL
- 처음 열면 데모 공동체(소금교회 청년부)가 자동으로 만들어지고, 로그인 화면의 버튼으로 역할별 데모 계정에 바로 들어갈 수 있습니다.
- 데이터는 그 브라우저에만 있어서 다른 사람·다른 기기와 공유되지 않습니다. 화면 위 노란 안내줄의 **초기화** 로 처음 상태로 되돌립니다.
- `main` 에 push하면 `.github/workflows/pages.yml` 이 빌드해서 배포합니다 (`.env.supabase` 가 있으면 Supabase 버전).

```powershell
npm run dev:demo      # 데모 모드 개발 서버 (http://localhost:5173/SaltyApp/)
npm run build:demo    # dist/ 에 Pages용 빌드 (404.html 포함 → /b/..., /join/... 같은 주소도 열림)
npm run preview:demo  # 빌드 결과 미리보기
```

## 실행 (Node 서버)

Node.js 22.5 이상이 필요합니다(내장 `node:sqlite` 사용, 별도 DB 설치 없음).

```powershell
npm install
npm run seed   # (선택) 데모 데이터 만들기
npm run dev    # http://localhost:5173
```

배포용 실행:

```powershell
npm run build
npm start      # dist/ 를 서빙, 기본 포트 5173 (PORT 환경변수로 변경)
```

### 데모 계정 (`npm run seed` 로 생성, 로컬 테스트 전용)

| 역할 | 아이디 | 비밀번호 |
| --- | --- | --- |
| 관리자 (사역자) | demo | demo1234 |
| 셀 리더 (사랑셀) | leader | demo1234 |
| 구성원 (사랑셀) | member | demo1234 |

데이터를 처음 상태로 되돌리려면 서버를 끄고 `data/` 폴더를 지운 뒤 `npm run seed` 를 다시 실행하세요.

## 기능

| 영역 | 내용 |
| --- | --- |
| 회원가입 · 로그인 | 아이디/비밀번호(영문+숫자 8자 이상), 아이디 중복 확인, 약관 동의, 내 정보·비밀번호 변경. Supabase 버전은 본인 확인(이메일 인증번호 또는 카카오 · 네이버 · Google · Apple) 후 가입 정보 입력, 아이디 찾기 · 비밀번호 찾기, 소셜 로그인 |
| 시작하기 | 공동체 만들기(유형 선택 → 교회/공동체 이름, 소그룹 명칭 셀/반/목장…) 또는 초대 코드로 참여 |
| 초대 | 6자리 초대 코드 · 링크 · QR, 코드 재발급. 가입자는 명부의 같은 이름(+연락처)과 자동 연결 |
| 참여할 때 고르기 | 관리자가 셀 위 단계(교구·부서 등)를 켜고, 참여자가 무엇을 고를지 정함(고르지 않음 / 교구까지 / 셀까지, 셀마다 공개 여부). 참여자는 교구 → 셀을 셀장 이름으로 고르고, 셀장이나 관리자가 승인하면 셀에 들어감 |
| 조직도·권한 | 관리 > 조직도에서 칸(사역자·회장단·총무단 등)을 나무 모양으로 만들고 사람과 직책(회장·총무 등, 태그로 보임)을 넣음. 교구·셀과 사역팀은 고른 칸 아래에 자동으로 보임. 칸의 깊이가 권한 단계(1단계가 가장 높음, 그 아래 셀리더·팀장). 메뉴 권한에서 명부·구성원·셀 관리·재정·조직도마다 어느 단계까지 보기·편집할지 고름(관리자만 / N단계까지 / 셀리더·팀장까지 / 모든 구성원). 관리자는 언제나 전부, 편집할 수 있으면 보기도 가능. 명부의 메모는 편집 권한자만 봄. 예전 단은 조직도 맨 위 칸으로 옮겨짐 |
| 명부 | 추가·수정·보관함·삭제, 역할 태그, 생일, 가져오기(엑셀 .xlsx·CSV·붙여넣기, 여러 시트와 위쪽 제목 줄 지원, 이름·연락처·생일·성별·교구·셀·단(소속→조직도)·사역팀·태그(역할), 괄호 붙은 제목(셀(태그1-1)) 인식, 없는 셀·조직도 칸·사역팀·태그는 새로 만들고 교구 칸이 없으면 시트를 교구로, 이미 있는 사람은 합침(셀은 파일대로, 단은 조직도 칸에 넣고 사역팀·태그는 더하고, 연락처·생일·성별은 비었을 때만), 같은 이름이 여럿이면 건너뛰고 알려 줌, 앞 시트와 같은 사람뿐인 시트는 처음에 빼 둠, 가져오기 전에 바뀔 내용 미리 보기, 최대 1,000명 · 역할은 앱에서 지정)·내보내기 |
| 역할 | 관리자가 공동체 설정에서 역할(사역자·교사 등)을 만들고 이름 바꾸기·삭제. 이름을 바꾸면 그 역할을 가진 구성원도 함께 바뀌고, 삭제하면 비워짐 |
| 사역팀 | 관리자가 공동체 설정에서 사역팀(찬양팀·미디어팀 등)과 팀장을 정함. 구성원은 내 정보에서 가입 신청 → 팀장(없으면 관리자)이 홈에서 승인·거절, 신청 취소·나가기도 가능. 관리자는 명부의 구성원 정보에서 바로 넣을 수 있음 |
| 태그 | 관리자가 공동체 설정에서 태그(군입대 등)를 만들고 이름 바꾸기·삭제. 구성원 정보에서 여러 개 고름. 셀리더·팀장은 셀·사역팀 리더를 보고, 회장·총무 같은 직책은 조직도를 보고 자동으로 붙음 |
| 권한 | 관리자가 관리 > 권한 메뉴에서 단계를 순서대로 정함(역할·단·태그·셀리더, 위가 높음). 명부·구성원·셀 관리·재정마다 어느 단계까지 보기·편집할 수 있는지 고름(관리자만 / 단계까지 / 모든 구성원). 관리자는 언제나 전부, 편집할 수 있으면 보기도 가능. 명부의 메모는 편집 권한자만 봄 |
| 구성원 | 모든 사람을 표 한 장으로: 이름 · 생년월일 · 교구 · 소속(단·셀) · 사역팀 · 태그. 왼쪽에서 전체·새가족·교구·소속·역할로 보기, 교구·소속·역할은 아래로 펼쳐 하나만 골라 보기(휴대폰은 드롭다운), 묶음 접기·펼치기, 검색과 사역팀별 보기 |
| 셀(반) 관리 | 셀 만들기, 리더 지정, 구성원 배정, 지난 편성 보관 |
| 출석 | 예배 만들기(자주 쓰는 예배 템플릿, 매주 반복: 요일을 고르면 그날마다 예배가 자동으로 생김 · 수정 · 멈추기), 이름 탭으로 출석↔결석, 길게 눌러 지각·온라인·셀 모임만·결석, 나머지 일괄 처리, 새 얼굴(미등록 출석자), 보고용 텍스트 복사 |
| QR 체크인 | 예배별 QR 표시 → 구성원이 휴대폰 카메라로 찍어 본인 출석(시작 10분 후 지각), 열기/닫기, 재발급 |
| 출석 통계 | 4주~6개월 평균 출석률·인원, 예배별 막대 그래프, 셀별 출석률, 3주 이상 연속 결석자, 성실 출석자 TOP 10 |
| 출석 시트 | 구성원 × 예배 표, 칸을 눌러 상태 변경, CSV 내보내기 |
| 큐티 | 관리자가 날짜별 본문·말씀·묵상 질문 등록, 구성원 묵상 작성(공개/나만 보기), 함께 나눈 묵상 |
| 나눔 | 글·사진 게시, 아멘 반응, 댓글 |
| 기도제목 | 공개 범위(전체 / 우리 셀 / 셀 리더만 / 사역자만), 익명, 함께 기도하기, 응답 표시 |
| 일정 | 월간 달력, 여러 날 일정, 시작·끝 시간, 색상, 공개 범위(전체 / 리더만 / 나만 보기), 구성원 생일 자동 표시 |
| 하루 일정 | 00:00~23:59 하루 시간표. 일정이 시간 막대로 표시되고 겹치는 일정은 나란히, 24시간 한눈에 보기 막대, 현재 시각 선, 빈 시간을 눌러 바로 추가, 새 창으로 열기 |
| 모바일 주보 | 블록 편집(설교·본문·예배 순서·찬양 콘티·광고·글·이미지/악보), 실시간 미리보기, 지난 주보 복사, 발행 → 공개 링크·QR, 주보 아카이브 검색 |
| 재정 | 월별 수입·지출, 분류, 영수증 사진, 예산 연결과 사용률, CSV 내보내기 (관리자 전용) |
| 운영자 현황 | 서비스 운영자용: 모든 공동체의 이름·인원·관리자 연락처·마지막 활동(활동 중 / 뜸함 30일+ / 쉬는 중 90일+). 공동체 안의 내용은 보이지 않음. **내 정보 → 운영자 현황** |

## 구조

```
server/            Express API (Node 서버 · 브라우저 데모 · Supabase Edge Function이 같이 씀)
  index.js         Node 서버 진입점 (개발 모드는 Vite 미들웨어 내장, 한 포트로 동작)
  api.js           API 라우터 조립
  schema.js        테이블 정의 (SQLite)
  db.js            DB 헬퍼 (node:sqlite, data/app.db). q.get/all/run · tx 는 모두 async
  pg.js            같은 SQL을 Postgres에서 돌리는 변환 (? → $1, RETURNING id)
  platform.js      Node 전용 부분 (비밀번호 해시 · 업로드 파일 저장)
  identity.js      회원가입 · 아이디 로그인 · 세션 쿠키 (Node · 데모)
  accounts.js      아이디 · 비밀번호 규칙, 가입 정보 항목, 로그인 실패 잠금 (모든 버전 공통)
  auth.js          /auth/me, 아이디 중복 확인, 가입 정보 입력, 로그인 확인
  edge/            Supabase용 교체 파일 (db · platform · identity) 과 Edge Function 진입점
  access.js        공동체 권한 (관리자 / 리더 / 구성원)
  community.js     공동체 · 초대 · 사용자 권한 · 명부 · 셀
  attendance.js    예배 · 출석 · 통계 · 시트 · QR 체크인
  repeats.js       반복 예배 (매주 정한 요일에 예배를 자동으로 만듦)
  content.js       홈 · 큐티 · 나눔 · 기도제목 · 일정 · 주보
  finance.js       재정 · 예산
  operator.js      운영자 현황 (OPERATOR_EMAILS 에 적힌 계정만)
  seedData.js      데모 데이터 (seed.js 와 브라우저 데모가 같이 씀)
src/               React (Vite) 화면
  account.js       회원가입 · 로그인 · 비밀번호 (Supabase 버전은 Supabase Auth 로 본인 확인)
  supabase.js      Supabase 클라이언트 (Supabase 빌드에만 포함)
  demo/            GitHub Pages 데모용 브라우저 백엔드 (sql.js · IndexedDB · Express 호환 라우터)
supabase/          Supabase CLI 설정(config.jsonc) · DB 마이그레이션 · 메일 템플릿 · Edge Function "api" (app.js 는 build:api 가 생성)
docs/login-setup.md  SMTP · 소셜 로그인 설정 방법
  pages/           로그인·가입·시작하기·초대·체크인·공개 주보
  pages/c/         공동체 안의 화면들
  components/      레이아웃(사이드바/하단 탭), UI 컴포넌트, 주보 렌더러
```

## 아직 없는 것

- Google 스프레드시트 / Google 캘린더 연동, 푸시·카카오 알림톡
- 앱스토어용 네이티브 앱 (현재는 모바일 웹. 홈 화면에 추가해서 쓸 수 있음)
- 유료 요금제·결제, 학부모 계정, 성경 퀴즈·마라톤, 설문·회의록, 공동체 홈페이지 만들기, AI 큐티 업로드
- 비밀번호 찾기(이메일 발송)는 Supabase 버전에만 있음

## 운영 시 참고

- HTTPS로 배포하면 `COOKIE_SECURE=1` 을 설정하세요.
- **운영자 지정**: 운영자 계정의 이메일을 `OPERATOR_EMAILS` 에 적습니다 (여러 개면 쉼표로). Node 서버는 환경변수, Supabase는 Edge Function 비밀 값입니다 (`npx supabase@3 secrets set OPERATOR_EMAILS=이메일`, 또는 대시보드 **Edge Functions → Secrets**). 앱 안에서는 누구도 스스로 운영자가 될 수 없습니다. 브라우저 데모에서는 데모 관리자가 운영자를 겸합니다.
- 데이터 위치는 `DATA_DIR` 환경변수로 바꿀 수 있습니다. 지금 폴더는 OneDrive 동기화 대상이라, 실제 운영 DB는 동기화되지 않는 경로에 두는 것이 안전합니다.
- 업로드 이미지(영수증·주보 이미지·나눔 사진)는 `data/uploads/` (Supabase는 Storage `uploads` 버킷)에 추측하기 어려운 파일명으로 저장되고 로그인 없이 URL로 열립니다.

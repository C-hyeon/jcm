# 정처기메이트

정보처리기사 수험생을 위한 AI 기반 학습 관리 웹 플랫폼
시험일을 입력하면 남은 기간에 맞춘 학습 스케줄을 만들고, 매일 할 일과 참고 자료를 한 화면에 제시합니다.

| 구분 | 기술 |
|---|---|
| 프론트엔드 | React 18 + Vite, React Router, Recharts |
| 백엔드 | Node.js 20+ / Express (REST, JSON) |
| 데이터베이스 | Firebase Cloud Firestore (Admin SDK로만 접근) |
| 인증 | Firebase Authentication (이메일/비밀번호, Google) |
| AI | Gemini · Claude · OpenAI 중 1종 (어댑터 교체식, 기본 `mock`) |

---

## 0. 팀원 빠른 시작 (공유 Firebase 프로젝트 `jcm-1125`)

팀은 Firebase 프로젝트 **`jcm-1125`** 하나를 같이 씁니다. DB와 로그인 계정이 모두 공유되므로 아래 **주의 사항**을 꼭 읽어 주세요.

### 1) 공유받은 파일 넣기

| 파일 | 넣을 위치 |
|---|---|
| 서버 환경변수 | `server/.env` |
| 클라이언트 환경변수 | `client/.env` |
| 서비스 계정 키 | `server/service-account.json` |

`server/.env`의 `GOOGLE_APPLICATION_CREDENTIALS`는 키 파일의 **절대 경로**입니다. 본인 PC 경로로 바꿔 주세요.
```env
GOOGLE_APPLICATION_CREDENTIALS=C:/Users/<본인>/<저장 위치>/jcm/server/service-account.json
```

### 2) 설치·실행 (Node.js 20 이상, 터미널 2개)
```bash
cd server && npm install && npm run dev     # http://localhost:8787
cd client && npm install && npm run dev     # http://localhost:5173
```
- 서버 로그에 `Firestore 에뮬레이터 사용`이 **나오지 않아야** 실제 `jcm-1125`에 연결된 것입니다.
- 회원가입하면 레벨테스트 → 학습 계획 만들기 순서로 진행됩니다.

### 3) 주의 사항 (공유 DB)
- **데이터는 팀 전체가 같이 쓰는 실제 데이터**입니다. 테스트는 각자 가입한 계정으로 하고, 다른 사람 계정·데이터는 건드리지 않습니다.
- `npm run seed -- --prod`는 시험 일정·과목·학습 자료를 시드 파일 내용으로 **덮어씁니다**(관리자 화면에서 고친 내용도 되돌아감). 실행 전에 팀에 먼저 알려 주세요.
- `firestore.rules`·`firestore.indexes.json`을 바꾼 경우에만 저장소 루트에서 `firebase deploy --only firestore:rules,firestore:indexes`를 실행합니다. 배포 후 몇 분 동안은 인덱스 생성 중이라 일부 화면이 "일시적인 서버 오류"를 낼 수 있습니다.
- 관리자 권한은 `cd server && npm run set-admin -- 이메일`로 부여합니다(해당 계정 재로그인 후 적용).
- **데모 계정** `demo@jcm.test` / `Demo1234!` — 필기 준비 3주째 시나리오(주말 포함 매일 2시간, 레벨테스트 중급, 지난 3주 학습 과제 약 80% 완료(35/44), 오답 12건, 북마크 2개)로 모든 화면을 바로 확인할 수 있습니다. 데이터를 처음 상태로 되돌리려면 `cd server && node scripts/seedDemoUser.js --prod`, 삭제는 `--prod --remove`. 이 계정 데이터만 지우고 다시 만들며, 같은 이메일의 일반 사용자 계정이면 중단합니다.
- `.env`, `service-account.json`, `.firebaserc`는 git에 올라가지 않도록 설정돼 있습니다. **키 내용을 메신저·이슈·커밋에 붙여 넣지 마세요.** 유출이 의심되면 콘솔(프로젝트 설정 → 서비스 계정)에서 키를 삭제하고 새로 발급합니다.
- AI 추천은 현재 `AI_PROVIDER=mock`(실제 AI 호출 없음)입니다. 실제 AI 키는 사용량만큼 과금되므로 쓸지 팀에서 정한 뒤 넣습니다.

### 4) 작업 후 확인
```bash
cd server && npx jest       # 서버 테스트 105개 (Windows에서는 npm test 대신 npx jest)
```
- 화면 회귀 스크립트는 저장소 루트에서 `node 2026-10-17-auth-tests/2026-10-17-auth-regression.cjs`처럼 파일별로 실행합니다(`client`에서 `npm install` 필요). 일부 스크립트는 특정 화면 코드가 바뀌지 않았는지 검사하므로, 의도적으로 바꿨다면 스크립트도 함께 고칩니다. `2026-10-16-dashboard-regression.cjs`의 캐시 경로 항목 1개는 Windows 경로 구분자 차이로 실패합니다(기능 문제 아님).
- 오류가 나면 서버 터미널의 `"event":"server.error"` 줄에 실제 원인이 찍힙니다. 화면에는 "일시적인 서버 오류"만 보입니다.

---

## 1. 폴더 구조

```
jcm/
├─ firebase.json             # Hosting(클라이언트), Firestore, 에뮬레이터 설정
├─ firestore.rules           # 클라이언트 직접 읽기·쓰기 전면 거부
├─ firestore.indexes.json    # 복합 인덱스 + 추천 이력 TTL(expireAt)
├─ server/
│  ├─ src/
│  │  ├─ app.js              # 보안 헤더·CORS·본문 100KB 제한·라우터 조립
│  │  ├─ config/firebase.js  # Admin SDK 초기화(환경변수/에뮬레이터)
│  │  ├─ middleware/         # 토큰 검증, 관리자 권한, 재인증, 입력 검증, 호출 제한, 오류 형식
│  │  ├─ routes/             # public · me · study · insights · wrongNotes · personal · admin
│  │  ├─ services/
│  │  │  ├─ scheduler.js     # ★ 스케줄 배분·재배분 알고리즘(순수 함수)
│  │  │  ├─ weakness.js      # ★ 취약도 계산(순수 함수) + 누적 집계
│  │  │  ├─ progressCalc.js  # 진도율·잔여 학습량
│  │  │  ├─ materialLogic.js # 과제 자료 연결, 후보 선택, 규칙 기반 추천, 학습 경로
│  │  │  ├─ planService.js   # 스케줄 생성/재생성/재배분/조정(Firestore)
│  │  │  ├─ recommendService.js  # AI 추천 + 검증 + 대체 추천
│  │  │  ├─ levelTest.js     # 가입 직후 레벨테스트 문항·채점(정답은 서버에만)
│  │  │  └─ ai/providers.js  # Gemini·Claude·OpenAI·mock 어댑터
│  │  └─ lib/                # 날짜(Asia/Seoul), 스키마(zod), URL 검사, 로거
│  ├─ seed/                  # 시험 일정·과목/단원·학습 자료 초기 데이터(JSON)
│  ├─ scripts/               # seed.js, setAdmin.js, exportMasters.js
│  ├─ tests/                 # Jest + Supertest (105개)
│  └─ api/index.js, vercel.json   # Vercel Serverless 진입점
├─ 2026-??-??-*/             # 화면별 회귀 스크립트(node로 실행)
└─ client/
   └─ src/
      ├─ pages/              # Home, Auth, LevelTest, Onboarding, Schedule, Progress, WrongNotes,
      │                      # Materials, LearningPath, Recommend, Dashboard, Profile, Admin
      ├─ components/         # Layout(내비게이션·동의·권한), StudyCards(과제·추천 카드), ui
      ├─ context/AuthContext.jsx  # 로그인 상태 + 비회원 데이터 계정 이전
      └─ api/client.js       # Bearer 토큰 자동 첨부, {code,message} 오류 처리
```

## 2. 에뮬레이터로 혼자 실행 (선택)

공유 프로젝트 대신 내 PC 안의 가짜 Firebase(에뮬레이터)로 실행하는 방법입니다. 공유 DB를 건드리지 않고 테스트 계정 5개로 시험해 볼 때 씁니다. 이때는 `server/.env`의 `FIRESTORE_EMULATOR_HOST`·`FIREBASE_AUTH_EMULATOR_HOST` 주석을 풀고 `client/.env`의 `VITE_USE_EMULATOR=true`로 바꿉니다.

### 준비
```bash
npm i -g firebase-tools          # Firebase CLI (에뮬레이터는 Java 21 이상 필요 — firebase-tools v15부터)
java -version                    # 21 이상인지 확인. 없으면 JDK 21 설치(아래 "Java 설치" 참고)
cd server && npm install
cd ../client && npm install
cp server/.env.example server/.env
cp client/.env.example client/.env
```
기본 프로젝트 ID `demo-jcm`처럼 `demo-`로 시작하는 ID는 에뮬레이터 전용이라, Firebase 계정·실제 프로젝트 없이 바로 실행됩니다. (`.firebaserc`는 실제 프로젝트에 배포할 때만 필요)

### Java 설치 (에뮬레이터용)
Firestore 에뮬레이터는 Java로 동작하며, firebase-tools v15부터 **Java 21 이상**이 필요합니다.
- Windows: [Eclipse Temurin JDK 21](https://adoptium.net/temurin/releases/?version=21) `.msi` 설치 시 **Set JAVA_HOME**, **Add to PATH**를 켜고, 설치 후 터미널(VS Code 포함)을 완전히 껐다 켭니다. 또는 `winget install EclipseAdoptium.Temurin.21.JDK`
- macOS: `brew install --cask temurin@21`
- 확인: `java -version` 이 `21.x` 이상이면 됩니다.
- `You are not currently authenticated` 경고는 에뮬레이터만 쓸 때는 무시해도 됩니다(`firebase login`으로 없앨 수 있음).

### 실행 (터미널 3개)
```bash
# ① 에뮬레이터(Auth 9099, Firestore 8080, UI 4400) — 저장소 루트(jcm/)에서
firebase emulators:start --only auth,firestore --project demo-jcm

# ② 서버: 마스터 데이터 + 테스트 계정 5개 시드 후 실행
cd server
npm run seed:test-users
npm run dev                      # http://localhost:8787

# ③ 클라이언트
cd client
npm run dev                      # http://localhost:5173
```

테스트 계정(비밀번호 `Test1234!`): `test1@jcm.test`(필기 D-30, 오답 0) ~ `test5@jcm.test`(실기 D-21, 오답 100) — 명세 3.7의 30·90·180일, 오답 0·20·100건 시나리오.

관리자 권한 부여: `npm run set-admin -- test1@jcm.test` (재로그인 후 적용)

**재배분 테스트**: `server/.env`에 `ALLOW_DEBUG_TODAY=true`를 두고, 브라우저 콘솔에서
`sessionStorage.setItem('jcm.debugToday','2026-10-15')` 후 새로고침하면 그 날짜를 ‘오늘’로 보고 미완료 과제를 재배분합니다. (개발 모드에서만 동작, 운영에서는 무시)

### 테스트
```bash
cd server && npx jest --coverage   # 단위·통합·시나리오 105개 + 커버리지 (macOS·Linux는 npm test도 가능)
```
- `scheduler.test.js` — 시험일까지 30/90/180일: 일별 배정 ≤ 가용 시간, 시험 전날까지 종료, 미학습 단원 누락 0건, 재배분 3건 / 과목 우선순위·최저 진도 우선 교차 배치(데모 계정 재현, 단조성·비례·격차 축소) / 개인 학습 속도 계수
- `weakness-progress.test.js` — 취약도 상위 3개가 수작업 계산과 일치, 진도율 오차 0, 대체 추천 자료가 모두 허브 자료
- `e2e.test.js` — 가입 → 조건 입력 → 스케줄 → 완료 기록 → 오답 → 재배분 → AI/대체 추천 → 타 사용자 접근 차단 → 관리자 권한 → 탈퇴 후 데이터 0건
- `api.test.js` — 401/400 오류 형식, 경곗값(0.5h·12h·30분 단위), 100KB 제한, CORS, 보안 헤더
- `level-estimate.test.js` — 최소 준비 기간 30일, 하루 필요 학습 시간 추천(예: 복습 포함 60시간 ÷ 20일 = 3시간), 레벨테스트 채점·저장
- `me-race.test.js` — 가입 직후 사용자 정보 조회와 가입 정보 저장이 겹쳐도 닉네임·동의가 유지됨

`e2e.test.js`는 에뮬레이터 없이도 돌도록 인메모리 Firestore 대역(`tests/fakeFirebase.js`)을 씁니다. 실제 인덱스·보안 규칙 동작은 에뮬레이터와 테스트용 Firebase 프로젝트에서 한 번 더 확인하세요.

## 3. 배포

1. Firebase 콘솔에서 **개발용·운영용 프로젝트를 분리**해 만들고 Authentication(이메일/비밀번호, Google)과 Firestore(위치 `asia-northeast3` 서울, 프로덕션 모드)를 켭니다. `.firebaserc.example`을 `.firebaserc`로 복사해 실제 프로젝트 ID를 넣습니다.
2. 규칙·인덱스 배포: `firebase deploy --only firestore:rules,firestore:indexes --project prod`
3. 마스터 데이터: `cd server && node scripts/seed.js --prod` (Q-Net 공고로 시험 일정 확인 후)
4. **백엔드(Vercel 예시)**: `server/` 폴더를 프로젝트로 연결 → 환경변수 등록
   - `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_BASE64`(서비스 계정 JSON을 base64로), `CORS_ORIGINS`(클라이언트 도메인), `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `NODE_ENV=production`
5. **프론트엔드**: `client/.env`에 운영 Firebase 웹 설정과 `VITE_API_BASE=https://<백엔드 도메인>`, `VITE_USE_EMULATOR=false` → `npm run build` → 루트에서 `firebase deploy --only hosting`
6. 추천 이력 TTL: 인덱스 파일의 `expireAt` TTL 설정이 적용되지 않으면 콘솔 Firestore > TTL에서 `recommendations.expireAt`을 등록합니다(서버도 요청 시 180일 지난 이력을 정리함).

> Firebase 무료(Spark) 플랜에서는 Cloud Functions를 쓸 수 없어 Express 서버를 외부 호스팅에 둡니다(명세 3.10). 플랫폼 종속 코드는 `server/api/index.js`·`vercel.json`에만 있습니다.

## 4. 명세서 요구사항 ↔ 구현 위치

| 요구사항 | 구현 |
|---|---|
| UC-01 회원 관리 | `pages/Auth.jsx`, `pages/Profile.jsx`, `routes/me.js` (5회 실패 시 재설정 안내, 탈퇴 재인증·`recursiveDelete`) |
| UC-01 확장: 가입 직후 레벨테스트 | `pages/LevelTest.jsx`, `services/levelTest.js`, `routes/study.js` `/level-test` (필기 15문항 + 실기 5문항, 총 20문항 서버 채점 → 수준·추천 학습 단계·과목별 자신감, 학습 계획 기본값으로 사용) |
| UC-02 시험 정보·학습 조건 | `pages/Onboarding.jsx`, `routes/study.js` (회차 선택 시 시험일 자동, **새 시험일은 최소 30일 전**, `POST /api/plans/estimate`로 하루 필요 학습 시간 추천·부족 시 시간/요일 조정 안내) |
| UC-03 스케줄 생성·조회 | `services/scheduler.js` `buildPlan` (T_i 공식, 학습 단계별 총정리 비율 10/15/25/40%, 60% 미만 핵심 단원 우선, **과목 우선순위 P = (1−진도율)×w 기반 최저 진도 우선 교차 배치**, 개인 학습 속도 계수), `pages/Schedule.jsx` (과목별 배분 근거 표). 설계 근거: [7장](#7-학습량-산정우선순위-알고리즘-설계-근거) |
| UC-04 오늘 할 일·재배분 | `routes/study.js` `/today`, `scheduler.redistribute` (빈 학습일 → 넘치면 총정리 기간 대체) |
| UC-05 진도 체크 | `routes/insights.js` `/progress`, `pages/Progress.jsx` (선행 학습 시 오늘 이후 과제 축소·삭제, 차이 20%p 이상 재생성 제안) |
| UC-06 오답·취약 유형 | `routes/wrongNotes.js`, `services/weakness.js` (r = 1.5/1.0/0.5, 1,000자 제한) |
| UC-07 학습 자료 조회 | `pages/Materials.jsx`, `routes/public.js` (필터·검색·새 탭·북마크, 점검 실패 자료 숨김) |
| UC-08 자료·마스터 관리 | `pages/Admin.jsx`, `routes/admin.js` (https·중복 URL 거부, 1초 간격 링크 점검, 비관리자 403) |
| UC-09 AI 추천 | `services/recommendService.js` (비식별 요약, 후보 ≤20, JSON 검증, 허브 외 ID 폐기, 20초·실패 시 규칙 기반 대체, 일 10회) |
| UC-10 학습 현황 시각화 | `pages/Dashboard.jsx`, `/api/stats` (수치 라벨 병기) |
| 3.5 API 목록·오류 형식 | `app.js`, `middleware/common.js` — `{code, message}`, 400/401/403/404/409/429/500 |
| 3.8 보안 | 토큰 서명·만료·폐기 검증, admin custom claim, Firestore 규칙 전면 거부, helmet·HSTS, CORS 화이트리스트, 사용자당 분당 60회 |
| 3.6 데이터 | `users/{uid}` 하위 컬렉션, 마스터 분리(코드 수정 없이 과목 교체), 날짜 `YYYY-MM-DD`(Asia/Seoul) |

UC-11 스터디 관리(확장)는 명세상 7단계 종료 시점에 개발 여부를 정하도록 되어 있어 이번 범위에서 제외했습니다. 데이터 모델(`studyGroups` 최상위 컬렉션)은 명세대로 추가하면 됩니다.

## 5. 벤치마킹 반영

| 출처 | 반영 내용 | 위치 |
|---|---|---|
| 정처랩 ① 학습 시작 | 홈에서 **오늘 계획대로 학습 / 자료 찾아보기** 두 갈래로 바로 시작 | `StudyCards.jsx` `StartChoice` |
| 정처랩 ② 학습 기록 | 완료 체크 시 **실제 시간·이해도(어려움/보통/잘 이해)·복습 필요** 기록 → 진도·취약 주제에 반영 | `TaskCard` 학습 기록 대화상자, `PATCH /api/tasks/:id` |
| 정처랩 ③ 취약 주제 | 과목별 진도와 오답 취약 유형·복습 필요 단원을 연결해 **다음에 복습할 주제** 목록 제공 | `GET /api/weakness` `nextReview`, 홈 |
| 파워 CBT ① 첫 화면 | 시험까지 남은 기간 → 오늘 할 일 → 과목별 진도 → 취약 주제 → 다음 추천 순서, 비회원 첫 화면에 시험 정보·학습 가이드·CBT 링크 | `pages/Home.jsx` |
| 파워 CBT ② 학습 카드 | 과제 카드에서 공개 자료 링크를 바로 열기(1클릭) | `MaterialLinks` |
| 파워 CBT ③ 로그인 시점 | 스케줄 미리보기·자료 탐색은 **가입 없이** 사용, 기록 저장·북마크 순간에 가입 제안, 가입 시 비회원 데이터 자동 이전 | `POST /api/plans/preview`, `SignupPrompt`, `AuthContext` |
| EBS 단추 ① 온보딩 | 시험 단계·남은 기간·**과목별 자신감** 입력 → 자신감 낮은 과목에 가중치(w) | `Onboarding.jsx`, `scheduler.subjectWeight` |
| EBS 단추 ② 추천 카드 | 추천 주제·추천 이유·연결 자료 출처를 한 카드에 | `RecommendationCards` |
| EBS 단추 ③ 학습 경로 | 취약 과목을 고르고 관련 자료를 입문 → 개념 → 문제 풀이 → 총정리 순서로 안내 | `pages/LearningPath.jsx`, `/api/learning-path` |

## 6. 명세서와 달라진 점·팀 확인 필요

- **비회원 권한**: 명세 3.8 권한 표는 비회원의 자료 허브 조회를 ‘불가’로 두었지만, 벤치마킹(파워 CBT)을 반영해 자료 허브 조회와 스케줄 미리보기(저장 안 함)를 비회원에게 열었습니다. 표를 갱신하거나, 원래대로 막으려면 `routes/public.js`의 `/materials`·`/plans/preview`를 인증 라우터로 옮기면 됩니다.
- **오답 메모 1건 = 문서 1건, 취약도는 누적 집계 문서**(`users/{uid}/meta/wrongStats`)로 계산합니다. 일일 읽기 한도(사용자당 100건)를 지키기 위한 설계이며, 어긋나면 `POST /api/weakness/rebuild`로 재계산합니다.
- **AI 호출은 SDK 대신 `fetch`**로 각 제공사 REST API를 부릅니다(의존성 최소화). 명세의 ‘공식 Node.js SDK’를 쓰려면 `ai/providers.js`의 해당 어댑터만 바꾸면 됩니다. `AI_MODEL`은 선정 시점의 공식 문서에서 확인해 넣으세요.
- **시드 시험 일정은 예시 날짜**입니다. 반드시 Q-Net 공고를 확인해 관리자 화면에서 수정하세요.
- **시드 학습 자료 14건**은 실제 공개 사이트(Q-Net, W3Schools, Python 공식 문서 등)의 대표 주소입니다. 등록 전 링크 점검을 돌리고, 명세 목표(초기 50건)만큼 관리자 화면에서 추가하세요. 크롤링·본문 저장은 하지 않습니다.
- 호출 제한(분당 60회)은 서버 메모리 기준이라 서버리스 인스턴스가 여러 개면 인스턴스별로 집계됩니다. 엄격히 지켜야 하면 Firestore/Redis 저장소로 바꾸세요.
- React 컴포넌트 단위 테스트(React Testing Library)는 포함하지 않았습니다. 테스트 계획서의 ‘React 컴포넌트’ 항목은 추가 작업이 필요합니다.

## 7. 학습량 산정·우선순위 알고리즘 설계 근거

> 중간 발표 피드백(2026-11) 반영 정리. 코드: `server/src/services/scheduler.js`, `progressCalc.js`, `summary.js`
> 테스트: `server/tests/scheduler.test.js` "UC-03 과목 우선순위·교차 배치", "개인 학습 속도 계수"

### 7.1 피드백과 조치 요약

| # | 피드백 | 원인 / 현황 | 조치 |
|---|---|---|---|
| 1 | 진도율이 가장 낮은 과목(DB 10%)보다 다른 과목(소프트웨어 개발)이 오늘 과제로 배정됨 | 과목 마스터 순서(1과목→5과목)대로 한 과목씩 끝내는 **순차 배치**였음. 우선순위는 시간 "양"에만 반영되고 "순서"에는 반영되지 않았음 | **최저 진도 우선 교차 배치**로 변경 (7.3). 과제마다 배정 근거 표시, 스케줄 화면에 과목별 배분 근거 표 |
| 2 | 학습량을 시간으로 환산·배분하는 이유와 근거 | 근거 정리 부족 | 이론적 근거·제도 사례·유사 서비스 정리 (7.4). 표준 시간을 개인 실측 기록으로 보정하는 **개인 학습 속도 계수** 추가 |
| 3 | 자체 설계 수식·가중치의 근거와 검증 | 가중치는 설계 가정이며 실험 검증은 없음 | 구성 요소별 근거 성격(규정/이론/설계 가정/실측 보정) 구분, 성질 테스트·민감도 분석 추가, 검증 계획 수립 (7.5) |
| 4 | 시간 기준 학습 관리 유사 시스템 | 발표에서 구체 명칭 제시 못함 | Motion, Shovel, Todait 등 비교표 (7.6) |
| 5 | 진도율·성취도 산정 기준 | 진도율은 학습 완료 기록 기준. 성취도와 구분 설명 없음 | 정의 분리, 진도 화면에 산정 기준과 과목별 성취도 근거 별도 표시 (7.7) |

### 7.2 문제 재현 (데모 계정 시나리오)

데모 계정: 필기, 평일 하루 2시간, 시작 진도 설계 40% · 개발 20% · DB 10% · 언어 30% · 정보시스템 0%, 레벨테스트 자신감 DB·정보시스템 "낮음", DB 오답 다수. 3주 학습(과제 약 80% 완료) 후 상태를 같은 순수 함수로 재현한 결과:

| 항목 | 기존 (순차 배치) | 개선 (최저 진도 우선 교차 배치) |
|---|---|---|
| 첫 3주 과목별 배정 시간 | 설계 740분, 개발 1,045분, **DB·언어·정보시스템 0분** | 정보시스템 780분, DB 835분, 개발 180분, 언어·설계 0분 |
| 3주 후 과목 진도율 | 설계 90.3 / 개발 64.1 / **DB 10.0** / 언어 30.0 / 정보시스템 0.0 | 설계 40.0 / 개발 30.3 / DB 35.2 / 언어 30.0 / 정보시스템 39.6 |
| 과목 간 진도 격차(최고−최저) | 90.3%p | 10.0%p |
| 3주 후 "오늘 할 일" | 소프트웨어 개발 120분 | DB 60분 + 프로그래밍 언어 60분 |

기존 방식은 앞 과목을 끝내야 다음 과목으로 넘어가므로, 진도가 낮은 4·5과목은 계획 후반까지 손대지 않는다. 정보처리기사 필기는 **과목당 40점 미만이면 평균과 관계없이 과락**이므로, 특정 과목이 늦게 시작되는 구조는 불합격 위험을 키운다.

### 7.3 학습 우선순위 결정 알고리즘 (피드백 1)

#### 7.3.1 두 단계로 분리: "얼마나(양)"와 "무엇부터(순서)"

1. **양 — 과목별 총 배정 시간**: 단원별 필요 학습량 `need`(7.4)에 비례해 가용 시간을 나눈다. 가용 시간이 부족하면 비율대로 줄이고, 60% 미만이면 핵심 단원을 2배 가중해 우선 배분한다(기존과 동일).
2. **순서 — 날짜별 과목 선택**: 하루를 50분 안팎의 블록으로 나누고(하루 2시간 → 2블록, 최대 3과목), 블록마다 동적 우선순위가 가장 큰 과목을 고른다.

#### 7.3.2 우선순위 식

```
P  = (1 − 과목 진도율) × w                               … 계획 시작 시점 우선순위(순위 표시)
P' = (1 − 예상 진도율) × w                               … 블록을 배정할 때마다 다시 계산
예상 진도율 = 현재 진도율 + (100 − 현재 진도율) × (배정한 시간 ÷ 과목 총 배정 시간)
w  = clamp(1 + 자신감 보정 + 0.5 × 오답 비중, 1.0, 1.5)   … 자신감 보정: 낮음 0.3 · 보통 0.1 · 높음 0
```

- **진도율**은 단원 표준 시간 가중 평균(진도 화면과 같은 값)이라 과목 크기와 무관한 "부족한 정도"를 나타낸다. 과목 크기는 양(1단계)에서 반영된다.
- 블록을 줄 때마다 그 과목의 예상 진도가 올라가 P'가 줄어든다. 따라서 **진도가 가장 낮은(취약한) 과목부터 끌어올리고, 다른 과목과 수준이 비슷해지면 번갈아 진행**한다. 학습 기간이 끝나면 모든 과목이 배정량을 다 써서 예상 진도 100%에 함께 도달한다.
- 과목 안의 단원 순서(선수 학습 순서)는 바꾸지 않는다. 총정리 단계는 핵심 단원을 먼저 회독한다.
- 밀린 과제를 재배분할 때도 우선순위가 높은 과목부터 빈 시간을 차지하고, 오늘 할 일 목록도 우선순위 순으로 보여 준다.

#### 7.3.3 설계 근거

| 설계 요소 | 근거 |
|---|---|
| 최저 진도 우선(max-min) | 과락 규정(과목당 40점 이상 + 평균 60점 이상) 때문에 목표는 "평균 진도 최대화"가 아니라 "가장 약한 과목 끌어올리기"다. 자원을 가장 적게 받은 쪽부터 채우는 방식은 네트워크 자원 배분의 max-min fairness(water-filling)와 같은 원리다(Bertsekas & Gallager, 1992). |
| 과목 교차 배치 | 같은 학습 시간이면 한 번에 몰아서 하는 것보다 나눠서 반복하는 분산 학습이 장기 기억에 유리하다(Cepeda et al., 2006; Dunlosky et al., 2013에서 "높은 효용"으로 평가). 서로 다른 내용을 섞는 교차 학습도 효과가 보고됐다(Rohrer & Taylor, 2007; Kornell & Bjork, 2008). |
| 하루 과목 수 제한(50분 블록) | 과목을 너무 잘게 바꾸면 전환 부담이 생겨 한 블록은 학교 수업 1교시(45~50분) 관례를 따랐다. **설계 가정**이다. |
| 배정 근거 표시 | 과제 카드에 "우선순위 2/5 · 과목 진도 10% · 자신감 낮음 · 오답 비중 50%"처럼 표시하고, AI 추천이 아니라 규칙 기반 계산임을 밝힌다. 스케줄 화면에서 과목별 P, w, 필요 학습량, 배정 시간 비율을 표로 확인할 수 있다. |

> **AI 추천과의 구분**: 스케줄·오늘 할 일·배정 시간은 모두 위 규칙에 따른 결정적(deterministic) 계산이다. AI는 "AI 추천" 화면에서 학습 상태 요약을 받아 공부할 주제와 허브 자료를 고르는 데만 쓰며, 실패하면 규칙 기반 추천으로 대체한다.

### 7.4 시간 기반 학습량 산정의 근거 (피드백 2)

#### 7.4.1 왜 "시간"을 단위로 쓰는가

1. **학습 이론**: Carroll(1963)의 학교 학습 모형은 학습 정도를 `학습에 실제로 쓴 시간 ÷ 학습에 필요한 시간`의 함수로 정의한다. Bloom(1968)의 완전 학습(mastery learning)은 이 모형에서 출발해 "필요한 시간을 충분히 주면 대부분 학습자가 목표에 도달한다"고 보았다. 본 시스템의 `need`(필요 시간)와 배정 시간이 이 두 항에 해당한다.
2. **제도에서 쓰는 학습량 단위**: 국내 대학 학점은 학기당 15시간 이상 수업을 1학점으로 정하고(고등교육법 시행령 제14조), 유럽 ECTS는 1학점을 학습자 학습량 25~30시간으로 정의한다(ECTS Users' Guide, 2015). 학습량을 시간으로 나타내는 것은 교육 제도에서 일반적인 방식이다.
3. **서로 다른 활동을 하나의 단위로 합산**: 개념 학습·문제 풀이·회독은 쪽수나 문항 수로는 비교할 수 없지만 시간으로는 더하고 나눌 수 있다. 사용자의 제약(하루 가용 시간, 학습 요일)도 시간이므로 "필요 시간 vs 가용 시간"을 바로 비교해 부족 여부와 권장 하루 시간을 안내할 수 있다.
4. **유사 서비스의 관행**: 일정 자동 배치 도구(Motion), 학생용 학습 플래너(Shovel)가 모두 과제별 소요 시간 추정치와 가용 시간을 비교하는 방식을 쓴다(7.6).

#### 7.4.2 산정 기준

```
need(단원) = 표준 학습 시간 × (1 − 단원 진도율) × w × 학습 단계 배율 × 개인 학습 속도 계수
```

| 항목 | 값 | 근거의 성격 |
|---|---|---|
| 단원 표준 학습 시간 | 단원별 1.5~8시간 (필기 5과목 합계 103시간) | **설계 가정(팀 추정)**. 단원명은 출제기준(NCS 능력단위)과 대응되지만 시간 값 자체는 공식 수치가 아니다. 아래 속도 계수로 개인별 보정하고, 누적 기록으로 재보정한다. |
| 1 − 진도율 | 남은 분량 비율 | 정의 (남은 학습량은 남은 분량에 비례) |
| 학습 단계 배율 | 입문 1.2 · 개념 1.0 · 문제 풀이 0.8 · 총정리 0.6 | 설계 가정. 이미 개념을 본 단계일수록 같은 단원에 드는 시간이 줄어든다는 가정 |
| 개인 학습 속도 계수 | 기본 1.0, 범위 0.7~1.5 | **실측 보정**(7.4.3) |

#### 7.4.3 개인 학습 속도 계수 (신규)

표준 학습 시간은 평균적인 학습자를 가정한 값이고, 사람은 대체로 자기 작업 시간을 실제보다 짧게 잡는다(계획 오류, Buehler et al., 1994). 그래서 실제 학습 기록으로 보정한다.

```
원시 계수 = Σ 실제 학습 시간 ÷ Σ 계획 시간          (완료 + 실제 시간을 기록한 학습 과제)
속도 계수 = clamp( (n × 원시 계수 + 10 × 1.0) / (n + 10), 0.7, 1.5 )
```

- 기록이 적을 때 한두 건에 계획이 크게 흔들리지 않도록, 1.0인 가상 기록 10건을 섞는다(경험적 베이즈 방식의 수축 추정). 기록이 쌓일수록 실측값에 가까워진다. 예) 5건이 1.5배 → 1.17, 90건이 1.2배 → 1.18
- 완료 체크·실제 시간 입력·완료 취소 때 `users/{uid}/meta/pace`에 누적·차감한다(추가 읽기 1건). 다음 스케줄 생성과 하루 필요 시간 추천부터 반영된다.
- 진도율에는 실제 시간을 넣지 않는다(7.7). 실제 시간은 "남은 학습량 추정"에만 쓴다.

### 7.5 자체 설계 수식의 타당성 검토 (피드백 3)

#### 7.5.1 근거 성격별 구분

| 구성 요소 | 성격 | 설명 |
|---|---|---|
| 과목 균형(과락 대비), 과목 동일 비중 | **시험 규정** | 필기 5과목 각 20문항, 과목당 40점 이상·평균 60점 이상 |
| 시간 단위 학습량, 필요 시간 대비 배정 시간 | **이론·제도** | Carroll(1963), Bloom(1968), 학점·ECTS |
| 분산·교차 배치, 시험 전 총정리 기간 | **이론** | Cepeda et al.(2006), Dunlosky et al.(2013), Roediger & Karpicke(2006, 인출 연습) |
| 최저 진도 우선 | **알고리즘 원리** | max-min fairness |
| 수축 추정(속도 계수) | **통계 원리** | 표본이 적을 때 사전값 쪽으로 당기는 추정 |
| w의 0.3/0.1/0.5, 상한 1.5, 단계 배율, 총정리 비율 10/15/25/40%, 50분 블록, 여유 배율 1.3 | **설계 가정** | 실험으로 정한 값이 아니다. 방향(약할수록 더)과 범위(상한)만 근거가 있다. |

#### 7.5.2 지금 할 수 있는 검증 (구현 완료)

1. **성질 검증 테스트** (`scheduler.test.js`): 수식의 정확한 값 대신 반드시 지켜야 할 성질을 검사한다.
   - 진도가 낮고 취약한 과목일수록 우선순위가 높다 / 한 과목 진도만 낮추면 그 과목의 순위·배정 시간이 내려가지 않는다(단조성)
   - 과목별 배정 시간 비율 = 필요 학습량 비율 (±1%p)
   - 학습 기간 1/3 시점에 과목 간 예상 진도 격차가 처음(40%p)의 절반 이하로 줄어든다
   - 기존 순차 방식보다 학습 기간 중간의 최저 과목 진도가 20%p 이상 높다
   - 일별 배정 ≤ 가용 시간, 시험 전날까지 종료, 미학습 단원 누락 0건, 과목 안 단원 순서 유지
   - 속도 계수: 기록 없음 1.0, 수축·상하한, 필요 학습량에 비례 반영
2. **민감도 분석**: 데모 계정에서 자신감 보정(0.3, 0.1), 오답 계수(0.5), 상한(1.5)을 각각 ±50% 바꿔도 과목 우선순위(정보시스템 > DB > 개발 > 언어 > 설계)는 바뀌지 않았다. 가중치를 모두 빼도(진도만 사용) 같은 순서였다. 즉 **순위는 주로 진도 차이로 정해지고, 가중치는 진도가 비슷한 과목 사이의 순서와 배정량을 조정하는 보조 역할**이다. 가중치 값이 조금 틀려도 결론이 뒤집히지 않는다.

#### 7.5.3 앞으로 할 검증 (계획)

| 검증 | 방법 | 판단 기준 |
|---|---|---|
| 표준 학습 시간 타당성 | 단원별 `실제 시간 ÷ 계획 시간` 분포 집계(완료 과제) | 단원별 중앙값이 0.8~1.2 밖이면 표준 시간 조정 |
| 필요 시간 예측 정확도 | 스케줄 생성 시 예측한 단원 소요 시간 vs 실제 완료까지 걸린 시간 | 평균 절대 백분율 오차(MAPE) 추이 |
| 배치 방식 효과 | 순차 배치 vs 최저 진도 우선 사용자 비교(가능하면 무작위 배정) | 과목별 최저 진도, 과제 완료율, 레벨테스트 재응시 점수 향상 |
| 가중치 조정 | 위 데이터를 모은 뒤 w 계수를 바꿔 가며 예측 오차 비교 | 오차가 가장 작은 값 채택 |

### 7.6 유사 시스템 벤치마킹 (피드백 4)

| 시스템 | 학습량 단위 | 자동 배치 방식 | 본 시스템에 반영한 요소 |
|---|---|---|---|
| **Motion** (AI 일정 관리) | 과제별 소요 시간(duration) | 소요 시간·시작일·마감일·우선순위를 근무 시간에 맞춰 자동 배치, 일정이 바뀌거나 마감을 넘기면 다음 빈 시간으로 재배치 | 시간 단위 과제, 우선순위 기반 배치, 밀린 과제 자동 재배분 |
| **Shovel** (대학생 학습 플래너, Purdue 대학 도입) | 과제별 예상 시간 | 가용 학습 시간과 필요 시간을 비교해 여유(cushion) 표시, 빈 시간을 기본적으로 학습 시간으로 봄 | 필요 시간 vs 가용 시간 비교, 부족 시 권장 하루 시간·요일 추가 안내 |
| **Todait** (학습 계획 앱) | 학습 분량(쪽·문항 등) | 배울 분량과 목표 날짜를 넣으면 하루 분량을 자동 계산, 하루를 건너뛰면 남은 분량을 이후 날짜에 재분배 | 시험일 역산 자동 분배, 미완료 재분배 |
| 시중 수험서 "n주 완성 플랜" | 일자별 단원·쪽수 | 고정 순서(과목 순)의 일정표 | (기존 순차 배치와 유사. 개인 진도·취약도를 반영하지 못하는 한계를 개선점으로 삼음) |
| Anki | 복습 카드 수 | 망각 예측에 따른 간격 반복 | 시간이 아닌 기억 강도 기준. 총정리·오답 복습 단계에 참고 |

차별점: 위 도구들은 사용자가 소요 시간을 직접 입력하거나(Motion, Shovel) 분량만 나눈다(Todait). 본 시스템은 **시험 출제 단원별 표준 시간 + 개인 진도·자신감·오답 + 실측 속도 보정**으로 필요 시간을 자동 산정하고, **과락 규정을 고려한 최저 진도 우선 배치**를 한다.

> 각 서비스 기능은 공식 도움말·앱 소개 기준(2026-11 확인). 발표 전 화면 캡처로 한 번 더 확인 권장.

### 7.7 학습 진도율과 성취도 (피드백 5)

| 구분 | 의미 | 산정 기준 | 화면 |
|---|---|---|---|
| **진도율** | 학습 범위를 얼마나 다뤘나 | **학습 완료 기록 기준.** 오늘 할 일 완료 체크 시 단원 진도 += (100 − 계획 당시 진도) × 과제 계획 시간 ÷ 단원 총 계획 시간. 진도 화면에서 직접 0/25/50/75/100% 입력도 가능. 과목·전체 진도율 = 단원 진도의 **표준 학습 시간 가중 평균** | 진도 체크, 홈, 대시보드 |
| 실제 학습 시간 | 실제로 쓴 시간 | 완료 기록 시 입력. **진도율에는 반영하지 않고** 개인 학습 속도 계수에만 사용 | 과제 카드 완료 기록 |
| **성취도** | 내용을 얼마나 알고 있나 | 하나의 점수로 합치지 않고 출처별로 표시: ① 레벨테스트 과목별 정답 수 ② 학습 기록의 단원별 이해도 자기평가(잘 이해/보통/어려움) ③ 오답 취약 비중 | 진도 체크 화면 과목별 "성취도 근거" |

- 진도율이 100%여도 이해도 "어려움"이나 오답이 많으면 성취도는 낮을 수 있다. 이 경우 복습 필요 단원과 취약 유형으로 다음 복습 주제를 제안한다.
- 성취도를 하나의 점수로 합치지 않은 이유: 합치려면 또 다른 자체 가중치가 필요하고, 현재 문제 풀이 정답 기록이 없어(오답만 기록) 정답률을 계산할 수 없기 때문이다. 정답 기록(문항 풀이 수·정답 수)을 받는 기능을 추가하면 과목별 정답률을 성취도 지표로 쓸 수 있다(후속 과제).

### 7.8 예상 질문 답변

**Q. 진도가 가장 낮은 과목이 왜 오늘 과제가 아니었나? AI인가?**
A. AI가 아니라 규칙 기반 알고리즘이다. 이전 버전은 과목을 순서대로 하나씩 끝내는 방식이라 4·5과목이 뒤로 밀렸다. 지금은 블록마다 `(1 − 예상 진도율) × 취약 가중치`가 가장 큰 과목을 고르기 때문에 진도가 가장 낮고 취약한 과목이 먼저 배정되고, 과제 카드에 배정 근거가 표시된다. 같은 데모 조건에서 3주 후 과목 간 진도 격차가 90%p에서 10%p로 줄었다.

**Q. 학습량을 왜 시간으로 계산하나?**
A. Carroll의 학습 모형이 학습 정도를 "필요한 시간 대비 쓴 시간"으로 정의하고, 학점·ECTS도 학습량을 시간으로 정한다. 사용자 제약(하루 시간, 요일)이 시간이라 필요량과 바로 비교할 수 있고, Motion·Shovel 같은 일정 도구도 같은 방식을 쓴다.

**Q. 수식은 검증된 것인가?**
A. 구조(남은 분량 비례, 약한 과목 우선, 분산 배치)는 시험 규정과 학습 연구에 근거하지만, 가중치 값(0.3, 0.5, 상한 1.5 등)은 설계 가정이다. 대신 ① 성질 테스트로 단조성·비례·균형을 검증했고 ② 가중치를 ±50% 바꿔도 순위가 바뀌지 않음을 확인했고 ③ 개인 실제 학습 시간으로 표준 시간을 자동 보정하며 ④ 누적 기록으로 예측 오차를 측정해 값을 조정할 계획이다.

**Q. 진도율은 무엇을 기준으로 계산하나?**
A. 학습 완료 기록이다. 학습 시간이나 문제 풀이 여부가 아니라 완료 체크한 과제의 계획 분량만큼 단원 진도가 오르고, 과목 진도율은 표준 학습 시간으로 가중 평균한다. 지식 습득 정도는 성취도로 따로 보여 준다(레벨테스트·이해도·오답).

### 7.9 한계와 후속 과제

- 단원 표준 학습 시간은 팀 추정값이다. NCS 학습모듈·수험서 분량과 비교하고, 실측 기록(단원별 실제/계획 비율)으로 재보정해야 한다.
- 스케줄은 생성 시점의 진도로 계산한다. 진도가 크게 달라지면(차이 20%p 이상) 재생성을 제안하지만, 주기적 자동 재계산은 아직 없다.
- 성취도는 자기평가·레벨테스트 기반이라 객관성이 제한적이다. 문제 풀이 정답 기록 기능이 필요하다.
- 시드 시험 일정·과목 구성은 예시다. 2027년 필기 과목 개편 관련 글이 있으므로 Q-Net 공고 확인 후 마스터 데이터를 갱신해야 한다.

### 7.10 참고문헌

- Bertsekas, D., & Gallager, R. (1992). *Data Networks* (2nd ed.), Prentice Hall. (max-min fairness)
- Bloom, B. S. (1968). Learning for mastery. *Evaluation Comment*, 1(2).
- Buehler, R., Griffin, D., & Ross, M. (1994). Exploring the "planning fallacy". *Journal of Personality and Social Psychology*, 67(3), 366–381.
- Carroll, J. B. (1963). A model of school learning. *Teachers College Record*, 64, 723–733.
- Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks. *Psychological Bulletin*, 132(3), 354–380.
- Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). Improving students' learning with effective learning techniques. *Psychological Science in the Public Interest*, 14(1), 4–58.
- European Commission (2015). *ECTS Users' Guide 2015*.
- Kornell, N., & Bjork, R. A. (2008). Learning concepts and categories: Is spacing the "enemy of induction"? *Psychological Science*, 19(6), 585–592.
- Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning. *Psychological Science*, 17(3), 249–255.
- Rohrer, D., & Taylor, K. (2007). The shuffling of mathematics problems improves learning. *Instructional Science*, 35, 481–498.
- 고등교육법 시행령 제14조(학점당 이수시간: 매 학기 15시간 이상)
- Motion 도움말 "Auto-scheduling": https://www.usemotion.com/help/time-management/auto-scheduling
- Purdue University, "Shovel – The Cushion": https://purdue.edu/teaching-learning/programs/sst/assets/Shovel - The Cushion.pdf
- Todait App Store 소개: https://mwm.ai/ko/apps/todait-adaptive-study-planner/6764323822

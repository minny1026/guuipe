# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 응답 규칙

- 사용자의 질문에는 항상 한국어로 답합니다.

## 프로젝트 개요

학교 스포츠 풀리그(예: 6학년 배드민턴, 1~4반 × A~D 리그)용 실시간 점수판입니다. 관리자가 `/admin`에서 점수를 입력하면 `/t/:slug` 공개 점수판이 Firestore 실시간 구독으로 바로 바뀝니다. 화면 문구, 오류 메시지, 주석, README가 모두 한국어이므로 새 문구도 한국어로 작성하세요.

기술: **Firebase Hosting + Cloud Firestore + Firebase Authentication, 무료(Spark) 요금제 기준 — Cloud Functions 없음, 서버 없음.** 프론트엔드는 `public/`의 순수 HTML/CSS/ES 모듈이며 **빌드 과정이 없습니다**. Firebase JS SDK는 gstatic CDN ES 모듈로 가져옵니다(`public/js/firebase.js`에서만). 단일 학교용이며 멀티 테넌트가 아닙니다.

## 명령어

```powershell
npm install
npm run dev                 # 에뮬레이터(Hosting 5000, Firestore 8080, Auth 9099, UI 4000). 프로젝트 ID demo-guui, 데이터는 .emulator-data/에 저장
npm run create-admin        # 에뮬레이터에 공용 관리자 계정 생성/비번 재설정 + admins/{uid} 등록. ADMIN_PASSWORD 환경변수로 비대화형. --prod면 운영
npm run seed                # 예시 대회(badminton-6)
npm test                    # 순수 함수 테스트(standings, state) — 에뮬레이터 불필요
npm run test:rules          # 보안 규칙 테스트(firebase emulators:exec, Java 21+ 필요)
node --test --test-name-pattern="<이름>" tests/state.test.js
npm run deploy              # firebase deploy --only hosting,firestore
npm run backup -- --prod    # Admin SDK로 Firestore 전체 JSON 백업 → backups/
```

린터·포매터는 설정되어 있지 않습니다.

## 구조

- **보안 모델:** 서버가 없으므로 `firestore.rules`가 권한과 값 검증의 최종 관문입니다. 관리자 = `admins/{uid}` 문서가 있는 로그인 사용자. `admins`는 클라이언트에서 쓰기 금지(콘솔·Admin SDK 스크립트로만). 준비 중(`draft`) 대회와 그 경기는 관리자만 읽을 수 있고, 공개 목록 질의는 반드시 `where('status','!=','draft')`여야 규칙을 통과합니다. 데이터 모양이나 쓰기 방식을 바꾸면 **규칙과 `tests/rules.test.js`를 함께 고치세요.**
- **로그인:** 화면은 비밀번호만 받고 `config.js`의 `ADMIN_EMAIL` 공용 계정으로 `signInWithEmailAndPassword`합니다(사용자 결정: 개인 계정·권한 구분 없음). 세션 지속성은 `browserSessionPersistence`.
- **데이터 계층:** Firestore 읽기·쓰기는 모두 `public/js/data.js`에 둡니다. 쓰기는 `writeBatch`로 대회 문서와 `auditLog` 기록을 함께 커밋합니다. 대회 생성은 트랜잭션으로 slug 중복을 막고 문서 하나로 만듭니다.
- **데이터 구조(읽기 비용 절감이 목적 — 사용자 결정):** 경기는 대회 문서 안 `matches` 맵에 둡니다. `tournaments/{slug}`(teams `[{id:'T1',name}]`, leagues `[{id:'L1',code,name}]`, points, status, `matches{ 'L1-R1-1': {league, round, seq, home, away, homeScore, awayScore, updatedAt?} }`, `lastMatch`, createdAt, updatedAt), `auditLog/{auto}`(tournament, action, detail, uid, at). 점수 저장은 `FieldPath('matches', id, ...)`로 그 경기 필드만 바꾸고 `lastMatch`에 경기 ID를 넣습니다. 규칙은 바뀐 키 집합을 꺼낼 수 없어서 `lastMatch`로 "그 경기만 바뀌었는지"와 값을 검사합니다. 여러 경기를 한 번에 바꾸는 쓰기(모든 점수 지우기)는 관리자에게만 허용하고 규칙에서 개별 검사는 못 합니다. 팀 수·리그 구성·대진은 생성 후 변경 불가. 예전 구조(`tournaments/{slug}/matches/{id}` 하위 문서)는 관리자 화면이 대회를 열 때 `migrateIfNeeded`로 옮기고 지웁니다(규칙은 하위 문서 읽기·삭제만 허용).
- **구독 절약:** `whileVisible()`이 화면이 30초 넘게 안 보이면 onSnapshot을 끊고, 보이면 다시 구독합니다(`watchTournament`, `watchTournamentList`).
- **상태 변환(순수):** `public/js/state.js`의 `buildState(slug, tournamentDoc, matchDocs)`가 화면이 쓰는 상태 객체(`tournament, teams, leagues, matches, standings, overall, progress`, 경기 필드는 `league_id/home_team_id/home_score` 등 snake_case)를 만듭니다. 입력 검증(`validate*`)과 CSV도 여기 있으며 Firebase를 import하지 않으므로 Node 테스트와 `scripts/`에서 함께 씁니다. 순위는 `standings.js`(승점 → 승자승(동점 팀끼리 맞대결 승점, 종합은 전 리그 합산) → 그래도 같으면 공동 순위 — 사용자 결정: 배드민턴은 점수 많은 팀이 이기므로 득점·실점은 순위·화면에 쓰지 않음), 대진은 `schedule.js`. 무승부는 입력 금지(`validateScore`와 규칙 `validScore`).
- **실시간:** `data.watchTournament`가 대회 문서 하나를 `onSnapshot`으로 구독해 전체 상태를 넘깁니다(예전 구조면 하위 컬렉션도 함께). `fromCache` 메타데이터로 동기화 표시를 합니다.
- **화면 그리기:** `common.js`의 `createBoard()`를 공개 화면(`board.js`)과 관리자 화면(`admin.js`)이 함께 씁니다. 구조(팀·리그·경기)가 바뀔 때만 DOM 뼈대를 다시 만들고 나머지는 값만 바꾸기 때문에, 들어오는 상태가 관리자가 입력 중인 칸을 덮어쓰지 않습니다. 이 동작을 유지하세요. 경기·팀·리그 ID는 문자열입니다.
- **Firebase 설정:** 코드에 apiKey 등을 적지 않고 `firebase.js`가 Hosting 예약 주소 `/__/firebase/init.json`에서 읽습니다. `localhost`/`127.0.0.1`이면 Auth·Firestore 에뮬레이터에 자동 연결합니다. SDK 버전을 올릴 때는 `firebase.js`의 import URL 세 개를 함께 바꾸세요.
- **보안 헤더:** `firebase.json`의 Hosting 헤더에 CSP가 있습니다. 스크립트는 `'self'`와 `https://www.gstatic.com`만 허용하므로 인라인 스크립트를 넣지 말고 `public/js/`에 두세요. 인라인은 `style` 속성만 허용. html/js/css는 `Cache-Control: no-cache`.
- **관리 스크립트:** `scripts/_firebase-admin.js`가 기본은 에뮬레이터(`demo-guui`), `--prod`면 `.firebaserc`의 프로젝트와 Application Default Credentials를 씁니다.

## 운영 참고

- Spark 무료 한도(Firestore 읽기 하루 5만 회 등)를 넘으면 그날은 멈춥니다. README 4장 참고.
- 운영 Firebase 프로젝트는 `guuipe`(`.firebaserc`), 주소는 https://guuipe.web.app 입니다.
- `main`에 push하면 `.github/workflows/deploy.yml`이 테스트(단위·규칙) 후 `firebase deploy --only hosting,firestore`를 실행합니다(비밀 값 `FIREBASE_SERVICE_ACCOUNT_GUUIPE`). 손으로 `npm.cmd run deploy`도 여전히 가능합니다.
- 소스는 GitHub **공개** 저장소 https://github.com/minny1026/guuipe (`main`)에 있습니다. 비밀번호·서비스 계정 키·토큰을 커밋하지 마세요. 줄바꿈은 LF(`core.autocrlf false`).
- 이 PC의 PowerShell은 실행 정책 때문에 `npm`/`npx`(.ps1)가 막힙니다. `npm.cmd`, `npx.cmd`로 실행하세요.

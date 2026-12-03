# 리그전 실시간 점수판 (guui-league)

학교 스포츠 리그전(예: 6학년 배드민턴 A·B·C·D 리그)을 위한 **실시간 점수판 웹 서비스**입니다.
관리자가 점수를 넣으면 교실 TV·학생 휴대폰의 점수판이 1초 안에 함께 바뀝니다.

| 구성 | 기술 | 위치 |
|---|---|---|
| 웹 호스팅 | Firebase Hosting(HTTPS·CDN 자동) | `public/`, `firebase.json` |
| DB·실시간 | Cloud Firestore(실시간 구독) | `public/js/data.js` |
| 보안 | Firestore 보안 규칙 | `firestore.rules` |
| 로그인 | Firebase Authentication(이메일/비밀번호) | `public/js/data.js` |
| 화면 | HTML · CSS · 자바스크립트 ES 모듈(빌드 과정 없음) | `public/` |

**별도 서버가 없습니다.** 브라우저가 Firestore에 직접 읽고 쓰며, 누가 무엇을 할 수 있는지는 `firestore.rules`가 Google 서버에서 강제합니다.
그래서 무료(Spark) 요금제만으로 운영할 수 있습니다.

---

## 1. 주요 기능

- **대회 여러 개 운영:** 팀(반) 2~16개, 리그 1~12개. 대진표(풀리그)는 자동으로 만들어집니다.
- **실시간 점수판:** `/t/대회주소`. 로그인 없이 누구나 볼 수 있고 종합 순위와 리그별 순위를 보여 줍니다.
- **순위 규칙:** 승점 → **승자승**(승점이 같은 팀끼리 치른 경기의 승점) 순이고, 그래도 같으면 공동 순위입니다. 종합 순위의 승자승은 모든 리그의 맞대결을 합쳐 따집니다. 배드민턴처럼 경기마다 점수를 더 많이 낸 팀이 이기므로 득점·실점은 순위에 쓰지 않습니다(경기 점수는 기록으로 남음). **무승부는 입력할 수 없습니다.** 승·패 승점은 대회마다 정할 수 있습니다.
- **관리자 화면(`/admin`):** **비밀번호만 입력**해 로그인합니다. 점수 입력(자동 저장), 팀 이름·승점·공개 상태 바꾸기, 점수 초기화, 대회 삭제.
- **준비 중 대회:** 공개 상태를 '준비 중'으로 두면 관리자만 볼 수 있습니다(보안 규칙으로 막음).
- **변경 기록:** 언제 어떤 점수가 바뀌었는지 남습니다. 대회를 지워도 기록은 남고, 아무도 고치거나 지울 수 없습니다.
- **QR코드·CSV:** 브라우저에서 바로 만들어 줍니다. **TV 모드:** 점수판의 '전체 화면' 버튼.
- **오프라인 표시:** 인터넷이 끊기면 마지막 값을 보여 주고, 다시 연결되면 자동으로 따라잡습니다.

### 관리자 로그인 방식

Firebase 로그인은 이메일이 필요해서, 관리자들이 **계정 하나를 함께 씁니다**.
화면에는 비밀번호 칸만 있고, 내부적으로 `public/js/config.js`의 `ADMIN_EMAIL`(기본 `admin@guui-league.local`) 계정으로 로그인합니다.
그 계정이 `admins` 명단에 있어야 쓰기 권한이 생깁니다. 누가 Firebase에 다른 계정을 만들어도 명단에 없으면 아무것도 바꿀 수 없습니다.

- 비밀번호는 관리자 화면 → 계정 관리에서 바꿉니다. 바꾸면 다른 선생님들께 알려 주세요.
- 브라우저(탭)를 닫으면 로그아웃됩니다(학교 공용 PC 대비).
- 로그인 실패가 반복되면 Firebase가 잠시 막습니다.
- 계정을 함께 쓰므로 **변경 기록에 개인 이름은 남지 않습니다.**

---

## 2. 내 PC에서 실행(개발·시험용)

실제 Firebase 대신 **에뮬레이터**(내 PC에서 도는 가짜 Firebase)를 씁니다. 운영 데이터에는 영향이 없습니다.

준비물: Node.js 22 이상, **Java 21 이상**(Firestore 에뮬레이터용)

```powershell
npm install
npm run dev          # 에뮬레이터 켜기 → http://localhost:5000 (관리 화면 http://localhost:4000)
```
에뮬레이터가 켜진 상태에서 **다른 터미널**에서:
```powershell
npm run create-admin # 관리자 비밀번호 정하기
npm run seed         # 예시 대회(6학년 배드민턴) 만들기
```
에뮬레이터 데이터는 끌 때 `.emulator-data/`에 저장되고 다음에 켤 때 다시 불러옵니다.

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 에뮬레이터(Hosting·Firestore·Auth) 켜기 |
| `npm test` | 순위·대진·상태 변환 자동 테스트 |
| `npm run test:rules` | 보안 규칙 자동 테스트(Java 필요) |
| `npm run create-admin` | 관리자 계정 만들기 / 비밀번호 재설정 |
| `npm run seed` | 예시 대회 만들기 |
| `npm run backup -- --prod` | 운영 DB를 `backups/`에 JSON으로 백업 |
| `npm run deploy` | 운영에 배포(화면 + 보안 규칙 + 색인) |

---

## 3. 운영 배포(처음 한 번)

### ① Firebase 프로젝트 만들기 — https://console.firebase.google.com
1. **프로젝트 추가** → 이름 입력(예: `guui-league`). Google 애널리틱스는 꺼도 됩니다. 요금제는 무료(Spark) 그대로 둡니다.
2. **프로젝트 설정 → 내 앱 → 웹 앱(</>) 추가.** Hosting 설정 체크는 하지 않아도 됩니다. (화면이 이 설정을 자동으로 읽습니다.)
3. **빌드 → Authentication → 시작하기 → 로그인 방법 → 이메일/비밀번호 사용 설정.**
4. **빌드 → Firestore Database → 데이터베이스 만들기** → 위치 `asia-northeast3 (서울)` → **프로덕션 모드**.
   위치는 나중에 바꿀 수 없습니다.

### ② 배포
```powershell
npx firebase login             # 브라우저에서 Google 계정으로 로그인
npx firebase use --add         # 방금 만든 프로젝트 고르기(별칭: default) → .firebaserc 생성
npm run deploy                 # 화면 + 보안 규칙 + 색인 배포
```
배포가 끝나면 주소가 나옵니다: `https://<프로젝트ID>.web.app`

### ③ 관리자 계정 등록(콘솔에서, 가장 쉬움)
1. **Authentication → 사용자 → 사용자 추가**
   - 이메일: `admin@guui-league.local` (`public/js/config.js`의 `ADMIN_EMAIL`과 같아야 함)
   - 비밀번호: 관리자들이 함께 쓸 비밀번호(8자 이상, 추측하기 어렵게)
2. 추가된 사용자의 **사용자 UID**를 복사합니다.
3. **Firestore Database → 컬렉션 시작** → 컬렉션 ID `admins` → 문서 ID에 **복사한 UID** → 필드 `name`(문자열) = `관리자` → 저장.
4. `https://<프로젝트ID>.web.app/admin`에서 비밀번호로 로그인되는지 확인합니다.

### ④ 권장 설정
- **Authentication → 설정 → 사용자 작업:** '가입(생성) 사용 설정'을 끄면 아무나 계정을 만들 수 없습니다(꺼도 콘솔에서는 추가 가능).
- **Authentication → 설정 → 승인된 도메인:** 학교 도메인을 연결했다면 추가합니다.
- **Hosting → 커스텀 도메인 추가:** 예) `league.myschool.kr`. HTTPS 인증서는 자동입니다.
- **Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보:** 브라우저 API 키에 'HTTP 리퍼러 제한'으로 내 도메인만 허용합니다.

### 운영 프로젝트에서 스크립트 실행(선택)
`create-admin`, `seed`, `backup`에 `-- --prod`를 붙이면 운영 프로젝트에 실행됩니다. 이때는 인증 정보가 필요합니다.
- Google Cloud CLI가 있다면: `gcloud auth application-default login`
- 또는 Firebase 콘솔 → 프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성 → 파일 경로를 `GOOGLE_APPLICATION_CREDENTIALS` 환경변수에 지정. **이 키 파일은 절대 공유하거나 폴더에 올리지 마세요.**

### ⑤ GitHub에 push하면 자동 배포
`.github/workflows/deploy.yml`이 `main`에 push될 때마다 **테스트(단위 + 보안 규칙) → 통과하면 배포**합니다. Pull Request에서는 테스트만 돌립니다. 진행 상황은 GitHub 저장소의 **Actions** 탭에서 봅니다.

처음 한 번, GitHub에 배포용 열쇠(서비스 계정 키)를 넣어야 합니다.
1. 이 폴더의 터미널에서 실행합니다.
   ```powershell
   npx.cmd firebase init hosting:github
   ```
   - 저장소를 물으면 `minny1026/guuipe`를 입력하고, 브라우저가 열리면 GitHub 권한을 허용합니다.
   - 서비스 계정이 만들어지고 GitHub 비밀 값 **`FIREBASE_SERVICE_ACCOUNT_GUUIPE`**가 자동으로 등록됩니다(키 파일은 PC에 남지 않음).
   - "build script" 질문과 "PR이 merge될 때 자동 배포" 질문은 모두 **N**(배포는 우리 워크플로가 함).
   - 이 명령이 `.github/workflows/firebase-hosting-*.yml` 파일을 만들면 지워도 됩니다.
2. 이 계정은 화면(Hosting) 배포 권한만 받으므로, 보안 규칙 배포 권한을 더해 줍니다.
   [Google Cloud IAM](https://console.cloud.google.com/iam-admin/iam?project=guuipe)에서 `github-action-…@guuipe.iam.gserviceaccount.com` 줄의 연필(수정) → **다른 역할 추가**로 아래 3개를 넣고 저장:
   - **Firebase 규칙 관리자**(Firebase Rules Admin)
   - **Cloud Datastore 색인 관리자**(Cloud Datastore Index Admin)
   - **서비스 사용량 소비자**(Service Usage Consumer)
3. 저장소 **Actions** 탭 → "테스트와 배포" → **Run workflow**로 한 번 돌려 확인합니다.

---

## 4. 무료(Spark) 요금제 한도 — 꼭 확인

| 항목 | 하루 무료 한도 | 이 앱에서 쓰는 양(대략) |
|---|---|---|
| Firestore 읽기 | 50,000회 | 점수판을 한 번 열 때 1회, 이후 점수가 바뀔 때마다 **화면이 켜져 있는** 기기당 1회 |
| Firestore 쓰기 | 20,000회 | 점수 1번 저장 = 2회(대회 문서 + 변경 기록) |
| Hosting 전송량 | 하루 360MB | 화면 한 번 여는 데 약 0.3MB(글꼴 제외) |

**읽기를 아끼는 장치**
- 경기를 대회 문서 하나에 넣어 점수판을 열 때 읽기가 1회입니다(예전 구조는 경기 수 + 1회).
- 화면이 30초 넘게 안 보이면(휴대폰 화면 꺼짐, 다른 앱·탭으로 이동) 실시간 연결을 끊습니다. 다시 보면 1회 읽고 최신 점수로 따라잡습니다. 계속 켜 둔 TV는 그대로 실시간입니다.

예) 4팀·4리그(24경기)를 300명이 열고 점수를 96번 입력할 때, 점수가 바뀌는 순간 화면을 켜 두고 있는 기기가 평균 100대라면 → 읽기 약 300 + 96×100 ≈ **1만 회**. 예전 구조에서는 약 3만 6천 회였습니다. 실제 값은 학생들이 화면을 켜 두는 시간에 따라 달라집니다.
**한도를 넘으면 그날 자정(미국 태평양 시간)까지 점수판이 멈춥니다.** 학생 수가 많은 행사라면 미리 Blaze(종량제)로 바꿔 두세요. 한도 안에서는 Blaze도 0원이고, Google Cloud 콘솔에서 예산 알림을 걸 수 있습니다.
사용량은 Firebase 콘솔 → Firestore → 사용량에서 확인합니다.

---

## 5. 폴더 구조

```
guui/
├─ firebase.json              Hosting(주소 규칙·보안 헤더·캐시) + 에뮬레이터 설정
├─ firestore.rules            ── 보안 규칙(권한과 값 검증의 최종 관문)
├─ firestore.indexes.json     변경 기록 조회용 색인
├─ public/                    ── 배포되는 화면
│  ├─ index.html · board.html(/t/:slug) · admin.html(/admin)
│  ├─ css/app.css
│  └─ js/
│     ├─ config.js            관리자 계정 이메일 등 앱 설정
│     ├─ firebase.js          Firebase 초기화(에뮬레이터 자동 연결)
│     ├─ data.js              데이터 계층: Firestore 읽기·쓰기, 로그인
│     ├─ state.js             문서 → 화면 상태 변환, 입력 검증, CSV(순수 함수)
│     ├─ standings.js         순위 계산(순수 함수)
│     ├─ schedule.js          풀리그 대진 생성(순수 함수)
│     ├─ common.js            점수판 그리기, QR, 공용 UI
│     ├─ index.js · board.js · admin.js   화면별 코드
│     └─ vendor/qrcode.mjs    QR코드 라이브러리(MIT, qrcode-generator)
├─ scripts/                   create-admin · seed-sample · backup (Firebase Admin SDK)
└─ tests/                     순위·상태 변환 테스트, 보안 규칙 테스트
```

## 6. 데이터 구조(Firestore)

| 경로 | 내용 | 읽기 | 쓰기 |
|---|---|---|---|
| `admins/{uid}` | 관리자 명단 | 본인만 | 금지(콘솔·스크립트로만) |
| `tournaments/{slug}` | 이름, 부제목, 상태(draft/live/finished), 승점, 팀 목록, 리그 목록, **경기 전체(`matches` 맵)** | 공개 대회는 누구나, 준비 중은 관리자 | 관리자(경기는 점수만 바꿀 수 있음) |
| `auditLog/{id}` | 대회, 동작, 내용, 시각 | 관리자 | 관리자가 추가만(수정·삭제 금지) |

- 문서 ID가 곧 점수판 주소(slug)입니다. 경기 ID는 `L1-R1-1`(리그-라운드-순서) 형식이고 `matches` 맵의 키입니다.
- **읽기 비용을 줄이려고 경기를 대회 문서 하나에 넣습니다.** 점수판을 열 때 읽기 1회, 점수가 바뀔 때 보는 화면당 1회입니다. 가장 큰 대회(16팀 × 12리그, 1,440경기)도 문서 한도(1MiB)의 약 1/5입니다.
- 예전 구조(경기마다 `tournaments/{slug}/matches/{id}` 문서)로 만든 대회는 관리자 화면에서 열면 자동으로 새 구조로 옮겨집니다.
- 팀 수와 리그 구성은 대회를 만든 뒤 바꿀 수 없습니다(대진표가 그것으로 만들어졌기 때문). 팀 이름은 바꿀 수 있습니다.
- 순위는 저장하지 않고 화면에서 매번 계산합니다(`state.js` → `standings.js`).

## 7. 백업과 복원

- **CSV:** 관리자 화면·점수판의 CSV 버튼으로 결과를 엑셀 파일로 받을 수 있습니다. 초기화·삭제 전에 받아 두세요.
- **전체 백업:** `npm run backup -- --prod` → `backups/backup-날짜-시각.json`(최근 30개 유지).
- **Google 관리형 백업·내보내기**(일정 백업, 특정 시점 복구)는 Blaze 요금제에서 쓸 수 있습니다.

## 8. 운영 점검 목록

- [ ] 관리자 비밀번호가 8자 이상이고 추측하기 어려운가(계정을 함께 쓰므로 특히 중요)
- [ ] `admins` 명단에 관리자 계정 하나만 있는가
- [ ] Authentication에서 가입(생성)을 막았는가
- [ ] 행사 규모가 무료 한도 안에 드는가(4장), 넘으면 Blaze + 예산 알림을 걸었는가
- [ ] `npm run test:rules`가 통과한 규칙만 배포했는가
- [ ] 큰 행사 전에 CSV나 `npm run backup -- --prod`로 백업했는가

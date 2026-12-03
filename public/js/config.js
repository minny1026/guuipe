// 앱 설정. Firebase 프로젝트 설정(apiKey 등)은 Hosting이 자동으로 주므로 여기에 적지 않는다.

// 관리자 화면은 비밀번호만 입력받고, 내부적으로 이 이메일의 Firebase 계정으로 로그인한다.
// 관리자들이 계정 하나를 함께 쓴다. 바꾸면 Firebase Authentication의 계정 이메일도 같이 바꿔야 한다.
// (실제로 메일을 받는 주소가 아니어도 된다. scripts/create-admin.js도 이 값을 쓴다.)
export const ADMIN_EMAIL = 'admin@guui-league.local';

// 관리자 비밀번호 최소 길이(Firebase 자체 최소는 6자)
export const PASSWORD_MIN = 8;

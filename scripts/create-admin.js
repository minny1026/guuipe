// 관리자 계정 만들기 / 비밀번호 재설정 (관리자들이 함께 쓰는 계정 하나)
//   에뮬레이터: npm run create-admin
//   운영:       npm run create-admin -- --prod
//   비대화형:   ADMIN_PASSWORD 환경변수로 비밀번호 전달
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { FieldValue } from 'firebase-admin/firestore';
import { auth, db } from './_firebase-admin.js';
import { ADMIN_EMAIL, PASSWORD_MIN } from '../public/js/config.js';

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  password = await rl.question(`관리자 비밀번호(${PASSWORD_MIN}자 이상): `);
  rl.close();
}
if (!password || password.length < PASSWORD_MIN) {
  console.error(`\n비밀번호는 ${PASSWORD_MIN}자 이상이어야 합니다.`);
  process.exit(1);
}

let user;
try {
  user = await auth.getUserByEmail(ADMIN_EMAIL);
  await auth.updateUser(user.uid, { password });
  await auth.revokeRefreshTokens(user.uid); // 다른 기기의 로그인 끊기
  console.log('\n✔ 관리자 비밀번호를 바꿨습니다.');
} catch (e) {
  if (e.code !== 'auth/user-not-found') throw e;
  user = await auth.createUser({ email: ADMIN_EMAIL, password, displayName: '관리자' });
  console.log('\n✔ 관리자 계정을 만들었습니다.');
}
await db.doc(`admins/${user.uid}`).set({ name: '관리자', createdAt: FieldValue.serverTimestamp() }, { merge: true });
console.log(`✔ 관리자 명단(admins/${user.uid})에 등록했습니다.`);
process.exit(0);

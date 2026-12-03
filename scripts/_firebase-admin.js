// 관리 스크립트 공용: Firebase Admin SDK 초기화.
//   기본값: 로컬 에뮬레이터(npm run dev 실행 중이어야 함)
//   --prod : 실제 Firebase 프로젝트. 인증 정보가 필요하다(README의 "운영 프로젝트에서 스크립트 실행" 참고).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const prod = process.argv.includes('--prod');

function prodProjectId() {
  if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT;
  try {
    return JSON.parse(fs.readFileSync(path.join(root, '.firebaserc'), 'utf8')).projects.default;
  } catch {
    console.error('Firebase 프로젝트 ID를 찾지 못했습니다. 먼저 `npx firebase use --add`로 프로젝트를 고르세요.');
    process.exit(1);
  }
}

if (!prod) {
  process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
}

export const projectId = prod ? prodProjectId() : 'demo-guui';
const app = initializeApp(prod ? { credential: applicationDefault(), projectId } : { projectId });
export const auth = getAuth(app);
export const db = getFirestore(app);

console.log(prod ? `▶ 운영 프로젝트: ${projectId}` : '▶ 로컬 에뮬레이터 (운영 프로젝트는 --prod)');

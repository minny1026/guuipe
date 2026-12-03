// Firebase 초기화와 SDK 함수 모음. 다른 모듈은 Firebase SDK를 직접 가져오지 말고 여기서 가져온다.
// 빌드 과정이 없으므로 Google CDN(gstatic)의 ES 모듈을 쓴다. 버전을 올릴 때는 아래 세 줄을 함께 바꾼다.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, connectAuthEmulator, setPersistence, browserSessionPersistence,
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator,
  doc, collection, query, where, orderBy, limit,
  getDoc, getDocs, onSnapshot, runTransaction, writeBatch, serverTimestamp, FieldPath,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

export {
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword,
  doc, collection, query, where, orderBy, limit,
  getDoc, getDocs, onSnapshot, runTransaction, writeBatch, serverTimestamp, FieldPath,
};

// 로컬 개발(npm run dev)에서는 에뮬레이터에 붙는다.
export const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

// Firebase Hosting(과 Hosting 에뮬레이터)이 제공하는 예약 주소에서 프로젝트 설정을 읽는다.
// → 설정 값을 코드에 적어 둘 필요가 없고, 프로젝트를 바꿔도 코드를 고치지 않아도 된다.
async function loadConfig() {
  const res = await fetch('/__/firebase/init.json');
  if (!res.ok) throw new Error('Firebase 설정을 읽지 못했어요. Firebase Hosting 또는 npm run dev로 열어 주세요.');
  return res.json();
}

export const app = initializeApp(await loadConfig());
export const auth = getAuth(app);
export const db = getFirestore(app);

if (isLocal) {
  connectAuthEmulator(auth, `http://${location.hostname}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, location.hostname, 8080);
}

// 학교 공용 PC를 고려해 브라우저(탭)를 닫으면 로그아웃되게 한다.
await setPersistence(auth, browserSessionPersistence);

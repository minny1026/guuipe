// Firestore 보안 규칙 테스트 — 에뮬레이터가 필요하다: npm run test:rules
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where,
  serverTimestamp, Timestamp, FieldPath,
} from 'firebase/firestore';

let env;
const ADMIN = 'admin-uid';
const t0 = Timestamp.fromDate(new Date('2026-01-01'));

const match = (home = 'T1', away = 'T2', seq = 1) => ({ league: 'L1', round: 1, seq, home, away, homeScore: null, awayScore: null });
const tournament = (status = 'live') => ({
  title: '배드민턴', subtitle: '', status, points: { win: 3, draw: 1, loss: 0 },
  teams: [{ id: 'T1', name: '1반' }, { id: 'T2', name: '2반' }, { id: 'T3', name: '3반' }, { id: 'T4', name: '4반' }],
  leagues: [{ id: 'L1', code: 'A', name: 'A리그' }],
  matches: { 'L1-R1-1': match('T1', 'T2', 1), 'L1-R1-2': match('T3', 'T4', 2) },
  createdAt: t0, updatedAt: t0,
});
const legacyTournament = () => { const { matches, ...rest } = tournament(); return rest; };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-guui-rules',
    firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', ADMIN), { name: '관리자' });
    await setDoc(doc(db, 'tournaments', 'open'), tournament('live'));
    await setDoc(doc(db, 'tournaments', 'secret'), tournament('draft'));
    // 예전 구조(경기 하위 문서) 대회
    await setDoc(doc(db, 'tournaments', 'old'), legacyTournament());
    await setDoc(doc(db, 'tournaments', 'old', 'matches', 'L1-R1-1'), { ...match(), updatedAt: t0 });
  });
});

const anon = () => env.unauthenticatedContext().firestore();
const admin = () => env.authenticatedContext(ADMIN).firestore();
const stranger = () => env.authenticatedContext('someone-else').firestore(); // 가입은 했지만 관리자 명단에 없음
// data.js setScore와 같은 모양의 쓰기
const score = (db, slug, id, h, a, extra = []) => updateDoc(doc(db, 'tournaments', slug),
  new FieldPath('matches', id, 'homeScore'), h, new FieldPath('matches', id, 'awayScore'), a,
  new FieldPath('matches', id, 'updatedAt'), serverTimestamp(), 'updatedAt', serverTimestamp(), 'lastMatch', id, ...extra);

test('누구나 공개 대회(경기 포함)를 읽을 수 있다', async () => {
  await assertSucceeds(getDoc(doc(anon(), 'tournaments', 'open')));
  await assertSucceeds(getDocs(query(collection(anon(), 'tournaments'), where('status', '!=', 'draft'))));
  await assertSucceeds(getDocs(collection(anon(), 'tournaments', 'old', 'matches'))); // 예전 구조도 옮기기 전까지 보임
});

test('준비 중 대회는 관리자만 읽는다', async () => {
  await assertFails(getDoc(doc(anon(), 'tournaments', 'secret')));
  await assertFails(getDocs(collection(anon(), 'tournaments'))); // 조건 없는 목록 질의 거부
  await assertFails(getDoc(doc(stranger(), 'tournaments', 'secret')));
  await assertSucceeds(getDoc(doc(admin(), 'tournaments', 'secret')));
  await assertSucceeds(getDocs(collection(admin(), 'tournaments')));
});

test('관리자 명단은 클라이언트에서 쓸 수 없다', async () => {
  await assertFails(setDoc(doc(stranger(), 'admins', 'someone-else'), { name: '해커' }));
  await assertFails(setDoc(doc(admin(), 'admins', 'x'), { name: 'x' }));
  await assertSucceeds(getDoc(doc(admin(), 'admins', ADMIN)));
  await assertFails(getDoc(doc(stranger(), 'admins', ADMIN)));
});

test('점수: 관리자만, 0~999 정수, 둘 다 넣거나 둘 다 비우기, 무승부 금지', async () => {
  await assertFails(score(anon(), 'open', 'L1-R1-1', 21, 18));
  await assertFails(score(stranger(), 'open', 'L1-R1-1', 21, 18));
  await assertSucceeds(score(admin(), 'open', 'L1-R1-1', 21, 18));
  await assertSucceeds(score(admin(), 'open', 'L1-R1-1', null, null));
  await assertFails(score(admin(), 'open', 'L1-R1-1', 5, null));
  await assertFails(score(admin(), 'open', 'L1-R1-1', 1000, 1));
  await assertFails(score(admin(), 'open', 'L1-R1-1', 1.5, 1));
  await assertFails(score(admin(), 'open', 'L1-R1-1', 15, 15));
  // lastMatch를 다른 경기로 속이거나 빼면 거부
  await assertFails(updateDoc(doc(admin(), 'tournaments', 'open'),
    new FieldPath('matches', 'L1-R1-1', 'homeScore'), 15, new FieldPath('matches', 'L1-R1-1', 'awayScore'), 15,
    new FieldPath('matches', 'L1-R1-1', 'updatedAt'), serverTimestamp(), 'updatedAt', serverTimestamp(), 'lastMatch', 'L1-R1-2'));
  // lastMatch를 안 보내면 예전 값(L1-R1-1)이 남으므로 다른 경기(L1-R1-2)를 바꾸면 거부
  await assertFails(updateDoc(doc(admin(), 'tournaments', 'open'),
    new FieldPath('matches', 'L1-R1-2', 'homeScore'), 21, new FieldPath('matches', 'L1-R1-2', 'awayScore'), 10,
    new FieldPath('matches', 'L1-R1-2', 'updatedAt'), serverTimestamp(), 'updatedAt', serverTimestamp()));
});

test('경기 대진은 바꾸거나 더하거나 뺄 수 없다', async () => {
  const t = doc(admin(), 'tournaments', 'open');
  await assertFails(updateDoc(t, new FieldPath('matches', 'L1-R1-1', 'home'), 'T3', 'updatedAt', serverTimestamp()));
  await assertFails(updateDoc(t, new FieldPath('matches', 'L1-R9-1'), match('T1', 'T3'), 'updatedAt', serverTimestamp()));
  await assertFails(updateDoc(t, { matches: { 'L1-R1-1': match() }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(t, new FieldPath('matches', 'L1-R1-1', 'hacked'), true, 'updatedAt', serverTimestamp()));
});

test('모든 점수 지우기(여러 경기를 한 번에)는 관리자만', async () => {
  await assertSucceeds(score(admin(), 'open', 'L1-R1-1', 21, 18));
  await assertSucceeds(score(admin(), 'open', 'L1-R1-2', 21, 10));
  const clearBoth = (db) => score(db, 'open', 'L1-R1-1', null, null, [
    new FieldPath('matches', 'L1-R1-2', 'homeScore'), null, new FieldPath('matches', 'L1-R1-2', 'awayScore'), null,
    new FieldPath('matches', 'L1-R1-2', 'updatedAt'), serverTimestamp(),
  ]);
  await assertFails(clearBoth(stranger()));
  await assertSucceeds(clearBoth(admin()));
});

test('대회 만들기·고치기 검증', async () => {
  const fresh = { ...tournament(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await assertFails(setDoc(doc(stranger(), 'tournaments', 'new-one'), fresh));
  await assertSucceeds(setDoc(doc(admin(), 'tournaments', 'new-one'), fresh));
  await assertFails(setDoc(doc(admin(), 'tournaments', 'no-matches'), legacyTournament())); // 새 대회는 경기 맵 필수
  await assertFails(setDoc(doc(admin(), 'tournaments', 'Bad Slug'), fresh));
  await assertFails(setDoc(doc(admin(), 'tournaments', 'x-title'), { ...fresh, title: 'x'.repeat(61) }));
  await assertFails(setDoc(doc(admin(), 'tournaments', 'x-extra'), { ...fresh, owner: 'me' }));
  await assertFails(setDoc(doc(admin(), 'tournaments', 'x-status'), { ...fresh, status: 'public' }));

  const t = doc(admin(), 'tournaments', 'open');
  await assertSucceeds(updateDoc(t, { title: '새 이름', status: 'finished', updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(t, { teams: [{ id: 'T1', name: '일반' }, { id: 'T2', name: '2반' }, { id: 'T3', name: '3반' }, { id: 'T4', name: '4반' }], updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(t, { teams: [{ id: 'T1', name: '1반' }, { id: 'T2', name: '2반' }], updatedAt: serverTimestamp() })); // 팀 수 변경 금지
  await assertFails(updateDoc(t, { leagues: [], updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(t, { points: { win: 99, draw: 1, loss: 0 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(t, { points: { win: 0, draw: 0, loss: 0 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(t, { points: { win: 1, draw: 3, loss: 0 }, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(t, { points: { win: 2, draw: 1, loss: 0 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(anon(), 'tournaments', 'open'), { title: '해킹', updatedAt: serverTimestamp() }));
});

test('예전 구조 대회 옮기기: 관리자가 맵을 넣고 하위 문서를 지운다', async () => {
  const map = { 'L1-R1-1': match() };
  await assertFails(updateDoc(doc(stranger(), 'tournaments', 'old'), { matches: map, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(admin(), 'tournaments', 'old'), { matches: map, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(anon(), 'tournaments', 'old', 'matches', 'L1-R1-1')));
  await assertSucceeds(deleteDoc(doc(admin(), 'tournaments', 'old', 'matches', 'L1-R1-1')));
  // 하위 문서는 새로 만들거나 고칠 수 없다
  await assertFails(setDoc(doc(admin(), 'tournaments', 'open', 'matches', 'x'), { ...match(), updatedAt: serverTimestamp() }));
});

test('삭제는 관리자만', async () => {
  await assertFails(deleteDoc(doc(anon(), 'tournaments', 'open')));
  await assertFails(deleteDoc(doc(stranger(), 'tournaments', 'open')));
  await assertSucceeds(deleteDoc(doc(admin(), 'tournaments', 'open')));
});

test('변경 기록: 관리자만 남기고 읽으며, 고치거나 지울 수 없다', async () => {
  const entry = { tournament: 'open', action: 'match.score', detail: {}, uid: ADMIN, at: serverTimestamp() };
  const ref = await assertSucceeds(addDoc(collection(admin(), 'auditLog'), entry));
  await assertFails(addDoc(collection(admin(), 'auditLog'), { ...entry, uid: 'other' })); // 남의 이름으로 기록 금지
  await assertFails(addDoc(collection(stranger(), 'auditLog'), { ...entry, uid: 'someone-else' }));
  await assertFails(getDocs(collection(anon(), 'auditLog')));
  await assertSucceeds(getDocs(query(collection(admin(), 'auditLog'), where('tournament', '==', 'open'))));
  await assertFails(updateDoc(doc(admin(), 'auditLog', ref.id), { action: 'x' }));
  await assertFails(deleteDoc(doc(admin(), 'auditLog', ref.id)));
});

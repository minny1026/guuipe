// 데이터 계층: Firestore 읽기·쓰기를 모두 여기에 모은다(이전 server/store.js 역할).
// 권한과 값 범위는 firestore.rules가 최종적으로 막고, 여기서는 같은 기준으로 먼저 검사해 친절한 메시지를 준다.
//
// 데이터 구조 (읽기 비용을 줄이려고 경기를 대회 문서 안에 둔다 → 점수판 하나 = 문서 하나 = 읽기 1회)
//   admins/{uid}                         관리자 명단(콘솔·스크립트로만 등록)
//   tournaments/{slug}                   title, subtitle, status, points, teams[{id,name}], leagues[{id,code,name}],
//                                        matches{ 'L1-R1-1': {league, round, seq, home, away, homeScore, awayScore, updatedAt?} },
//                                        createdAt, updatedAt
//   tournaments/{slug}/matches/{id}      (예전 구조) 관리자가 대회를 열면 matches 맵으로 옮기고 지운다
//   auditLog/{auto}                      tournament, action, detail, uid, at
import {
  auth, db, doc, collection, query, where, orderBy, limit,
  getDoc, getDocs, onSnapshot, runTransaction, writeBatch, serverTimestamp, FieldPath,
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword,
} from './firebase.js';
import { ADMIN_EMAIL, PASSWORD_MIN } from './config.js';
import {
  buildState, planTournament, makeSlug, matchesToMap, validatePoints, DEFAULT_POINTS,
  validateTournamentCreate, validateTournamentPatch, validateTeamName, validateScore,
} from './state.js';

const BATCH = 400; // Firestore 일괄 쓰기 한도(500)보다 여유 있게
// 화면이 이만큼 안 보이면 실시간 구독을 끊는다(잠깐 다른 앱을 봤다 돌아오는 경우는 그대로 둠)
const HIDDEN_GRACE_MS = 30_000;

export class AppError extends Error {
  constructor(message, field) { super(message); this.field = field; }
}
const check = (r) => { if (r.error) throw new AppError(r.error, r.field); return r.value; };

/** Firebase 오류를 한국어 메시지로 바꾼다. */
export function friendly(e) {
  if (e instanceof AppError) return e.message;
  const code = e?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') return '비밀번호가 맞지 않습니다.';
  if (code === 'auth/too-many-requests') return '시도가 너무 많습니다. 잠시 뒤에 다시 시도하세요.';
  if (code === 'auth/network-request-failed' || code === 'unavailable') return '인터넷 연결을 확인해 주세요.';
  if (code === 'auth/requires-recent-login') return '보안을 위해 다시 로그인한 뒤 시도해 주세요.';
  if (code === 'permission-denied') return '권한이 없습니다. 다시 로그인해 주세요.';
  if (code === 'not-found') return '대상을 찾을 수 없습니다. 이미 삭제되었을 수 있어요.';
  return e?.message || '알 수 없는 오류가 났습니다.';
}

const randomHex = (n = 3) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const tRef = (slug) => doc(db, 'tournaments', slug);
const mCol = (slug) => collection(db, 'tournaments', slug, 'matches');

function audit(batchOrTx, slug, action, detail = {}) {
  batchOrTx.set(doc(collection(db, 'auditLog')), {
    tournament: slug, action, detail, uid: auth.currentUser.uid, at: serverTimestamp(),
  });
}

// ---------------- 인증 ----------------

/** 비밀번호만으로 로그인(공용 관리자 계정). 관리자 명단에 없으면 로그아웃시킨다. */
export async function login(password) {
  if (!password) throw new AppError('비밀번호를 입력하세요.');
  const cred = await signInWithEmailAndPassword(auth, ADMIN_EMAIL, password);
  if (!(await isAdminUser(cred.user))) {
    await signOut(auth);
    throw new AppError('관리자로 등록되지 않은 계정입니다. 설치 안내(README)의 관리자 등록 단계를 확인하세요.');
  }
  return cred.user;
}
export const logout = () => signOut(auth);

async function isAdminUser(user) {
  try { return (await getDoc(doc(db, 'admins', user.uid))).exists(); }
  catch { return false; }
}

/** 로그인 상태가 바뀔 때마다 cb(user|null). 관리자 명단에 있는 사용자만 user로 넘긴다. */
export function watchAdmin(cb) {
  return onAuthStateChanged(auth, async (user) => cb(user && (await isAdminUser(user)) ? user : null));
}

export async function changePassword(current, next) {
  if (!next || next.length < PASSWORD_MIN) throw new AppError(`새 비밀번호는 ${PASSWORD_MIN}자 이상이어야 합니다.`);
  const user = auth.currentUser;
  if (!user) throw new AppError('로그인이 필요합니다.');
  try {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(ADMIN_EMAIL, current));
  } catch (e) {
    if (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password') throw new AppError('현재 비밀번호가 맞지 않습니다.');
    throw e;
  }
  await updatePassword(user, next);
}

// ---------------- 읽기(실시간) ----------------

/**
 * 화면(탭)이 보일 때만 구독한다. 안 보인 지 HIDDEN_GRACE_MS가 지나면 끊고, 다시 보이면 새로 구독한다.
 * 주머니 속 휴대폰·뒤에 깔린 탭이 점수가 바뀔 때마다 읽기를 쓰지 않게 하려는 것. 계속 켜 둔 TV는 그대로 실시간.
 * @param start 구독을 시작하고 해제 함수를 돌려주는 함수
 */
function whileVisible(start, onPause) {
  let stop = null; let timer = null;
  const pause = () => { timer = null; if (stop) { stop(); stop = null; onPause?.(); } };
  const sync = () => {
    clearTimeout(timer);
    if (document.visibilityState !== 'hidden') { if (!stop) stop = start(); }
    else timer = setTimeout(pause, HIDDEN_GRACE_MS);
  };
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => { document.removeEventListener('visibilitychange', sync); clearTimeout(timer); timer = null; stop?.(); stop = null; };
}

/**
 * 대회 목록을 실시간으로 받는다(화면이 보일 때만).
 * 공개 화면은 준비 중(draft) 대회를 빼고 묻는다(보안 규칙이 그런 질의만 허용).
 */
export function watchTournamentList({ admin = false } = {}, onList, onError) {
  const q = admin ? collection(db, 'tournaments') : query(collection(db, 'tournaments'), where('status', '!=', 'draft'));
  return whileVisible(() => onSnapshot(q, (qs) => {
    const list = qs.docs.map((d) => {
      const { matches, ...rest } = d.data(); // 목록에는 경기 정보가 필요 없다
      return { slug: d.id, ...rest };
    }).sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
    onList(list);
  }, onError));
}

/**
 * 대회 하나의 전체 상태를 실시간으로 받는다(대회 문서 하나로 순위까지 계산). 화면이 보일 때만 구독한다.
 * 아직 예전 구조(경기 하위 문서)인 대회는 하위 문서도 함께 구독한다.
 * @returns {() => void} 구독 해제 함수
 */
export function watchTournament(slug, { onState, onMissing, onError, onSync }) {
  return whileVisible(() => {
    let gone = false; let legacyStop = null; let legacyDocs = null; let latest = null;
    const stopLegacy = () => { legacyStop?.(); legacyStop = null; legacyDocs = null; };
    const stop = onSnapshot(tRef(slug), { includeMetadataChanges: true }, (s) => {
      onSync?.(!s.metadata.fromCache);
      if (!s.exists()) { if (!s.metadata.fromCache) { gone = true; stopLegacy(); onMissing?.(); } return; }
      gone = false; latest = s.data();
      if (latest.matches) { stopLegacy(); onState(buildState(slug, latest)); return; }
      if (legacyDocs) onState(buildState(slug, latest, legacyDocs));
      if (!legacyStop) {
        legacyStop = onSnapshot(mCol(slug), (qs) => {
          legacyDocs = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (latest && !latest.matches) onState(buildState(slug, latest, legacyDocs));
        }, (e) => { if (!gone) onError?.(e); });
      }
    }, (e) => { gone = true; onError?.(e); });
    return () => { stop(); stopLegacy(); };
  }, () => onSync?.(false));
}

export async function loadAudit(slug, n = 200) {
  const qs = await getDocs(query(collection(db, 'auditLog'), where('tournament', '==', slug), orderBy('at', 'desc'), limit(n)));
  return qs.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------------- 쓰기 ----------------

/** 대회를 만든다(모든 리그의 대진이 대회 문서 안에 함께 들어감). @returns {Promise<string>} slug */
export async function createTournament(input) {
  const v = check(validateTournamentCreate(input));
  const slug = v.slug || makeSlug(v.title, randomHex());
  const now = serverTimestamp();

  // 같은 주소가 있으면 덮어쓰지 않도록 트랜잭션으로 확인 후 만든다.
  await runTransaction(db, async (tx) => {
    const cur = await tx.get(tRef(slug));
    if (cur.exists()) throw new AppError('이미 쓰고 있는 주소입니다.', 'slug');
    tx.set(tRef(slug), { ...planTournament(v), createdAt: now, updatedAt: now });
    audit(tx, slug, 'tournament.create', { title: v.title, teams: v.teams, leagues: v.leagues.map((l) => l.code) });
  });
  return slug;
}

/**
 * 예전 구조(경기마다 하위 문서)의 대회를 새 구조(대회 문서 안 matches 맵)로 옮긴다. 관리자 화면에서 대회를 열 때 부른다.
 * @returns {Promise<boolean>} 옮겼으면 true
 */
export async function migrateIfNeeded(slug) {
  const snap = await getDoc(tRef(slug));
  if (!snap.exists() || snap.data().matches) return false;
  const qs = await getDocs(mCol(slug));
  const patch = { matches: matchesToMap(qs.docs.map((d) => ({ id: d.id, ...d.data() }))), updatedAt: serverTimestamp() };
  // 승점이 규칙에 맞지 않게 저장된 예전 대회(예: 0/0/0)는 화면이 계산하던 기본값으로 함께 고친다(안 그러면 규칙이 거부)
  if (validatePoints(snap.data().points).error) patch.points = { ...DEFAULT_POINTS };
  const first = writeBatch(db);
  first.update(tRef(slug), patch);
  audit(first, slug, 'tournament.migrate', { matches: qs.size });
  await first.commit();
  // 옮긴 뒤 예전 하위 문서 정리(중간에 끊겨도 화면은 새 구조만 보므로 문제없음)
  for (let i = 0; i < qs.docs.length; i += BATCH) {
    const b = writeBatch(db);
    for (const d of qs.docs.slice(i, i + BATCH)) b.delete(d.ref);
    await b.commit();
  }
  return true;
}

export async function updateTournament(slug, patch) {
  const v = check(validateTournamentPatch(patch));
  const b = writeBatch(db);
  b.update(tRef(slug), { ...v, updatedAt: serverTimestamp() });
  audit(b, slug, 'tournament.update', v);
  await b.commit();
}

/** 팀 이름 바꾸기. teams는 현재 상태의 팀 목록. */
export async function renameTeam(slug, teams, teamId, name) {
  const n = check(validateTeamName(name));
  const old = teams.find((t) => t.id === teamId);
  if (!old) throw new AppError('팀을 찾을 수 없습니다.');
  if (teams.some((t) => t.id !== teamId && t.name === n)) throw new AppError('같은 이름의 팀이 이미 있습니다.');
  const b = writeBatch(db);
  b.update(tRef(slug), { teams: teams.map((t) => ({ id: t.id, name: t.id === teamId ? n : t.name })), updatedAt: serverTimestamp() });
  audit(b, slug, 'team.rename', { teamId, from: old.name, to: n });
  await b.commit();
}

/** 경기 점수 저장(둘 다 null이면 결과 취소) */
export async function setScore(slug, match, home, away) {
  const v = check(validateScore(home, away));
  const now = serverTimestamp();
  const f = (k) => new FieldPath('matches', match.id, k);
  const b = writeBatch(db);
  // 이 경기의 점수 필드만 바꾼다 → 다른 관리자가 동시에 다른 경기를 입력해도 서로 덮어쓰지 않는다
  // lastMatch: 보안 규칙이 '이 경기만 바뀌었는지' 확인하는 데 쓴다
  b.update(tRef(slug), f('homeScore'), v.home, f('awayScore'), v.away, f('updatedAt'), now, 'updatedAt', now, 'lastMatch', match.id);
  audit(b, slug, 'match.score', { matchId: match.id, from: [match.home_score, match.away_score], to: [v.home, v.away] });
  await b.commit();
}

/** 모든 점수 지우기(쓰기 한 번 → 보는 화면마다 읽기 한 번) */
export async function resetScores(slug, matches) {
  const now = serverTimestamp();
  const targets = matches.filter((m) => m.home_score != null || m.away_score != null);
  const args = targets.flatMap((m) => [
    new FieldPath('matches', m.id, 'homeScore'), null,
    new FieldPath('matches', m.id, 'awayScore'), null,
    new FieldPath('matches', m.id, 'updatedAt'), now,
  ]);
  const b = writeBatch(db);
  if (args.length) b.update(tRef(slug), 'updatedAt', now, ...args);
  audit(b, slug, 'tournament.reset', { cleared: targets.length });
  await b.commit();
}

/** 대회 삭제: (남아 있다면) 예전 구조의 경기 하위 문서를 먼저 지우고 대회 문서를 지운다. 변경 기록은 남긴다. */
export async function deleteTournament(slug, title) {
  const qs = await getDocs(mCol(slug));
  for (let i = 0; i < qs.docs.length; i += BATCH) {
    const b = writeBatch(db);
    for (const d of qs.docs.slice(i, i + BATCH)) b.delete(d.ref);
    await b.commit();
  }
  const b = writeBatch(db);
  b.delete(tRef(slug));
  audit(b, slug, 'tournament.delete', { title });
  await b.commit();
}

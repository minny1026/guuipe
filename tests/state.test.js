import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildState, planTournament, buildCsv, makeSlug, matchesFromMap, matchesToMap,
  validateTournamentCreate, validateTournamentPatch, validateScore, validateTeamName,
} from '../public/js/state.js';

const input = () => validateTournamentCreate({
  title: '6학년 배드민턴', teams: ['1반', '2반', '3반', '4반'],
  leagues: ['A', 'B'].map((c) => ({ code: c, name: `${c}리그` })),
}).value;

test('대회 계획: 리그마다 모든 팀이 한 번씩, 경기는 대회 문서 안 맵으로', () => {
  const p = planTournament(input());
  const ids = Object.keys(p.matches);
  assert.equal(ids.length, 12); // 4팀 6경기 × 2리그
  assert.ok(ids.includes('L1-R1-1') && ids.includes('L2-R3-2'));
  assert.deepEqual(p.teams.map((t) => t.id), ['T1', 'T2', 'T3', 'T4']);
  assert.ok(Object.values(p.matches).every((m) => m.homeScore === null && m.awayScore === null));
  assert.equal(p.status, 'live');
});

test('최대 규모(16팀 × 12리그)도 문서 한도(1MiB)보다 충분히 작다', () => {
  const big = planTournament(validateTournamentCreate({
    title: 'x', teams: Array.from({ length: 16 }, (_, i) => `${i + 1}반`),
    leagues: Array.from({ length: 12 }, (_, i) => ({ code: `L${i}`, name: `리그${i}` })),
  }).value);
  assert.equal(Object.keys(big.matches).length, 1440);
  // 점수와 수정 시각까지 채운 경우를 넉넉히 가정
  for (const m of Object.values(big.matches)) Object.assign(m, { homeScore: 999, awayScore: 998, updatedAt: '2026-12-04T00:00:00.000Z' });
  assert.ok(Buffer.byteLength(JSON.stringify(big)) < 400_000);
});

test('예전 구조(경기 하위 문서) → 맵 변환', () => {
  const map = matchesToMap([{ id: 'L1-R1-1', league: 'L1', round: 1, seq: 1, home: 'T1', away: 'T2', homeScore: 21, awayScore: 15, updatedAt: 'x' }]);
  assert.deepEqual(map, { 'L1-R1-1': { league: 'L1', round: 1, seq: 1, home: 'T1', away: 'T2', homeScore: 21, awayScore: 15 } });
  assert.equal(matchesFromMap(map)[0].id, 'L1-R1-1');
});

test('Firestore 문서 → 화면 상태(순위·진행률·정렬)', () => {
  const p = planTournament(input());
  p.matches['L1-R1-1'].homeScore = 21; p.matches['L1-R1-1'].awayScore = 15;
  const first = { id: 'L1-R1-1', ...p.matches['L1-R1-1'] };
  const docs = matchesFromMap(p.matches).reverse();
  const st = buildState('bad-6', { ...p, subtitle: '' }); // 문서 안 맵에서 바로
  assert.deepEqual(buildState('bad-6', { ...p, subtitle: '' }, docs).matches, st.matches); // 하위 문서 목록으로 줘도 같음
  assert.equal(st.tournament.slug, 'bad-6');
  assert.deepEqual(st.progress, { done: 1, total: 12 });
  assert.equal(st.matches[0].id, 'L1-R1-1'); // 리그 → 라운드 → 순서로 정렬
  const winner = st.standings.A.find((r) => r.teamId === first.home);
  assert.equal(winner.points, 3);
  assert.equal(st.overall[0].teamId, first.home);

  // 승점이 0/0/0으로 잘못 저장된 대회도 기본 승점(3/1/0)으로 계산한다
  const bad = buildState('bad-6', { ...p, points: { win: 0, draw: 0, loss: 0 } });
  assert.deepEqual(bad.tournament.points, { win: 3, draw: 1, loss: 0 });
  assert.equal(bad.overall[0].points, 3);
  assert.equal(bad.overall[0].byLeague.A, 3);
});

test('입력 검증', () => {
  assert.equal(validateTournamentCreate({ title: '', teams: ['a', 'b'], leagues: [{ code: 'A', name: 'A' }] }).field, 'title');
  assert.equal(validateTournamentCreate({ title: 'x', teams: ['a', 'a'], leagues: [{ code: 'A', name: 'A' }] }).error, '팀 이름이 겹칩니다.');
  assert.equal(validateTournamentCreate({ title: 'x', slug: 'A B', teams: ['a', 'b'], leagues: [{ code: 'A', name: 'A' }] }).field, 'slug');
  assert.equal(validateTournamentCreate({ title: 'x', teams: ['a', 'b'], leagues: [{ code: 'A', name: 'A' }, { code: 'A', name: 'B' }] }).error, '리그 코드가 겹칩니다.');
  assert.ok(validateTournamentPatch({ points: { win: 21, draw: 1, loss: 0 } }).error);
  assert.equal(validateTournamentPatch({ points: { win: 0, draw: 0, loss: 0 } }).error, '승리 승점은 1 이상이어야 합니다.');
  assert.ok(validateTournamentPatch({ points: { win: 1, draw: 2, loss: 0 } }).error);
  assert.ok(validateTournamentPatch({ points: { win: 2, draw: 1, loss: 1 } }).value);
  assert.deepEqual(validateTournamentPatch({ title: ' 새 이름 ' }).value, { title: '새 이름' });
  assert.ok(validateScore(1, null).error);
  assert.ok(validateScore(1000, 1).error);
  assert.deepEqual(validateScore(null, null).value, { home: null, away: null });
  assert.match(validateScore(15, 15).error, /무승부/);
  assert.deepEqual(validateScore(21, 19).value, { home: 21, away: 19 });
  assert.ok(validateTeamName(' ').error);
});

test('주소 자동 생성과 CSV(수식 주입 방지·BOM)', () => {
  assert.equal(makeSlug('Badminton 6', 'abc123'), 'badminton-6-abc123');
  assert.equal(makeSlug('배드민턴', 'abc123'), 'league-abc123');
  const p = planTournament(validateTournamentCreate({ title: 't', teams: ['=1반', '2반'], leagues: [{ code: 'A', name: 'A리그' }] }).value);
  const csv = buildCsv(buildState('t1', p));
  assert.ok(csv.startsWith('﻿구분'));
  assert.ok(csv.includes("'=1반"));
});

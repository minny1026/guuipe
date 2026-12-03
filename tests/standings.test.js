import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leagueTable, overallTable } from '../public/js/standings.js';
import { roundRobin } from '../public/js/schedule.js';

const pts = { win: 3, draw: 1, loss: 0 };
const teams = [1, 2, 3, 4].map((id, i) => ({ id, name: `${id}반`, sort: i }));
const m = (h, a, hs, as) => ({ home_team_id: h, away_team_id: a, home_score: hs, away_score: as });

test('풀리그 대진: 모든 팀이 서로 한 번씩, 중복 없음', () => {
  for (let n = 2; n <= 16; n++) {
    const plan = roundRobin(n);
    assert.equal(plan.length, (n * (n - 1)) / 2);
    const pairs = new Set(plan.map((p) => [p.home, p.away].sort((a, b) => a - b).join('-')));
    assert.equal(pairs.size, plan.length);
    // 한 라운드에서 같은 팀이 두 번 나오지 않음
    const byRound = Map.groupBy(plan, (p) => p.round);
    for (const ms of byRound.values()) {
      const seen = ms.flatMap((p) => [p.home, p.away]);
      assert.equal(new Set(seen).size, seen.length);
    }
  }
});

test('승점 계산과 미입력 경기 제외(예전 무승부 기록도 계산)', () => {
  const t = leagueTable(teams, [m(1, 2, 21, 15), m(3, 4, 10, 10), m(1, 3, null, null)], pts);
  const r = Object.fromEntries(t.map((x) => [x.teamId, x]));
  assert.equal(r[1].points, 3); assert.equal(r[1].played, 1);
  assert.equal(r[2].points, 0); assert.equal(r[2].lost, 1);
  assert.equal(r[3].points, 1); assert.equal(r[4].drawn, 1);
  assert.equal(t[0].teamId, 1);
});

test('점수 차이는 순위에 쓰지 않음: 승점이 같고 맞대결이 없으면 공동 순위', () => {
  // 3반은 크게 이기고(21:10) 1반은 아슬아슬하게 이겼어도(21:19) 둘 다 승점 3, 서로 경기 안 함 → 공동 1위
  const t = leagueTable(teams, [m(1, 2, 21, 19), m(3, 4, 21, 10)], pts);
  assert.deepEqual(t.map((x) => [x.teamId, x.rank]), [[1, 1], [3, 1], [2, 3], [4, 3]]);
  const none = leagueTable(teams, [], pts);
  assert.deepEqual(none.map((x) => x.rank), [1, 1, 1, 1]);
});

test('승자승: 승점이 같으면 맞대결에서 이긴 팀이 위', () => {
  // 1반·2반 6점, 3반·4반 3점. 2반이 1반을, 3반이 4반을 이김
  const t = leagueTable(teams, [
    m(2, 1, 21, 15), m(1, 3, 21, 10), m(1, 4, 21, 10), m(2, 3, 21, 10), m(4, 2, 21, 10), m(3, 4, 21, 10),
  ], pts);
  assert.deepEqual(t.map((x) => [x.teamId, x.points, x.rank]), [[2, 6, 1], [1, 6, 2], [3, 3, 3], [4, 3, 4]]);
});

test('승자승으로도 못 가르면(세 팀이 서로 한 번씩 이김) 공동 순위', () => {
  const t = leagueTable(teams, [m(1, 2, 21, 15), m(2, 3, 21, 15), m(3, 1, 21, 15)], pts);
  assert.deepEqual(t.map((x) => [x.teamId, x.rank]), [[1, 1], [2, 1], [3, 1], [4, 4]]);
});

test('종합 승자승은 모든 리그의 맞대결을 합친다', () => {
  const A = [m(1, 2, 21, 10)];             // 1반 승
  const B = [m(2, 1, 21, 10)];             // 2반 승
  const C = [m(1, 2, 21, 10), m(2, 3, 21, 10)]; // 1반 승, 2반이 3반에게 승
  const tables = { A: leagueTable(teams, A, pts), B: leagueTable(teams, B, pts), C: leagueTable(teams, C, pts) };
  const o = overallTable(teams, tables, [...A, ...B, ...C], pts);
  assert.deepEqual(o.slice(0, 2).map((x) => [x.teamId, x.points, x.rank]), [[1, 6, 1], [2, 6, 2]]); // 맞대결 2승 1패로 1반이 위
});

test('종합 순위는 리그별 승점을 합친다', () => {
  const A = leagueTable(teams, [m(1, 2, 21, 10)], pts);
  const B = leagueTable(teams, [m(2, 1, 21, 10)], pts);
  const o = overallTable(teams, { A, B });
  const one = o.find((x) => x.teamId === 1);
  assert.equal(one.points, 3);
  assert.deepEqual(one.byLeague, { A: 3, B: 0 });
});

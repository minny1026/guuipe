/**
 * 순위 계산 (DB와 무관한 순수 함수 — 테스트하기 쉽게 분리)
 * 순위 기준: 승점 → 승자승(승점이 같은 팀끼리의 맞대결 승점). 그래도 같으면 같은 순위.
 * 배드민턴처럼 경기마다 점수를 더 많이 낸 팀이 이기는 종목이라 득점·실점은 순위에 쓰지 않는다.
 */

const done = (m) => m.home_score != null && m.away_score != null;

/** 리그 하나의 순위표. 승자승은 이 리그 경기만으로 따진다. */
export function leagueTable(teams, matches, pts) {
  const rows = new Map(teams.map((t) => [t.id, {
    teamId: t.id, name: t.name, sort: t.sort,
    played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0,
  }]));
  for (const m of matches) {
    if (!done(m)) continue;
    const h = rows.get(m.home_team_id);
    const a = rows.get(m.away_team_id);
    if (!h || !a) continue;
    h.played++; a.played++;
    h.gf += m.home_score; h.ga += m.away_score;
    a.gf += m.away_score; a.ga += m.home_score;
    if (m.home_score > m.away_score) { h.won++; a.lost++; h.points += pts.win; a.points += pts.loss; }
    else if (m.home_score < m.away_score) { a.won++; h.lost++; a.points += pts.win; h.points += pts.loss; }
    else { h.drawn++; a.drawn++; h.points += pts.draw; a.points += pts.draw; }
  }
  return rank([...rows.values()], matches, pts);
}

/**
 * 모든 리그 승점을 합친 종합 순위.
 * 승자승은 모든 리그에서 승점이 같은 팀끼리 치른 경기를 모두 합쳐 따진다.
 * @param matches 모든 리그의 경기(승자승 계산용). 없으면 승점만으로 순위를 정한다.
 */
export function overallTable(teams, tablesByLeague, matches = [], pts = { win: 3, draw: 1, loss: 0 }) {
  const rows = new Map(teams.map((t) => [t.id, {
    teamId: t.id, name: t.name, sort: t.sort,
    played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0, byLeague: {},
  }]));
  for (const [code, table] of Object.entries(tablesByLeague)) {
    for (const r of table) {
      const o = rows.get(r.teamId);
      if (!o) continue;
      for (const k of ['played', 'won', 'drawn', 'lost', 'gf', 'ga', 'points']) o[k] += r[k];
      o.byLeague[code] = r.points;
    }
  }
  return rank([...rows.values()], matches, pts);
}

/** 승점이 같은 팀들(ids)끼리 치른 경기만으로 각 팀의 승점을 낸다. */
function headToHead(ids, matches, pts) {
  const p = new Map([...ids].map((id) => [id, 0]));
  for (const m of matches) {
    if (!done(m) || !ids.has(m.home_team_id) || !ids.has(m.away_team_id)) continue;
    if (m.home_score > m.away_score) { p.set(m.home_team_id, p.get(m.home_team_id) + pts.win); p.set(m.away_team_id, p.get(m.away_team_id) + pts.loss); }
    else if (m.home_score < m.away_score) { p.set(m.away_team_id, p.get(m.away_team_id) + pts.win); p.set(m.home_team_id, p.get(m.home_team_id) + pts.loss); }
    else { p.set(m.home_team_id, p.get(m.home_team_id) + pts.draw); p.set(m.away_team_id, p.get(m.away_team_id) + pts.draw); }
  }
  return p;
}

function rank(rows, matches, pts) {
  rows.forEach((r) => { r.diff = r.gf - r.ga; r.h2h = null; });
  rows.sort((x, y) => y.points - x.points || x.sort - y.sort);

  // 승점이 같은 무리마다 승자승으로 다시 줄 세운다
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j < rows.length && rows[j].points === rows[i].points) j++;
    const group = rows.slice(i, j);
    if (group.length > 1) {
      const h2h = headToHead(new Set(group.map((r) => r.teamId)), matches, pts);
      group.forEach((r) => { r.h2h = h2h.get(r.teamId); });
      group.sort((x, y) => y.h2h - x.h2h || x.sort - y.sort);
    }
    group.forEach((r, k) => {
      const prev = group[k - 1];
      r.rank = prev && prev.h2h === r.h2h ? prev.rank : i + k + 1;
    });
    out.push(...group);
    i = j;
  }
  return out;
}

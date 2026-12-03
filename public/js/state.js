// Firestore 문서 → 화면 상태 변환, 입력 검증, CSV 만들기.
// Firebase SDK를 쓰지 않는 순수 함수만 둔다(브라우저와 Node 테스트에서 함께 씀).
import { leagueTable, overallTable } from './standings.js';
import { roundRobin } from './schedule.js';

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
export const STATUS = ['draft', 'live', 'finished'];
export const DEFAULT_POINTS = Object.freeze({ win: 3, draw: 1, loss: 0 });

const toIso = (v) => (v?.toDate ? v.toDate().toISOString() : v instanceof Date ? v.toISOString() : v ?? null);

/** 대회 문서의 matches 맵({ 'L1-R1-1': {...} })을 [{ id, ... }] 목록으로 바꾼다. */
export const matchesFromMap = (map) => Object.entries(map || {}).map(([id, m]) => ({ id, ...m }));

/**
 * 대회 문서로 화면 상태를 만든다. 경기는 대회 문서 안의 matches 맵에 들어 있다(읽기 1회로 전체 상태).
 * matchDocs를 주면 그것을 쓴다(예전 구조: 경기마다 하위 문서였던 대회).
 * 화면 코드(common.js createBoard)가 쓰는 모양: tournament, teams, leagues, matches, standings, overall, progress
 */
export function buildState(slug, t, matchDocs = matchesFromMap(t.matches)) {
  const teams = (t.teams || []).map((x, i) => ({ id: x.id, name: x.name, sort: i }));
  const leagues = (t.leagues || []).map((x, i) => ({ id: x.id, code: x.code, name: x.name, sort: i }));
  const lSort = Object.fromEntries(leagues.map((l) => [l.id, l.sort]));
  const matches = matchDocs
    .filter((m) => m.league in lSort)
    .map((m) => ({
      id: m.id, league_id: m.league, round: m.round, seq: m.seq,
      home_team_id: m.home, away_team_id: m.away,
      home_score: m.homeScore ?? null, away_score: m.awayScore ?? null,
      updated_at: toIso(m.updatedAt),
    }))
    .sort((a, b) => lSort[a.league_id] - lSort[b.league_id] || a.round - b.round || a.seq - b.seq);
  // 승점 설정이 규칙에 맞지 않으면(예: 예전에 승 0/무 0/패 0으로 저장된 대회) 기본값으로 계산한다.
  // 관리자 설정 폼에도 이 값이 보이므로 한 번 저장하면 문서도 고쳐진다.
  const pts = validatePoints(t.points).value ?? DEFAULT_POINTS;
  const standings = {};
  for (const l of leagues) standings[l.code] = leagueTable(teams, matches.filter((m) => m.league_id === l.id), pts);
  const done = matches.filter((m) => m.home_score != null && m.away_score != null).length;
  return {
    tournament: {
      id: slug, slug, title: t.title, subtitle: t.subtitle || '', status: t.status,
      points: pts, updatedAt: toIso(t.updatedAt),
    },
    teams, leagues, matches, standings,
    overall: overallTable(teams, standings, matches, pts),
    progress: { done, total: matches.length },
  };
}

/**
 * 새 대회 문서를 만든다(경기는 matches 맵으로 함께 들어감). 시각 값은 호출하는 쪽에서 채운다.
 * 최대 16팀 × 12리그 = 1,440경기여도 약 200KB로 문서 한도(1MiB) 안이다.
 */
export function planTournament(input) {
  const teams = input.teams.map((name, i) => ({ id: `T${i + 1}`, name }));
  const leagues = input.leagues.map((l, i) => ({ id: `L${i + 1}`, code: l.code, name: l.name }));
  const plan = roundRobin(teams.length);
  const matches = {};
  for (const l of leagues) {
    for (const p of plan) {
      matches[`${l.id}-R${p.round}-${p.seq}`] = {
        league: l.id, round: p.round, seq: p.seq, home: teams[p.home].id, away: teams[p.away].id, homeScore: null, awayScore: null,
      };
    }
  }
  return { title: input.title, subtitle: input.subtitle, status: input.status, points: input.points, teams, leagues, matches };
}

/** 예전 구조(경기 하위 문서)의 경기들을 새 구조의 matches 맵으로 바꾼다. */
export function matchesToMap(docs) {
  const map = {};
  for (const d of docs) {
    map[d.id] = {
      league: d.league, round: d.round, seq: d.seq, home: d.home, away: d.away,
      homeScore: d.homeScore ?? null, awayScore: d.awayScore ?? null,
    };
  }
  return map;
}

// ---------- 입력 검증 (보안 규칙과 같은 기준 + 더 자세한 한국어 메시지) ----------
const fail = (error, field) => ({ error, field });
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export function validateTeamName(name) {
  const n = String(name ?? '').trim();
  if (!n) return fail('이름을 입력하세요.');
  if (n.length > 30) return fail('이름은 30자 이하로 입력하세요.');
  return { value: n };
}

export function validatePoints(p) {
  if (!p || ![p.win, p.draw, p.loss].every((v) => intIn(v, 0, 20))) return fail('승점은 0~20 사이 정수로 입력하세요.', 'points');
  // 승리 승점이 0이면 순위와 종합 막대가 모두 비므로 막는다
  if (p.win < 1) return fail('승리 승점은 1 이상이어야 합니다.', 'points');
  if (!(p.win >= p.draw && p.draw >= p.loss)) return fail('승점은 승리 ≥ 무승부 ≥ 패배 순이어야 합니다.', 'points');
  return { value: { win: p.win, draw: p.draw, loss: p.loss } };
}

export function validateTournamentCreate(b) {
  const title = String(b.title ?? '').trim();
  if (!title) return fail('대회 이름을 입력하세요.', 'title');
  if (title.length > 60) return fail('대회 이름은 60자 이하로 입력하세요.', 'title');
  const subtitle = String(b.subtitle ?? '').trim();
  if (subtitle.length > 120) return fail('부제목은 120자 이하로 입력하세요.', 'subtitle');
  const slug = b.slug ? String(b.slug).trim().toLowerCase() : '';
  if (slug && !SLUG_RE.test(slug)) return fail('주소는 영문 소문자·숫자·하이픈 3~50자입니다.', 'slug');

  const teams = [];
  for (const t of b.teams || []) {
    const r = validateTeamName(t);
    if (r.error) return fail(r.error, 'teams');
    teams.push(r.value);
  }
  if (teams.length < 2) return fail('팀은 2개 이상이어야 합니다.', 'teams');
  if (teams.length > 16) return fail('팀은 16개까지입니다.', 'teams');
  if (new Set(teams).size !== teams.length) return fail('팀 이름이 겹칩니다.', 'teams');

  const leagues = [];
  for (const l of b.leagues || []) {
    const code = String(l.code ?? '').trim();
    const name = String(l.name ?? '').trim();
    if (!code || code.length > 4) return fail('리그 코드는 1~4자입니다.', 'leagues');
    if (!name || name.length > 30) return fail('리그 이름은 1~30자입니다.', 'leagues');
    leagues.push({ code, name });
  }
  if (leagues.length < 1) return fail('리그는 1개 이상이어야 합니다.', 'leagues');
  if (leagues.length > 12) return fail('리그는 12개까지입니다.', 'leagues');
  if (new Set(leagues.map((l) => l.code)).size !== leagues.length) return fail('리그 코드가 겹칩니다.', 'leagues');

  const points = validatePoints(b.points ?? { win: 3, draw: 1, loss: 0 });
  if (points.error) return points;
  const status = b.status ?? 'live';
  if (!STATUS.includes(status)) return fail('공개 상태가 올바르지 않습니다.', 'status');
  return { value: { title, subtitle, slug, teams, leagues, points: points.value, status } };
}

export function validateTournamentPatch(b) {
  const out = {};
  if (b.title !== undefined) {
    const title = String(b.title).trim();
    if (!title || title.length > 60) return fail('대회 이름은 1~60자입니다.', 'title');
    out.title = title;
  }
  if (b.subtitle !== undefined) {
    const subtitle = String(b.subtitle).trim();
    if (subtitle.length > 120) return fail('부제목은 120자 이하로 입력하세요.', 'subtitle');
    out.subtitle = subtitle;
  }
  if (b.status !== undefined) {
    if (!STATUS.includes(b.status)) return fail('공개 상태가 올바르지 않습니다.', 'status');
    out.status = b.status;
  }
  if (b.points !== undefined) {
    const p = validatePoints(b.points);
    if (p.error) return p;
    out.points = p.value;
  }
  return { value: out };
}

export function validateScore(home, away) {
  if ((home == null) !== (away == null)) return fail('두 팀 점수를 모두 넣거나 모두 비워 주세요.');
  if (home != null && !(intIn(home, 0, 999) && intIn(away, 0, 999))) return fail('점수는 0~999 사이 정수입니다.');
  if (home != null && home === away) return fail('무승부는 입력할 수 없어요. 점수를 더 많이 낸 팀이 이기도록 입력해 주세요.');
  return { value: { home: home ?? null, away: away ?? null } };
}

/** 대회 이름으로 주소(slug)를 만든다. 한글만 있으면 'league-xxxxxx' */
export function makeSlug(title, randomHex) {
  const base = String(title).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const cand = `${base.length >= 3 ? base : 'league'}-${randomHex}`;
  return SLUG_RE.test(cand) ? cand : `league-${randomHex}`;
}

// ---------- CSV ----------
const csvCell = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // 엑셀 수식 주입 방지
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** 결과 CSV(엑셀에서 한글이 깨지지 않게 BOM 포함) */
export function buildCsv(s) {
  const teamName = Object.fromEntries(s.teams.map((t) => [t.id, t.name]));
  // 순위는 승점만으로 정하므로 득점·실점·득실은 넣지 않는다(경기 점수는 '경기' 줄에 남김)
  const lines = [['구분', '리그', '라운드', '순위', '팀', '경기', '승', '무', '패', '승점', '상대', '점수']];
  for (const o of s.overall) lines.push(['종합', '', '', o.rank, o.name, o.played, o.won, o.drawn, o.lost, o.points, '', '']);
  for (const l of s.leagues) {
    for (const r of s.standings[l.code]) lines.push(['리그순위', l.name, '', r.rank, r.name, r.played, r.won, r.drawn, r.lost, r.points, '', '']);
    for (const m of s.matches.filter((x) => x.league_id === l.id)) {
      const sc = m.home_score == null ? '' : `${m.home_score}:${m.away_score}`;
      lines.push(['경기', l.name, m.round, '', teamName[m.home_team_id], '', '', '', '', '', teamName[m.away_team_id], sc]);
    }
  }
  return '﻿' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

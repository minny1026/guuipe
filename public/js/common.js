// 공통: 이스케이프, 알림, QR·CSV, 점수판 그리기(보기 화면·관리자 화면 공용)
import qrcode from './vendor/qrcode.mjs';
import { buildCsv } from './state.js';

export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sg = (n) => (n > 0 ? '+' + n : String(n));
export const COLORS = ['#ffc21a', '#7fd4ff', '#ff9e7a', '#b9f07a', '#d7a6ff', '#ffd1e8', '#8ee6d4', '#f5e17a', '#a9c1ff', '#ffb35c', '#c7e86b', '#ff8fa3'];

export const boardUrl = (slug) => `${location.origin}/t/${encodeURIComponent(slug)}`;

/** 주소를 QR코드 이미지(data URL)로 만든다. */
export function qrDataUrl(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createDataURL(16, 4); // 인쇄해도 또렷하게 크게
}

/** 상태를 CSV 파일로 내려받는다. */
export function downloadCsv(st) {
  const blob = new Blob([buildCsv(st)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${st.tournament.slug}.csv`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

export function setSync(on, text) {
  $('#dot')?.classList.toggle('on', on);
  const s = $('#sync'); if (s) s.textContent = text;
}

/**
 * 점수판을 그린다.
 * - 구조(팀·리그·경기)가 바뀔 때만 뼈대를 다시 만들고, 그 외에는 값만 바꾼다
 *   → 관리자가 입력 중인 칸이 덮어써지지 않는다.
 * @param {object} st 서버 상태
 * @param {{editable?:boolean, onScore?:(matchId:string, home:number|null, away:number|null, inputs:HTMLInputElement[])=>void}} opt
 */
export function createBoard({ boardEl, legendEl, leaguesEl, progEl }, opt = {}) {
  let key = '';
  const timers = new Map();

  function skeleton(st) {
    const team = Object.fromEntries(st.teams.map((t) => [t.id, t]));
    leaguesEl.innerHTML = st.leagues.map((l, li) => {
      const ms = st.matches.filter((m) => m.league_id === l.id);
      let lastRound = 0;
      return `<article class="lg" data-league="${esc(l.id)}">
        <div class="lgh"><span class="badge" style="background:${COLORS[li % COLORS.length]}">${esc(l.code)}</span><h2>${esc(l.name)}</h2><span class="prog" data-prog></span></div>
        ${ms.map((m) => {
          const head = m.round !== lastRound ? `<div class="rnd">${m.round}라운드</div>` : '';
          lastRound = m.round;
          const box = (side) => opt.editable
            ? `<input class="s" inputmode="numeric" type="number" min="0" max="999" data-side="${side}" aria-label="${esc(l.name)} ${m.round}라운드 ${esc(team[side === 'h' ? m.home_team_id : m.away_team_id]?.name)} 점수">`
            : `<span class="s" data-side="${side}"></span>`;
          return `${head}<div class="m" data-match="${esc(m.id)}"><span class="t l" data-t="h"></span>${box('h')}<span class="vs">:</span>${box('a')}<span class="t" data-t="a"></span></div>`;
        }).join('')}
        <div class="scroll"><table data-table></table></div>
      </article>`;
    }).join('');

    if (opt.editable) {
      leaguesEl.querySelectorAll('.m').forEach((row) => {
        const inputs = [...row.querySelectorAll('input')];
        const id = row.dataset.match;
        inputs.forEach((inp) => inp.addEventListener('input', () => {
          inputs.forEach((i) => i.classList.remove('err'));
          clearTimeout(timers.get(id));
          timers.set(id, setTimeout(() => {
            timers.delete(id);
            const v = inputs.map((i) => (i.value === '' ? null : Math.max(0, Math.min(999, Math.round(Number(i.value))))));
            if ((v[0] == null) !== (v[1] == null)) return; // 한쪽만 입력한 상태는 기다림
            opt.onScore?.(id, v[0], v[1], inputs);
          }, 500));
        }));
      });
    }
  }

  function render(st) {
    const k = JSON.stringify([st.teams.map((t) => t.id), st.leagues.map((l) => [l.id, l.code, l.name]), st.matches.map((m) => m.id)]);
    if (k !== key) { key = k; skeleton(st); }
    const team = Object.fromEntries(st.teams.map((t) => [t.id, t.name]));
    const done = (m) => m.home_score != null && m.away_score != null;

    // 종합 순위
    const max = Math.max(1, ...st.overall.map((o) => o.points));
    const any = st.progress.done > 0;
    boardEl.innerHTML = st.overall.map((o) => `<div class="row ${any && o.rank === 1 ? 'r1' : ''}">
      <div class="rank">${any ? o.rank : '-'}</div><div class="cname big">${esc(o.name)}</div>
      <div class="bar" role="img" aria-label="${esc(o.name)} 리그별 승점 ${st.leagues.map((l) => `${esc(l.code)} ${o.byLeague[l.code] ?? 0}`).join(', ')}">${st.leagues.map((l, li) => {
        const p = o.byLeague[l.code] ?? 0; const w = (p / max) * 100;
        return w > 0 ? `<span class="seg" style="width:${w}%;background:${COLORS[li % COLORS.length]}">${w > 9 ? `${esc(l.code)} ${p}` : ''}</span>` : '';
      }).join('')}</div>
      <div class="pts">${o.points}<small>점</small></div>
      <div class="meta"><span>${o.won}승 ${o.drawn ? `${o.drawn}무 ` : ''}${o.lost}패</span><span>${o.played}경기</span></div></div>`).join('');
    if (legendEl) legendEl.innerHTML = st.leagues.map((l, li) => `<span><i style="background:${COLORS[li % COLORS.length]}"></i>${esc(l.name)} 승점</span>`).join('');
    if (progEl) progEl.textContent = `${st.progress.done} / ${st.progress.total} 경기`;

    // 리그별
    for (const l of st.leagues) {
      const card = leaguesEl.querySelector(`[data-league="${l.id}"]`);
      if (!card) continue;
      const ms = st.matches.filter((m) => m.league_id === l.id);
      card.querySelector('[data-prog]').textContent = `${ms.filter(done).length} / ${ms.length} 경기`;
      for (const m of ms) {
        const row = card.querySelector(`[data-match="${m.id}"]`);
        const [th, ta] = [row.querySelector('[data-t=h]'), row.querySelector('[data-t=a]')];
        th.textContent = team[m.home_team_id]; ta.textContent = team[m.away_team_id];
        const ok = done(m);
        th.classList.toggle('w', ok && m.home_score > m.away_score);
        ta.classList.toggle('w', ok && m.away_score > m.home_score);
        for (const [side, val] of [['h', m.home_score], ['a', m.away_score]]) {
          const el = row.querySelector(`[data-side=${side}]`);
          if (el.tagName === 'INPUT') {
            if (document.activeElement !== el && !timers.has(m.id) && !el.classList.contains('saving')) el.value = val ?? '';
          } else el.textContent = val ?? '';
        }
      }
      // 무승부 칸은 예전에 입력된 무승부가 있을 때만 보인다(지금은 무승부 입력을 막음)
      const rows = st.standings[l.code];
      const draws = rows.some((r) => r.drawn > 0);
      const anyL = ms.some(done);
      card.querySelector('[data-table]').innerHTML =
        `<thead><tr><th>순위</th><th>팀</th><th>경기</th><th>승</th>${draws ? '<th>무</th>' : ''}<th>패</th><th>승점</th></tr></thead><tbody>`
        + rows.map((r) => `<tr class="${anyL && r.rank === 1 ? 'lead' : ''}"><td>${r.played ? r.rank : '-'}</td><td><b>${esc(r.name)}</b></td><td>${r.played}</td><td>${r.won}</td>${draws ? `<td>${r.drawn}</td>` : ''}<td>${r.lost}</td><td class="p">${r.points}</td></tr>`).join('')
        + '</tbody>';
    }
  }

  return { render, reset: () => { key = ''; } };
}

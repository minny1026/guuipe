import { $, esc } from './common.js';

const label = { live: '진행 중', finished: '종료', draft: '준비 중' };
const showError = (msg) => { $('#list').innerHTML = `<div class="empty">목록을 불러오지 못했어요: ${esc(msg)}</div>`; };

try {
  const { watchTournamentList, friendly } = await import('./data.js');
  watchTournamentList({ admin: false }, (list) => {
    $('#list').innerHTML = list.length
      ? list.map((t) => `<a class="tcard" href="/t/${encodeURIComponent(t.slug)}">
          <span class="tag ${esc(t.status)}">${label[t.status] || ''}</span>
          <h3 style="margin-top:10px">${esc(t.title)}</h3>
          <p class="muted" style="margin:0">${esc(t.subtitle || '')}</p></a>`).join('')
      : '<div class="empty">아직 공개된 대회가 없어요. 관리자 화면에서 대회를 만들어 주세요.</div>';
  }, (e) => showError(friendly(e)));
} catch (e) {
  showError(e.message);
}

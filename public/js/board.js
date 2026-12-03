import { $, createBoard, setSync, qrDataUrl, downloadCsv, boardUrl } from './common.js';

const slug = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
const board = createBoard({ boardEl: $('#board'), legendEl: $('#legend'), leaguesEl: $('#leagues'), progEl: $('#prog') });
let current = null;

function show(st) {
  current = st;
  $('#title').textContent = st.tournament.title;
  $('#subtitle').textContent = st.tournament.subtitle || '';
  document.title = `${st.tournament.title} · 점수판`;
  board.render(st);
}
function notFound(sub = '주소를 다시 확인해 주세요.') {
  $('#title').textContent = '대회를 찾을 수 없어요';
  $('#subtitle').textContent = sub;
  setSync(false, '연결 안 됨');
}

$('#csvBtn').addEventListener('click', () => { if (current) downloadCsv(current); });
$('#qrBtn').addEventListener('click', () => {
  $('#qrImg').src = qrDataUrl(boardUrl(slug));
  $('#qrUrl').textContent = boardUrl(slug);
  $('#qrDlg').classList.add('open');
  $('#qrClose').focus();
});
$('#qrClose').addEventListener('click', () => $('#qrDlg').classList.remove('open'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#qrDlg').classList.remove('open'); });
$('#fsBtn').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* 지원하지 않는 브라우저 */ }
});

if (!slug) notFound();
else {
  try {
    const { watchTournament, friendly } = await import('./data.js');
    watchTournament(slug, {
      onState: show,
      onSync: (ok) => setSync(ok, ok ? '실시간 동기화 중' : '연결 중… (오프라인이면 마지막 값 표시)'),
      onMissing: () => (current ? setSync(false, '이 대회는 삭제되었습니다') : notFound()),
      // 공개되지 않은(준비 중) 대회도 권한 오류로 오므로 '찾을 수 없음'으로 보여 준다
      onError: (e) => (e.code === 'permission-denied' ? (current ? setSync(false, '이 대회는 비공개로 바뀌었습니다') : notFound()) : setSync(false, friendly(e))),
    });
  } catch (e) {
    $('#title').textContent = '불러오지 못했어요';
    $('#subtitle').textContent = e.message;
    setSync(false, '연결 안 됨');
  }
}

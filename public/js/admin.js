import { $, createBoard, esc, setSync, toast, qrDataUrl, downloadCsv, boardUrl } from './common.js';

let data;                 // data.js 모듈(Firebase 로드 실패에 대비해 동적으로 가져옴)
let me = null;            // 로그인한 관리자
let current = null;       // 선택한 대회 상태
let unwatchT = null;      // 선택한 대회 구독 해제
let unwatchList = null;   // 대회 목록 구독 해제
let list = [];
const statusLabel = { live: '진행 중', finished: '종료', draft: '준비 중' };

const board = createBoard(
  { boardEl: $('#eBoard'), legendEl: $('#eLegend'), leaguesEl: $('#eLeagues'), progEl: $('#eProg') },
  { editable: true, onScore: saveScore },
);

// ---------- 공통 UI ----------
function confirmBox(text) {
  return new Promise((resolve) => {
    $('#cfmT').textContent = text;
    $('#cfmDlg').classList.add('open');
    $('#cfmNo').focus();
    const done = (v) => { $('#cfmDlg').classList.remove('open'); $('#cfmYes').onclick = $('#cfmNo').onclick = null; resolve(v); };
    $('#cfmYes').onclick = () => done(true);
    $('#cfmNo').onclick = () => done(false);
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  $('#qrDlg').classList.remove('open');
  if ($('#cfmDlg').classList.contains('open')) $('#cfmNo').click();
});
const showOnly = (id) => ['emptyMain', 'createPanel', 'editor', 'accPanel'].forEach((x) => $('#' + x).classList.toggle('hidden', x !== id));
const num = (v, d) => (v === '' || v == null || Number.isNaN(Number(v)) ? d : Math.round(Number(v)));
const msg = (e) => data.friendly(e);
/** 버튼을 잠시 막아 두 번 눌리지 않게 하면서 작업을 실행한다. */
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } finally { if (btn) btn.disabled = false; }
}

// ---------- 로그인 ----------
function showLogin() {
  me = null; current = null;
  unwatchT?.(); unwatchT = null;
  unwatchList?.(); unwatchList = null;
  $('#appView').classList.add('hidden');
  $('#loginView').classList.remove('hidden');
  setTimeout(() => $('#lPw').focus(), 0);
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#lErr').textContent = '';
  await busy(e.submitter, async () => {
    try {
      await data.login($('#lPw').value);
      $('#lPw').value = '';
      // 화면 전환은 watchAdmin이 처리한다
    } catch (err) { $('#lErr').textContent = msg(err); }
  });
});
$('#logoutBtn').addEventListener('click', () => data.logout());

// ---------- 대회 목록 ----------
function renderList() {
  $('#tList').innerHTML = list.length
    ? list.map((t) => `<button class="item ${current?.tournament.slug === t.slug ? 'on' : ''}" type="button" data-slug="${esc(t.slug)}">
        <b>${esc(t.title)}</b><span class="muted" style="font-size:13px">${statusLabel[t.status]} · /t/${esc(t.slug)}</span></button>`).join('')
    : '<p class="muted" style="padding:8px 12px;margin:0;font-size:14px">아직 대회가 없어요.</p>';
  $('#tList').querySelectorAll('[data-slug]').forEach((b) => b.addEventListener('click', () => openTournament(b.dataset.slug)));
}

// ---------- 새 대회 ----------
$('#newBtn').addEventListener('click', () => { showOnly('createPanel'); $('#cErr').textContent = ''; $('#cTitle').focus(); });
$('#cCancel').addEventListener('click', () => showOnly(current ? 'editor' : 'emptyMain'));
$('#createForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#cErr').textContent = '';
  const teams = $('#cTeams').value.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  const codes = $('#cLeagues').value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  const input = {
    title: $('#cTitle').value,
    subtitle: $('#cSub').value,
    slug: $('#cSlug').value.trim(),
    teams,
    leagues: codes.map((c) => ({ code: c.toUpperCase(), name: /리그$/.test(c) ? c : `${c.toUpperCase()}리그` })),
    points: { win: num($('#cW').value, 3), draw: num($('#cD').value, 1), loss: num($('#cL').value, 0) },
    status: $('#cStatus').value,
  };
  await busy(e.submitter, async () => {
    try {
      const slug = await data.createTournament(input);
      toast('대회를 만들었어요.');
      $('#createForm').reset();
      openTournament(slug);
    } catch (err) { $('#cErr').textContent = msg(err); }
  });
});

// ---------- 대회 편집 ----------
function openTournament(slug) {
  if (current?.tournament.slug !== slug) { board.reset(); selectTab('score'); }
  unwatchT?.();
  current = null;
  setSync(false, '불러오는 중…');
  // 예전 구조(경기마다 문서)로 만든 대회면 읽기 비용이 적은 새 구조로 옮긴다(한 번만)
  data.migrateIfNeeded(slug)
    .then((moved) => { if (moved) toast('이 대회를 새 저장 방식으로 옮겼어요. 점수판 읽기 비용이 줄어듭니다.'); })
    .catch((e) => toast(`저장 방식 옮기기 실패: ${msg(e)}`));
  unwatchT = data.watchTournament(slug, {
    onState: (st) => {
      const first = !current;
      current = st;
      if (first) showOnly('editor');
      renderEditor();
      renderList();
    },
    onSync: (ok) => setSync(ok, ok ? '실시간 동기화 중' : '연결 중… (오프라인이면 마지막 값 표시)'),
    onMissing: () => {
      toast('이 대회가 삭제되었어요.');
      unwatchT?.(); unwatchT = null; current = null;
      showOnly('emptyMain'); setSync(false, '대회를 고르세요'); renderList();
    },
    onError: (e) => toast(msg(e)),
  });
}

function renderEditor() {
  const t = current.tournament;
  $('#eTitle').textContent = t.title;
  $('#eMeta').textContent = `${statusLabel[t.status]} · 주소 /t/${t.slug} · 승 ${t.points.win} / 무 ${t.points.draw} / 패 ${t.points.loss}`;
  $('#eView').href = `/t/${encodeURIComponent(t.slug)}`;
  board.render(current);

  // 설정 폼(입력 중이 아닐 때만 갱신)
  if (!$('#sForm').contains(document.activeElement)) {
    $('#sTitle').value = t.title; $('#sSub').value = t.subtitle || ''; $('#sStatus').value = t.status;
    $('#sW').value = t.points.win; $('#sD').value = t.points.draw; $('#sL').value = t.points.loss;
  }
  if (!$('#teamGrid').contains(document.activeElement)) {
    $('#teamGrid').innerHTML = current.teams.map((tm, i) => `<label class="field">${i + 1}번 팀
      <input data-team="${esc(tm.id)}" maxlength="30" value="${esc(tm.name)}"></label>`).join('');
    $('#teamGrid').querySelectorAll('[data-team]').forEach((inp) => inp.addEventListener('change', () => renameTeam(inp)));
  }
}

async function saveScore(matchId, home, away, inputs) {
  const match = current?.matches.find((m) => m.id === matchId);
  if (!match) return;
  inputs.forEach((i) => i.classList.add('saving'));
  try {
    await data.setScore(current.tournament.slug, match, home, away);
  } catch (err) {
    inputs.forEach((i) => i.classList.add('err')); toast(`저장 실패: ${msg(err)}`);
  } finally {
    inputs.forEach((i) => i.classList.remove('saving'));
  }
}

async function renameTeam(inp) {
  try {
    await data.renameTeam(current.tournament.slug, current.teams, inp.dataset.team, inp.value);
    toast('팀 이름을 바꿨어요.');
  } catch (err) { toast(msg(err)); }
}

$('#sForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#sErr').textContent = '';
  await busy(e.submitter, async () => {
    try {
      await data.updateTournament(current.tournament.slug, {
        title: $('#sTitle').value, subtitle: $('#sSub').value, status: $('#sStatus').value,
        points: { win: num($('#sW').value, 3), draw: num($('#sD').value, 1), loss: num($('#sL').value, 0) },
      });
      document.activeElement?.blur();
      toast('저장했어요.');
    } catch (err) { $('#sErr').textContent = msg(err); }
  });
});

$('#resetBtn').addEventListener('click', async (e) => {
  if (!(await confirmBox(`'${current.tournament.title}'의 모든 경기 점수를 지울까요? 되돌릴 수 없습니다.`))) return;
  await busy(e.currentTarget, async () => {
    try { await data.resetScores(current.tournament.slug, current.matches); board.reset(); toast('점수를 모두 지웠어요.'); }
    catch (err) { toast(msg(err)); }
  });
});
$('#delBtn').addEventListener('click', async (e) => {
  const { slug, title } = current.tournament;
  if (!(await confirmBox(`'${title}' 대회를 삭제할까요? 경기 결과가 모두 사라집니다.`))) return;
  await busy(e.currentTarget, async () => {
    try {
      unwatchT?.(); unwatchT = null; current = null;
      await data.deleteTournament(slug, title);
      showOnly('emptyMain'); setSync(false, '대회를 고르세요'); toast('대회를 삭제했어요.');
    } catch (err) { toast(msg(err)); openTournament(slug); }
  });
});

$('#eCsv').addEventListener('click', () => { if (current) downloadCsv(current); });
$('#eQr').addEventListener('click', () => {
  const url = boardUrl(current.tournament.slug);
  $('#qrImg').src = qrDataUrl(url);
  $('#qrUrl').textContent = url;
  $('#qrDlg').classList.add('open'); $('#qrClose').focus();
});
$('#qrClose').addEventListener('click', () => $('#qrDlg').classList.remove('open'));

// 탭
function selectTab(name) {
  document.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== name));
  if (name === 'log') loadLog();
}
document.querySelectorAll('[role=tab]').forEach((b) => b.addEventListener('click', () => selectTab(b.dataset.tab)));

const actionText = {
  'tournament.create': () => '대회 만듦',
  'tournament.update': (d) => `설정 변경 ${esc(JSON.stringify(d))}`,
  'tournament.reset': (d) => `모든 점수 지움 (${d.cleared ?? 0}경기)`,
  'tournament.delete': () => '대회 삭제',
  'team.rename': (d) => `팀 이름 ${esc(d.from)} → ${esc(d.to)}`,
  'match.score': (d) => `${esc(matchLabel(d.matchId))} 점수 ${d.from?.[0] ?? '-'}:${d.from?.[1] ?? '-'} → ${d.to?.[0] ?? '-'}:${d.to?.[1] ?? '-'}`,
};
/** 경기 ID(L1-R1-1)를 'A리그 1라운드 1반 vs 4반'처럼 읽기 쉽게 바꾼다. */
function matchLabel(id) {
  const m = current?.matches.find((x) => x.id === id);
  if (!m) return `경기 ${id}`;
  const team = (tid) => current.teams.find((t) => t.id === tid)?.name ?? tid;
  const league = current.leagues.find((l) => l.id === m.league_id)?.name ?? '';
  return `${league} ${m.round}라운드 ${team(m.home_team_id)} vs ${team(m.away_team_id)}`;
}
const fmtTime = (ts) => (ts?.toDate ? ts.toDate().toLocaleString('ko-KR') : '방금');
async function loadLog() {
  if (!current) return;
  $('#logBody').innerHTML = '<tr><td colspan="3" class="muted">불러오는 중…</td></tr>';
  try {
    const rows = await data.loadAudit(current.tournament.slug);
    $('#logBody').innerHTML = rows.length ? rows.map((r) => `<tr><td style="white-space:nowrap">${esc(fmtTime(r.at))}</td><td>관리자</td><td>${(actionText[r.action] || (() => esc(r.action)))(r.detail || {})}</td></tr>`).join('')
      : '<tr><td colspan="3" class="muted">기록이 없어요.</td></tr>';
  } catch (err) { $('#logBody').innerHTML = `<tr><td colspan="3" class="muted">${esc(msg(err))}</td></tr>`; }
}

// ---------- 계정 ----------
$('#accBtn').addEventListener('click', () => showOnly('accPanel'));
$('#pwForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#pErr').textContent = '';
  await busy(e.submitter, async () => {
    try {
      await data.changePassword($('#pCur').value, $('#pNew').value);
      $('#pwForm').reset(); toast('비밀번호를 바꿨어요. 다른 선생님들께도 알려 주세요.');
    } catch (err) { $('#pErr').textContent = msg(err); }
  });
});

// ---------- 시작 ----------
function startApp() {
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  $('#who').textContent = '관리자';
  setSync(false, '대회를 고르세요');
  showOnly('emptyMain');
  unwatchList?.();
  unwatchList = data.watchTournamentList({ admin: true }, (l) => { list = l; renderList(); }, (e) => toast(msg(e)));
}

try {
  data = await import('./data.js');
  data.watchAdmin((user) => {
    if (user && !me) { me = user; startApp(); }
    else if (!user) showLogin();
  });
} catch (e) {
  showLogin();
  $('#lErr').textContent = `Firebase에 연결하지 못했어요: ${e.message}`;
}

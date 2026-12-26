const $ = id => document.getElementById(id);
let tabId = null;
let blocked = null;
let busy = false;
const LEVELS = ['easy', 'medium', 'hard'];
const LABELS = ['Easy', 'Medium', 'Hard'];
const diff = () => (document.querySelector('input[name=diff]:checked') || {}).value || 'medium';
const BLOCKED_MSG = 'This page can\'t be attacked. Browsers block extensions on their own pages, add-on stores and the PDF viewer.';

function reason(e, url) {
  const m = String(e && e.message || e || '');
  if (/^file:/i.test(url || '') || /file:/i.test(m)) return 'To attack local files, open chrome://extensions, click Details on Site Attack and turn on "Allow access to file URLs".';
  if (/error page/i.test(m)) return 'This page didn\'t load. Reload it and try again.';
  if (/No tab|tab was closed/i.test(m)) return 'This tab is gone. Open the popup again on the page you want to attack.';
  return BLOCKED_MSG;
}

function setBusy(on) {
  busy = on;
  for (const id of ['start', 'cookies', 'end', 'next']) $(id).disabled = on || (!!blocked && (id === 'start' || id === 'cookies'));
}

function show(st, err) {
  const running = !!(st && st.running);
  $('start').hidden = running;
  $('cookies').hidden = running;
  $('diff').hidden = running;
  $('end').hidden = !running;
  $('next').hidden = !(running && st.state === 'idle' && st.mode !== 'elements');
  if (!busy) setBusy(false);
  const msg = $('msg');
  msg.classList.toggle('bad', !!err);
  let text;
  if (err) text = err;
  else if (!running) text = 'Start attack turns this page\'s own buttons, links and boxes against you. Clear them all to conquer the site.';
  else if (st.won) text = `Site conquered on ${LABELS[LEVELS.indexOf(st.difficulty)] || st.difficulty}. Score ${st.score}.`;
  else if (st.state === 'dead') text = st.mode === 'elements' ? `The page won. Score ${st.score}.` : `Crushed on wave ${st.wave}. Score ${st.score}.`;
  else if (st.mode === 'elements') text = `Page attack${st.paused ? ' (paused)' : ''}. HP ${st.hp}/${st.maxHp}. ${st.left != null ? st.left + ' left. ' : ''}Score ${st.score}.`;
  else text = `Wave ${st.wave}${st.paused ? ' (paused)' : ''}. HP ${st.hp}/${st.maxHp}. Score ${st.score}. ${st.walls} walls standing.`;
  if (msg.textContent !== text) msg.textContent = text;
}

function send(msg) {
  return chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => null);
}

async function inject() {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content/cookies.js', 'content/game.js'] });
}

async function probe(url) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: () => !!window.__siteAttack });
    return res ? !!res.result : false;
  } catch (e) {
    blocked = reason(e, url);
    return false;
  }
}

function cleanList(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  return Object.entries(raw).filter(([, v]) => v && typeof v === 'object').map(([h, v]) => [h, { first: Number(v.first) || Number(v.last) || 0, last: Number(v.last) || Number(v.first) || 0, best: [0, 1, 2].includes(v.best) ? v.best : -1 }]);
}

async function showConquered() {
  const { conquered } = await chrome.storage.local.get('conquered');
  const sites = cleanList(conquered).sort((a, b) => b[1].last - a[1].last || a[0].localeCompare(b[0]));
  $('ccount').textContent = sites.length;
  $('cclear').hidden = !sites.length;
  const list = $('clist');
  const key = sites.map(([h, v]) => h + v.best).join('|');
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren();
  if (!sites.length) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = 'None yet. Clear a page to conquer it.';
    list.appendChild(li);
  }
  for (const [host, v] of sites) {
    const li = document.createElement('li');
    const a = document.createElement('span'), b = document.createElement('span');
    a.textContent = host;
    li.title = v.first ? `${host}, first conquered ${new Date(v.first).toLocaleDateString()}` : host;
    b.textContent = LABELS[v.best] || '';
    if (LEVELS[v.best]) b.className = LEVELS[v.best];
    li.append(a, b);
    list.appendChild(li);
  }
}

async function refresh() {
  showConquered().catch(() => {});
  if (blocked) return show(null, blocked);
  if (busy) return;
  show(await send({ cc: 'status' }));
}

async function begin(mode) {
  if (busy || blocked) return;
  setBusy(true);
  $('msg').textContent = 'Starting...';
  let st = null;
  try {
    await inject();
    st = await send({ cc: 'start', mode, sound: $('sound').checked, difficulty: diff() });
  } catch (e) {
    blocked = reason(e);
  }
  setBusy(false);
  if (st && st.running) return window.close();
  show(null, blocked || 'The attack didn\'t start. Reload the page and try again.');
}

let clearArmed = 0;
$('start').onclick = () => begin('elements');
$('cookies').onclick = () => begin('cookies');
$('cclear').onclick = async () => {
  if (Date.now() - clearArmed > 3000) {
    clearArmed = Date.now();
    $('cclear').textContent = 'Click again to clear';
    setTimeout(() => { $('cclear').textContent = 'Clear list'; }, 3000);
    return;
  }
  clearArmed = 0;
  $('cclear').textContent = 'Clear list';
  await chrome.storage.local.remove('conquered');
  showConquered();
};
$('end').onclick = async () => { setBusy(true); const st = await send({ cc: 'end' }); setBusy(false); show(st); };
$('next').onclick = async () => { show(await send({ cc: 'next' })); window.close(); };
document.querySelectorAll('input[name=diff]').forEach(r => { r.onchange = () => chrome.storage.local.set({ difficulty: diff() }); });
$('sound').onchange = async () => {
  chrome.storage.local.set({ sound: $('sound').checked });
  await send({ cc: 'sound', on: $('sound').checked });
};

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab && tab.id;
  const { sound, difficulty } = await chrome.storage.local.get(['sound', 'difficulty']);
  if (LEVELS.includes(difficulty)) document.querySelector(`input[name=diff][value=${difficulty}]`).checked = true;
  if (typeof sound === 'boolean') $('sound').checked = sound;
  if (tabId == null) blocked = BLOCKED_MSG;
  else await probe(tab.url);
  await refresh();
  if (!blocked && !$('start').hidden) $('start').focus();
  setInterval(refresh, 500);
})();

let fontUrl = null;
let queue = Promise.resolve();

async function loadFont() {
  if (fontUrl) return fontUrl;
  const buf = await (await fetch(chrome.runtime.getURL('fonts/Silkscreen-Regular.ttf'))).arrayBuffer();
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  fontUrl = 'data:font/ttf;base64,' + btoa(bin);
  return fontUrl;
}

const MAX_SITES = 300;

function cleanList(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [host, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    const last = Number(v.last) || Number(v.first) || 0;
    out[host] = { first: Number(v.first) || last, last, count: Math.max(1, Number(v.count) || 1), best: [0, 1, 2].includes(v.best) ? v.best : -1 };
  }
  return out;
}

function recordWin(host, difficulty) {
  queue = queue.then(async () => {
    const conquered = cleanList((await chrome.storage.local.get('conquered')).conquered);
    const now = Date.now();
    const cur = conquered[host] || { first: now, count: 0, best: -1 };
    const rank = ['easy', 'medium', 'hard'].indexOf(difficulty);
    conquered[host] = { first: cur.first || now, count: (cur.count || 0) + 1, last: now, best: Math.max(cur.best, rank) };
    const hosts = Object.keys(conquered);
    if (hosts.length > MAX_SITES) hosts.sort((a, b) => conquered[a].last - conquered[b].last).slice(0, hosts.length - MAX_SITES).forEach(h => delete conquered[h]);
    await chrome.storage.local.set({ conquered });
  }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || sender.id !== chrome.runtime.id) return;
  if (msg.cc === 'font') {
    loadFont().then(reply, () => reply(null));
    return true;
  }
  if (!sender.tab || sender.frameId) return;
  if (msg.cc === 'badge') {
    const tabId = sender.tab.id;
    chrome.action.setBadgeText({ tabId, text: String(msg.text || '').slice(0, 4) }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#c62828' }).catch(() => {});
  } else if (msg.cc === 'conquered') {
    const host = String(msg.host || '').toLowerCase().slice(0, 253);
    if (/^[a-z0-9.\-:\[\] ]+$/.test(host)) recordWin(host, msg.difficulty);
  }
});

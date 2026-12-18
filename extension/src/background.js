/**
 * Bookmark Auditor — background service worker
 * 职责：探活调度（可分片续跑）、安全清理、云端一致性校验、报告导出
 */
import { classify, DECISION, isAutoDeletable, summarize } from './lib/classify.js';
import { flatten, fingerprint, isProbeable, hostOf, isWebStore } from './lib/tree.js';
import { probeUrl, resolveVerdict, clearDohCache } from './lib/net.js';

const KEY = 'bookmarkAuditor';
const CONCURRENCY = 8;
const CHUNK = 48;

const DEFAULTS = {
  settings: { includeDnsBroken: false, timeoutMs: 12000, verifyMinutes: 15 },
  run: null,
  verify: null,
  snapshot: [],
};

/* ---------------------------------- store --------------------------------- */

async function load() {
  const raw = await chrome.storage.local.get(KEY);
  return { ...structuredClone(DEFAULTS), ...(raw[KEY] || {}) };
}
async function save(state) {
  await chrome.storage.local.set({ [KEY]: state });
  return state;
}
async function patch(fn) {
  const state = await load();
  const next = (await fn(state)) || state;
  return save(next);
}

/* ------------------------------- bookmarks -------------------------------- */

async function getFlatTree() {
  const tree = await chrome.bookmarks.getTree();
  return flatten(tree[0]);
}

async function ensureFolderPath(pathParts) {
  // pathParts: ['书签栏', 'foo', 'bar'] —— 第一段是根，用固定 id
  const rootNames = { '书签栏': '1', 'Bookmarks bar': '1', '其他书签': '2', 'Other bookmarks': '2', '移动设备书签': '3', 'Mobile bookmarks': '3' };
  let parentId = rootNames[pathParts[0]] || '1';
  for (const name of pathParts.slice(1)) {
    const children = await chrome.bookmarks.getChildren(parentId);
    const found = children.find(c => !c.url && c.title === name);
    parentId = found ? found.id : (await chrome.bookmarks.create({ parentId, title: name })).id;
  }
  return parentId;
}

/* --------------------------------- probe ---------------------------------- */

async function startProbe() {
  const granted = await chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] }).catch(() => false);
  if (!granted) return { error: 'NO_HOST_PERMISSION' };

  const all = (await getFlatTree()).filter(b => isProbeable(b.url));
  // 应用商店页面浏览器不允许扩展访问，直接判为「可达，保留」，不发起请求
  const shopResults = all.filter(b => isWebStore(b.url))
    .map(b => ({ id: b.id, url: b.url, title: b.title, path: b.path, status: 0,
                 decision: DECISION.KEEP, reason: '可达（浏览器不允许扩展访问应用商店页面，按保留处理）' }));
  const flat = all.filter(b => !isWebStore(b.url));

  const state = await load();
  state.run = {
    phase: 'probing',
    queue: flat.map(b => ({ id: b.id, url: b.url, title: b.title, path: b.path, host: hostOf(b.url) })),
    index: 0,
    results: [...shopResults],
    startedAt: Date.now(),
    finishedAt: null,
  };
  state.verify = null;
  clearDohCache();
  await save(state);
  await chrome.alarms.create('probeTick', { periodInMinutes: 0.5 });
  await chrome.action.setBadgeText({ text: '…' });
  await chrome.action.setBadgeBackgroundColor({ color: '#1a73e8' });
  runProbeChunk();
  return state;
}

async function runProbeChunk() {
  try {
    await runProbeChunkInner();
  } catch (e) {
    const st = await load();
    if (st.run) { st.run.phase = 'ready'; st.run.error = String(e?.message || e); await save(st); }
    await chrome.alarms.clear('probeTick');
  }
}

async function runProbeChunkInner() {
  const state = await load();
  const run = state.run;
  if (!run || run.phase !== 'probing') return;

  const slice = run.queue.slice(run.index, run.index + CHUNK);
  const out = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < slice.length) {
      const item = slice[cursor++];
      out.push(await probeOne(item, state.settings));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const fresh = await load();
  if (!fresh.run || fresh.run.phase !== 'probing') return;
  fresh.run.results.push(...out);
  fresh.run.index += slice.length;
  if (fresh.run.index >= fresh.run.queue.length) {
    fresh.run.phase = 'ready';
    fresh.run.finishedAt = Date.now();
    await chrome.alarms.clear('probeTick');
    const sum = summarize(fresh.run.results);
    await chrome.action.setBadgeText({ text: String(sum.dead + (fresh.settings.includeDnsBroken ? sum.dnsBroken : 0) || '✓') });
    await chrome.action.setBadgeBackgroundColor({ color: sum.dead ? '#d93025' : '#188038' });
  }
  await save(fresh);
  if (fresh.run.phase === 'probing') await runProbeChunk();
}

async function probeOne(item, settings) {
  const base = { id: item.id, url: item.url, title: item.title, path: item.path };
  try {
    const res = await probeUrl(item.url, { timeoutMs: settings.timeoutMs });
    if (res.reachable) return { ...base, status: 0, ...classify({ reachable: true }) };
    if (res.status) return { ...base, status: res.status, ...classify({ status: res.status }) };
    const doh = await resolveVerdict(item.host);
    return { ...base, status: 0, error: res.error, ...classify({ error: res.error, doh }) };
  } catch (e) {
    return { ...base, status: 0, ...classify({ error: String(e?.message || e) }) };
  }
}

/* -------------------------------- cleaning -------------------------------- */

async function buildPlan(state = null) {
  const s = state || (await load());
  const results = s.run?.results || [];
  return results.filter(r => isAutoDeletable(r.decision, s.settings));
}

async function applyCleanup(ids) {
  const state = await load();
  const results = new Map((state.run?.results || []).map(r => [r.id, r]));
  const snapshot = [];
  let removed = 0;
  for (const id of ids) {
    const node = await chrome.bookmarks.get(id).catch(() => null);
    if (!node || !node[0]) continue;
    const b = node[0];
    const meta = results.get(id) || {};
    snapshot.push({ title: b.title, url: b.url, path: meta.path || b.title, parentId: b.parentId });
    try {
      await chrome.bookmarks.remove(id);
      removed++;
    } catch { /* 已被同步引擎改掉，跳过 */ }
  }
  const flat = await getFlatTree();
  state.snapshot = [...snapshot, ...(state.snapshot || [])].slice(0, 5000);
  state.verify = {
    deletedAt: Date.now(),
    deleted: removed,
    inbound: 0,
    inboundItems: [],
    windowMin: state.settings.verifyMinutes,
    baseline: await fingerprint(flat),
    history: [{ at: Date.now(), ...(await fingerprint(flat)) }],
    verdict: 'observing',
  };
  if (state.run) {
    const deadIds = new Set(ids);
    state.run.results = state.run.results.filter(r => !deadIds.has(r.id));
  }
  await save(state);
  await chrome.alarms.create('verifyTick', { periodInMinutes: 1 });
  return state;
}

async function undoCleanup() {
  const state = await load();
  const snapshot = state.snapshot || [];
  let restored = 0;
  for (const item of snapshot) {
    const parts = String(item.path || item.title).split('/');
    const fileName = parts.pop();
    const parentId = await ensureFolderPath(parts.length ? parts : ['书签栏']);
    try {
      await chrome.bookmarks.create({ parentId, title: fileName, url: item.url });
      restored++;
    } catch { /* ignore */ }
  }
  state.snapshot = [];
  state.verify = null;
  await chrome.alarms.clear('verifyTick');
  await save(state);
  return { restored, state };
}

/** 导入外部清单（TSV 第3列 / 纯 URL 列表 / JSON 数组） */
async function applyImport(text) {
  const urls = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const m = t.match(/https?:\/\/\S+/);
    if (m) urls.add(m[0]);
  }
  const flat = await getFlatTree();
  const ids = flat.filter(b => urls.has(b.url)).map(b => b.id);
  if (!ids.length) return { removed: 0, matched: 0 };
  const out = await applyCleanup(ids);
  return { removed: out.verify?.deleted ?? 0, matched: ids.length };
}

/* ------------------------- cloud consistency verify ----------------------- */

async function verifyTick() {
  const state = await load();
  const v = state.verify;
  if (!v) { await chrome.alarms.clear('verifyTick'); return state; }

  const flat = await getFlatTree();
  const fp = await fingerprint(flat);
  v.history = [...(v.history || []), { at: Date.now(), count: fp.count, code: fp.code }].slice(-32);
  v.local = fp;
  const elapsedMin = (Date.now() - v.deletedAt) / 60000;
  v.elapsedMin = +elapsedMin.toFixed(1);
  if (v.baseline && fp.count !== v.baseline.count) v.drift = fp.count - v.baseline.count;

  if (elapsedMin >= v.windowMin) {
    await chrome.alarms.clear('verifyTick');
    v.verdict = v.inbound === 0 && !v.drift ? 'pass' : 'fail';
    v.finishedAt = Date.now();
  } else {
    v.verdict = 'observing';
  }
  await save(state);
  return state;
}

/* ---------------------------------- ui ----------------------------------- */

function publicState(state) {
  const run = state.run;
  const preview = (run?.results || []).filter(r => isAutoDeletable(r.decision, state.settings));
  return {
    settings: state.settings,
    phase: run?.phase || 'idle',
    error: run?.error || null,
    progress: run ? { done: run.index, total: run.queue.length, startedAt: run.startedAt, finishedAt: run.finishedAt } : null,
    summary: run?.results?.length ? summarize(run.results) : null,
    results: run?.results || [],
    preview: preview.map(r => ({ id: r.id, url: r.url, title: r.title, path: r.path, decision: r.decision, reason: r.reason })),
    verify: state.verify,
    undoCount: (state.snapshot || []).length,
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  (async () => {
    try {
      switch (msg?.type) {
        case 'getState':
          return respond({ ok: true, state: publicState(await load()) });
        case 'probe:start': {
          const started = await startProbe();
          if (started.error === 'NO_HOST_PERMISSION') {
            return respond({ ok: false, error: '缺少「访问网站」权限：请点击“授权探活”后再开始体检' });
          }
          return respond({ ok: true, state: publicState(started) });
        }
        case 'probe:cancel': {
          const s = await patch(st => { if (st.run) st.run.phase = 'ready'; return st; });
          await chrome.alarms.clear('probeTick');
          return respond({ ok: true, state: publicState(s) });
        }
        case 'clean:apply': {
          const ids = msg.ids?.length ? msg.ids : (await buildPlan()).map(r => r.id);
          const s = await applyCleanup(ids);
          return respond({ ok: true, state: publicState(s) });
        }
        case 'clean:undo': {
          const r = await undoCleanup();
          return respond({ ok: true, restored: r.restored, state: publicState(r.state) });
        }
        case 'import:apply': {
          const r = await applyImport(msg.text);
          return respond({ ok: true, ...r, state: publicState(await load()) });
        }
        case 'verify:refresh':
          return respond({ ok: true, state: publicState(await verifyTick()) });
        case 'settings:update': {
          const s = await patch(st => { st.settings = { ...st.settings, ...msg.settings }; return st; });
          return respond({ ok: true, state: publicState(s) });
        }
        case 'report:export': {
          const s = await load();
          return respond({ ok: true, text: buildReport(s, msg.format || 'md') });
        }
        default:
          return respond({ ok: false, error: 'unknown message' });
      }
    } catch (e) {
      respond({ ok: false, error: String(e?.message || e) });
    }
  })();
  return true;
});

function buildReport(state, format) {
  const run = state.run;
  const rows = run?.results || [];
  const sum = summarize(rows);
  const ts = new Date().toLocaleString('zh-CN');
  if (format === 'csv') {
    const head = 'path,title,url,status,decision,reason';
    const body = rows.map(r => [r.path, r.title, r.url, r.status, r.decision, r.reason].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    return [head, ...body].join('\n');
  }
  const dead = rows.filter(r => r.decision === DECISION.DEAD);
  const lines = [
    '# 书签体检报告', '',
    `- 生成时间：${ts}`,
    `- 探活条目：${sum.total}`,
    `- 正常/保留：${sum.keep}`,
    `- 域名不存在（建议清理）：${sum.dead}`,
    `- DNS 权威故障：${sum.dnsBroken}`,
    `- 连不上但域名存在（保留）：${sum.suspect}`,
    '', '## 建议清理（域名/子域已不存在）', '',
  ];
  for (const r of dead) lines.push(`- ${r.title} — ${r.url}\n  - ${r.path}\n  - ${r.reason}`);
  if (state.verify) {
    lines.push('', '## 云端一致性', '',
      `- 已删除：${state.verify.deleted} 条`,
      `- 观测窗口：${state.verify.windowMin} 分钟（已 ${state.verify.elapsedMin ?? 0}）`,
      `- 云端回流新增：${state.verify.inbound} 条`,
      `- 本地指纹：${state.verify.local?.code || '-'}`,
      `- 结论：${state.verify.verdict}`);
  }
  return lines.join('\n');
}

/* ------------------------------ bookmarks events -------------------------- */

chrome.bookmarks.onCreated.addListener(async (id, node) => {
  const state = await load();
  const v = state.verify;
  if (!v || v.verdict === 'pass' || v.verdict === 'fail') return;
  if (!node.url) return;
  v.inbound = (v.inbound || 0) + 1;
  v.inboundItems = [...(v.inboundItems || []), { url: node.url, title: node.title, at: Date.now() }].slice(-50);
  await save(state);
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'probeTick') runProbeChunk();
  if (alarm.name === 'verifyTick') verifyTick();
});

chrome.runtime.onStartup.addListener(async () => {
  const state = await load();
  if (state.run?.phase === 'probing') {
    await chrome.alarms.create('probeTick', { periodInMinutes: 0.5 });
    runProbeChunk();
  }
  if (state.verify && state.verify.verdict === 'observing') {
    await chrome.alarms.create('verifyTick', { periodInMinutes: 1 });
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const state = await load();
  await save(state);
  chrome.action.setBadgeText({ text: '' });
});

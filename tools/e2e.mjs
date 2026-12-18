// E2E 冒烟测试：用 Chromium + CDP 加载扩展，验证 SW / 页面 / 模块在真实浏览器里可用
const PORT = process.env.PORT || 9444;
const EXT_ID = process.env.EXT_ID;

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const sw = list.find(t => t.type === 'service_worker' && t.url.includes(EXT_ID));
if (!sw) { console.error('扩展 service worker 未启动'); process.exit(1); }

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const ready = new Promise(r => ws.addEventListener('open', r));
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result?.result?.value;
  };
  return { ready, send, evaluate, close: () => ws.close() };
}

const cdp = connect(sw.webSocketDebuggerUrl);
await cdp.ready;

const results = [];
const check = async (name, expr, assert) => {
  try {
    const v = await cdp.evaluate(expr);
    const ok = assert(v);
    results.push({ name, ok, value: v });
  } catch (e) {
    results.push({ name, ok: false, value: String(e).slice(0, 200) });
  }
};

await check('SW 环境有 chrome.bookmarks', 'typeof chrome.bookmarks.getTree', v => v === 'function');
await check('书签树可读', `(async()=>{const t=await chrome.bookmarks.getTree();return t[0].children.length})()`, v => typeof v === 'number');
await check('onMessage 监听器已注册', 'chrome.runtime.onMessage.hasListeners()', v => v === true);
await check('可选主机权限 API 可用', "typeof chrome.permissions.request", v => v === 'function');
await check('书签增删可用（清理链路）', `(async()=>{
  const f = await chrome.bookmarks.create({parentId:'2', title:'__e2e_tmp'});
  const b = await chrome.bookmarks.create({parentId:f.id, title:'x', url:'https://example.com/'});
  await chrome.bookmarks.remove(b.id);
  await chrome.bookmarks.remove(f.id);
  const kids = await chrome.bookmarks.getChildren('2');
  return kids.some(k=>k.title==='__e2e_tmp') ? 'leak' : 'clean';
})()`, v => v === 'clean');
await check('storage 可写读', `(async()=>{await chrome.storage.local.set({__t:1});const r=await chrome.storage.local.get('__t');await chrome.storage.local.remove('__t');return r.__t})()`, v => v === 1);
await check('清理快照存储可写读', `(async()=>{
  await chrome.storage.local.set({__snap:[{title:'t',url:'https://e.com/',path:'a/b'}]});
  const r = await chrome.storage.local.get('__snap');
  await chrome.storage.local.remove('__snap');
  return Array.isArray(r.__snap) && r.__snap.length===1;
})()`, v => v === true);

// 页面冒烟：用 CDP 打开控制台页面，检查是否有 JS 异常
const ctx = await (await fetch(`http://127.0.0.1:${PORT}/json/new?chrome-extension://${EXT_ID}/src/ui/console.html`, { method: 'PUT' })).json().catch(() => null);
if (ctx?.webSocketDebuggerUrl) {
  const page = connect(ctx.webSocketDebuggerUrl);
  await page.ready;
  await page.send('Runtime.enable');
  await new Promise(r => setTimeout(r, 1500));
  const title = await page.evaluate('document.title');
  const ready = await page.evaluate(`(async()=>{
    for (let i=0;i<40;i++){
      const t = document.getElementById('phase')?.textContent;
      if (t && t !== '空闲' && t !== '') return t;
      await new Promise(r=>setTimeout(r,100));
    }
    return document.getElementById('phase')?.textContent;
  })()`);
  results.push({ name: '控制台页面加载并渲染状态', ok: !!title && !!ready, value: `${title} / phase=${ready}` });
  // 未授权时应明确拒绝，而不是跑出一堆无意义的探测结果
  const denied = await page.evaluate(`(async()=>{
    const r = await chrome.runtime.sendMessage({type:'probe:start'});
    return { ok: r.ok, error: r.error || '' };
  })()`);
  results.push({
    name: '未授权探活时给出明确提示',
    ok: denied && denied.ok === false && /权限/.test(denied.error || ''),
    value: JSON.stringify(denied),
  });
  page.close();
} else {
  results.push({ name: '控制台页面加载', ok: false, value: '无法创建页面' });
}

cdp.close();
console.log(JSON.stringify(results, null, 1));
const failed = results.filter(r => !r.ok);
console.log(failed.length ? `\nFAILED ${failed.length}/${results.length}` : `\nALL PASS (${results.length})`);
process.exit(failed.length ? 1 : 0);

const send = msg => new Promise(res => chrome.runtime.sendMessage(msg, r => res(r || { ok: false })));
const $ = id => document.getElementById(id);

const PHASE = { idle: '空闲', probing: '探活中', ready: '体检完成' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render({ state, error }) {
  if (error) { $('verify').textContent = '错误：' + error; return; }
  const s = state;

  const phase = $('phase');
  phase.className = 'badge ' + (s.phase === 'probing' ? 'warn' : s.phase === 'ready' ? 'ok' : '');
  phase.innerHTML = '<span class="dot"></span>' + esc(PHASE[s.phase] || s.phase);

  const sum = s.summary || { total: 0, keep: 0, dead: 0, dnsBroken: 0, suspect: 0 };
  const cleanable = s.preview.length;
  $('dead').textContent = cleanable;
  $('dead').className = 'n' + (cleanable ? '' : ' ok');
  $('suspect').textContent = sum.suspect;
  $('kept').textContent = sum.keep;
  $('total').textContent = sum.total;

  const clean = $('clean');
  clean.textContent = `清理失效书签（${cleanable}）`;
  clean.disabled = !cleanable;

  const undo = $('undo');
  undo.textContent = `撤销上次清理（${s.undoCount}）`;
  undo.disabled = !s.undoCount;

  const v = s.verify;
  const el = $('verify');
  if (!v) {
    el.textContent = sum.total ? '' : '还没有体检记录，打开控制台开始体检。';
  } else if (v.verdict === 'pass') {
    el.innerHTML = '<span class="badge ok">云端已一致</span> 回流 0 条，删除已同步到账号。';
  } else if (v.verdict === 'fail') {
    el.innerHTML = `<span class="badge bad">有回流</span> 云端新增 ${esc(v.inbound)} 条，建议重新清理。`;
  } else {
    el.innerHTML = `<span class="badge warn">观测中</span> 回流新增 ${esc(v.inbound || 0)} 条 · ${esc(v.elapsedMin ?? 0)}/${esc(v.windowMin)} 分钟`;
  }
}

async function refresh() {
  const r = await send({ type: 'getState' });
  render(r.ok ? { state: r.state } : { error: r.error });
}

$('clean').addEventListener('click', async () => {
  $('clean').disabled = true;
  const r = await send({ type: 'clean:apply' });
  if (r.ok) render({ state: r.state });
});

$('undo').addEventListener('click', async () => {
  const r = await send({ type: 'clean:undo' });
  if (r.ok) render({ state: r.state });
});

$('open').addEventListener('click', () => chrome.runtime.openOptionsPage());

refresh();
setInterval(refresh, 2000);

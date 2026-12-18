const send = msg => new Promise(res => chrome.runtime.sendMessage(msg, r => res(r || { ok: false })));
const $ = id => document.getElementById(id);
let state = null;
let filterValue = 'all';
let query = '';

const DEC = {
  dead: { label: '失效', cls: 'bad' },
  'dns-broken': { label: 'DNS 故障', cls: 'warn' },
  suspect: { label: '保留', cls: 'warn' },
  keep: { label: '正常', cls: 'ok' },
};
const PHASE = { idle: '空闲', probing: '探活中', ready: '体检完成' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function render(r) {
  if (!r || !r.ok) { if (r?.error) toast(r.error); return; }
  state = r.state;
  const s = state;

  // 顶部状态
  const phase = $('phase');
  phase.className = 'badge ' + (s.phase === 'probing' ? 'warn' : s.phase === 'ready' ? 'ok' : '');
  phase.innerHTML = '<span class="dot"></span>' + (PHASE[s.phase] || s.phase);

  // 进度
  const p = s.progress;
  const box = $('progressBox');
  if (s.phase === 'probing' && p) {
    box.hidden = false;
    const pct = Math.round((p.done / Math.max(p.total, 1)) * 100);
    $('progressBar').style.width = pct + '%';
    $('progressText').textContent = `探活中 ${p.done} / ${p.total}`;
    $('progressPct').textContent = pct + '%';
    $('progress').textContent = `正在检查第 ${p.done} 条`;
  } else {
    box.hidden = true;
    $('progress').textContent = p ? `共 ${p.total} 条 · ${new Date(p.finishedAt || p.startedAt).toLocaleString('zh-CN')}` : '尚未开始';
  }
  $('start').disabled = s.phase === 'probing';
  $('cancel').disabled = s.phase !== 'probing';

  // 统计
  const sm = s.summary || { total: 0, dead: 0, dnsBroken: 0, suspect: 0, keep: 0 };
  $('kDead').textContent = sm.dead;
  $('kDns').textContent = sm.dnsBroken;
  $('kSus').textContent = sm.suspect;
  $('kKeep').textContent = sm.keep;
  $('kTotal').textContent = sm.total;

  // 清理按钮
  $('applyLabel').textContent = `清理失效书签（${s.preview.length}）`;
  $('apply').disabled = !s.preview.length;
  $('undo').textContent = `撤销上次清理（${s.undoCount}）`;
  $('undo').disabled = !s.undoCount;

  renderVerify(s.verify);
  renderRows();
}

function renderVerify(v) {
  const box = $('verdict');
  const title = $('vTitle');
  const sub = $('vElapsed');
  const code = $('vCode');
  const hint = $('vHint');
  box.className = 'verdict';
  if (!v) {
    title.textContent = '尚未开始校验';
    sub.textContent = '清理后自动观测云端是否把已删条目推回来';
    code.textContent = '—';
    return;
  }
  const map = {
    observing: ['观测中', 'observing', `回流新增 ${v.inbound || 0} 条 · ${v.elapsedMin ?? 0}/${v.windowMin} 分钟`, '观测窗口内若无回流、指纹不变，即判定云端已一致。'],
    pass: ['云端已一致', 'pass', `回流新增 0 条 · 观测 ${v.windowMin} 分钟`, '云端没有把已删条目推回来，删除已在账号侧生效。'],
    fail: ['检测到回流', 'fail', `回流新增 ${v.inbound} 条`, '云端仍保留这些条目，请再次清理，或检查其它设备是否仍在写入。'],
  };
  const [t, cls, d, h] = map[v.verdict] || ['尚未开始校验', '', '', ''];
  box.classList.add(cls);
  title.textContent = t;
  sub.textContent = d;
  hint.textContent = h;
  code.textContent = v.local?.code || v.baseline?.code || '—';
}

function currentRows() {
  if (!state) return [];
  let rows = state.results || [];
  if (filterValue !== 'all') rows = rows.filter(r => r.decision === filterValue);
  if (query) rows = rows.filter(r => (r.title || '').toLowerCase().includes(query) || r.url.toLowerCase().includes(query));
  return rows;
}

function renderRows() {
  const rows = currentRows();
  const tbody = $('rows');
  const empty = $('emptyState');
  $('resultCount').textContent = state?.results?.length ? `显示 ${Math.min(rows.length, 400)} / ${rows.length}` : '';
  if (!rows.length) {
    tbody.innerHTML = '';
    empty.hidden = false;
    empty.querySelector('.t').textContent = state?.results?.length ? '没有符合条件的条目' : '还没有体检结果';
    return;
  }
  empty.hidden = true;
  tbody.innerHTML = rows.slice(0, 400).map(r => {
    const d = DEC[r.decision] || { label: r.decision, cls: '' };
    return `<tr>
      <td><span class="badge ${d.cls}">${d.label}</span></td>
      <td class="name">
        <div class="t">${esc(r.title || '(无标题)')}</div>
        <div class="u">${esc(r.url)}</div>
        ${r.path ? `<div class="p">${esc(r.path)}</div>` : ''}
      </td>
      <td class="st">${r.status || '—'}</td>
      <td class="reason">${esc(r.reason || '')}</td>
    </tr>`;
  }).join('');
}

async function refresh() { render(await send({ type: 'getState' })); }

async function ensureHostPermission() {
  const has = await chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] });
  if (has) return true;
  const granted = await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
  syncGrantState(granted);
  return granted;
}

function syncGrantState(granted) {
  $('grant').checked = !!granted;
  $('grantLabel').textContent = granted ? '已授权探活' : '未授权探活';
  $('grantBtn').hidden = !!granted;
}

/* ------------------------------- 交互 ------------------------------- */
$('start').addEventListener('click', async () => {
  if (!(await ensureHostPermission())) return toast('需要「访问网站」权限才能探活');
  $('progressText').textContent = '启动中…';
  render(await send({ type: 'probe:start' }));
});

$('cancel').addEventListener('click', async () => {
  render(await send({ type: 'probe:cancel' }));
  toast('已停止，可清理已检出的结果');
});

$('grantBtn').addEventListener('click', async () => {
  const ok = await ensureHostPermission();
  toast(ok ? '已授权探活' : '未授权，仍可使用导入清单清理');
});

$('grant').addEventListener('change', async e => {
  if (e.target.checked) {
    const ok = await ensureHostPermission();
    if (!ok) toast('未授权，仍可使用导入清单清理');
  } else {
    await chrome.permissions.remove({ origins: ['http://*/*', 'https://*/*'] }).catch(() => {});
    syncGrantState(false);
    toast('已撤销探活权限');
  }
});

$('filters').addEventListener('click', e => {
  const btn = e.target.closest('button[data-filter]');
  if (!btn) return;
  filterValue = btn.dataset.filter;
  [...$('filters').children].forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  renderRows();
});

$('q').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); renderRows(); });

$('apply').addEventListener('click', async () => {
  if (!state?.preview.length) return;
  if (!confirm(`即将删除 ${state.preview.length} 条已确认失效的书签。\n删除会随同步上传到云端，可随时撤销。继续？`)) return;
  render(await send({ type: 'clean:apply' }));
  toast('已清理，开始云端回流观测');
});

$('undo').addEventListener('click', async () => {
  const r = await send({ type: 'clean:undo' });
  if (r.ok) { render(r); toast(`已恢复 ${r.restored} 条书签`); }
});

$('import').addEventListener('click', async () => {
  const text = $('importText').value;
  if (!text.trim()) return toast('请先粘贴清单');
  const r = await send({ type: 'import:apply', text });
  if (r.ok) { render(r); toast(`按清单删除 ${r.removed} 条（匹配 ${r.matched} 条）`); }
  else toast(r.error);
});

$('vRefresh').addEventListener('click', async () => { render(await send({ type: 'verify:refresh' })); toast('已重新校验'); });

$('vCopy').addEventListener('click', async () => {
  const code = state?.verify?.local?.code;
  if (!code) return toast('还没有指纹');
  await navigator.clipboard.writeText(code);
  toast('指纹已复制：' + code);
});

$('vCompare').addEventListener('click', () => {
  const other = $('vOther').value.trim();
  const mine = state?.verify?.local?.code;
  if (!mine) return toast('本机还没有指纹，先执行一次清理');
  const el = $('vCompareHint');
  if (other === mine) {
    el.innerHTML = `<span class="badge ok">一致</span> 两台设备书签完全相同（${esc(mine)}），云端已同步。`;
  } else {
    el.innerHTML = `<span class="badge bad">不一致</span> 本机 ${esc(mine)} · 对方 ${esc(other || '(空)')}，说明云端或对方设备仍有差异。`;
  }
});

$('exportMd').addEventListener('click', async () => {
  const r = await send({ type: 'report:export', format: 'md' });
  if (r.ok) { download('bookmark-audit.md', r.text, 'text/markdown'); toast('已导出 Markdown'); }
});
$('exportCsv').addEventListener('click', async () => {
  const r = await send({ type: 'report:export', format: 'csv' });
  if (r.ok) { download('bookmark-audit.csv', r.text, 'text/csv'); toast('已导出 CSV'); }
});

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

$('saveSettings').addEventListener('click', async () => {
  const settings = {
    includeDnsBroken: $('optDnsBroken').checked,
    timeoutMs: Math.min(30, Math.max(3, Number($('optTimeout').value) || 12)) * 1000,
    verifyMinutes: Math.min(60, Math.max(3, Number($('optVerify').value) || 15)),
  };
  render(await send({ type: 'settings:update', settings }));
  toast('设置已保存');
});

(async () => {
  const r = await send({ type: 'getState' });
  render(r);
  if (r.ok) {
    $('optDnsBroken').checked = !!r.state.settings.includeDnsBroken;
    $('optTimeout').value = Math.round((r.state.settings.timeoutMs || 12000) / 1000);
    $('optVerify').value = r.state.settings.verifyMinutes || 15;
    try { syncGrantState(await chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] })); } catch {}
  }
  setInterval(refresh, 2000);
})();

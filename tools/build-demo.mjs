// 生成用于商店截图的静态演示页（把 chrome.* 换成 mock）
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(root, 'extension/src/ui/console.html'), 'utf8');

const mock = `
<script>
window.DEMO_STATE = {
  settings: { includeDnsBroken: false, timeoutMs: 12000, verifyMinutes: 15 },
  phase: 'ready',
  progress: { done: 2889, total: 2889, startedAt: Date.now() - 3.6e6, finishedAt: Date.now() },
  summary: { total: 2889, dead: 183, dnsBroken: 22, suspect: 87, keep: 2597 },
  preview: Array.from({ length: 183 }, (_, i) => ({ id: String(i) })),
  undoCount: 183,
  verify: { verdict: 'pass', inbound: 0, elapsedMin: 15, windowMin: 15, deleted: 183,
            local: { code: 'BA-2708-4edf3d8b' } },
  results: [
    { decision: 'dead', status: 0, title: '【美团开放服务】云平台,云主机,云计算', url: 'https://mos.meituan.com/', path: '🌐国内外主机/国内云主机', reason: 'DNS NXDOMAIN：域名/子域已不存在（双解析器确认）' },
    { decision: 'dead', status: 0, title: '苏宁云 - 中国领先的零售云服务商', url: 'http://www.suningcloud.com/', path: '🌐国内外主机/国内云主机', reason: 'DNS NXDOMAIN：域名/子域已不存在（双解析器确认）' },
    { decision: 'dead', status: 0, title: '在线申请 - 国家超级计算深圳中心', url: 'http://www.nsccsz.gov.cn/cloud/vm/apply.aspx', path: '🌐国内外主机/国内云主机', reason: 'DNS NXDOMAIN：域名/子域已不存在（双解析器确认）' },
    { decision: 'dead', status: 0, title: 'Cloud.net', url: 'https://www.cloud.net/', path: '🌐国内外主机/国外云主机', reason: 'DNS NXDOMAIN：域名/子域已不存在（双解析器确认）' },
    { decision: 'dns-broken', status: 0, title: '美剧天堂', url: 'https://www.meijutt.com/', path: '电影站', reason: 'DNS 权威服务器故障（SERVFAIL / DNSSEC 失效）' },
    { decision: 'suspect', status: 0, title: '腾讯柠檬清理', url: 'https://transmart.qq.com/zh-CN/download', path: 'mac', reason: '域名可解析但连接失败（Timeout），可能被墙/反爬' },
    { decision: 'keep', status: 404, title: 'GitHub · Where software is built', url: 'https://github.com/', path: '开发', reason: 'HTTP 404（不存在，但站点存在）→ 保留' },
    { decision: 'keep', status: 403, title: '需要登录的后台', url: 'https://example.com/admin/', path: '工具', reason: 'HTTP 403（拒绝访问）→ 保留' },
    { decision: 'keep', status: 200, title: 'Gmail', url: 'https://mail.google.com/', path: '常用', reason: 'HTTP 200' },
  ],
};
(function () {
  const runtime = {
    sendMessage: (msg, cb) => setTimeout(() => cb({ ok: true, state: window.DEMO_STATE, text: '' }), 5),
    lastError: null,
  };
  const perms = { contains: async () => true, request: async () => true };
  const c = window.chrome || {};
  c.runtime = runtime;
  c.permissions = perms;
  window.chrome = c;
})();
</script>`;

const out = html
  .replace(/\.\.\/\.\.\/icons\//g, '../../extension/icons/')
  .replace(/href="style.css"/, 'href="../../extension/src/ui/style.css"')
  .replace(/<script src="console.js"><\/script>/, `${mock}\n<script src="../../extension/src/ui/console.js"></script>`);

const dir = path.join(root, 'design/promo');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(root, 'design/promo/console-demo.html'), out);
console.log('written', path.join(dir, 'console-demo.html'));

// ---- popup 演示页 ----
const popupHtml = fs.readFileSync(path.join(root, 'extension/src/ui/popup.html'), 'utf8');
const popupMock = `
<script>
(function(){
  const state = {
    settings: { includeDnsBroken: false, timeoutMs: 12000, verifyMinutes: 15 },
    phase: 'ready',
    progress: { done: 2889, total: 2889, finishedAt: Date.now() },
    summary: { total: 2889, dead: 183, dnsBroken: 22, suspect: 87, keep: 2597 },
    preview: Array.from({ length: 183 }, () => ({ id: '1' })),
    undoCount: 183,
    verify: { verdict: 'pass', inbound: 0, elapsedMin: 15, windowMin: 15, local: { code: 'BA-2708-4edf3d8b' } },
    results: [],
  };
  const c = window.chrome || {};
  c.runtime = { sendMessage: (m, cb) => setTimeout(() => cb({ ok: true, state }), 5), openOptionsPage: () => {} };
  window.chrome = c;
})();
</script>`;
const popupOut = popupHtml
  .replace(/href="style.css"/, 'href="../../extension/src/ui/style.css"')
  .replace(/\.\.\/\.\.\/icons\//g, '../../extension/icons/')
  .replace(/<script src="popup.js"><\/script>/, `${popupMock}\n<script src="../../extension/src/ui/popup.js"></script>`);
fs.writeFileSync(path.join(dir, 'popup-demo.html'), popupOut);
console.log('written', path.join(dir, 'popup-demo.html'));

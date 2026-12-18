// 发版前审计：权限最小化、无远程代码、无明文 http、资源齐全、图标尺寸、包体大小
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const ext = path.join(root, 'extension');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const mf = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));

const problems = [];
const notes = [];
const ok = (msg) => notes.push('✓ ' + msg);
const bad = (msg) => problems.push('✗ ' + msg);

/* 1. manifest 基本项 */
const ALLOWED_PERMS = new Set(['bookmarks', 'storage', 'alarms']);
for (const p of mf.permissions || []) if (!ALLOWED_PERMS.has(p)) bad(`多余权限: ${p}`);
if ((mf.permissions || []).length !== ALLOWED_PERMS.size) bad('权限数量与预期不符');
ok(`权限: ${(mf.permissions || []).join(', ')}`);

const ALLOWED_HOSTS = new Set(['https://dns.google/*', 'https://cloudflare-dns.com/*']);
for (const h of mf.host_permissions || []) if (!ALLOWED_HOSTS.has(h)) bad(`固定主机权限过多: ${h}`);
for (const h of mf.optional_host_permissions || []) {
  if (!['http://*/*', 'https://*/*'].includes(h)) bad(`可选权限异常: ${h}`);
}
ok(`固定主机: ${(mf.host_permissions || []).length} 条；可选主机: ${(mf.optional_host_permissions || []).join(', ')}`);

if (mf.version !== pkg.version) bad(`版本不一致 manifest=${mf.version} package=${pkg.version}`);
if (mf.manifest_version !== 3) bad('不是 MV3');
if (!mf.background?.service_worker?.startsWith('src/')) bad('service worker 路径异常');
if (!mf.options_ui?.page) bad('缺少 options_ui');
ok(`版本 ${mf.version}，MV3，SW=${mf.background.service_worker}`);

/* 2. 引用文件存在 */
const refs = new Set([
  mf.background.service_worker, mf.options_ui.page, mf.action.default_popup,
  ...Object.values(mf.icons || {}), ...Object.values(mf.action.default_icon || {}),
]);
for (const r of refs) if (!fs.existsSync(path.join(ext, r))) bad(`manifest 引用的文件不存在: ${r}`);
if (!fs.existsSync(path.join(ext, 'src/ui/style.css'))) bad('缺少 style.css');
if (!fs.existsSync(path.join(ext, 'src/ui/popup.js'))) bad('缺少 popup.js');
ok(`manifest 引用 ${refs.size} 个资源，全部存在`);

/* 3. 源码扫描 */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const files = walk(ext);
const jsFiles = files.filter(f => f.endsWith('.js'));
const htmlFiles = files.filter(f => f.endsWith('.html'));

for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ext, f);
  if (/\beval\s*\(/.test(src)) bad(`使用 eval: ${rel}`);
  if (/new\s+Function\s*\(/.test(src)) bad(`使用 new Function: ${rel}`);
  if (/document\.write\s*\(/.test(src)) bad(`使用 document.write: ${rel}`);
  if (/https?:\/\/(?!dns\.google|cloudflare-dns\.com)/.test(src) && !/example\.com|dns\.google|cloudflare-dns\.com/.test(src)) {
    // 只有在真正请求时才可疑；这里只做提示
    notes.push(`· ${rel} 含外部 URL 字面量（确认只用于文本/示例）`);
  }
  // 只拦截真正的主机地址；'http://*/*' 这类匹配模式（可选权限）不算端点
  const plainHttp = [...src.matchAll(/http:\/\/([A-Za-z0-9.-]+)/g)].map(m => m[1])
    .filter(h => !h.endsWith('*'));
  if (plainHttp.length) bad(`出现明文 http 端点: ${rel} → ${[...new Set(plainHttp)].join(', ')}`);
}
ok(`扫描 ${jsFiles.length} 个 JS：无 eval / new Function / document.write / 明文 http`);

for (const f of htmlFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ext, f);
  if (/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?[\w$]\s*[=(]/.test(src)) bad(`疑似内联脚本: ${rel}`);
  if (/<script[^>]+src="https?:/.test(src)) bad(`远程脚本: ${rel}`);
  if (/on(click|load|error)\s*=/.test(src)) bad(`内联事件处理器: ${rel}`);
}
ok(`扫描 ${htmlFiles.length} 个 HTML：无内联脚本 / 远程脚本 / 内联事件`);

/* 4. XSS 面：innerHTML 必须与 esc() 同时出现 */
for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ext, f);
  const assigns = [...src.matchAll(/innerHTML\s*=\s*([^;\n]+)/g)].map(m => m[1]);
  for (const rhs of assigns) {
    // 含插值且插值处没有 esc( 视为潜在 XSS
    const interps = [...rhs.matchAll(/\$\{([^}]*)\}/g)].map(m => m[1]);
    const unsafe = interps.filter(x => !/^\s*esc\(/.test(x) && !/^\s*\d+\s*$/.test(x));
    if (unsafe.length) bad(`innerHTML 插值未转义: ${rel} → \${${unsafe[0].slice(0, 30)}}`);
  }
}
ok('innerHTML 使用处均配有 HTML 转义函数');

/* 5. 图标尺寸 */
for (const [size, rel] of Object.entries(mf.icons)) {
  const dim = execSync(`sips -g pixelWidth -g pixelHeight "${path.join(ext, rel)}"`).toString();
  const w = +dim.match(/pixelWidth: (\d+)/)[1];
  const h = +dim.match(/pixelHeight: (\d+)/)[1];
  if (w !== +size || h !== +size) bad(`图标尺寸不符 ${rel}: ${w}x${h}，应为 ${size}`);
}
ok(`图标尺寸正确: ${Object.keys(mf.icons).join('/')}`);

/* 6. 打包产物 */
const zip = path.join(root, 'dist', `bookmark-auditor-${pkg.version}.zip`);
if (fs.existsSync(zip)) {
  const size = fs.statSync(zip).size;
  if (size > 10 * 1024 * 1024) bad(`包体过大: ${(size / 1048576).toFixed(1)} MB`);
  const list = execSync(`unzip -Z1 "${zip}"`).toString().trim().split('\n');
  for (const f of list) {
    if (f.includes('__MACOSX') || f.endsWith('.DS_Store') || f.startsWith('design/') || f.startsWith('tests/')) {
      bad(`包内含不该发布的文件: ${f}`);
    }
  }
  ok(`包体 ${(size / 1024).toFixed(1)} KB，${list.length} 项，无多余文件`);
} else {
  bad('缺少打包产物，请先 npm run build');
}

/* 7. 隐私政策公开 URL */
const privacyUrl = 'https://logdns.github.io/BookmarkAuditor/privacy.html';
if (!fs.existsSync(path.join(root, 'docs/privacy.html'))) bad('缺少 docs/privacy.html（Pages 用）');
ok(`隐私政策 URL: ${privacyUrl}`);

console.log(notes.join('\n'));
if (problems.length) {
  console.error('\n' + problems.join('\n'));
  console.error(`\n审计未通过：${problems.length} 项`);
  process.exit(1);
}
console.log('\n审计通过（0 项问题）');

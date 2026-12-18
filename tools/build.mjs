// 打包：把 style.css 内联进 HTML（避免任何环境下 CSS 丢失）→ 产出 unpacked 与 zip
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const ext = path.join(root, 'extension');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));

if (manifest.version !== pkg.version) {
  console.error(`版本不一致：package.json=${pkg.version} manifest.json=${manifest.version}`);
  process.exit(1);
}

const required = ['manifest.json', 'src/background.js', 'src/lib/classify.js', 'src/lib/net.js', 'src/lib/tree.js',
  'src/ui/console.html', 'src/ui/console.js', 'src/ui/popup.html', 'src/ui/popup.js', 'src/ui/style.css',
  'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png'];
const missing = required.filter(f => !fs.existsSync(path.join(ext, f)));
if (missing.length) { console.error('缺少文件:', missing.join(', ')); process.exit(1); }

const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });
const plain = path.join(dist, 'unpacked');
fs.rmSync(plain, { recursive: true, force: true });
execSync(`cp -R "${ext}" "${plain}"`);

// 内联 CSS：任何场景（扩展页 / 直接双击 HTML / 审核环境）都不会丢样式
const css = fs.readFileSync(path.join(ext, 'src/ui/style.css'), 'utf8');
const LINK = /<link rel="stylesheet" href="style\.css">/;
let inlined = 0;
for (const file of ['src/ui/console.html', 'src/ui/popup.html']) {
  const p = path.join(plain, file);
  const html = fs.readFileSync(p, 'utf8');
  if (!LINK.test(html)) { console.warn('  ! 未找到 style.css 引用：', file); continue; }
  fs.writeFileSync(p, html.replace(LINK, `<style>\n${css}\n</style>`));
  inlined++;
}
console.log(`✓ CSS 已内联到 ${inlined} 个页面`);

const out = path.join(dist, `bookmark-auditor-${pkg.version}.zip`);
fs.rmSync(out, { force: true });
execSync(`cd "${plain}" && zip -rq "${out}" . -x "*.DS_Store" -x "__MACOSX/*"`);
console.log(`✓ ${path.relative(root, out)}  ${(fs.statSync(out).size / 1024).toFixed(1)} KB`);
console.log(`✓ ${path.relative(root, plain)}/  （本地“加载已解压的扩展程序”用）`);

# 书签体检 · Bookmark Auditor

> 只清理**已经彻底不存在**的书签；403、404、401、5xx、证书异常、连不上但域名还在的，一律保留。
> 清理后自动校验删除是否**真的同步到了 Google 账号云端**。

[![Release](https://img.shields.io/github/v/release/logdns/BookmarkAuditor)](https://github.com/logdns/BookmarkAuditor/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Privacy](https://img.shields.io/badge/privacy-policy-brightgreen)](https://logdns.github.io/BookmarkAuditor/privacy.html)

**下载安装** → [Releases](https://github.com/logdns/BookmarkAuditor/releases/latest) ｜ **隐私政策** → https://logdns.github.io/BookmarkAuditor/privacy.html ｜ **项目主页** → https://logdns.github.io/BookmarkAuditor/

Chrome 扩展（Manifest V3）。中文界面，无后端、无遥测、不收集任何数据。


---

## 1. 它解决什么问题

书签栏放几千条链接，几年后大量域名过期、子域下线、备案注销，但它们仍然躺在书签里。
常规「链接检查器」会顺手把 403/404 也删掉 —— 而这类往往只是需要登录、或者站点临时故障。

本扩展的口径更保守：

| 探测结果 | 判定 | 处理 |
|---|---|---|
| HTTP 2xx / 3xx | 正常 | 保留 |
| HTTP 401 / 403 / 404 / 405 / 410 / 429 / 451 … | 有响应 | **保留**（站点存在） |
| HTTP 5xx（500/502/503/521…） | 服务端错误 | **保留**（站点存在） |
| 证书过期 / 自签 / 域名不匹配 | 浏览器可继续访问 | **保留** |
| 连不上，但域名可解析（被墙 / 反爬 / 超时） | 无法判定 | **保留**，仅列出 |
| 连不上，且 **Google + Cloudflare 双解析器都返回 NXDOMAIN** | 域名/子域已不存在 | 可清理 |
| 连不上，且两家解析器都返回 **SERVFAIL**（lame delegation / DNSSEC 失效） | 解析彻底坏了 | 可选清理（默认关闭） |

判定只看「域名还在不在」，不看「HTTP 状态码好不好看」。

## 2. 功能

- **一键体检**：并发探活全部书签（默认 8 并发，可配超时），失败项再用 Google / Cloudflare 两家 DoH 复核域名是否存在。
- **分级清理**：默认只清 NXDOMAIN；「DNS 权威故障」是独立勾选项，默认不选。
- **可撤销**：清理前记录 `{标题, 网址, 原始路径}`，一键按原目录结构恢复。
- **云端一致性校验**（本扩展的核心差异点）：
  1. 删除后开启 15 分钟**回流观测**：Google 同步若有该条目，Chrome 会把它重新下载回本地 → 「回流新增」> 0 即判定失败；
  2. 计算**书签指纹** `BA-<数量>-<哈希前8位>`（URL 去重排序后 SHA-256），观测窗口内指纹不变 + 零回流 = **PASS**；
  3. 指纹可复制到另一台登录同一账号的设备上比对，确认云端真的干净。
- **导入外部清单**：把第三方核查结果（TSV / 纯 URL 列表）粘进来，按清单清理。
- **导出报告**：Markdown / CSV，含路径、判定、理由。
- **零网络权限也能用**：不授权「访问网站」时，仍可使用「导入清单 + 清理 + 云端校验」。

## 3. 界面

| 页面 | 截图 |
|---|---|
| 控制台（体检 / 结果 / 清理与云端校验 / 设置） | `design/promo/store-1280x800.png` |
| 工具栏面板 | `design/promo/popup.png` |
| 商店促销图 | `design/promo/promo-440x280.png` |

设计要点：

- 自成体系的设计变量（颜色 / 圆角 / 阴影 / 明暗主题），`prefers-color-scheme: dark` 自动切换；
- **样式在打包时内联进 HTML**：无论扩展页、还是直接双击 HTML、或审核环境，都不会出现“没有 CSS”的裸页面；
- 结果表按判定上色（失效红 / DNS 故障橙 / 保留黄 / 正常绿），支持筛选与搜索；
- 数字卡片带彩色指示条，长数字不换行；空态、进度条、Toast 提示都做了专门样式。

## 4. 安装

### 开发者模式（本地）
```bash
npm run build            # 产出 dist/bookmark-auditor-1.0.0.zip 与 dist/unpacked/
```
Chrome → `chrome://extensions` → 打开右上角「开发者模式」→「加载已解压的扩展程序」→ 选择 `dist/unpacked`。

### 首次使用
1. 点击工具栏图标 → 「打开控制台」；
2. 点「授权探活」授予 `http(s)://*/*` 权限（**仅用于逐个访问书签 URL**，不发往任何第三方）；
3. 「开始体检」→ 等待完成（约 2900 条书签约 3–5 分钟，取决于站点响应速度）；
4. 看预览条目 → 「清理失效书签」；
5. 15 分钟后回控制台看「云端校验」是否为 **云端已一致**。

## 5. 目录结构

```
BookmarkAuditor/
├── extension/                  # 扩展本体（打包内容只有这一个目录）
│   ├── manifest.json
│   ├── icons/                  # 16/32/48/128 PNG
│   └── src/
│       ├── background.js       # 调度：探活分片、清理、云端校验（MV3 service worker, ESM）
│       ├── lib/classify.js     # 纯判定逻辑（可单测）
│       ├── lib/net.js          # HTTP 探活 + 双 DoH 查询
│       ├── lib/tree.js         # 书签扁平化、URL 归一化、指纹
│       └── ui/                 # 控制台（options 页）与 popup
├── design/
│   ├── BookmarkAuditor.icon/   # Icon Composer 文档（设计源文件，可再用 Icon Composer 打开编辑）
│   ├── svg/                    # 图标 / 促销图 SVG 源
│   ├── render/                 # 由 .icon 编译出的 macOS 渲染稿
│   └── promo/                  # 商店素材（截图、440×280 促销图）
├── docs/                       # 隐私政策、商店文案、QA、图标说明
├── tests/                      # node:test 单元测试（判定逻辑 / 指纹）
├── tools/
│   ├── build.mjs               # 打包 zip + unpacked
│   ├── e2e.mjs                 # 用 Chromium + CDP 做真实浏览器冒烟测试
│   ├── build-demo.mjs          # 生成商店截图用静态演示页
│   └── render-icons.sh         # SVG → PNG 图标
├── fixtures/删除清单.tsv        # 一次真实体检的删除清单（可作为导入格式样例）
└── dist/                       # 打包产物
```

## 6. 开发与测试

```bash
npm test          # 15 条单元测试：判定口径、URL 归一化、指纹稳定性
npm run e2e       # 真实浏览器冒烟（需先启动 Chromium，见下）
npm run build     # 打包
```

E2E 用法（本地验证扩展在真实浏览器里能否拉起）：
```bash
rm -rf /tmp/ba-test
/Applications/Chromium.app/Contents/MacOS/Chromium \
  --headless=new --disable-gpu --user-data-dir=/tmp/ba-test \
  --load-extension="$PWD/extension" --remote-debugging-port=9444 about:blank &
EXT_ID=$(curl -s http://127.0.0.1:9444/json/list | python3 -c "import sys,json;print([t['url'] for t in json.load(sys.stdin) if t['type']=='service_worker' and 'background.js' in t['url']][0].split('/')[2])")
EXT_ID=$EXT_ID node tools/e2e.mjs
```

## 7. 真实数据实测记录

对一台长期使用、约 2900 条书签栏条目的机器实测：

| 项目 | 结果 |
|---|---|
| 书签栏条目 | 2891 条网址 + 95 个文件夹 |
| 探活判定 | 正常 2522 · 403 233 · 404 74 · 5xx 63 · 证书异常 21 · 连不上但保留 87 |
| 确认失效 | **183 条**（161 条 NXDOMAIN + 22 条 DNS 权威故障） |
| 清理后 | 书签栏 2708 条 |
| 云端校验 | 回流新增 0 条，指纹 `BA-2708-…` 稳定 15 分钟 → **PASS** |
| 误删 | 0（403/404/5xx 全部保留） |

## 8. 常见问题

**控制台打印 `blocked by CORS policy`？**
两点原因，最新版都已处理：
1. 未授予「访问网站」权限就开始探活 —— 现在会直接提示「缺少权限」，不会跑出一堆无效结果；
2. Chrome 应用商店（`chromewebstore.google.com` / `chrome.google.com`）页面即使有权限也不允许扩展读取响应 —— 这类 URL 直接跳过探测、按「可达·保留」处理。

探活本身是「cors 取状态码 → 失败后 no-cors 判可达」两段式：只要目标能连上就保留，**不会因为跨域策略把站点判成死链**。

**为什么有些条目一直显示「连不上但保留」？**
探活是在你的这台机器上发起的，被墙、反爬（Cloudflare 挑战）、需要登录的站点都会落进这一类。它们不会被清理——这正是设计意图。

## 9. 已知限制

- Chrome 没有公开「读取云端书签」的 API。本扩展用「回流观测 + 指纹比对」作为云端是否生效的证据链，而不是直接读服务器。
- 探活在**发起探测的这台机器**上进行：某些站点会拦截自动化请求（表现为超时/重置）。这类只会进「连不上但保留」，不会被建议删除。
- DoH 复核只查 A 记录；纯 IPv6-only 的域名会落到「保留」。
- 探活需要 `http(s)://*/*` 可选权限；即使不授权，其它功能仍可用。

## 10. 发布

见 `docs/STORE_LISTING.md`（标题/描述/权限理由/素材清单）与 `docs/PRIVACY.md`。
打包：`npm run build` → 上传 `dist/bookmark-auditor-1.0.0.zip`。

## 11. 许可

MIT

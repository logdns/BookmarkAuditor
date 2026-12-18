# 隐私政策 / Privacy Policy

最后更新：2026-12-17

## 中文

「书签体检 Bookmark Auditor」是一个完全在本地运行的 Chrome 扩展。

**我们收集什么：** 什么都不收集。没有账号、没有服务器、没有统计埋点、没有广告、没有远程日志。

**数据在哪里处理：**

| 数据 | 用途 | 去向 |
|---|---|---|
| 你的书签（标题、网址、目录） | 探活、判定、清理、报告 | 仅保存在本机 `chrome.storage.local`，不上传 |
| 探活请求 | 判断链接是否还能打开 | 直接发往书签所指向的网站本身 |
| DNS 复核查询 | 确认域名是否已不存在 | 发往 Google Public DNS（`dns.google`）与 Cloudflare DNS（`cloudflare-dns.com`），只发送**主机名**，不发送书签标题、路径、任何用户标识 |
| 清理快照（用于撤销） | 一键恢复 | 仅本机存储，最多保留 5000 条 |

**权限说明：**

- `bookmarks`：读取与删除书签，是核心功能。
- `storage`：在本机保存体检结果、清理快照和设置。
- `alarms`：探活与回流观测需要定时续跑（MV3 service worker 会被休眠）。
- `https://dns.google/*`、`https://cloudflare-dns.com/*`：DNS 双解析器复核。
- 可选权限 `http://*/*`、`https://*/*`：**只有你点击「授权探活」后才会申请**，用于逐个访问书签网址本身；不授权时扩展仍可导入清单并清理。

**你的控制权：** 随时在 `chrome://extensions` 移除扩展；移除后本机存储的体检数据会一并删除。扩展从未把你的任何数据发送给开发者或第三方分析服务。

**联系方式：** 通过 Chrome Web Store 详情页的开发者邮箱。

---

## English

"Bookmark Auditor" runs entirely on your device.

**Data collected:** none. No account, no server, no analytics, no ads, no remote logging.

**Where data is processed:** bookmark titles/URLs/paths stay in `chrome.storage.local` on your machine. Liveness checks are sent directly to the bookmarked sites. DNS verification sends **only the hostname** to Google Public DNS and Cloudflare DNS. Nothing is sent to the developer.

**Permissions:** `bookmarks` (read/modify bookmarks), `storage` (local state), `alarms` (scheduled checking), and the two DNS endpoints. The broad `http(s)://*/*` host permission is **optional** and only requested when you press "Authorize probing"; the extension remains usable without it.

**Control:** remove the extension from `chrome://extensions` at any time to delete all locally stored data.

// Chrome 书签树工具：扁平化、路径、指纹（纯函数，node 可测）

export function flatten(node, path = '', out = []) {
  for (const child of node.children || []) {
    const childPath = path ? `${path}/${child.title}` : child.title;
    if (child.url) {
      out.push({ id: child.id, url: child.url, title: child.title, path: childPath, parentId: child.parentId });
    } else {
      flatten(child, childPath, out);
    }
  }
  return out;
}

export function collectFolders(node, path = '', out = []) {
  for (const child of node.children || []) {
    if (!child.url) {
      const childPath = path ? `${path}/${child.title}` : child.title;
      out.push({ id: child.id, path: childPath, title: child.title });
      collectFolders(child, childPath, out);
    }
  }
  return out;
}

/** 浏览器内部地址不能也不需要探活 */
export function isProbeable(url) {
  return /^https?:\/\//i.test(url || '');
}

/** Chrome 应用商店 / 扩展详情页：浏览器不允许扩展以编程方式访问，直接跳过探测并保留 */
export function isWebStore(url) {
  try {
    const h = new URL(url).hostname;
    return h === 'chromewebstore.google.com' || h === 'chrome.google.com';
  } catch { return false; }
}

export function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

/** 稳定指纹：URL 去重排序后哈希，跨设备可比对 */
export async function fingerprint(flatList) {
  const urls = [...new Set(flatList.map(x => normalizeUrl(x.url)))].sort();
  const buf = new TextEncoder().encode(urls.join('\n'));
  const digest = await crypto.subtle.digest('SHA-256', buf);
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  return {
    count: urls.length,
    hash: hex,
    code: `BA-${urls.length}-${hex.slice(0, 8)}`,
  };
}

/** 归一化：域名小写、去掉默认端口、去掉末尾斜杠 —— 让不同设备的同一书签算出同一指纹 */
export function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hostname = u.hostname.toLowerCase();
    if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
    let s = u.toString();
    if (s.endsWith('/') && u.pathname === '/' && !u.search && !u.hash) s = s.slice(0, -1);
    return s;
  } catch { return (url || '').trim(); }
}

/** 深度优先顺序，保证 undo 时父文件夹先建 */
export function sortByDepth(list) {
  return [...list].sort((a, b) => a.path.split('/').length - b.path.split('/').length);
}

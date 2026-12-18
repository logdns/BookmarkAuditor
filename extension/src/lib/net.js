// 网络探活：HTTP/DNS。纯 fetch，可在 service worker 里跑。
import { isNx, isServfail } from './classify.js';

const DOH_ENDPOINTS = {
  google: 'https://dns.google/resolve',
  cloudflare: 'https://cloudflare-dns.com/dns-query',
};

const dohCache = new Map();

export async function dohLookup(host, which) {
  const key = `${which}:${host}`;
  if (dohCache.has(key)) return dohCache.get(key);
  const p = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(`${DOH_ENDPOINTS[which]}?name=${encodeURIComponent(host)}&type=A`, {
        headers: { accept: 'application/dns-json' },
        signal: ctrl.signal,
        cache: 'no-store',
      });
      const json = await res.json();
      return { status: json.Status, answers: (json.Answer || []).filter(a => a.type === 1).map(a => a.data) };
    } catch {
      return { status: -1, answers: [] };
    } finally {
      clearTimeout(timer);
    }
  })();
  dohCache.set(key, p);
  return p;
}

export function clearDohCache() { dohCache.clear(); }

async function tryFetch(url, mode, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      mode,                       // 'cors' 拿真实状态码；'no-cors' 只判断是否可达
      method: 'GET',
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    try { await res.body?.cancel(); } catch {}
    return mode === 'no-cors' ? { opaque: true } : { status: res.status };
  } catch (e) {
    const aborted = e?.name === 'AbortError';
    return { error: aborted ? 'Timeout' : (e?.message || 'NetworkError') };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 一次 HTTP 探测：只关心“有没有响应”。
 * 第一段用 cors 模式拿真实状态码；若被跨域策略拦下（如 Chrome 应用商店页面、
 * 目标站未开放跨域、或尚未授予主机权限），再用 no-cors 模式确认“是否可达”，
 * 避免把「浏览器不让我们看响应」误判成「站点挂了」。
 */
export async function probeUrl(url, { timeoutMs = 12000 } = {}) {
  const first = await tryFetch(url, 'cors', timeoutMs);
  if (first.status) return first;
  const second = await tryFetch(url, 'no-cors', Math.min(timeoutMs, 6000));
  if (second.opaque) return { reachable: true, status: 0 };
  return { error: first.error };
}

/** 连接失败后再问两家权威解析器，决定是“域名没了”还是“只是连不上” */
export async function resolveVerdict(host) {
  const [google, cloudflare] = await Promise.all([dohLookup(host, 'google'), dohLookup(host, 'cloudflare')]);
  return { google, cloudflare };
}

export { isNx, isServfail };

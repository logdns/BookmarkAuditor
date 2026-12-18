// pure classification logic — no chrome.* APIs so it can be unit-tested in node

export const DECISION = {
  KEEP: 'keep',           // 正常 / 4xx / 5xx —— 永不删除
  DEAD: 'dead',           // 域名或子域已不存在（权威 DNS 双重复核）
  DNS_BROKEN: 'dns-broken', // 权威 DNS 故障（SERVFAIL / DNSSEC 失效），浏览器无法解析
  SUSPECT: 'suspect',     // 连不上但域名存在：被墙/反爬/超时 —— 永不自动删除
};

// statuses that prove the site is alive (or at least answering)
const ALIVE_STATUS = new Set([401, 402, 403, 404, 405, 406, 407, 409, 410, 412, 415, 418, 421, 422, 423, 425, 426, 428, 429, 431, 451]);

/**
 * @param {object} p
 * @param {number} [p.status]      HTTP status if the request got a response
 * @param {string} [p.error]       network error name when no response
 * @param {object} [p.doh]         { google:{status,answers}, cloudflare:{status,answers} }
 */
export function classify({ status, error, doh, reachable } = {}) {
  if (reachable) {
    return { decision: DECISION.KEEP, reason: '可达（响应被浏览器跨域策略隐藏，按保留处理）' };
  }
  if (typeof status === 'number' && status > 0) {
    if (status >= 200 && status < 400) return { decision: DECISION.KEEP, reason: `HTTP ${status}` };
    if (status >= 500) return { decision: DECISION.KEEP, reason: `HTTP ${status}（服务端错误，站点存在）` };
    if (ALIVE_STATUS.has(status)) return { decision: DECISION.KEEP, reason: `HTTP ${status}（拒绝访问/不存在，但站点存在）` };
    return { decision: DECISION.KEEP, reason: `HTTP ${status}` };
  }

  const d = doh || {};
  const nx = a => isNx(a);
  const sf = a => isServfail(a);

  if (d.google && d.cloudflare) {
    if (nx(d.google) && nx(d.cloudflare)) {
      return { decision: DECISION.DEAD, reason: 'DNS NXDOMAIN：域名/子域已不存在（Google + Cloudflare 双解析器确认）' };
    }
    if (sf(d.google) && sf(d.cloudflare)) {
      return { decision: DECISION.DNS_BROKEN, reason: 'DNS 权威服务器故障（SERVFAIL / DNSSEC 失效，任何解析器都无法解析）' };
    }
    if (hasAnswers(d.google) || hasAnswers(d.cloudflare)) {
      return { decision: DECISION.SUSPECT, reason: `域名可解析但连接失败（${error || 'network'}），可能被墙/反爬/临时故障` };
    }
  }
  return { decision: DECISION.SUSPECT, reason: `无法判定（${error || 'network'}），保留待人工复核` };
}

export const isNx = r => !!r && (r.status === 3 || (r.status === 0 && (!r.answers || r.answers.length === 0)));
export const isServfail = r => !!r && (r.status === 2 || r.status === -1 || r.status === 5);
export const hasAnswers = r => !!r && r.status === 0 && r.answers && r.answers.length > 0;

/** 只有这两类允许被“一键清理”删除 */
export function isAutoDeletable(decision, { includeDnsBroken = false } = {}) {
  return decision === DECISION.DEAD || (includeDnsBroken && decision === DECISION.DNS_BROKEN);
}

export function summarize(results) {
  const out = { total: results.length, keep: 0, dead: 0, dnsBroken: 0, suspect: 0 };
  for (const r of results) {
    if (r.decision === DECISION.KEEP) out.keep++;
    else if (r.decision === DECISION.DEAD) out.dead++;
    else if (r.decision === DECISION.DNS_BROKEN) out.dnsBroken++;
    else out.suspect++;
  }
  return out;
}

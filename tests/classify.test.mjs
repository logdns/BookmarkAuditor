import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, DECISION, isAutoDeletable, summarize } from '../extension/src/lib/classify.js';

const nx = { status: 3, answers: [] };
const sf = { status: 2, answers: [] };
const ok = { status: 0, answers: ['1.2.3.4'] };

test('2xx/3xx 保留', () => {
  assert.equal(classify({ status: 200 }).decision, DECISION.KEEP);
  assert.equal(classify({ status: 301 }).decision, DECISION.KEEP);
});

test('403 / 404 / 401 / 429 一律保留（用户口径）', () => {
  for (const s of [401, 403, 404, 405, 410, 429]) {
    const r = classify({ status: s });
    assert.equal(r.decision, DECISION.KEEP, `status ${s}`);
  }
});

test('5xx 保留（站点存在，只是服务端错误）', () => {
  for (const s of [500, 502, 503, 521]) {
    assert.equal(classify({ status: s }).decision, DECISION.KEEP, `status ${s}`);
  }
});

test('双解析器 NXDOMAIN 才判死', () => {
  const r = classify({ error: 'NetworkError', doh: { google: nx, cloudflare: nx } });
  assert.equal(r.decision, DECISION.DEAD);
});

test('只有一家 NXDOMAIN 不算死', () => {
  const r = classify({ error: 'NetworkError', doh: { google: nx, cloudflare: ok } });
  assert.equal(r.decision, DECISION.SUSPECT);
});

test('双 SERVFAIL 判 DNS 故障（可选清理）', () => {
  const r = classify({ error: 'NetworkError', doh: { google: sf, cloudflare: sf } });
  assert.equal(r.decision, DECISION.DNS_BROKEN);
  assert.equal(isAutoDeletable(r.decision), false);
  assert.equal(isAutoDeletable(r.decision, { includeDnsBroken: true }), true);
});

test('域名可解析但连不上：保留', () => {
  const r = classify({ error: 'Timeout', doh: { google: ok, cloudflare: ok } });
  assert.equal(r.decision, DECISION.SUSPECT);
  assert.equal(isAutoDeletable(r.decision), false);
});

test('有 HTTP 响应时不再看 DNS', () => {
  const r = classify({ status: 404, doh: { google: nx, cloudflare: nx } });
  assert.equal(r.decision, DECISION.KEEP);
});

test('summary 统计', () => {
  const s = summarize([
    { decision: DECISION.KEEP },
    { decision: DECISION.DEAD },
    { decision: DECISION.DNS_BROKEN },
    { decision: DECISION.SUSPECT },
  ]);
  assert.deepEqual(s, { total: 4, keep: 1, dead: 1, dnsBroken: 1, suspect: 1 });
});

test('跨域被拦但可达：保留（不当死链）', () => {
  const r = classify({ reachable: true });
  assert.equal(r.decision, DECISION.KEEP);
  assert.match(r.reason, /可达/);
});

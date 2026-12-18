import test from 'node:test';
import assert from 'node:assert/strict';
import { flatten, fingerprint, isProbeable, hostOf, normalizeUrl } from '../extension/src/lib/tree.js';

const tree = {
  children: [{
    id: '1', title: '书签栏',
    children: [
      { id: '10', url: 'https://a.example.com/', title: 'A' },
      {
        id: '11', title: '子文件夹',
        children: [
          { id: '12', url: 'https://b.example.com/p', title: 'B' },
          { id: '13', url: 'https://a.example.com/', title: 'A 副本' },
        ],
      },
      { id: '14', url: 'chrome://bookmarks/', title: '内部页' },
    ],
  }],
};

test('flatten 保留路径与顺序', () => {
  const flat = flatten(tree.children[0]);
  assert.equal(flat.length, 4);
  assert.equal(flat[0].path, 'A');
  assert.equal(flat[1].path, '子文件夹/B');
  assert.equal(flat[1].url, 'https://b.example.com/p');
});

test('isProbeable 排除浏览器内部地址', () => {
  assert.equal(isProbeable('https://x.com'), true);
  assert.equal(isProbeable('chrome://bookmarks/'), false);
  assert.equal(isProbeable('data:text/html,hi'), false);
  assert.equal(isProbeable(undefined), false);
});

test('hostOf', () => {
  assert.equal(hostOf('https://Sub.Example.com:8443/x'), 'sub.example.com');
  assert.equal(hostOf('not a url'), '');
});

test('normalizeUrl 让等价 URL 归一', () => {
  assert.equal(normalizeUrl('https://Example.com:443/'), 'https://example.com');
  assert.equal(normalizeUrl('http://example.com:80/a?b=1'), 'http://example.com/a?b=1');
  assert.equal(normalizeUrl('https://example.com/a/'), 'https://example.com/a/');
});

test('fingerprint 去重且稳定，跨设备可复现', async () => {
  const a = await fingerprint(flatten(tree.children[0]));
  const b = await fingerprint(flatten(tree.children[0]));
  assert.deepEqual(a, b);
  // a.example.com 出现两次，去重后 3 条（含 chrome:// 内部地址）
  assert.equal(a.count, 3);
  assert.match(a.code, /^BA-3-[0-9a-f]{8}$/);
});

test('指纹随内容变化', async () => {
  const base = await fingerprint(flatten(tree.children[0]));
  const changed = await fingerprint([
    { url: 'https://a.example.com/' },
    { url: 'https://zzz.example.com/' },
  ]);
  assert.notEqual(base.code, changed.code);
});

test('应用商店页面跳过探测', async () => {
  const { isWebStore } = await import('../extension/src/lib/tree.js');
  assert.equal(isWebStore('https://chromewebstore.google.com/detail/x/abc'), true);
  assert.equal(isWebStore('https://chrome.google.com/webstore/detail/x'), true);
  assert.equal(isWebStore('https://chrome.google.com/other'), true);
  assert.equal(isWebStore('https://example.com/'), false);
});

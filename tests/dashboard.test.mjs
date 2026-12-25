import test from 'node:test';
import assert from 'node:assert/strict';
import {
  displayName,
  getRankCategories,
  filterRankItems,
  mergeSiteStatus,
  validateHttpUrl,
  detectSourceKind,
  parsePlaylist,
  parseTVBoxConfig,
  normaliseLibrary,
  createLibrarySnapshot,
  importLibrarySnapshot,
  mergeImportedLibrary,
  upsertLibrary,
} from '../web/src/lib/core.js';
import { parseLivePlaylist, classifyStream, toggleLiveFav } from '../web/src/lib/livestream.js';

const rank = {
  categories: {
    series: {
      items: [
        { rank: 1, title: '两京十五日', searchable: true },
        { rank: 2, title: '云初令', searchable: false },
        { rank: 3, title: '另一部剧', searchable: null },
      ],
    },
    movie: { items: [{ rank: 1, title: '电影' }] },
  },
};

test('displayName removes a leading emoji but preserves the source name', () => {
  assert.equal(displayName('🎬 爱壹帆 (海外)'), '爱壹帆 (海外)');
  assert.equal(displayName('光速'), '光速');
});

test('getRankCategories exposes every category with a useful fallback label', () => {
  assert.deepEqual(getRankCategories(rank), [
    { key: 'series', label: '热门剧集', count: 3 },
    { key: 'movie', label: '热门电影', count: 1 },
  ]);
});

test('filterRankItems filters by title and only known playable entries', () => {
  assert.deepEqual(filterRankItems(rank, 'series', { query: '云初' }).map(i => i.title), ['云初令']);
  assert.deepEqual(filterRankItems(rank, 'series', { availableOnly: true }).map(i => i.title), ['两京十五日']);
  assert.deepEqual(filterRankItems(rank, 'missing'), []);
});

test('mergeSiteStatus matches spider suffixes and calculates average latency', () => {
  const [site, untested] = mergeSiteStatus(
    [{ key: 'aiyifan_api', name: '爱壹帆' }, { key: 'guangsu', name: '光速' }],
    [{ key: 'aiyifan', ok: false, errors: ['所有依赖不通'], checks: { hosts: {
      a: { ok: false, ms: 100, code: 0 }, b: { ok: true, ms: 200, code: 200 },
    } } }],
  );
  assert.equal(site.status, 'error');
  assert.equal(site.latency, 150);
  assert.equal(site.hostCount, 2);
  assert.equal(untested.status, 'unknown');
  assert.equal(untested.latency, null);
});

test('validateHttpUrl accepts HTTP(S), including LAN URLs, and rejects active schemes', () => {
  assert.equal(validateHttpUrl(' https://example.com/a ').href, 'https://example.com/a');
  assert.equal(validateHttpUrl('http://192.168.1.8:8899/tvbox.json').hostname, '192.168.1.8');
  assert.throws(() => validateHttpUrl('javascript:alert(1)'), /HTTP/);
  assert.throws(() => validateHttpUrl('file:///tmp/a.json'), /HTTP/);
});

test('detectSourceKind recognizes TVBox JSON, playlists and explicit user choice', () => {
  assert.equal(detectSourceKind('https://a.test/config', '{"sites":[],"lives":[]}'), 'tvbox');
  assert.equal(detectSourceKind('https://a.test/list', '#EXTM3U\n#EXTINF:-1,CCTV1\nhttp://a/1'), 'live');
  assert.equal(detectSourceKind('https://a.test/list.m3u', ''), 'live');
  assert.equal(detectSourceKind('https://a.test/list', '{"sites":[]}', 'live'), 'live');
});

test('parsePlaylist reads M3U and common name,url TXT playlists', () => {
  const channels = parsePlaylist(`#EXTM3U\n#EXTINF:-1 tvg-id="cctv1",CCTV-1 综合\nhttps://a.test/cctv1.m3u8\n\nCCTV-2 财经,http://a.test/cctv2\nnot a channel`);
  assert.deepEqual(channels, [
    { name: 'CCTV-1 综合', url: 'https://a.test/cctv1.m3u8' },
    { name: 'CCTV-2 财经', url: 'http://a.test/cctv2' },
  ]);
});

test('parseTVBoxConfig snapshots only display-safe source fields', () => {
  const summary = parseTVBoxConfig({
    sites: [{ key: 'demo', name: '演示', type: 1, api: 'https://a.test/api', secret: 'drop-me' }],
    lives: [{ name: '直播', url: 'https://a.test/live.m3u' }],
  });
  assert.equal(summary.siteCount, 1);
  assert.equal(summary.liveCount, 1);
  assert.equal(summary.sites[0].secret, undefined);
  assert.deepEqual(summary.lives, [{ name: '直播', url: 'https://a.test/live.m3u', custom: true }]);
});

test('normaliseLibrary drops malformed records and preserves valid snapshots', () => {
  const valid = { id: '1', name: '我的源', url: 'https://a.test/tvbox.json', kind: 'tvbox', sites: [{ name: '演示' }] };
  const result = normaliseLibrary([valid, { id: '2', url: 'javascript:alert(1)' }, null]);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, '我的源');
  assert.equal(result[0].sites.length, 1);
});

test('library snapshots never export secret fields at any nesting level', () => {
  const snapshot = createLibrarySnapshot([{
    id: '1', name: '私有源', url: 'https://a.test/tvbox.json', secret: 'top-level',
    sites: [{ key: 'demo', name: '演示', api: 'https://a.test/api', secret: 'nested', token: 'also-drop' }],
    lives: [{ name: '直播', url: 'https://a.test/live.m3u', secret: 'nested-live' }],
    channels: [{ name: '频道', url: 'https://a.test/1.m3u8', secret: 'nested-channel' }],
  }], '2026-01-01T00:00:00.000Z');
  assert.equal(snapshot.exportedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(JSON.stringify(snapshot).includes('secret'), false);
  assert.equal(JSON.stringify(snapshot).includes('token'), false);
  assert.equal(JSON.stringify(snapshot).includes('top-level'), false);
});

test('snapshot import validates records and merges URL conflicts with the imported version', () => {
  const existing = normaliseLibrary([{ id: 'old', name: '旧名称', url: 'https://a.test/tvbox.json' }]);
  const imported = importLibrarySnapshot({ sources: [{ id: 'new', name: '新名称', url: 'https://a.test/tvbox.json' }] });
  const merged = mergeImportedLibrary(existing, imported);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, '新名称');
  assert.throws(() => importLibrarySnapshot({ sources: [] }), /没有有效源/);
});

test('upsertLibrary preserves identity and added time when a URL already exists', () => {
  const existing = normaliseLibrary([{ id: 'stable', name: '旧名称', url: 'https://a.test/tvbox.json', addedAt: '2025-01-01' }]);
  const result = upsertLibrary(existing, { ...existing[0], id: 'replacement', name: '新名称', addedAt: '2026-01-01' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'stable');
  assert.equal(result[0].addedAt, '2025-01-01');
  assert.equal(result[0].name, '新名称');
});

// ---------- 直播直连播放 ----------

test('parseLivePlaylist parses m3u attributes, groups, logos and txt formats', () => {
  const m3u = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-logo="https://logo/CCTV1.png" group-title="央视频道", CCTV1',
    'https://example.com/live/cctv1.m3u8',
    '#EXTINF:-1 group-title="央视频道", CCTV2',
    'https://example.com/live/cctv2.m3u8#https://backup.example.com/cctv2.m3u8',
    'https://example.com/live/cctv3.m3u8?a=1;https://other.example.com/cctv3.m3u8',
  ].join('\n');
  assert.deepEqual(parseLivePlaylist(m3u), [
    { name: 'CCTV1', url: 'https://example.com/live/cctv1.m3u8', group: '央视频道', logo: 'https://logo/CCTV1.png' },
    { name: 'CCTV2', url: 'https://example.com/live/cctv2.m3u8', group: '央视频道', logo: '' },
    { name: '频道 3', url: 'https://example.com/live/cctv3.m3u8?a=1', group: '', logo: '' },
  ]);

  const txt = [
    '央视频道,#genre#',
    'CCTV1,https://example.com/cctv1.m3u8',
    'CCTV13,http://example.com/cctv13.m3u8',
  ].join('\n');
  assert.deepEqual(parseLivePlaylist(txt), [
    { name: 'CCTV1', url: 'https://example.com/cctv1.m3u8', group: '央视频道', logo: '' },
    { name: 'CCTV13', url: 'http://example.com/cctv13.m3u8', group: '央视频道', logo: '' },
  ]);

  // 非 URL 行与残缺行被忽略而不是拖垮整个列表。
  assert.deepEqual(parseLivePlaylist('name,不是地址\nhttps://ok.example.com/a.m3u8'), [
    { name: '频道 1', url: 'https://ok.example.com/a.m3u8', group: '', logo: '' },
  ]);
});

test('classifyStream marks HTTP and non-HTTP schemes blocked, picks engine by extension', () => {
  assert.equal(classifyStream('http://1.2.3.4:9901/live/1.m3u8').state, 'blocked');
  assert.match(classifyStream('http://1.2.3.4:9901/live/1.m3u8').reason, /混合内容/);
  assert.equal(classifyStream('rtp://239.3.1.1:8001').state, 'blocked');
  assert.match(classifyStream('rtsp://cam.example.com/1').reason, /RTSP/);
  assert.equal(classifyStream('https://example.com/live/index.m3u8').engine, 'hls');
  assert.equal(classifyStream('https://example.com/clip.mp4').engine, 'native');
  assert.equal(classifyStream('https://radio.example.com/stream.mp3').engine, 'native');
  assert.equal(classifyStream('https://example.com/live.flv').state, 'blocked');
  assert.equal(classifyStream('https://example.com/live/0.ts').state, 'blocked');
  assert.equal(classifyStream('https://live.example.com/huya/123').engine, 'hls');
  assert.equal(classifyStream('不是地址').state, 'blocked');
});

test('toggleLiveFav keys by stream url and caps the shelf', () => {
  const first = toggleLiveFav([], { name: 'CCTV1', url: 'https://a.example.com/1.m3u8', group: '央视', logo: '' });
  assert.equal(first.length, 1);
  const second = toggleLiveFav(first, { name: 'CCTV2', url: 'https://b.example.com/2.m3u8', group: '央视', logo: '' });
  assert.equal(second.length, 2);
  assert.deepEqual(toggleLiveFav(second, { url: 'https://a.example.com/1.m3u8' }), [second[0]]);
  const capped = toggleLiveFav(Array.from({ length: 200 }, (_, index) => ({ url: `https://x.example.com/${index}.m3u8` })), { name: 'N', url: 'https://new.example.com/n.m3u8' });
  assert.equal(capped.length, 200);
});

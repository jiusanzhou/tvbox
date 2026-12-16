export const CATEGORY_LABELS = Object.freeze({
  series: '热门剧集',
  movie: '热门电影',
  tv_us: '美剧',
  tv_kr: '韩剧',
  tv_jp: '日剧',
  anime: '动漫',
  documentary: '纪录片',
  top250: '豆瓣 Top 250',
  weekly: '一周口碑',
  netflix_movie: 'Netflix 电影',
  netflix_tv: 'Netflix 剧集',
});

export function displayName(value = '') {
  return String(value).replace(/^\p{Extended_Pictographic}\s*/u, '').trim() || '未命名';
}

export function getRankCategories(rank) {
  if (!rank?.categories || typeof rank.categories !== 'object') return [];
  return Object.entries(rank.categories).map(([key, category]) => ({
    key,
    label: CATEGORY_LABELS[key] || category?.title || key,
    count: Array.isArray(category?.items) ? category.items.length : 0,
  }));
}

export function filterRankItems(rank, category, { query = '', availableOnly = false } = {}) {
  const items = rank?.categories?.[category]?.items;
  if (!Array.isArray(items)) return [];
  const needle = query.trim().toLocaleLowerCase('zh-CN');
  return items.filter(item => {
    if (availableOnly && item.searchable !== true) return false;
    if (!needle) return true;
    return [item.title, item.originalTitle, item.genreTitle]
      .filter(Boolean)
      .some(value => String(value).toLocaleLowerCase('zh-CN').includes(needle));
  });
}

export function mergeSiteStatus(sites = [], reports = []) {
  const byKey = new Map();
  for (const report of Array.isArray(reports) ? reports : []) {
    if (report?.key) byKey.set(report.key, report);
    if (report?.name) byKey.set(report.name, report);
  }
  return (Array.isArray(sites) ? sites : []).map(site => {
    const report = byKey.get(site.key) || byKey.get(String(site.key).replace(/_api$/, '')) || byKey.get(site.name) || null;
    const hosts = Object.values(report?.checks?.hosts || {});
    const timings = hosts.map(host => Number(host?.ms)).filter(ms => Number.isFinite(ms) && ms >= 0);
    return {
      ...site,
      report,
      status: report ? (report.ok ? 'ok' : 'error') : 'unknown',
      latency: timings.length ? Math.round(timings.reduce((sum, ms) => sum + ms, 0) / timings.length) : null,
      hostCount: hosts.length,
    };
  });
}

export function buildSiteList(config, smoke, library) {
  const reports = (smoke?.results || []).map(report => ({ ...report, generated_at: smoke.generated_at }));
  const builtIn = mergeSiteStatus(config?.sites || [], reports);
  const custom = library.filter(record => record.kind === 'tvbox').flatMap(record => (record.sites || []).map((site, index) => ({
    ...site,
    key: `${record.id}:${site.key || index}`,
    custom: true,
    status: record.check?.state || 'unknown',
    latency: record.check?.ms ?? null,
    hostCount: 0,
    report: record.lastChecked ? {
      ok: record.check?.state === 'ok',
      message: record.check?.message,
      checkedAt: record.lastChecked,
      errors: [],
    } : null,
  })));
  return [...builtIn, ...custom];
}

export function filterSources(sites, { filter = 'all', query = '' } = {}) {
  const needle = query.trim().toLocaleLowerCase('zh-CN');
  return sites.filter(site => {
    if (filter === 'custom' && !site.custom) return false;
    if (!['all', 'custom'].includes(filter) && site.status !== filter) return false;
    return !needle || `${site.name} ${site.key}`.toLocaleLowerCase('zh-CN').includes(needle);
  });
}

export function validateHttpUrl(raw) {
  const url = new URL(String(raw || '').trim());
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('仅支持 HTTP / HTTPS URL');
  }
  return url;
}

export function detectSourceKind(url, text = '', preference = 'auto') {
  if (preference === 'tvbox' || preference === 'live') return preference;
  const body = String(text || '').trim();
  if (body.startsWith('#EXTM3U')) return 'live';
  if (body.startsWith('{') || body.startsWith('[')) {
    try {
      const data = JSON.parse(body);
      if (Array.isArray(data)) return 'live';
      if (Array.isArray(data.sites) || Array.isArray(data.lives) || data.spider) return 'tvbox';
    } catch {
      // An incomplete response can still be classified by its URL below.
    }
  }
  try {
    if (/\.(m3u8?|txt)$/i.test(new URL(url).pathname)) return 'live';
  } catch {
    // Validation is handled separately by validateHttpUrl.
  }
  return 'tvbox';
}

export function parsePlaylist(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map(line => line.trim());
  const channels = [];
  let pendingName = '';
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const comma = line.indexOf(',');
      pendingName = comma >= 0 ? line.slice(comma + 1).trim() : '';
      continue;
    }
    if (line.startsWith('#')) continue;
    let name = pendingName;
    let candidate = line;
    if (!/^https?:\/\//i.test(line)) {
      const match = line.match(/^(.+?)[,，](https?:\/\/\S+)$/i);
      if (!match) {
        pendingName = '';
        continue;
      }
      name = match[1].trim();
      candidate = match[2].trim();
    }
    try {
      const url = validateHttpUrl(candidate).href;
      channels.push({ name: name || `频道 ${channels.length + 1}`, url });
    } catch {
      // Ignore malformed playlist rows instead of failing the entire import.
    }
    pendingName = '';
  }
  return channels;
}

function snapshotSite(site, index) {
  return {
    key: String(site.key || `custom_${index + 1}`),
    name: displayName(site.name || site.key || `站源 ${index + 1}`),
    type: Number(site.type ?? 0),
    api: String(site.api || ''),
    searchable: site.searchable ? 1 : 0,
    custom: true,
  };
}

function snapshotLive(live, index) {
  return {
    name: displayName(live.name || `直播 ${index + 1}`),
    url: validateHttpUrl(live.url).href,
    custom: true,
  };
}

function snapshotChannel(channel, index) {
  return {
    name: displayName(channel.name || `频道 ${index + 1}`),
    url: validateHttpUrl(channel.url).href,
  };
}

export function parseTVBoxConfig(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('不是有效的 TVBox 配置');
  }
  const inputSites = Array.isArray(data.sites) ? data.sites : [];
  const inputLives = Array.isArray(data.lives) ? data.lives : [];
  if (!inputSites.length && !inputLives.length) throw new Error('配置中没有 sites 或 lives');
  const sites = inputSites.slice(0, 200).filter(site => site && typeof site === 'object').map(snapshotSite);
  const lives = inputLives.slice(0, 100).filter(live => live && typeof live === 'object').flatMap((live, index) => {
    try {
      return [snapshotLive(live, index)];
    } catch {
      return [];
    }
  });
  return { siteCount: inputSites.length, liveCount: inputLives.length, sites, lives };
}

export function normaliseLibrary(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).flatMap((record, index) => {
    if (!record || typeof record !== 'object') return [];
    try {
      const url = validateHttpUrl(record.url).href;
      const kind = record.kind === 'live' ? 'live' : 'tvbox';
      return [{
        id: String(record.id || `saved_${index + 1}`),
        name: displayName(record.name || new URL(url).hostname),
        url,
        kind,
        addedAt: String(record.addedAt || ''),
        lastChecked: String(record.lastChecked || ''),
        check: record.check && typeof record.check === 'object' ? {
          state: ['ok', 'error', 'unknown'].includes(record.check.state) ? record.check.state : 'unknown',
          message: String(record.check.message || '').slice(0, 240),
          ms: Number.isFinite(Number(record.check.ms)) ? Number(record.check.ms) : null,
        } : { state: 'unknown', message: '尚未检测', ms: null },
        siteCount: Number(record.siteCount || 0),
        liveCount: Number(record.liveCount || 0),
        channelCount: Number(record.channelCount || 0),
        sites: Array.isArray(record.sites) ? record.sites.slice(0, 200).filter(site => site && typeof site === 'object').map(snapshotSite) : [],
        lives: Array.isArray(record.lives) ? record.lives.slice(0, 100).filter(live => live && typeof live === 'object').flatMap((live, liveIndex) => {
          try { return [snapshotLive(live, liveIndex)]; } catch { return []; }
        }) : [],
        channels: Array.isArray(record.channels) ? record.channels.slice(0, 50).filter(channel => channel && typeof channel === 'object').flatMap((channel, channelIndex) => {
          try { return [snapshotChannel(channel, channelIndex)]; } catch { return []; }
        }) : [],
      }];
    } catch {
      return [];
    }
  });
}

export function upsertLibrary(library, record) {
  const next = [...library];
  const index = next.findIndex(item => item.url === record.url);
  if (index >= 0) {
    record.id = next[index].id;
    record.addedAt = next[index].addedAt;
    next[index] = record;
  } else next.unshift(record);
  return normaliseLibrary(next);
}

export function importLibrarySnapshot(data) {
  const imported = normaliseLibrary(Array.isArray(data) ? data : data?.sources);
  if (!imported.length) throw new Error('备份中没有有效源');
  return imported;
}

export function mergeImportedLibrary(library, imported) {
  const byUrl = new Map(library.map(record => [record.url, record]));
  for (const record of imported) byUrl.set(record.url, record);
  return normaliseLibrary([...byUrl.values()]);
}

export function createLibrarySnapshot(library, exportedAt = new Date().toISOString()) {
  return { schemaVersion: 1, exportedAt, sources: normaliseLibrary(library) };
}

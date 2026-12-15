#!/usr/bin/env node
/**
 * rank.mjs — 多平台榜单聚合 + TMDB 匹配富化 + 播放源预检，生成静态 rank JSON。
 *
 * 数据源:
 *   豆瓣 rexxar subject_collection (国产剧/热门电影/美剧/韩剧/日剧/动漫/纪录片/Top250/口碑榜)
 *   Netflix 官方周榜 TSV (tudum/top10/data/all-weeks-global.tsv, 全球 4 榜各 Top10)
 * 富化: TMDB search (年份±1 容错) → detail (credits+images) →
 *       backdropPath / logoPath(中文优先) / 导演 / 主演 / 简介 / 类型
 * 预检: 采集站搜索 (光速/豪华), 标记 searchable + searchSites, 客户端可避免"点了播不了"
 *
 * 输出:
 *   rank/latest.json  { categories: { series, movie, tv_us, tv_kr, tv_jp, anime,
 *                       documentary, top250, weekly, netflix_movie, netflix_tv } }
 *   rank/<cat>.json   每类目单文件 (series/movie 与 NewTV2 RankLatest 兼容)
 *
 * 用法:
 *   TMDB_API_KEY=xxx node scripts/rank.mjs [--count=40] [--only=<cat>] [--out=rank]
 * 调试 (不富化, 勿发布):
 *   RANK_SKIP_TMDB=1 node scripts/rank.mjs --out=/tmp/rank-test
 * 开关:
 *   RANK_SKIP_PRECHECK=1  跳过播放源预检
 *
 * 容错: series/movie 抓取失败且无旧数据则退出 1; 其他类目失败沿用旧数据或跳过, 不中止。
 */

import fs from 'node:fs';
import path from 'node:path';

const TMDB_KEY = process.env.TMDB_API_KEY || '';
const TMDB_BASE = (process.env.TMDB_BASE || 'https://api.themoviedb.org').replace(/\/$/, '');
const SKIP_TMDB = process.env.RANK_SKIP_TMDB === '1';
const SKIP_PRECHECK = process.env.RANK_SKIP_PRECHECK === '1' || process.argv.includes('--skip-precheck');

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const COUNT = parseInt(args.count || '40', 10);
const ONLY = args.only || '';
const OUT = args.out || 'rank';

if (!SKIP_TMDB && !TMDB_KEY) {
  console.error('❌ 缺少 TMDB_API_KEY (https://www.themoviedb.org/settings/api 免费申请 v3 key)');
  console.error('   本地调试可用 RANK_SKIP_TMDB=1 (不富化, 勿发布)');
  process.exit(1);
}

/** source: douban=豆瓣 rexxar, netflix=Netflix 官方周榜 TSV; count 缺省用 --count */
const CATEGORIES = {
  series:       { source: 'douban', collection: 'tv_domestic',      sourceName: '最近热门剧集（国产剧）', tmdbType: 'tv' },
  movie:        { source: 'douban', collection: 'movie_hot_gaia',   sourceName: '热门电影（全部）',       tmdbType: 'movie' },
  tv_us:        { source: 'douban', collection: 'tv_american',      sourceName: '最近热门美剧',           tmdbType: 'tv',    count: 20 },
  tv_kr:        { source: 'douban', collection: 'tv_korean',        sourceName: '最近热门韩剧',           tmdbType: 'tv',    count: 20 },
  tv_jp:        { source: 'douban', collection: 'tv_japanese',      sourceName: '最近热门日剧',           tmdbType: 'tv',    count: 20 },
  anime:        { source: 'douban', collection: 'tv_animation',     sourceName: '最近热门动漫',           tmdbType: 'tv',    count: 20 },
  documentary:  { source: 'douban', collection: 'tv_documentary',   sourceName: '最近热门纪录片',         tmdbType: 'tv',    count: 20 },
  top250:       { source: 'douban', collection: 'movie_top250',     sourceName: '豆瓣电影 Top250',        tmdbType: 'movie', count: 20 },
  weekly:       { source: 'douban', collection: 'movie_weekly_best',sourceName: '一周口碑电影榜',         tmdbType: 'movie', count: 20 },
  netflix_movie:{ source: 'netflix', nfCategories: ['Films (English)', 'Films (Non-English)'], sourceName: 'Netflix 全球电影周榜', tmdbType: 'movie' },
  netflix_tv:   { source: 'netflix', nfCategories: ['TV (English)', 'TV (Non-English)'],         sourceName: 'Netflix 全球剧集周榜', tmdbType: 'tv' },
};
const CAT_KEYS = Object.keys(CATEGORIES);
const REQUIRED = ['series', 'movie']; // NewTV2 兼容类目, 必须成功

/** 播放源预检站点 (与 docs/tvbox.json type=1 采集站一致) */
const PRECHECK_SITES = [
  { key: 'guangsu', name: '光速', api: 'https://api.guangsuapi.com/api.php/provide/vod' },
  { key: 'haohua',  name: '豪华', api: 'https://www.haohuazy.com/api.php/provide/vod' },
];

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, { douban = false, retries = 3, timeout = 20000 } = {}) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers: douban
          ? { 'User-Agent': UA, Referer: 'https://m.douban.com/' }
          : { 'User-Agent': 'tvbox-rank/2.0' },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429 || res.status >= 500) {
        const wait = res.status === 429
          ? Math.min(parseInt(res.headers.get('retry-after') || '2', 10) * 1000, 10000)
          : 1000 * (i + 1);
        console.warn(`  ⚠️ HTTP ${res.status}, ${wait}ms 后重试 (${i + 1}/${retries})`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === retries - 1) throw e;
      await sleep(1000 * (i + 1));
    }
  }
  throw new Error('unreachable');
}

async function getText(url, { retries = 3 } = {}) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (i === retries - 1) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

/* ---------------- 豆瓣 ---------------- */

function parseYear(item) {
  const text = `${item.year || ''} ${item.card_subtitle || ''} ${item.info || ''}`;
  const m = text.match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : '';
}

async function fetchDouban(cat) {
  const cfg = CATEGORIES[cat];
  const count = cfg.count || COUNT;
  const url = `https://m.douban.com/rexxar/api/v2/subject_collection/${cfg.collection}/items?start=0&count=${count}&for_web=1`;
  const data = await getJSON(url, { douban: true });
  const items = (data.subject_collection_items || []).map((it, idx) => ({
    rank: idx + 1,
    doubanId: String(it.id || ''),
    title: (it.title || '').trim(),
    year: parseYear(it),
    rating: it.rating?.value ?? null,
    voteCount: it.rating?.count ?? null,
    posterPath: it.cover?.url || '',
    comment: it.comment || '',
    cardSubtitle: it.card_subtitle || it.info || '',
    mediaType: cfg.tmdbType,
  })).filter(it => it.title);
  console.log(`  豆瓣 ${cfg.sourceName}: ${items.length} 条`);
  return items;
}

/* ---------------- Netflix 官方周榜 TSV ---------------- */

let netflixRowsCache = null;

async function fetchNetflixRows() {
  if (netflixRowsCache) return netflixRowsCache;
  const tsv = await getText('https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv');
  const lines = tsv.split('\n').filter(l => l.trim());
  const header = lines[0].split('\t');
  const col = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
  const rows = lines.slice(1).map(l => l.split('\t')).filter(c => c.length >= 5).map(c => ({
    week: c[col.week],
    category: c[col.category],
    rank: parseInt(c[col.weekly_rank], 10),
    title: (c[col.show_title] || '').trim(),
    views: parseInt(c[col.weekly_views], 10) || null,
    hours: parseInt(c[col.weekly_hours_viewed], 10) || null,
    weeksInTop10: parseInt(c[col.cumulative_weeks_in_top_10], 10) || null,
  }));
  const latestWeek = rows.reduce((m, r) => r.week > m ? r.week : m, '');
  netflixRowsCache = rows.filter(r => r.week === latestWeek);
  console.log(`  Netflix TSV: 全历史 ${rows.length} 行, 最新周 ${latestWeek} 共 ${netflixRowsCache.length} 行`);
  return netflixRowsCache;
}

async function fetchNetflix(cat) {
  const cfg = CATEGORIES[cat];
  const rows = await fetchNetflixRows();
  const items = [];
  for (const nfCat of cfg.nfCategories) {
    rows.filter(r => r.category === nfCat)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 10)
      .forEach(r => items.push({
        rank: r.rank,
        doubanId: '',
        title: r.title,
        year: '',
        rating: null,
        voteCount: null,
        posterPath: '',
        comment: '',
        mediaType: cfg.tmdbType,
        netflix: { category: nfCat, week: r.week, weeklyRank: r.rank, weeklyViews: r.views, weeksInTop10: r.weeksInTop10 },
      }));
  }
  console.log(`  ${cfg.sourceName}: ${items.length} 条`);
  return items;
}

/* ---------------- TMDB ---------------- */

const norm = s => (s || '').trim().toLowerCase().replace(/\s+/g, '');

/** 去掉"第三季 / Season 2"等续季后缀 (TMDB 剧名不含季数, 豆瓣条目带) */
const cleanTitle = t => (t || '')
  .replace(/\s*第\s*[0-9一二三四五六七八九十百零]+\s*季\s*$/, '')
  .replace(/\s*(?:Season|S)\s*\d+\s*$/i, '')
  .replace(/\s*[^\s]{1,8}篇\s*$/, '')
  .trim() || t;

async function tmdb(pathAndQuery) {
  const sep = pathAndQuery.includes('?') ? '&' : '?';
  return getJSON(`${TMDB_BASE}/3/${pathAndQuery}${sep}api_key=${encodeURIComponent(TMDB_KEY)}`);
}

function pickCandidate(results, title, year) {
  if (!results?.length) return null;
  const want = norm(cleanTitle(title));
  let best = null, bestScore = -1;
  for (const r of results.slice(0, 5)) {
    const names = [r.title, r.name, r.original_title, r.original_name].map(norm);
    const date = r.release_date || r.first_air_date || '';
    const y = date.slice(0, 4);
    const yearDiff = year && y ? Math.abs(parseInt(y, 10) - parseInt(year, 10)) : null;
    let score = (r.popularity || 0) / 1000;
    if (names.includes(want)) score += 100;
    if (yearDiff === 0) score += 30;
    else if (yearDiff === 1) score += 15;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

async function matchTmdb(item, tmdbType, stats) {
  const raw = item.title;
  const clean = cleanTitle(raw);
  // 查询降级: 原名+年份 → 清洗名+年份 → 原名 → 清洗名
  const queries = [];
  const push = (q, withYear) => {
    const yearParam = withYear && item.year
      ? (tmdbType === 'tv' ? `&first_air_date_year=${item.year}` : `&year=${item.year}`)
      : '';
    const key = q + yearParam;
    if (!queries.some(x => x.key === key)) queries.push({ key, q, yearParam });
  };
  push(raw, true);
  if (clean !== raw) push(clean, true);
  push(raw, false);
  if (clean !== raw) push(clean, false);

  for (const { q, yearParam } of queries) {
    const res = await tmdb(`search/${tmdbType}?query=${encodeURIComponent(q)}&language=zh-CN&include_adult=false${yearParam}`);
    const hit = pickCandidate(res.results, q, item.year);
    if (hit) return hit;
    stats.fallbackQueries++;
    await sleep(60);
  }
  return null;
}

function pickLogo(images) {
  const logos = images?.logos || [];
  for (const lang of ['zh', 'en', null]) {
    const found = logos.find(l => (l.iso_639_1 || null) === lang && l.file_path);
    if (found) return found.file_path;
  }
  return logos[0]?.file_path || '';
}

async function enrich(item, cat, stats) {
  const cfg = CATEGORIES[cat];
  const hit = await matchTmdb(item, cfg.tmdbType, stats);
  if (!hit) return null;
  const d = await tmdb(`${cfg.tmdbType}/${hit.id}?language=zh-CN&append_to_response=credits,images&include_image_language=zh,en,null`);

  const isTv = cfg.tmdbType === 'tv';
  let directors = (d.credits?.crew || []).filter(c => c.job === 'Director');
  if (isTv && !directors.length && d.created_by?.length) directors = d.created_by;
  const actors = (d.credits?.cast || []).slice(0, 4);
  const genres = (d.genres || []).map(g => ({ id: String(g.id), title: g.name }));

  return {
    id: item.doubanId || String(hit.id),
    type: item.doubanId ? 'douban' : 'tmdb',
    tmdbId: hit.id,
    rank: item.rank,
    title: item.title,
    originalTitle: d.original_name || d.original_title || '',
    description: d.overview || item.comment || '',
    releaseDate: item.year || (d.first_air_date || d.release_date || '').slice(0, 4),
    logoPath: pickLogo(d.images),
    backdropPath: d.backdrop_path || '',
    // TMDB images are hotlink-friendly; Douban often returns HTTP 418 without its own Referer.
    posterPath: d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : (item.posterPath || ''),
    rating: item.rating ?? d.vote_average ?? 0,
    voteCount: item.voteCount ?? d.vote_count ?? 0,
    mediaType: item.mediaType,
    genreTitle: genres[0]?.title || '',
    genreItems: genres,
    language: d.original_language || '',
    originCountries: (d.production_countries || []).map(c => c.name),
    popularity: d.popularity || 0,
    ...(item.netflix ? { netflix: item.netflix } : {}),
    searchable: null, // 预检后填 true/false/null
    searchSites: [],
    directors: directors.slice(0, 1).map(p => ({ id: String(p.id), name: p.name })),
    actors: actors.map(p => ({ id: String(p.id), name: p.name })),
  };
}

/* ---------------- 播放源预检 (采集站搜索) ---------------- */

/** @returns true=有精确命中, false=无命中; 网络错误抛异常 */
async function searchSite(site, title) {
  const url = `${site.api}?ac=videolist&wd=${encodeURIComponent(title)}`;
  const d = await getJSON(url, { retries: 1, timeout: 12000 });
  const list = d.list || [];
  const t = norm(title);
  return list.some(v => {
    const n = norm(v.vod_name);
    return n === t || (t.length >= 2 && n.startsWith(t));
  });
}

async function precheck(categories) {
  if (SKIP_PRECHECK) { console.log('\n== 播放源预检: 已跳过 =='); return { checked: 0 }; }
  console.log('\n== 播放源预检 ==');
  const byTitle = new Map();
  for (const c of Object.values(categories)) {
    for (const it of c.items || []) {
      if (!byTitle.has(it.title)) byTitle.set(it.title, []);
      byTitle.get(it.title).push(it);
    }
  }
  const titles = [...byTitle.keys()];
  const stats = { checked: 0, playable: 0, unplayable: 0, unknown: 0 };
  let idx = 0, done = 0;

  async function worker() {
    while (idx < titles.length) {
      const title = titles[idx++];
      const hit = [];
      let succeeded = 0;
      for (const site of PRECHECK_SITES) {
        try {
          const found = await searchSite(site, title);
          succeeded++;
          if (found) { hit.push(site.key); break; }
        } catch { /* 单站失败不阻断 */ }
        if (hit.length) break;
      }
      const value = hit.length ? true : (succeeded > 0 ? false : null);
      for (const it of byTitle.get(title)) { it.searchable = value; it.searchSites = hit; }
      stats.checked++;
      if (value === true) stats.playable++;
      else if (value === false) stats.unplayable++;
      else stats.unknown++;
      if (++done % 50 === 0) console.log(`  … 预检 ${done}/${titles.length} (可播 ${stats.playable})`);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(`  预检完成: 唯一标题 ${titles.length}, 可播 ${stats.playable}, 无源 ${stats.unplayable}, 未知 ${stats.unknown}`);
  return stats;
}

/* ---------------- 主流程 ---------------- */

function shanghaiDate() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}

function loadPrev(cat) {
  try {
    const prev = JSON.parse(fs.readFileSync(path.join(OUT, 'latest.json'), 'utf8'));
    return prev.categories?.[cat] || null;
  } catch { return null; }
}

function wrapCategory(cat, items, stats, stale) {
  const cfg = CATEGORIES[cat];
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    generatedAt: now,
    window: { start: shanghaiDate(), end: shanghaiDate() },
    region: cfg.source === 'netflix'
      ? { id: 'global', title: '全球', countries: [], language: 'en' }
      : { id: 'chinese', title: '中文', countries: ['CN'], language: 'zh-CN' },
    category: cat,
    selection: 'site_ranking',
    sort: 'rank.asc',
    limit: cfg.count || COUNT,
    sources: [{
      key: cfg.source === 'netflix' ? 'netflix_top10' : `douban_${cfg.collection}`,
      site: cfg.source === 'netflix' ? 'Netflix' : '豆瓣',
      name: cfg.sourceName,
      count: items.length,
    }],
    stats: { sourceUpdatedAt: now, requested: cfg.count || COUNT, matched: items.length, ...stats },
    ...(stale ? { stale: true } : {}),
    items,
  };
}

async function buildCategory(cat) {
  const cfg = CATEGORIES[cat];
  const stats = { unmatched: 0, fallbackQueries: 0, sourcesFailed: [] };
  let items = [];
  try {
    const rawItems = cfg.source === 'netflix' ? await fetchNetflix(cat) : await fetchDouban(cat);
    if (SKIP_TMDB) {
      items = rawItems.map(it => ({
        id: it.doubanId || `raw_${it.rank}`, type: it.doubanId ? 'douban' : 'tmdb', rank: it.rank, title: it.title,
        originalTitle: '', description: it.comment, releaseDate: it.year,
        logoPath: '', backdropPath: '', posterPath: it.posterPath,
        rating: it.rating ?? 0, voteCount: it.voteCount ?? 0, mediaType: it.mediaType,
        genreTitle: '', genreItems: [], language: '', originCountries: [], popularity: 0,
        ...(it.netflix ? { netflix: it.netflix } : {}),
        searchable: null, searchSites: [],
        directors: [], actors: [],
      }));
      stats.matchedNote = 'RANK_SKIP_TMDB=1 调试模式, 未富化';
    } else {
      for (const it of rawItems) {
        try {
          const enriched = await enrich(it, cat, stats);
          if (enriched) items.push(enriched);
          else { stats.unmatched++; console.warn(`  ✗ 未匹配: ${it.title} (${it.year || '无年份'})`); }
        } catch (e) {
          stats.unmatched++;
          console.warn(`  ✗ ${it.title}: ${e.message}`);
        }
        await sleep(60);
        if (items.length % 10 === 0 && items.length) console.log(`  … 已富化 ${items.length} 条`);
      }
    }
  } catch (e) {
    console.error(`  ❌ ${cat} 抓取失败: ${e.message}`);
    stats.sourcesFailed.push(e.message);
  }

  if (!items.length) {
    const prev = loadPrev(cat);
    if (prev?.items?.length) {
      console.warn(`  ⚠️ ${cat} 无新数据, 沿用旧榜单 (${prev.items.length} 条)`);
      return { ...prev, stale: true };
    }
    return null;
  }
  return wrapCategory(cat, items, stats, false);
}

const categories = {};
for (const cat of CAT_KEYS) {
  if (ONLY && ONLY !== cat) {
    const prev = loadPrev(cat);
    if (prev) categories[cat] = prev;
    continue;
  }
  console.log(`\n== ${cat} ==`);
  const built = await buildCategory(cat);
  if (!built) {
    if (REQUIRED.includes(cat)) {
      console.error(`\n❌ ${cat} 无任何可用数据, 中止 (不覆盖旧文件)`);
      process.exit(1);
    }
    console.warn(`  ⚠️ ${cat} 无数据且无旧榜单, 本次跳过该类目`);
    continue;
  }
  categories[cat] = built;
}

const precheckStats = await precheck(categories);

fs.mkdirSync(OUT, { recursive: true });
const latest = {
  schemaVersion: 2,
  date: shanghaiDate(),
  generatedAt: new Date().toISOString(),
  categoryList: Object.keys(categories),
  missing: Object.values(categories).reduce((n, c) => n + (c.stats?.unmatched || 0), 0),
  precheck: precheckStats,
  categories,
};
const write = (name, obj) => {
  const file = path.join(OUT, name);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
  console.log(`  ✓ ${file}`);
};
write('latest.json', latest);
for (const cat of Object.keys(categories)) {
  const { items, ...meta } = categories[cat];
  write(`${cat}.json`, { ...meta, items });
}
console.log(`\n✅ 完成: ${Object.entries(categories).map(([k, c]) => `${k}=${c.items?.length || 0}`).join(', ')}`);

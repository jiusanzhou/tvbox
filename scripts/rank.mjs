#!/usr/bin/env node
/**
 * rank.mjs — 豆瓣热门榜单 + TMDB 匹配富化，生成静态 rank JSON。
 *
 * 数据源（与 NewTV2 的 rank-json 同思路）：
 *   剧集: 豆瓣 rexxar subject_collection/tv_domestic   (最近热门剧集·国产剧)
 *   电影: 豆瓣 rexxar subject_collection/movie_hot_gaia (热门电影·全部)
 * 富化: TMDB search (年份±1 容错) → detail (credits+images) →
 *       backdropPath / logoPath(中文优先) / 导演 / 主演 / 简介 / 类型
 *
 * 输出 (schema 对齐 https://rank-json.tmdbapi.cc.cd/rank/latest)：
 *   rank/latest.json  { categories: { series: {items[40]}, movie: {items[40]} } }
 *   rank/series.json  单类目 (NewTV2 RankLatest 兼容解析)
 *   rank/movie.json   同上
 *
 * 用法:
 *   TMDB_API_KEY=xxx node scripts/rank.mjs [--count=40] [--only=series|movie] [--out=rank]
 * 调试 (不富化, 勿发布):
 *   RANK_SKIP_TMDB=1 node scripts/rank.mjs --out=/tmp/rank-test
 *
 * 容错: 某类目抓取失败/为空时沿用上一份旧数据 (stale 标记); 两份都拿不到则退出 1, 不覆盖旧文件。
 */

import fs from 'node:fs';
import path from 'node:path';

const TMDB_KEY = process.env.TMDB_API_KEY || '';
const TMDB_BASE = (process.env.TMDB_BASE || 'https://api.themoviedb.org').replace(/\/$/, '');
const SKIP_TMDB = process.env.RANK_SKIP_TMDB === '1';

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

const CATEGORIES = {
  series: {
    collection: 'tv_domestic',
    sourceName: '最近热门剧集（国产剧）',
    sourceKey: 'douban_tv_domestic',
    tmdbType: 'tv',
  },
  movie: {
    collection: 'movie_hot_gaia',
    sourceName: '热门电影（全部）',
    sourceKey: 'douban_movie_explore',
    tmdbType: 'movie',
  },
};

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, { douban = false, retries = 3 } = {}) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers: douban
          ? { 'User-Agent': UA, Referer: 'https://m.douban.com/' }
          : { 'User-Agent': 'tvbox-rank/1.0' },
        signal: AbortSignal.timeout(20000),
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

/* ---------------- 豆瓣 ---------------- */

function parseYear(item) {
  const text = `${item.year || ''} ${item.card_subtitle || ''} ${item.info || ''}`;
  const m = text.match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : '';
}

async function fetchDouban(cat) {
  const cfg = CATEGORIES[cat];
  const url = `https://m.douban.com/rexxar/api/v2/subject_collection/${cfg.collection}/items?start=0&count=${COUNT}&for_web=1`;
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
    mediaType: cat === 'series' ? 'tv' : 'movie',
  })).filter(it => it.title);
  console.log(`  豆瓣 ${cfg.sourceName}: ${items.length} 条`);
  return items;
}

/* ---------------- TMDB ---------------- */

const norm = s => (s || '').trim().toLowerCase().replace(/\s+/g, '');

async function tmdb(pathAndQuery) {
  const sep = pathAndQuery.includes('?') ? '&' : '?';
  return getJSON(`${TMDB_BASE}/3/${pathAndQuery}${sep}api_key=${encodeURIComponent(TMDB_KEY)}`);
}

function pickCandidate(results, title, year) {
  if (!results?.length) return null;
  let best = null, bestScore = -1;
  for (const r of results.slice(0, 5)) {
    const names = [r.title, r.name, r.original_title, r.original_name].map(norm);
    const date = r.release_date || r.first_air_date || '';
    const y = date.slice(0, 4);
    const yearDiff = year && y ? Math.abs(parseInt(y, 10) - parseInt(year, 10)) : null;
    let score = (r.popularity || 0) / 1000;
    if (names.includes(norm(title))) score += 100;
    if (yearDiff === 0) score += 30;
    else if (yearDiff === 1) score += 15;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

async function matchTmdb(item, tmdbType, stats) {
  const q = encodeURIComponent(item.title);
  const yearParam = item.year
    ? (tmdbType === 'tv' ? `&first_air_date_year=${item.year}` : `&year=${item.year}`)
    : '';
  const lang = '&language=zh-CN&include_adult=false';

  let hit = null;
  for (const withYear of [true, false]) {
    if (withYear && !item.year) continue;
    if (!withYear) stats.fallbackQueries++;
    const res = await tmdb(`search/${tmdbType}?query=${q}${lang}${withYear ? yearParam : ''}`);
    hit = pickCandidate(res.results, item.title, item.year);
    if (hit) break;
    await sleep(60);
  }
  return hit;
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
    posterPath: item.posterPath || (d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : ''),
    rating: item.rating ?? d.vote_average ?? 0,
    voteCount: item.voteCount ?? d.vote_count ?? 0,
    mediaType: item.mediaType,
    genreTitle: genres[0]?.title || '',
    genreItems: genres,
    language: d.original_language || '',
    originCountries: (d.production_countries || []).map(c => c.name),
    popularity: d.popularity || 0,
    directors: directors.slice(0, 1).map(p => ({ id: String(p.id), name: p.name })),
    actors: actors.map(p => ({ id: String(p.id), name: p.name })),
  };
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
    region: { id: 'chinese', title: '中文', countries: ['CN'], language: 'zh-CN' },
    category: cat,
    selection: 'site_ranking',
    sort: 'rank.asc',
    limit: COUNT,
    sources: [{ key: cfg.sourceKey, site: '豆瓣', name: cfg.sourceName, count: items.length }],
    stats: { sourceUpdatedAt: now, requested: COUNT, matched: items.length, ...stats },
    ...(stale ? { stale: true } : {}),
    items,
  };
}

async function buildCategory(cat) {
  const stats = { unmatched: 0, fallbackQueries: 0, sourcesFailed: [] };
  let items = [];
  try {
    const doubanItems = await fetchDouban(cat);
    if (SKIP_TMDB) {
      items = doubanItems.map(it => ({
        id: it.doubanId, type: 'douban', rank: it.rank, title: it.title,
        originalTitle: '', description: it.comment, releaseDate: it.year,
        logoPath: '', backdropPath: '', posterPath: it.posterPath,
        rating: it.rating ?? 0, voteCount: it.voteCount ?? 0, mediaType: it.mediaType,
        genreTitle: '', genreItems: [], language: '', originCountries: [], popularity: 0,
        directors: [], actors: [],
      }));
      stats.matchedNote = 'RANK_SKIP_TMDB=1 调试模式, 未富化';
    } else {
      for (const it of doubanItems) {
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
for (const cat of ['series', 'movie']) {
  if (ONLY && ONLY !== cat) {
    const prev = loadPrev(cat);
    if (prev) categories[cat] = prev;
    continue;
  }
  console.log(`\n== ${cat} ==`);
  const built = await buildCategory(cat);
  if (!built) {
    console.error(`\n❌ ${cat} 无任何可用数据, 中止 (不覆盖旧文件)`);
    process.exit(1);
  }
  categories[cat] = built;
}

fs.mkdirSync(OUT, { recursive: true });
const latest = {
  schemaVersion: 1,
  date: shanghaiDate(),
  generatedAt: new Date().toISOString(),
  missing: Object.values(categories).reduce((n, c) => n + (c.stats?.unmatched || 0), 0),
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
for (const cat of ['series', 'movie']) {
  if (categories[cat]) {
    const { items, ...meta } = categories[cat];
    write(`${cat}.json`, { ...meta, items });
  }
}
console.log(`\n✅ 完成: series=${categories.series?.items?.length || 0}, movie=${categories.movie?.items?.length || 0}`);

import { displayName, filterRankItems, getRankCategories } from './core.mjs?v=4693d762';
import { esc, icon, hostOf, mediaUrl, formatDate, relativeTime, statusBadge, rankCard, sourceCard, emptyState } from './ui.mjs?v=b0f135a8';

function hero(item, category, state) {
  const backdrop = mediaUrl(item.backdropPath, 'original');
  const logo = mediaUrl(item.logoPath, 'w500');
  const siteTotal = state.config?.sites?.length || 0;
  const liveTotal = state.config?.lives?.length || 0;
  return `<section class="hero" aria-labelledby="hero-title">
    ${backdrop ? `<img class="hero-backdrop" src="${esc(backdrop)}" alt="" data-hero-backdrop>` : ''}
    <div class="hero-content">
      <div class="hero-kicker"><span class="rank-pill">TOP ${esc(item.rank || 1)}</span><span>${esc(getRankCategories(state.rank).find(c => c.key === category)?.label || '今日热榜')}</span></div>
      ${logo ? `<img class="hero-logo" src="${esc(logo)}" alt="${esc(item.title)}" data-hero-logo><h1 id="hero-title" hidden>${esc(item.title)}</h1>` : `<h1 class="hero-title" id="hero-title">${esc(item.title)}</h1>`}
      <div class="hero-meta">${item.rating ? `<span class="rating">${Number(item.rating).toFixed(1)}</span>` : ''}<span>${esc(item.releaseDate || '近期')}</span><span>${esc(item.genreTitle || '影视')}</span><span>${esc(item.originalTitle && item.originalTitle !== item.title ? item.originalTitle : '')}</span></div>
      <p class="hero-description">${esc(item.description || '今日热门影视作品，详情与播放预检状态一目了然。')}</p>
      <div class="hero-actions"><button class="button button-light" data-action="rank-detail" data-category="${esc(category)}" data-id="${esc(item.id)}">${icon('info')}查看详情</button><button class="button button-secondary" data-action="copy-default">${icon('copy')}复制订阅</button></div>
    </div>
    <div class="hero-facts"><div class="hero-fact"><strong>${siteTotal}</strong><span>收录站源</span></div><div class="hero-fact"><strong>${liveTotal}</strong><span>直播入口</span></div><div class="hero-fact"><strong>${esc(state.rank?.date || '每日')}</strong><span>热榜更新</span></div></div>
  </section>`;
}

export function renderHome(state) {
  const categories = getRankCategories(state.rank);
  const featuredCategory = categories.find(c => state.rank.categories[c.key]?.items?.some(i => i.backdropPath))?.key || categories[0]?.key;
  const featured = state.rank?.categories?.[featuredCategory]?.items?.find(i => i.backdropPath) || state.rank?.categories?.[featuredCategory]?.items?.[0];
  if (!featured) return `<div class="page-view">${emptyState('热榜暂不可用', '仓库还没有生成热榜数据，请稍后刷新。')}</div>`;
  return `<div class="view home-view">${hero(featured, featuredCategory, state)}
    ${categories.map(({ key, label, count }) => {
      const items = filterRankItems(state.rank, key).slice(0, 12);
      if (!items.length) return '';
      return `<section class="home-section"><div class="section-heading"><div><h2>${esc(label)}</h2><p>${count} 部作品 · ${esc(state.rank.date)} · 支持方向键浏览</p></div><a class="section-link" href="#rank/${esc(key)}">查看全部${icon('chevron')}</a></div><div class="rail" aria-label="${esc(label)}">${items.map(item => rankCard(item, key)).join('')}</div></section>`;
    }).join('')}
    <section class="home-section"><div class="section-heading"><div><h2>源状态速览</h2><p>仓库定时探活，与浏览器即时检测分开显示</p></div><a class="section-link" href="#sources">全部站源${icon('chevron')}</a></div><div class="rail" style="grid-auto-columns:clamp(300px,32vw,500px)">${state.sites.slice(0, 6).map(sourceCard).join('')}</div></section>
  </div>`;
}

export function renderRank(state) {
  const categories = getRankCategories(state.rank);
  const category = categories.some(c => c.key === state.ui.rankCategory) ? state.ui.rankCategory : categories[0]?.key;
  const items = filterRankItems(state.rank, category, { query: state.ui.rankQuery, availableOnly: state.ui.availableOnly });
  const playable = filterRankItems(state.rank, category).filter(item => item.searchable === true).length;
  return `<div class="view page-view">
    <div class="page-heading"><div><span class="eyebrow">TRENDING NOW</span><h1>热榜</h1><p>豆瓣热榜经 TMDB 富化，播放预检来自仓库任务；未预检不等于不可播放。</p></div><button class="button button-secondary" data-action="reload-data">${icon('refresh')}刷新数据</button></div>
    <div class="category-tabs" role="tablist" aria-label="热榜分类">${categories.map(c => `<button class="category-tab ${c.key === category ? 'is-active' : ''}" data-action="rank-category" data-category="${esc(c.key)}" role="tab" aria-selected="${c.key === category}">${esc(c.label)}<span>${c.count}</span></button>`).join('')}</div>
    <div class="rank-toolbar"><label class="search-field">${icon('search')}<input id="rank-search" type="search" placeholder="搜索当前热榜" value="${esc(state.ui.rankQuery)}" aria-label="搜索当前热榜"></label><label class="toggle"><input type="checkbox" id="available-only" ${state.ui.availableOnly ? 'checked' : ''}>仅看预检可播放${playable ? ` (${playable})` : ''}</label></div>
    <p class="result-count">${items.length} 部作品 · 更新于 ${esc(formatDate(state.rank.generatedAt, true))}</p>
    <div class="rank-grid">${items.length ? items.map(item => rankCard(item, category)).join('') : emptyState('没有匹配的作品', state.ui.availableOnly ? '当前分类还没有符合筛选条件的播放预检结果，试试关闭“仅看预检可播放”。' : '换个关键词试试。')}</div>
  </div>`;
}

export function renderSources(state) {
  const filter = state.ui.sourceFilter;
  const query = state.ui.sourceQuery.trim().toLocaleLowerCase('zh-CN');
  const all = state.sites;
  const sites = all.filter(site => {
    if (filter === 'custom' && !site.custom) return false;
    if (!['all', 'custom'].includes(filter) && site.status !== filter) return false;
    return !query || `${site.name} ${site.key}`.toLocaleLowerCase('zh-CN').includes(query);
  });
  const counts = {
    ok: all.filter(s => s.status === 'ok').length,
    error: all.filter(s => s.status === 'error').length,
    unknown: all.filter(s => s.status === 'unknown').length,
  };
  return `<div class="view page-view">
    <div class="page-heading"><div><span class="eyebrow">SOURCE HEALTH</span><h1>站源状态</h1><p>${state.sites.length} 个站源，包含仓库收录与你保存的配置快照。状态与延迟来自最近一次仓库定时探活。</p></div><div class="filter-tabs">${[['all','全部'],['ok','正常'],['error','异常'],['unknown','未探活'],['custom','我的']].map(([key,label]) => `<button class="filter-tab ${filter === key ? 'is-active' : ''}" data-action="source-filter" data-filter="${key}">${label}</button>`).join('')}</div></div>
    <div class="summary-grid"><div class="summary-item"><strong>${all.length}</strong><span>站源总数</span></div><div class="summary-item is-ok"><strong>${counts.ok}</strong><span>定时探活正常</span></div><div class="summary-item is-error"><strong>${counts.error}</strong><span>定时探活异常</span></div><div class="summary-item"><strong>${counts.unknown}</strong><span>未探活 / 仅浏览器检测</span></div></div>
    <div class="report-note">${icon('info')}<span>定时报告：${esc(formatDate(state.smoke?.generated_at, true))}。这里的“正常”表示接口契约及依赖检查通过，不保证每部影片始终可播。</span></div>
    <div class="rank-toolbar"><label class="search-field">${icon('search')}<input id="source-search" type="search" placeholder="搜索名称或 key" value="${esc(state.ui.sourceQuery)}" aria-label="搜索站源"></label></div>
    <div class="source-grid">${sites.length ? sites.map(sourceCard).join('') : emptyState('没有匹配的站源', '调整状态筛选或搜索关键词后再试。')}</div>
  </div>`;
}

function liveCard(live, state) {
  const record = live.record;
  const check = record ? record.check : state.liveChecks[live.url];
  const channels = record?.channels || check?.channels || [];
  const channelCount = Number(record?.channelCount || check?.channelCount || channels.length || 0);
  const isChecking = state.pendingChecks.has(live.url);
  const status = isChecking ? 'unknown' : (check?.state || 'unknown');
  const statusText = isChecking ? '检测中' : check?.state === 'ok' ? '浏览器可读' : check?.state === 'error' ? '读取受限' : '未即时检测';
  return `<article class="live-card">
    <div class="live-card-head"><span class="source-icon">${icon('radio')}</span><div class="source-title"><h3>${esc(displayName(live.name))}</h3><span class="host">${esc(hostOf(live.url))}${record ? ' · 我的直播' : ' · 仓库直播'}</span></div>${statusBadge(status, statusText)}</div>
    <div class="live-card-body">${channelCount ? `<div class="channel-count"><strong>${channelCount}</strong><span>个已解析频道</span></div>` : `<span>保存 URL 后可在 TVBox / FongMi 中作为直播源使用。</span>`}${check?.message ? `<p class="check-message${check.state === 'error' ? ' error' : ''}">${esc(check.message)}</p>` : ''}${channels.length ? `<ul class="channel-preview">${channels.slice(0, 4).map(channel => `<li>${esc(channel.name)}</li>`).join('')}</ul>` : ''}</div>
    <div class="source-actions"><div class="action-group"><button class="button button-small button-secondary" data-action="check-live" data-url="${esc(live.url)}" ${record ? `data-id="${esc(record.id)}"` : ''} ${isChecking ? 'disabled' : ''}>${icon('refresh')}${isChecking ? '检测中' : '即时检测'}</button><button class="button button-small button-ghost" data-action="copy-url" data-url="${esc(live.url)}">${icon('copy')}复制</button></div><div class="action-group"><button class="icon-button" data-action="qr-url" data-url="${esc(live.url)}" aria-label="显示 ${esc(displayName(live.name))} 二维码">${icon('qr')}</button>${record ? `<button class="icon-button" data-action="remove-source" data-id="${esc(record.id)}" aria-label="删除 ${esc(record.name)}">${icon('trash')}</button>` : ''}</div></div>
  </article>`;
}

export function renderLive(state) {
  const builtIn = (state.config?.lives || []).map(live => ({ ...live, record: null }));
  const custom = state.library.filter(record => record.kind === 'live').map(record => ({ name: record.name, url: record.url, record }));
  const lives = [...builtIn, ...custom];
  return `<div class="view page-view"><div class="page-heading"><div><span class="eyebrow">LIVE CHANNELS</span><h1>直播</h1><p>管理仓库直播入口和你的 M3U / TXT 列表。即时检测会读取前 2 MB 内容并解析频道。</p></div><button class="button button-primary" data-action="open-add" data-kind="live">${icon('plus')}添加直播源</button></div>
    <div class="report-note">${icon('info')}<span>“浏览器可读”只代表当前网络与跨域策略允许读取，不等于每个频道都能播放；读取受限时仍可复制 URL 到客户端尝试。</span></div>
    <div class="live-grid">${lives.map(live => liveCard(live, state)).join('')}</div></div>`;
}

const CDN_MIRRORS = [
  { label: 'zoe.im', url: 'https://zoe.im/tvbox/tvbox.json', note: '推荐' },
  { label: 'jsdelivr', url: 'https://cdn.jsdelivr.net/gh/jiusanzhou/tvbox@main/tvbox.json' },
  { label: 'fastly', url: 'https://fastly.jsdelivr.net/gh/jiusanzhou/tvbox@main/tvbox.json' },
  { label: 'gcore', url: 'https://gcore.jsdelivr.net/gh/jiusanzhou/tvbox@main/tvbox.json' },
  { label: 'raw.github', url: 'https://raw.githubusercontent.com/jiusanzhou/tvbox/main/tvbox.json' },
];

function customSubscription(record) {
  const isLive = record.kind === 'live';
  const summary = isLive ? `${record.channelCount || 0} 个已解析频道` : `${record.siteCount || 0} 个站源 · ${record.liveCount || 0} 个直播`;
  return `<article class="subscription-card"><div class="subscription-top"><div><h3>${esc(record.name)}</h3><p>${isLive ? '直播列表' : 'TVBox 配置'} · ${esc(summary)} · 添加于 ${esc(formatDate(record.addedAt))}</p></div>${statusBadge(record.check?.state || 'unknown', record.check?.state === 'ok' ? '浏览器可读' : record.check?.state === 'error' ? '读取受限' : '未检测')}</div>
    <div class="url-box"><code>${esc(record.url)}</code></div>${record.check?.message ? `<p class="check-message${record.check.state === 'error' ? ' error' : ''}">${esc(record.check.message)}</p>` : ''}
    <div class="subscription-actions"><button class="button button-small button-secondary" data-action="check-library" data-id="${esc(record.id)}">${icon('refresh')}即时检测</button><button class="button button-small button-secondary" data-action="copy-url" data-url="${esc(record.url)}">${icon('copy')}复制 URL</button><button class="button button-small button-ghost" data-action="qr-url" data-url="${esc(record.url)}">${icon('qr')}二维码</button><button class="button button-small button-danger" data-action="remove-source" data-id="${esc(record.id)}">${icon('trash')}删除</button></div></article>`;
}

export function renderLibrary(state) {
  const url = state.defaultUrl;
  const config = state.config;
  return `<div class="view page-view"><div class="page-heading"><div><span class="eyebrow">YOUR SUBSCRIPTIONS</span><h1>我的订阅</h1><p>一个默认入口，加上你自己的 TVBox 配置与直播 URL。所有自定义数据只存储在当前浏览器。</p></div><button class="button button-primary" data-action="open-add">${icon('plus')}添加源</button></div>
    <div class="library-layout"><div class="library-main"><article class="subscription-card is-default"><div class="subscription-top"><div><h2>默认订阅</h2><p>仓库每日自动构建 · ${config?.sites?.length || 0} 个站源 · ${config?.lives?.length || 0} 个直播</p></div><span class="badge info">推荐使用</span></div><div class="url-box"><code>${esc(url)}</code></div>
      <div class="cdn-row"><span class="cdn-row-label">镜像加速 · 按需复制</span><div class="cdn-chips">${CDN_MIRRORS.map(mirror => `<button class="cdn-chip" data-action="copy-url" data-url="${esc(mirror.url)}" data-label="${esc(mirror.label)} 镜像">${esc(mirror.label)}${mirror.note ? `<em>${esc(mirror.note)}</em>` : ''}</button>`).join('')}</div><p class="cdn-note">不同网络环境连通性不同；客户端拉取失败时，可换用镜像地址重试。</p></div>
      <div class="subscription-actions"><button class="button button-small button-primary" data-action="copy-default">${icon('copy')}复制订阅 URL</button><button class="button button-small button-secondary" data-action="qr-url" data-url="${esc(url)}">${icon('qr')}二维码</button></div></article>
      ${state.library.length ? state.library.map(customSubscription).join('') : emptyState('还没有自定义源', '添加自己的 TVBox JSON 或直播列表，保存后可随时复制、扫码和即时检测。', `<button class="button button-primary" data-action="open-add">${icon('plus')}添加第一个源</button>`)}
    </div><aside class="library-side"><section class="side-panel"><h2>备份与迁移</h2><p>导出内容包含你保存的源 URL 和检测快照。请勿把含私有令牌的备份发布到公开仓库。</p><button class="button button-secondary" data-action="export-library" ${state.library.length ? '' : 'disabled'}>${icon('download')}导出备份</button><button class="button button-secondary" data-action="import-library">${icon('upload')}导入备份</button></section><section class="side-panel"><h2>本地优先</h2><div class="privacy-note">${icon('info')}<span>源 URL、频道快照和检测状态仅写入 localStorage，不会提交到 GitHub，也不会由本页面上传到其他服务。清除浏览器数据会删除它们。</span></div></section></aside></div></div>`;
}

export function renderRankDetail(item, category) {
  const backdrop = mediaUrl(item.backdropPath, 'w1280');
  const sites = item.searchSites || [];
  const availability = item.searchable === true ? statusBadge('ok', '播放预检通过') : item.searchable === false ? statusBadge('error', '预检未找到') : statusBadge('unknown', '未做播放预检');
  return `<div class="detail-backdrop">${backdrop ? `<img src="${esc(backdrop)}" alt="">` : ''}<div class="detail-heading"><span class="eyebrow">${esc(getRankCategories({ categories: { [category]: {} } })[0]?.label || '热榜详情')} · TOP ${esc(item.rank || '—')}</span><h2 id="detail-title">${esc(item.title)}</h2><p>${esc(item.originalTitle && item.originalTitle !== item.title ? item.originalTitle : `${item.releaseDate || ''} · ${item.genreTitle || ''}`)}</p></div></div>
    <div class="detail-body"><div class="detail-meta">${availability}${item.rating ? `<span class="badge info">评分 ${Number(item.rating).toFixed(1)}</span>` : ''}${item.releaseDate ? `<span class="badge info">${esc(item.releaseDate)}</span>` : ''}${item.genreTitle ? `<span class="badge info">${esc(item.genreTitle)}</span>` : ''}</div><p class="detail-description">${esc(item.description || '暂无简介。')}</p>
    ${item.directors?.length ? `<p class="detail-credit"><strong>导演</strong> · ${esc(item.directors.map(p => p.name).join('、'))}</p>` : ''}${item.actors?.length ? `<p class="detail-credit"><strong>主演</strong> · ${esc(item.actors.slice(0, 8).map(p => p.name).join('、'))}</p>` : ''}
    <p class="detail-credit"><strong>播放预检</strong> · ${sites.length ? `命中 ${esc(sites.map(site => displayName(site.name || site.key || site)).join('、'))}` : item.searchable == null ? '本次热榜任务未执行采集站搜索，无法据此判断是否可播。' : '未在已预检的采集站中搜索到。'}</p>
    <div class="source-actions"><button class="button button-primary" data-action="search-rank" data-query="${esc(item.title)}">${icon('search')}在热榜中搜索</button><button class="button button-secondary" data-close-dialog>关闭</button></div></div>`;
}

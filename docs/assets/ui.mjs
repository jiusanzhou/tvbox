import { displayName } from './core.mjs?v=4693d762';

export function esc(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
}

export function icon(name, className = '') {
  return `<svg${className ? ` class="${esc(className)}"` : ''} aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return '未知地址'; }
}

export function mediaUrl(path, size = 'w500') {
  if (!path) return '';
  return /^https?:\/\//.test(path) ? path : `https://image.tmdb.org/t/p/${size}${path}`;
}

export function formatDate(value, withTime = false) {
  if (!value) return '未知时间';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short', day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

export function relativeTime(value) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '未知时间';
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)} 天前`;
  return formatDate(value);
}

export function statusBadge(status, text) {
  const labels = { ok: '正常', error: '异常', unknown: '未探活' };
  return `<span class="badge ${esc(status)}">${esc(text || labels[status] || labels.unknown)}</span>`;
}

export function rankCard(item, category) {
  const searchable = item.searchable;
  const availability = searchable === true ? 'ok' : searchable === false ? 'missing' : 'unknown';
  const availabilityLabel = searchable === true ? '播放预检通过' : searchable === false ? '播放预检未找到' : '未做播放预检';
  const image = mediaUrl(item.posterPath || item.backdropPath);
  const fallback = mediaUrl(item.backdropPath);
  return `<button class="poster-card" data-action="rank-detail" data-category="${esc(category)}" data-id="${esc(item.id)}" aria-label="查看 ${esc(item.title)} 详情">
    <span class="poster-art">
      <span class="poster-fallback">${esc(item.title)}</span>
      ${image ? `<img src="${esc(image)}" alt="" loading="lazy" data-poster${fallback && fallback !== image ? ` data-fallback="${esc(fallback)}"` : ''}>` : ''}
      <span class="poster-rank">${esc(item.rank ?? '—')}</span>
      <span class="poster-availability is-${availability}" title="${availabilityLabel}"></span>
    </span>
    <span class="poster-info"><span class="poster-title">${esc(item.title)}</span><span class="poster-meta"><span>${esc(item.genreTitle || item.releaseDate || '影视作品')}</span>${item.rating ? `<span class="rating">${Number(item.rating).toFixed(1)}</span>` : ''}</span></span>
  </button>`;
}

export function sourceCard(site) {
  const report = site.report;
  const statusText = site.custom
    ? (report ? (site.status === 'ok' ? '浏览器可读' : '读取受限') : '浏览器未检测')
    : undefined;
  const hosts = Object.entries(report?.checks?.hosts || {});
  const tags = [site.searchable ? '可搜索' : '', site.filterable ? '可筛选' : '', site.type != null ? `type ${site.type}` : ''].filter(Boolean);
  return `<article class="source-card${site.custom ? ' is-custom' : ''}" data-source-key="${esc(site.key)}">
    <div class="source-head"><span class="source-icon">${icon('server')}</span><div class="source-title"><h3>${esc(displayName(site.name))}</h3><span class="source-key">${esc(site.key)}</span></div>${statusBadge(site.status, statusText)}</div>
    <div class="source-stats"><span>${icon('radio')}${esc(tags.join(' · ') || '自定义站源')}</span>${site.latency != null ? `<span>${icon('refresh')}${site.latency} ms 平均</span>` : ''}${site.hostCount ? `<span>${site.hostCount} 个依赖</span>` : ''}</div>
    ${report?.errors?.length ? `<p class="source-error">${esc(report.errors.join('；'))}</p>` : ''}
    ${site.custom && report?.checkedAt ? `<p class="check-message${site.status === 'error' ? ' error' : ''}">${esc(report.message || '')}</p>` : ''}
    <div class="source-actions">${hosts.length ? `<button class="button button-small button-ghost" data-action="toggle-hosts" aria-expanded="false">依赖详情 ${icon('chevron')}</button>` : ''}${report?.generated_at ? `<span class="button button-small button-ghost">定时探活 · ${esc(relativeTime(report.generated_at))}</span>` : ''}</div>
    ${hosts.length ? `<div class="host-details" hidden>${hosts.map(([url, check]) => `<div class="host-row"><span class="status-dot ${check.ok ? 'is-ok' : 'is-error'}"></span><span class="host-url" title="${esc(url)}">${esc(url)}</span><span class="host-meta">${esc(check.code || '—')} · ${esc(check.ms ?? '—')}ms</span></div>`).join('')}</div>` : ''}
  </article>`;
}

export function emptyState(title, description, action = '') {
  return `<div class="empty-state">${icon('info')}<h3>${esc(title)}</h3><p>${esc(description)}</p>${action}</div>`;
}

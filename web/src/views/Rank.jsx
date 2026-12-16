import { filterRankItems, getRankCategories } from '../lib/core.js';
import { formatDate } from '../lib/format.js';
import { EmptyState, Icon } from '../components/Icon.jsx';
import { PosterCard } from '../components/PosterCard.jsx';

export function Rank({ rank, category, query, availableOnly, onCategory, onQuery, onAvailableOnly, onReload, onDetail }) {
  const categories = getRankCategories(rank);
  const activeCategory = categories.some(entry => entry.key === category) ? category : categories[0]?.key;
  const items = filterRankItems(rank, activeCategory, { query, availableOnly });
  const playable = filterRankItems(rank, activeCategory).filter(item => item.searchable === true).length;

  return <div className="view page-view">
    <div className="page-heading"><div><span className="eyebrow">TRENDING NOW</span><h1>热榜</h1><p>豆瓣热榜经 TMDB 富化，播放预检来自仓库任务；未预检不等于不可播放。</p></div><button className="button button-secondary" data-action="reload-data" onClick={onReload}><Icon name="refresh" />刷新数据</button></div>
    {!rank ? <EmptyState title="热榜暂不可用" description="热榜数据读取失败，请检查网络后重试。"><button className="button button-primary" data-action="reload-data" onClick={onReload}><Icon name="refresh" />重新载入</button></EmptyState> : <>
      <div className="category-tabs" role="tablist" aria-label="热榜分类">{categories.map(entry => <button key={entry.key} className={`category-tab ${entry.key === activeCategory ? 'is-active' : ''}`} data-action="rank-category" data-category={entry.key} role="tab" aria-selected={entry.key === activeCategory} onClick={event => { onCategory(entry.key); event.currentTarget.focus(); }}>{entry.label}<span>{entry.count}</span></button>)}</div>
      <div className="rank-toolbar"><label className="search-field"><Icon name="search" /><input id="rank-search" type="search" placeholder="搜索当前热榜" value={query} aria-label="搜索当前热榜" onChange={event => onQuery(event.target.value)} /></label><label className="toggle"><input type="checkbox" id="available-only" checked={availableOnly} onChange={event => onAvailableOnly(event.target.checked)} />仅看预检可播放{playable ? ` (${playable})` : ''}</label></div>
      <p className="result-count">{items.length} 部作品 · 更新于 {formatDate(rank.generatedAt, true)}</p>
      <div className="rank-grid">{items.length ? items.map(item => <PosterCard key={item.id} item={item} category={activeCategory} onDetail={onDetail} />) : <EmptyState title="没有匹配的作品" description={availableOnly ? '当前分类还没有符合筛选条件的播放预检结果，试试关闭“仅看预检可播放”。' : '换个关键词试试。'} />}</div>
    </>}
  </div>;
}

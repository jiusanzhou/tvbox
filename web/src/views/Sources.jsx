import { filterSources } from '../lib/core.js';
import { formatDate } from '../lib/format.js';
import { EmptyState, Icon } from '../components/Icon.jsx';
import { SourceCard } from '../components/SourceCard.jsx';

const filters = [['all', '全部'], ['ok', '正常'], ['error', '异常'], ['unknown', '未探活'], ['custom', '我的']];

export function Sources({ sites, smoke, filter, query, onFilter, onQuery }) {
  const visible = filterSources(sites, { filter, query });
  const counts = {
    ok: sites.filter(site => site.status === 'ok').length,
    error: sites.filter(site => site.status === 'error').length,
    unknown: sites.filter(site => site.status === 'unknown').length,
  };

  return <div className="view page-view">
    <div className="page-heading"><div><span className="eyebrow">SOURCE HEALTH</span><h1>站源状态</h1><p>{sites.length} 个站源，包含仓库收录与你保存的配置快照。状态与延迟来自最近一次仓库定时探活。</p></div><div className="filter-tabs">{filters.map(([key, label]) => <button key={key} className={`filter-tab ${filter === key ? 'is-active' : ''}`} data-action="source-filter" data-filter={key} onClick={() => onFilter(key)}>{label}</button>)}</div></div>
    <div className="summary-grid"><div className="summary-item"><strong>{sites.length}</strong><span>站源总数</span></div><div className="summary-item is-ok"><strong>{counts.ok}</strong><span>定时探活正常</span></div><div className="summary-item is-error"><strong>{counts.error}</strong><span>定时探活异常</span></div><div className="summary-item"><strong>{counts.unknown}</strong><span>未探活 / 仅浏览器检测</span></div></div>
    <div className="report-note"><Icon name="info" /><span>定时报告：{formatDate(smoke?.generated_at, true)}。这里的“正常”表示接口契约及依赖检查通过，不保证每部影片始终可播。</span></div>
    <div className="rank-toolbar"><label className="search-field"><Icon name="search" /><input id="source-search" type="search" placeholder="搜索名称或 key" value={query} aria-label="搜索站源" onChange={event => onQuery(event.target.value)} /></label></div>
    <div className="source-grid">{visible.length ? visible.map(site => <SourceCard key={site.key} site={site} />) : <EmptyState title="没有匹配的站源" description="调整状态筛选或搜索关键词后再试。" />}</div>
  </div>;
}

import { useState } from 'react';
import { displayName } from '../lib/core.js';
import { relativeTime } from '../lib/format.js';
import { Badge, Icon } from './Icon.jsx';

export function SourceCard({ site }) {
  const [showHosts, setShowHosts] = useState(false);
  const report = site.report;
  const statusText = site.custom
    ? (report ? (site.status === 'ok' ? '浏览器可读' : '读取受限') : '浏览器未检测')
    : undefined;
  const hosts = Object.entries(report?.checks?.hosts || {});
  const tags = [site.searchable ? '可搜索' : '', site.filterable ? '可筛选' : '', site.type != null ? `type ${site.type}` : ''].filter(Boolean);

  return <article className={`source-card${site.custom ? ' is-custom' : ''}`} data-source-key={site.key}>
    <div className="source-head">
      <span className="source-icon"><Icon name="server" /></span>
      <div className="source-title"><h3>{displayName(site.name)}</h3><span className="source-key">{site.key}</span></div>
      <Badge status={site.status}>{statusText}</Badge>
    </div>
    <div className="source-stats">
      <span><Icon name="radio" />{tags.join(' · ') || '自定义站源'}</span>
      {site.latency != null ? <span><Icon name="refresh" />{site.latency} ms 平均</span> : null}
      {site.hostCount ? <span>{site.hostCount} 个依赖</span> : null}
    </div>
    {report?.errors?.length ? <p className="source-error">{report.errors.join('；')}</p> : null}
    {site.custom && report?.checkedAt ? <p className={`check-message${site.status === 'error' ? ' error' : ''}`}>{report.message || ''}</p> : null}
    <div className="source-actions">
      {hosts.length ? <button className="button button-small button-ghost" data-action="toggle-hosts" aria-expanded={showHosts} onClick={() => setShowHosts(value => !value)}>依赖详情 <Icon name="chevron" /></button> : null}
      {report?.generated_at ? <span className="button button-small button-ghost">定时探活 · {relativeTime(report.generated_at)}</span> : null}
    </div>
    {hosts.length ? <div className="host-details" hidden={!showHosts}>{hosts.map(([url, check]) => <div className="host-row" key={url}>
      <span className={`status-dot ${check.ok ? 'is-ok' : 'is-error'}`}></span><span className="host-url" title={url}>{url}</span><span className="host-meta">{check.code || '—'} · {check.ms ?? '—'}ms</span>
    </div>)}</div> : null}
  </article>;
}

import { displayName } from '../lib/core.js';
import { hostOf } from '../lib/format.js';
import { Badge, EmptyState, Icon } from '../components/Icon.jsx';

function LiveCard({ live, liveChecks, pendingChecks, onCheck, onCopy, onQR, onRemove }) {
  const record = live.record;
  const check = record ? record.check : liveChecks[live.url];
  const channels = record?.channels || check?.channels || [];
  const channelCount = Number(record?.channelCount || check?.channelCount || channels.length || 0);
  const isChecking = pendingChecks.has(live.url);
  const status = isChecking ? 'unknown' : (check?.state || 'unknown');
  const statusText = isChecking ? '检测中' : check?.state === 'ok' ? '浏览器可读' : check?.state === 'error' ? '读取受限' : '未即时检测';

  return <article className="live-card">
    <div className="live-card-head"><span className="source-icon"><Icon name="radio" /></span><div className="source-title"><h3>{displayName(live.name)}</h3><span className="host">{hostOf(live.url)}{record ? ' · 我的直播' : ' · 仓库直播'}</span></div><Badge status={status}>{statusText}</Badge></div>
    <div className="live-card-body">{channelCount ? <div className="channel-count"><strong>{channelCount}</strong><span>个已解析频道</span></div> : <span>保存 URL 后可在 TVBox / FongMi 中作为直播源使用。</span>}{check?.message ? <p className={`check-message${check.state === 'error' ? ' error' : ''}`}>{check.message}</p> : null}{channels.length ? <ul className="channel-preview">{channels.slice(0, 4).map((channel, index) => <li key={`${channel.url}:${index}`}>{channel.name}</li>)}</ul> : null}</div>
    <div className="source-actions"><div className="action-group"><button className="button button-small button-secondary" data-action="check-live" data-url={live.url} data-id={record?.id} disabled={isChecking} onClick={() => onCheck(live.url, record?.id || '')}><Icon name="refresh" />{isChecking ? '检测中' : '即时检测'}</button><button className="button button-small button-ghost" data-action="copy-url" data-url={live.url} onClick={() => onCopy(live.url)}><Icon name="copy" />复制</button></div><div className="action-group"><button className="icon-button" data-action="qr-url" data-url={live.url} aria-label={`显示 ${displayName(live.name)} 二维码`} onClick={() => onQR(live.url)}><Icon name="qr" /></button>{record ? <button className="icon-button" data-action="remove-source" data-id={record.id} aria-label={`删除 ${record.name}`} onClick={() => onRemove(record.id)}><Icon name="trash" /></button> : null}</div></div>
  </article>;
}

export function Live({ config, library, liveChecks, pendingChecks, onOpenAdd, onCheck, onCopy, onQR, onRemove }) {
  const builtIn = (config?.lives || []).map(live => ({ ...live, record: null }));
  const custom = library.filter(record => record.kind === 'live').map(record => ({ name: record.name, url: record.url, record }));
  const lives = [...builtIn, ...custom];

  return <div className="view page-view">
    <div className="page-heading"><div><span className="eyebrow">LIVE CHANNELS</span><h1>直播</h1><p>管理仓库直播入口和你的 M3U / TXT 列表。即时检测会读取前 2 MB 内容并解析频道。</p></div><button className="button button-primary" data-action="open-add" data-kind="live" onClick={() => onOpenAdd('live')}><Icon name="plus" />添加直播源</button></div>
    <div className="report-note"><Icon name="info" /><span>“浏览器可读”只代表当前网络与跨域策略允许读取，不等于每个频道都能播放；读取受限时仍可复制 URL 到客户端尝试。</span></div>
    <div className="live-grid">{lives.length ? lives.map((live, index) => <LiveCard key={`${live.record?.id || 'built-in'}:${live.url}:${index}`} live={live} liveChecks={liveChecks} pendingChecks={pendingChecks} onCheck={onCheck} onCopy={onCopy} onQR={onQR} onRemove={onRemove} />) : <EmptyState title="还没有直播源" description="添加 M3U / TXT 列表后即可在这里检测、复制或扫码。"><button className="button button-primary" data-action="open-add" data-kind="live" onClick={() => onOpenAdd('live')}><Icon name="plus" />添加直播源</button></EmptyState>}</div>
  </div>;
}

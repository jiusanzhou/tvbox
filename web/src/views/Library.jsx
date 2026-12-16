import { formatDate } from '../lib/format.js';
import { Badge, EmptyState, Icon } from '../components/Icon.jsx';

const CDN_MIRRORS = [
  { label: 'zoe.im', url: 'https://zoe.im/tvbox/tvbox.json', note: '推荐' },
  { label: 'jsdelivr', url: 'https://cdn.jsdelivr.net/gh/jiusanzhou/tvbox@main/tvbox.json' },
  { label: 'fastly', url: 'https://fastly.jsdelivr.net/gh/jiusanzhou/tvbox@main/tvbox.json' },
  { label: 'gcore', url: 'https://gcore.jsdelivr.net/gh/jiusanzhou/tvbox@main/tvbox.json' },
  { label: 'raw.github', url: 'https://raw.githubusercontent.com/jiusanzhou/tvbox/main/tvbox.json' },
];

function CustomSubscription({ record, onCheck, onCopy, onQR, onRemove }) {
  const isLive = record.kind === 'live';
  const summary = isLive ? `${record.channelCount || 0} 个已解析频道` : `${record.siteCount || 0} 个站源 · ${record.liveCount || 0} 个直播`;
  return <article className="subscription-card">
    <div className="subscription-top"><div><h3>{record.name}</h3><p>{isLive ? '直播列表' : 'TVBox 配置'} · {summary} · 添加于 {formatDate(record.addedAt)}</p></div><Badge status={record.check?.state || 'unknown'}>{record.check?.state === 'ok' ? '浏览器可读' : record.check?.state === 'error' ? '读取受限' : '未检测'}</Badge></div>
    <div className="url-box"><code>{record.url}</code></div>
    {record.check?.message ? <p className={`check-message${record.check.state === 'error' ? ' error' : ''}`}>{record.check.message}</p> : null}
    <div className="subscription-actions"><button className="button button-small button-secondary" data-action="check-library" data-id={record.id} onClick={() => onCheck(record.id)}><Icon name="refresh" />即时检测</button><button className="button button-small button-secondary" data-action="copy-url" data-url={record.url} onClick={() => onCopy(record.url)}><Icon name="copy" />复制 URL</button><button className="button button-small button-ghost" data-action="qr-url" data-url={record.url} onClick={() => onQR(record.url)}><Icon name="qr" />二维码</button><button className="button button-small button-danger" data-action="remove-source" data-id={record.id} onClick={() => onRemove(record.id)}><Icon name="trash" />删除</button></div>
  </article>;
}

export function Library({ config, library, defaultUrl, onOpenAdd, onCopy, onQR, onCheck, onRemove, onExport, onImport }) {
  return <div className="view page-view">
    <div className="page-heading"><div><span className="eyebrow">YOUR SUBSCRIPTIONS</span><h1>我的订阅</h1><p>一个默认入口，加上你自己的 TVBox 配置与直播 URL。所有自定义数据只存储在当前浏览器。</p></div><button className="button button-primary" data-action="open-add" onClick={() => onOpenAdd('auto')}><Icon name="plus" />添加源</button></div>
    <div className="library-layout"><div className="library-main">
      <article className="subscription-card is-default"><div className="subscription-top"><div><h2>默认订阅</h2><p>仓库每日自动构建 · {config?.sites?.length || 0} 个站源 · {config?.lives?.length || 0} 个直播</p></div><span className="badge info">推荐使用</span></div><div className="url-box"><code>{defaultUrl}</code></div>
        <div className="cdn-row"><span className="cdn-row-label">镜像加速 · 按需复制</span><div className="cdn-chips">{CDN_MIRRORS.map(mirror => <button key={mirror.label} className="cdn-chip" data-action="copy-url" data-url={mirror.url} data-label={`${mirror.label} 镜像`} onClick={() => onCopy(mirror.url, `${mirror.label} 镜像`)}>{mirror.label}{mirror.note ? <em>{mirror.note}</em> : null}</button>)}</div><p className="cdn-note">不同网络环境连通性不同；客户端拉取失败时，可换用镜像地址重试。</p></div>
        <div className="subscription-actions"><button className="button button-small button-primary" data-action="copy-default" onClick={() => onCopy(defaultUrl)}><Icon name="copy" />复制订阅 URL</button><button className="button button-small button-secondary" data-action="qr-url" data-url={defaultUrl} onClick={() => onQR(defaultUrl)}><Icon name="qr" />二维码</button></div>
      </article>
      {library.length ? library.map(record => <CustomSubscription key={record.id} record={record} onCheck={onCheck} onCopy={onCopy} onQR={onQR} onRemove={onRemove} />) : <EmptyState title="还没有自定义源" description="添加自己的 TVBox JSON 或直播列表，保存后可随时复制、扫码和即时检测。"><button className="button button-primary" data-action="open-add" onClick={() => onOpenAdd('auto')}><Icon name="plus" />添加第一个源</button></EmptyState>}
    </div><aside className="library-side"><section className="side-panel"><h2>备份与迁移</h2><p>导出内容包含你保存的源 URL 和检测快照。请勿把含私有令牌的备份发布到公开仓库。</p><button className="button button-secondary" data-action="export-library" disabled={!library.length} onClick={onExport}><Icon name="download" />导出备份</button><button className="button button-secondary" data-action="import-library" onClick={onImport}><Icon name="upload" />导入备份</button></section><section className="side-panel"><h2>本地优先</h2><div className="privacy-note"><Icon name="info" /><span>源 URL、频道快照和检测状态仅写入 localStorage，不会提交到 GitHub，也不会由本页面上传到其他服务。清除浏览器数据会删除它们。</span></div></section></aside></div>
  </div>;
}

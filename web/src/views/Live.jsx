import { useEffect, useMemo, useState } from 'react';
import { displayName } from '../lib/core.js';
import { hostOf } from '../lib/format.js';
import { Badge, EmptyState, Icon } from '../components/Icon.jsx';
import { LivePlayer } from '../components/LivePlayer.jsx';
import { classifyStream, loadLiveFavs, parseLivePlaylist, saveLiveFavs, toggleLiveFav } from '../lib/livestream.js';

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

function ChannelCard({ channel, favourite, onPlay, onFav }) {
  const cls = classifyStream(channel.url);
  const playable = cls.state === 'ok';
  return <article
    className={`channel-card${playable ? '' : ' is-blocked'}`}
    data-action="play-channel"
    title={playable ? channel.name : cls.reason}
    onClick={() => onPlay(channel)}
  >
    <button className="channel-fav" data-action="toggle-fav" aria-label={favourite ? '取消收藏' : '收藏'} onClick={event => { event.stopPropagation(); onFav(channel); }}><Icon name="star" className={favourite ? 'is-fav' : ''} /></button>
    <span className="channel-logo">{channel.logo
      ? <img src={channel.logo} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.replaceWith(document.createTextNode(channel.name.slice(0, 1))); }} />
      : channel.name.slice(0, 1)}</span>
    <p className="channel-name">{channel.name}</p>
    <span className={`channel-dot${playable ? ' ok' : ' blocked'}`} aria-label={playable ? '浏览器可播' : cls.reason} />
  </article>;
}

export function Live({ config, library, liveChecks, pendingChecks, onOpenAdd, onCheck, onCopy, onQR, onRemove }) {
  const [tab, setTab] = useState('play');
  const builtIn = (config?.lives || []).map(live => ({ ...live, record: null }));
  const custom = library.filter(record => record.kind === 'live').map(record => ({ name: record.name, url: record.url, record }));
  const sources = useMemo(() => [...builtIn, ...custom], [config, library]);

  const [sourceUrl, setSourceUrl] = useState('');
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: 'idle', channels: [], error: '' });
  const [group, setGroup] = useState('all');
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState(null);
  const [favs, setFavs] = useState(() => loadLiveFavs());

  useEffect(() => {
    if (!sourceUrl && sources.length) setSourceUrl(sources[0].url);
  }, [sourceUrl, sources]);

  useEffect(() => {
    if (!sourceUrl) return undefined;
    let alive = true;
    setState({ status: 'loading', channels: [], error: '' });
    (async () => {
      try {
        const response = await fetch(sourceUrl, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const parsed = parseLivePlaylist(await response.text());
        if (!alive) return;
        setState({ status: 'ready', channels: parsed, error: '' });
      } catch (error) {
        if (!alive) return;
        setState({ status: 'error', channels: [], error: String(error?.message || error) });
      }
    })();
    return () => { alive = false; };
  }, [sourceUrl, reload]);

  const groups = useMemo(() => {
    const order = [];
    const byKey = new Map();
    for (const channel of state.channels) {
      const key = channel.group || '未分组';
      if (!byKey.has(key)) { byKey.set(key, { key, total: 0, playable: 0 }); order.push(key); }
      const entry = byKey.get(key);
      entry.total += 1;
      if (classifyStream(channel.url).state === 'ok') entry.playable += 1;
    }
    return order.map(key => byKey.get(key));
  }, [state.channels]);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN');
    if (group === 'favs') return needle ? favs.filter(channel => channel.name.toLocaleLowerCase('zh-CN').includes(needle)) : favs;
    const base = group === 'all' ? state.channels : state.channels.filter(channel => (channel.group || '未分组') === group);
    return needle ? base.filter(channel => channel.name.toLocaleLowerCase('zh-CN').includes(needle)) : base;
  }, [group, query, state.channels, favs]);

  const playableCount = useMemo(() => state.channels.reduce((sum, channel) => sum + (classifyStream(channel.url).state === 'ok' ? 1 : 0), 0), [state.channels]);

  const toggleFav = channel => {
    setFavs(current => {
      const next = toggleLiveFav(current, channel);
      saveLiveFavs(next);
      return next;
    });
  };

  const stepChannel = delta => {
    const pool = visible.filter(channel => classifyStream(channel.url).state === 'ok');
    if (!pool.length) return;
    const index = pool.findIndex(channel => channel.url === playing?.url);
    const next = pool[((index + delta) % pool.length + pool.length) % pool.length];
    if (next) setPlaying(next);
  };

  const heading = tab === 'play'
    ? { eyebrow: 'LIVE CHANNELS · DIRECT', title: '直播', note: '浏览器直连播放：HTTPS 源直接播，HTTP / 组播源标灰并给出原因；电视客户端不受此限。' }
    : { eyebrow: 'LIVE CHANNELS', title: '直播源管理', note: '管理仓库直播入口和你的 M3U / TXT 列表。即时检测会读取前 2 MB 内容并解析频道。' };

  return <div className="view page-view">
    <div className="page-heading"><div><span className="eyebrow">{heading.eyebrow}</span><h1>{heading.title}</h1><p>{heading.note}</p></div>{tab === 'manage' ? <button className="button button-primary" data-action="open-add" data-kind="live" onClick={() => onOpenAdd('live')}><Icon name="plus" />添加直播源</button> : null}</div>
    <div className="live-tabs" role="tablist" aria-label="直播功能">
      <button className={`live-tab${tab === 'play' ? ' active' : ''}`} role="tab" aria-selected={tab === 'play'} data-action="live-tab" data-tab="play" onClick={() => setTab('play')}><Icon name="play" />频道播放</button>
      <button className={`live-tab${tab === 'manage' ? ' active' : ''}`} role="tab" aria-selected={tab === 'manage'} data-action="live-tab" data-tab="manage" onClick={() => setTab('manage')}><Icon name="radio" />源管理</button>
    </div>

    {tab === 'play' ? <div className="live-play">
      <div className="live-sources" aria-label="直播源">
        {sources.map((source, index) => <button key={`${source.url}:${index}`} className={`chip${source.url === sourceUrl ? ' active' : ''}`} data-action="pick-live-source" data-url={source.url} onClick={() => setSourceUrl(source.url)}>{displayName(source.name).replace(/\s*[(（].*$/, '')}</button>)}
      </div>
      <div className="live-toolbar">
        <div className="chips">
          <button className={`chip${group === 'favs' ? ' active' : ''}`} data-action="pick-group" data-group="favs" onClick={() => setGroup('favs')}><Icon name="star" />收藏{favs.length ? ` ${favs.length}` : ''}</button>
          <button className={`chip${group === 'all' ? ' active' : ''}`} data-action="pick-group" data-group="all" onClick={() => setGroup('all')}>全部{state.channels.length ? ` ${state.channels.length}` : ''}</button>
          {groups.map(entry => <button key={entry.key} className={`chip${group === entry.key ? ' active' : ''}`} data-action="pick-group" data-group={entry.key} onClick={() => setGroup(entry.key)}>{entry.key}{entry.total ? ` ${entry.total}` : ''}</button>)}
        </div>
        <div className="md-field live-search"><input className="md-input" type="search" placeholder="搜索频道…" value={query} onChange={event => setQuery(event.target.value)} /></div>
      </div>

      {state.status === 'loading' ? <EmptyState title="直播源载入中" description="正在拉取并解析频道列表…" /> : null}
      {state.status === 'error' ? <EmptyState title="直播源读取失败" description={`${state.error}；浏览器读取需要源站允许跨域。仓库源通常不受影响，自定义源受限时可回到「源管理」复制 URL 交给电视客户端。`}><button className="button button-secondary" data-action="retry-live-source" onClick={() => setReload(value => value + 1)}><Icon name="refresh" />重试</button></EmptyState> : null}
      {state.status === 'ready' ? <>
        <p className="live-note"><Icon name="info" /><span>共 {state.channels.length} 个频道，浏览器可直连 {playableCount} 个；灰点频道仅电视客户端可播。</span></p>
        <div className="channel-grid">{visible.length ? visible.map((channel, index) => <ChannelCard key={`${channel.url}:${index}`} channel={channel} favourite={favs.some(item => item.url === channel.url)} onPlay={setPlaying} onFav={toggleFav} />) : <EmptyState title="没有匹配的频道" description={group === 'favs' && !favs.length ? '点击频道卡右上角的星标即可收藏，收藏在换源后依然保留。' : '换个分组或清空搜索词试试。'} />}</div>
      </> : null}
    </div> : <div className="live-manage">
      <div className="report-note"><Icon name="info" /><span>“浏览器可读”只代表当前网络与跨域策略允许读取，不等于每个频道都能播放；读取受限时仍可复制 URL 到客户端尝试。</span></div>
      <div className="live-grid">{sources.length ? sources.map((live, index) => <LiveCard key={`${live.record?.id || 'built-in'}:${live.url}:${index}`} live={live} liveChecks={liveChecks} pendingChecks={pendingChecks} onCheck={onCheck} onCopy={onCopy} onQR={onQR} onRemove={onRemove} />) : <EmptyState title="还没有直播源" description="添加 M3U / TXT 列表后即可在这里检测、复制或扫码。"><button className="button button-primary" data-action="open-add" data-kind="live" onClick={() => onOpenAdd('live')}><Icon name="plus" />添加直播源</button></EmptyState>}</div>
    </div>}

    <LivePlayer
      channel={playing}
      favourite={Boolean(playing && favs.some(item => item.url === playing.url))}
      onToggleFav={toggleFav}
      onClose={() => setPlaying(null)}
      onPrev={() => stepChannel(-1)}
      onNext={() => stepChannel(1)}
    />
  </div>;
}

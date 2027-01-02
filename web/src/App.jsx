import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildSiteList, createLibrarySnapshot, importLibrarySnapshot, mergeImportedLibrary, normaliseLibrary, upsertLibrary } from './lib/core.js';
import { relativeTime } from './lib/format.js';
import { blankRecord, inspectRecord, readFailure } from './services/inspection.js';
import { Icon, EmptyState } from './components/Icon.jsx';
import { AddDialog, DetailDialog, QRDialog } from './components/Dialogs.jsx';
import { Home } from './views/Home.jsx';
import { Rank } from './views/Rank.jsx';
import { Sources } from './views/Sources.jsx';
import { Live } from './views/Live.jsx';
import { Library } from './views/Library.jsx';
import { Devices } from './views/Devices.jsx';

const DEFAULT_URL = 'https://zoe.im/tvbox/tvbox.json';
const configMeta = String(import.meta.env.VITE_BUILD_TAG || '').slice(0, 7) || '';
const LIBRARY_KEY = 'tvbox.library.v1';
const BASE_URL = import.meta.env.BASE_URL;
const viewTitles = { rank: '热榜', sources: '站源状态', live: '直播', library: '我的订阅', devices: '电视设备' };

function readLibrary() {
  try { return normaliseLibrary(JSON.parse(localStorage.getItem(LIBRARY_KEY) || '[]')); } catch { return []; }
}

function routeFromHash() {
  const [rawView, category] = location.hash.replace(/^#/, '').split('/');
  const view = ['home', 'rank', 'sources', 'live', 'library', 'devices'].includes(rawView) ? rawView : 'home';
  return { view, category: view === 'rank' && category ? decodeURIComponent(category) : 'series' };
}

function dataUrl(path) {
  const base = location.pathname.startsWith(BASE_URL) ? BASE_URL : './';
  return `${base}${path}`;
}

async function fetchJSON(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path} · HTTP ${response.status}`);
  return response.json();
}

export default function App() {
  const [data, setData] = useState({ rank: null, smoke: null, config: null });
  const [dataState, setDataState] = useState({ status: 'loading', label: '载入中' });
  const [initialLoad, setInitialLoad] = useState(true);
  const [library, setLibrary] = useState(readLibrary);
  const libraryRef = useRef(library);
  const [liveChecks, setLiveChecks] = useState({});
  const [pendingChecks, setPendingChecks] = useState(new Set());
  const pendingRef = useRef(new Set());
  const [route, setRoute] = useState(routeFromHash);
  const [rankQuery, setRankQuery] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sourceQuery, setSourceQuery] = useState('');
  const [dialog, setDialog] = useState(null);
  const [toastMessage, setToastMessage] = useState('');
  const toastTimer = useRef(null);
  const importInput = useRef(null);

  const toast = useCallback(message => {
    setToastMessage(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(''), 3200);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const commitLibrary = useCallback(next => {
    libraryRef.current = next;
    setLibrary(next);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(library)); }
    catch { toast('浏览器存储不可用，本次修改仅在当前页面有效'); }
  }, [library, toast]);

  const loadData = useCallback(async (manual = false) => {
    setDataState({ status: 'loading', label: '载入中' });
    if (manual) toast('正在刷新仓库数据…');
    const results = await Promise.allSettled([
      fetchJSON(dataUrl('rank/latest.json')),
      fetchJSON(dataUrl('smoke.json')),
      fetchJSON(dataUrl('tvbox.json')),
    ]);
    const errors = [];
    const rank = results[0].status === 'fulfilled' ? results[0].value : null;
    const smoke = results[1].status === 'fulfilled' ? results[1].value : null;
    const config = results[2].status === 'fulfilled' ? results[2].value : null;
    if (!rank) errors.push('热榜');
    if (!smoke) errors.push('探活');
    if (!config) errors.push('订阅');
    setData(previous => ({
      rank: rank || previous.rank,
      smoke: smoke || previous.smoke,
      config: config || previous.config,
    }));
    setInitialLoad(false);
    setDataState({
      status: errors.length ? 'error' : 'ok',
      label: errors.length ? `${errors.join('、')}不可用` : `更新于 ${relativeTime(rank?.generatedAt || smoke?.generated_at)}`,
    });
    if (manual) toast(errors.length ? `${errors.join('、')}数据刷新失败，已保留可用数据` : '数据已刷新');
  }, [toast]);
  useEffect(() => { loadData(false); }, [loadData]);

  const navigate = useCallback(hash => {
    if (location.hash !== hash) history.replaceState(null, '', hash);
    setRoute(routeFromHash());
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(routeFromHash());
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    document.title = route.view === 'home' ? 'tvbox — 你的客厅控制台' : `${viewTitles[route.view]} — tvbox`;
  }, [route.view]);

  useEffect(() => {
    const onKeyDown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      if (event.target.matches('input, select, textarea') || document.querySelector('dialog[open]')) return;
      const container = event.target.closest('.rail, .rank-grid');
      if (!container) return;
      const cards = [...container.querySelectorAll('.poster-card')];
      if (!cards.includes(event.target)) return;
      const origin = event.target.getBoundingClientRect();
      const ox = origin.left + origin.width / 2;
      const oy = origin.top + origin.height / 2;
      const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const sign = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
      const candidates = cards.filter(card => card !== event.target).map(card => {
        const rect = card.getBoundingClientRect();
        const dx = rect.left + rect.width / 2 - ox;
        const dy = rect.top + rect.height / 2 - oy;
        const primary = horizontal ? dx * sign : dy * sign;
        const cross = horizontal ? Math.abs(dy) : Math.abs(dx);
        return { card, primary, score: primary + cross * 2.5 };
      }).filter(item => item.primary > 4).sort((a, b) => a.score - b.score);
      if (!candidates.length) return;
      event.preventDefault();
      candidates[0].card.focus({ preventScroll: true });
      candidates[0].card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const copyText = useCallback(async (text, label = '') => {
    const done = () => toast(label ? `已复制 ${label} 地址` : '已复制到剪贴板');
    try {
      await navigator.clipboard.writeText(text);
      done();
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      input.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.append(input);
      input.select();
      const success = document.execCommand('copy');
      input.remove();
      if (success) done(); else toast('复制失败，请手动复制 URL');
    }
  }, [toast]);

  const openDetail = useCallback((category, id) => {
    const item = data.rank?.categories?.[category]?.items?.find(entry => String(entry.id) === String(id));
    if (!item) { toast('未找到这条热榜数据'); return; }
    setDialog({ type: 'detail', item, category });
  }, [data.rank, toast]);

  const upsertRecord = useCallback(record => {
    commitLibrary(upsertLibrary(libraryRef.current, record));
  }, [commitLibrary]);

  const setPending = useCallback((url, pending) => {
    if (pending) pendingRef.current.add(url); else pendingRef.current.delete(url);
    setPendingChecks(new Set(pendingRef.current));
  }, []);

  const checkLibrary = useCallback(async id => {
    const existing = libraryRef.current.find(record => record.id === id);
    if (!existing || pendingRef.current.has(existing.url)) return;
    const record = { ...existing, check: { ...existing.check } };
    setPending(record.url, true);
    toast(`正在检测 ${record.name}…`);
    try {
      await inspectRecord(record, record.kind);
      toast('检测完成');
    } catch (error) {
      record.lastChecked = new Date().toISOString();
      record.check = { state: 'error', message: readFailure(error), ms: null };
      toast('读取受限，已保留源 URL');
    } finally {
      setPending(record.url, false);
      upsertRecord(record);
    }
  }, [setPending, toast, upsertRecord]);

  const checkLive = useCallback(async (url, id = '') => {
    if (pendingRef.current.has(url)) return;
    setPending(url, true);
    const existing = id ? libraryRef.current.find(record => record.id === id) : null;
    const record = existing ? { ...existing, check: { ...existing.check } } : blankRecord(url, '', 'live');
    try {
      await inspectRecord(record, 'live');
      setLiveChecks(previous => ({ ...previous, [url]: { ...record.check, channels: record.channels, channelCount: record.channelCount } }));
      toast(`读取成功${record.channelCount ? ` · ${record.channelCount} 个频道` : ''}`);
    } catch (error) {
      record.lastChecked = new Date().toISOString();
      record.check = { state: 'error', message: readFailure(error), ms: null };
      setLiveChecks(previous => ({ ...previous, [url]: { ...record.check, channels: [], channelCount: 0 } }));
      toast('浏览器读取受限，不代表直播源失效');
    } finally {
      setPending(url, false);
      if (existing) upsertRecord(record);
    }
  }, [setPending, toast, upsertRecord]);

  const removeSource = useCallback(id => {
    const previous = libraryRef.current;
    const next = previous.filter(record => record.id !== id);
    if (next.length === previous.length) return;
    commitLibrary(next);
    toast('已从当前浏览器删除');
  }, [commitLibrary, toast]);

  const exportLibrary = useCallback(() => {
    if (!libraryRef.current.length) return;
    const snapshot = createLibrarySnapshot(libraryRef.current);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tvbox-sources-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`已导出 ${snapshot.sources.length} 个源`);
  }, [toast]);

  const importLibrary = useCallback(async file => {
    try {
      const imported = importLibrarySnapshot(JSON.parse(await file.text()));
      commitLibrary(mergeImportedLibrary(libraryRef.current, imported));
      toast(`已导入 ${imported.length} 个源`);
    } catch (error) { toast(`导入失败：${error.message}`); }
  }, [commitLibrary, toast]);

  const sites = useMemo(() => buildSiteList(data.config, data.smoke, library), [data.config, data.smoke, library]);
  const hasData = Boolean(data.rank || data.config);

  function renderView() {
    if (!hasData) {
      if (initialLoad) return <section className="initial-loading"><span className="loader"></span><p>正在准备你的客厅控制台…</p></section>;
      return <div className="page-view"><EmptyState title="数据载入失败" description="无法读取仓库内的热榜和订阅配置。请检查网络后重试。"><button className="button button-primary" data-action="reload-data" onClick={() => loadData(true)}><Icon name="refresh" />重新载入</button></EmptyState></div>;
    }
    if (route.view === 'rank') return <Rank rank={data.rank} category={route.category} query={rankQuery} availableOnly={availableOnly} onCategory={category => navigate(`#rank/${encodeURIComponent(category)}`)} onQuery={setRankQuery} onAvailableOnly={setAvailableOnly} onReload={() => loadData(true)} onDetail={openDetail} />;
    if (route.view === 'sources') return <Sources sites={sites} smoke={data.smoke} filter={sourceFilter} query={sourceQuery} onFilter={setSourceFilter} onQuery={setSourceQuery} />;
    if (route.view === 'live') return <Live config={data.config} library={library} liveChecks={liveChecks} pendingChecks={pendingChecks} onOpenAdd={kind => setDialog({ type: 'add', kind })} onCheck={checkLive} onCopy={copyText} onQR={url => setDialog({ type: 'qr', url })} onRemove={removeSource} />;
    if (route.view === 'devices') return <Devices />;
    if (route.view === 'library') return <Library config={data.config} library={library} defaultUrl={DEFAULT_URL} onOpenAdd={kind => setDialog({ type: 'add', kind })} onCopy={copyText} onQR={url => setDialog({ type: 'qr', url })} onCheck={checkLibrary} onRemove={removeSource} onExport={exportLibrary} onImport={() => importInput.current?.click()} />;
    return <Home rank={data.rank} config={data.config} sites={sites} onDetail={openDetail} onCopyDefault={() => copyText(DEFAULT_URL)} />;
  }

  return <>
    <a className="skip-link" href="#app" onClick={event => { event.preventDefault(); document.querySelector('#app')?.focus(); }}>跳到主要内容</a>
    <header className="topbar" id="topbar">
      <a className="brand" href="#home" aria-label="tvbox 首页" onClick={event => { event.preventDefault(); navigate('#home'); }}><span className="brand-mark"><Icon name="play" /></span><span className="brand-word"><strong>tv</strong><span>box</span></span></a>
      <nav className="main-nav" aria-label="主要导航" onClick={event => {
        const link = event.target.closest('a[href^="#"]');
        if (!link) return;
        event.preventDefault();
        navigate(link.getAttribute('href'));
      }}>
        <a href="#home" data-nav="home" className={route.view === 'home' ? 'is-active' : ''} aria-current={route.view === 'home' ? 'page' : undefined}><Icon name="home" /><span>首页</span></a>
        <a href="#rank" data-nav="rank" className={route.view === 'rank' ? 'is-active' : ''} aria-current={route.view === 'rank' ? 'page' : undefined}><Icon name="flame" /><span>热榜</span></a>
        <a href="#sources" data-nav="sources" className={route.view === 'sources' ? 'is-active' : ''} aria-current={route.view === 'sources' ? 'page' : undefined}><Icon name="server" /><span>站源</span></a>
        <a href="#live" data-nav="live" className={route.view === 'live' ? 'is-active' : ''} aria-current={route.view === 'live' ? 'page' : undefined}><Icon name="radio" /><span>直播</span></a>
        <a href="#devices" data-nav="devices" className={route.view === 'devices' ? 'is-active' : ''} aria-current={route.view === 'devices' ? 'page' : undefined}><Icon name="tv" /><span>电视</span></a>
        <a href="#library" data-nav="library" className={route.view === 'library' ? 'is-active' : ''} aria-current={route.view === 'library' ? 'page' : undefined}><Icon name="library" /><span>我的订阅</span><span className="nav-count" id="library-count" hidden={!library.length}>{library.length}</span></a>
      </nav>
      <div className="top-actions">
        <span className="data-state" id="data-state"><span className={`status-dot is-${dataState.status}`}></span><span>{dataState.label}</span></span>
        <button className="button button-primary add-source-button" data-action="open-add" onClick={() => setDialog({ type: 'add', kind: 'auto' })}><Icon name="plus" /><span>添加源</span></button>
      </div>
    </header>

    <main id="app" tabIndex={-1} aria-live="polite" onClick={event => {
      const link = event.target.closest('a[href^="#"]');
      if (!link) return;
      const hash = link.getAttribute('href');
      if (hash.length <= 1) return;
      event.preventDefault();
      navigate(hash);
    }}>{renderView()}</main>

    <footer className="footer"><span>数据来自仓库每日更新 · 自定义源仅保存在当前浏览器{configMeta ? ` · build ${configMeta}` : ''}</span><a href="https://github.com/jiusanzhou/tvbox" target="_blank" rel="noreferrer">GitHub<Icon name="external" /></a></footer>

    <DetailDialog detail={dialog?.type === 'detail' ? dialog : null} onClose={() => setDialog(null)} onSearch={(item, category) => { setRankQuery(item.title); setDialog(null); navigate(`#rank/${encodeURIComponent(category)}`); }} />
    <AddDialog open={dialog?.type === 'add'} initialKind={dialog?.kind || 'auto'} onClose={() => setDialog(null)} onSave={upsertRecord} toast={toast} />
    <QRDialog url={dialog?.type === 'qr' ? dialog.url : ''} onClose={() => setDialog(null)} onCopy={copyText} toast={toast} />
    <input ref={importInput} type="file" id="library-import" accept="application/json,.json" hidden onChange={event => { const [file] = event.target.files; if (file) importLibrary(file); event.target.value = ''; }} />
    <div className={`toast${toastMessage ? ' is-visible' : ''}`} id="toast" role="status" aria-live="polite">{toastMessage}</div>
    <noscript><div className="noscript">此控制台需要 JavaScript 才能读取热榜与订阅数据。</div></noscript>
  </>;
}

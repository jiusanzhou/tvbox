import {
  detectSourceKind,
  mergeSiteStatus,
  normaliseLibrary,
  parsePlaylist,
  parseTVBoxConfig,
  validateHttpUrl,
} from './core.mjs?v=4693d762';
import { esc, icon, relativeTime, emptyState } from './ui.mjs?v=b0f135a8';
import { renderHome, renderRank, renderSources, renderLive, renderLibrary, renderRankDetail } from './views.mjs?v=f369fb37';

const DEFAULT_URL = 'https://zoe.im/tvbox/tvbox.json';
const LIBRARY_KEY = 'tvbox.library.v1';
const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
const app = document.querySelector('#app');
const state = {
  rank: null,
  smoke: null,
  config: null,
  sites: [],
  library: readLibrary(),
  liveChecks: {},
  pendingChecks: new Set(),
  defaultUrl: DEFAULT_URL,
  ui: {
    view: 'home', rankCategory: 'series', rankQuery: '', availableOnly: false,
    sourceFilter: 'all', sourceQuery: '',
  },
};
let activeDetail = null;
let toastTimer = null;
let searchTimer = null;

function readLibrary() {
  try { return normaliseLibrary(JSON.parse(localStorage.getItem(LIBRARY_KEY) || '[]')); }
  catch { return []; }
}

function persistLibrary() {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(state.library));
    return true;
  } catch {
    toast('浏览器存储不可用，本次修改仅在当前页面有效');
    return false;
  }
}

function updateLibraryCount() {
  const count = document.querySelector('#library-count');
  count.textContent = String(state.library.length);
  count.hidden = state.library.length === 0;
}

function rebuildSites() {
  const reports = (state.smoke?.results || []).map(report => ({ ...report, generated_at: state.smoke.generated_at }));
  const builtIn = mergeSiteStatus(state.config?.sites || [], reports);
  const custom = state.library.filter(record => record.kind === 'tvbox').flatMap(record => (record.sites || []).map((site, index) => ({
    ...site,
    key: `${record.id}:${site.key || index}`,
    custom: true,
    status: record.check?.state || 'unknown',
    latency: record.check?.ms ?? null,
    hostCount: 0,
    report: record.lastChecked ? {
      ok: record.check?.state === 'ok',
      message: record.check?.message,
      checkedAt: record.lastChecked,
      errors: [],
    } : null,
  })));
  state.sites = [...builtIn, ...custom];
}

async function fetchJSON(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path} · HTTP ${response.status}`);
  return response.json();
}

async function loadData(manual = false) {
  const dataState = document.querySelector('#data-state');
  dataState.innerHTML = '<span class="status-dot is-loading"></span><span>载入中</span>';
  if (manual) toast('正在刷新仓库数据…');
  const results = await Promise.allSettled([
    fetchJSON('./rank/latest.json'),
    fetchJSON('./smoke.json'),
    fetchJSON('./tvbox.json'),
  ]);
  const errors = [];
  if (results[0].status === 'fulfilled') state.rank = results[0].value;
  else errors.push('热榜');
  if (results[1].status === 'fulfilled') state.smoke = results[1].value;
  else errors.push('探活');
  if (results[2].status === 'fulfilled') state.config = results[2].value;
  else errors.push('订阅');
  rebuildSites();
  if (!state.rank && !state.config) {
    app.innerHTML = `<div class="page-view">${emptyState('数据载入失败', '无法读取仓库内的热榜和订阅配置。请检查网络后重试。', `<button class="button button-primary" data-action="reload-data">${icon('refresh')}重新载入</button>`)}</div>`;
    dataState.innerHTML = '<span class="status-dot is-error"></span><span>载入失败</span>';
    return;
  }
  dataState.innerHTML = `<span class="status-dot ${errors.length ? 'is-error' : 'is-ok'}"></span><span>${errors.length ? `${errors.join('、')}不可用` : `更新于 ${esc(relativeTime(state.rank?.generatedAt || state.smoke?.generated_at))}`}</span>`;
  render();
  if (manual) toast(errors.length ? `${errors.join('、')}数据刷新失败，已保留可用数据` : '数据已刷新');
}

function routeFromHash() {
  const [rawView, category] = location.hash.replace(/^#/, '').split('/');
  const view = ['home', 'rank', 'sources', 'live', 'library'].includes(rawView) ? rawView : 'home';
  state.ui.view = view;
  if (view === 'rank' && category) state.ui.rankCategory = decodeURIComponent(category);
}

function render({ preserveFocus = '' } = {}) {
  updateLibraryCount();
  document.querySelectorAll('[data-nav]').forEach(link => {
    const active = link.dataset.nav === state.ui.view;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (!state.rank && !state.config) return;
  try {
    if (state.ui.view === 'rank') app.innerHTML = renderRank(state);
    else if (state.ui.view === 'sources') app.innerHTML = renderSources(state);
    else if (state.ui.view === 'live') app.innerHTML = renderLive(state);
    else if (state.ui.view === 'library') app.innerHTML = renderLibrary(state);
    else app.innerHTML = renderHome(state);
    document.title = state.ui.view === 'home' ? 'tvbox — 你的客厅控制台' : `${({ rank: '热榜', sources: '站源状态', live: '直播', library: '我的订阅' })[state.ui.view]} — tvbox`;
    installImageFallbacks();
    if (preserveFocus) {
      const input = document.getElementById(preserveFocus);
      if (input) {
        input.focus();
        const length = input.value.length;
        input.setSelectionRange?.(length, length);
      }
    }
  } catch (error) {
    console.error('Render failed', error);
    app.innerHTML = `<div class="page-view">${emptyState('页面渲染失败', error.message, `<button class="button button-primary" data-action="reload-data">重新载入</button>`)}</div>`;
  }
}

function installImageFallbacks() {
  app.querySelectorAll('[data-poster]').forEach(image => {
    image.addEventListener('error', () => {
      if (image.dataset.fallback) {
        const fallback = image.dataset.fallback;
        delete image.dataset.fallback;
        image.src = fallback;
      } else image.remove();
    });
  });
  const backdrop = app.querySelector('[data-hero-backdrop]');
  if (backdrop) {
    const loaded = () => backdrop.classList.add('is-loaded');
    if (backdrop.complete && backdrop.naturalWidth) loaded();
    else backdrop.addEventListener('load', loaded, { once: true });
    backdrop.addEventListener('error', () => backdrop.remove(), { once: true });
  }
  const logo = app.querySelector('[data-hero-logo]');
  if (logo) logo.addEventListener('error', () => {
    const title = document.querySelector('#hero-title');
    if (title) { title.hidden = false; title.classList.add('hero-title'); }
    logo.remove();
  }, { once: true });
}

function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('is-visible'), 3200);
}

async function copyText(text, label = '') {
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
    success ? done() : toast('复制失败，请手动复制 URL');
  }
}

function showDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog.open) dialog.showModal();
}

function openAdd(kind = 'auto') {
  const form = document.querySelector('#source-form');
  form.reset();
  document.querySelector('#source-kind').value = kind;
  const message = document.querySelector('#source-message');
  message.className = 'form-message';
  message.textContent = '检测需要目标站点允许浏览器跨域读取；不允许时仍可保存并复制到客户端使用。';
  showDialog('add-dialog');
  setTimeout(() => document.querySelector('#source-url').focus(), 50);
}

function showQR(url) {
  try {
    validateHttpUrl(url);
    if (typeof window.qrcode !== 'function') throw new Error('二维码组件未载入');
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const canvas = document.querySelector('#qr-canvas');
    canvas.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 6, scalable: true });
    const svg = canvas.querySelector('svg');
    if (svg) { svg.style.width = '216px'; svg.style.height = '216px'; }
    document.querySelector('#qr-url').textContent = url;
    document.querySelector('#qr-copy').onclick = () => copyText(url);
    showDialog('qr-dialog');
  } catch (error) { toast(`无法生成二维码：${error.message}`); }
}

function openRankDetail(category, id) {
  const item = state.rank?.categories?.[category]?.items?.find(entry => String(entry.id) === String(id));
  if (!item) return toast('未找到这条热榜数据');
  activeDetail = { item, category };
  document.querySelector('#detail-content').innerHTML = renderRankDetail(item, category);
  showDialog('detail-dialog');
}

async function fetchPreview(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const response = await fetch(url, {
      signal: controller.signal, cache: 'no-store', credentials: 'omit',
      redirect: 'follow', referrerPolicy: 'no-referrer',
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.code = 'http';
      throw error;
    }
    let text;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let received = 0;
      text = '';
      while (received < MAX_PREVIEW_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        text += decoder.decode(value, { stream: true });
        if (received >= MAX_PREVIEW_BYTES) await reader.cancel();
      }
      text += decoder.decode();
    } else {
      text = (await response.text()).slice(0, MAX_PREVIEW_BYTES);
    }
    return { text, ms: Math.round(performance.now() - started), truncated: text.length >= MAX_PREVIEW_BYTES };
  } finally { clearTimeout(timer); }
}

function readFailure(error) {
  if (error?.code === 'http') return `服务器返回 ${error.message}；URL 已保留，可在客户端再次验证。`;
  if (error?.name === 'AbortError') return '浏览器读取超时；可能是网络或跨域限制，不代表源已失效。';
  if (error instanceof TypeError) return '浏览器无法读取（可能是 CORS、混合内容或网络限制）；不代表源已失效。';
  return `${error.message || '内容格式无法识别'}；可尝试直接保存后交给客户端解析。`;
}

function blankRecord(url, name = '', kind = 'tvbox') {
  return {
    id: globalThis.crypto?.randomUUID?.() || `source_${Date.now()}`,
    name: name.trim() || new URL(url).hostname,
    url, kind, addedAt: new Date().toISOString(), lastChecked: '',
    check: { state: 'unknown', message: '尚未检测', ms: null },
    siteCount: 0, liveCount: 0, channelCount: 0, sites: [], lives: [], channels: [],
  };
}

async function inspectRecord(record, preference = 'auto') {
  const preview = await fetchPreview(record.url);
  const kind = detectSourceKind(record.url, preview.text, preference);
  record.kind = kind;
  record.lastChecked = new Date().toISOString();
  if (kind === 'live') {
    const channels = parsePlaylist(preview.text);
    if (!preview.text.trim() && !channels.length) throw new Error('直播列表内容为空');
    record.channels = channels.slice(0, 50);
    record.channelCount = channels.length;
    record.siteCount = 0;
    record.liveCount = 1;
    record.sites = [];
    record.lives = [];
    record.check = {
      state: 'ok', ms: preview.ms,
      message: channels.length ? `读取成功 · 解析到 ${channels.length} 个频道${preview.truncated ? '（前 2 MB）' : ''}` : 'M3U 可读取；未发现绝对地址频道，可能是媒体播放列表',
    };
  } else {
    let data;
    try { data = JSON.parse(preview.text); }
    catch { throw new Error('返回内容不是有效的 TVBox JSON'); }
    const summary = parseTVBoxConfig(data);
    Object.assign(record, summary, { channels: [], channelCount: 0 });
    record.check = {
      state: 'ok', ms: preview.ms,
      message: `读取成功 · ${summary.siteCount} 个站源 · ${summary.liveCount} 个直播入口`,
    };
  }
  return record;
}

function upsertRecord(record) {
  const index = state.library.findIndex(item => item.url === record.url);
  if (index >= 0) {
    record.id = state.library[index].id;
    record.addedAt = state.library[index].addedAt;
    state.library[index] = record;
  } else state.library.unshift(record);
  state.library = normaliseLibrary(state.library);
  persistLibrary();
  rebuildSites();
  updateLibraryCount();
}

async function submitSource(direct = false) {
  const urlInput = document.querySelector('#source-url');
  const nameInput = document.querySelector('#source-name');
  const preference = document.querySelector('#source-kind').value;
  const message = document.querySelector('#source-message');
  const submit = document.querySelector('#check-add-button');
  let url;
  try { url = validateHttpUrl(urlInput.value).href; }
  catch (error) {
    message.className = 'form-message is-error';
    message.textContent = error.message;
    urlInput.focus();
    return;
  }
  const record = blankRecord(url, nameInput.value, preference === 'auto' ? 'tvbox' : preference);
  if (direct) {
    upsertRecord(record);
    document.querySelector('#add-dialog').close();
    toast('已保存，未执行浏览器检测');
    if (state.ui.view === 'library' || state.ui.view === 'sources') render();
    return;
  }
  submit.disabled = true;
  message.className = 'form-message';
  message.textContent = '正在读取并识别源内容…';
  try {
    await inspectRecord(record, preference);
    message.className = 'form-message is-ok';
    message.textContent = record.check.message;
    toast('检测完成，源已保存');
  } catch (error) {
    record.lastChecked = new Date().toISOString();
    record.check = { state: 'error', message: readFailure(error), ms: null };
    message.className = 'form-message is-error';
    message.textContent = record.check.message;
    toast('已保存 URL；浏览器读取受限');
  } finally {
    upsertRecord(record);
    submit.disabled = false;
    setTimeout(() => {
      document.querySelector('#add-dialog').close();
      if (['library', 'sources', 'live'].includes(state.ui.view)) render();
    }, 650);
  }
}

async function checkLibrary(id) {
  const record = state.library.find(item => item.id === id);
  if (!record || state.pendingChecks.has(record.url)) return;
  state.pendingChecks.add(record.url);
  toast(`正在检测 ${record.name}…`);
  try {
    await inspectRecord(record, record.kind);
    toast('检测完成');
  } catch (error) {
    record.lastChecked = new Date().toISOString();
    record.check = { state: 'error', message: readFailure(error), ms: null };
    toast('读取受限，已保留源 URL');
  } finally {
    state.pendingChecks.delete(record.url);
    upsertRecord(record);
    if (['library', 'sources', 'live'].includes(state.ui.view)) render();
  }
}

async function checkLive(url, id = '') {
  if (state.pendingChecks.has(url)) return;
  state.pendingChecks.add(url);
  if (state.ui.view === 'live') render();
  const existing = id ? state.library.find(record => record.id === id) : null;
  const record = existing || blankRecord(url, '', 'live');
  try {
    await inspectRecord(record, 'live');
    state.liveChecks[url] = { ...record.check, channels: record.channels, channelCount: record.channelCount };
    toast(`读取成功${record.channelCount ? ` · ${record.channelCount} 个频道` : ''}`);
  } catch (error) {
    record.lastChecked = new Date().toISOString();
    record.check = { state: 'error', message: readFailure(error), ms: null };
    state.liveChecks[url] = { ...record.check, channels: [], channelCount: 0 };
    toast('浏览器读取受限，不代表直播源失效');
  } finally {
    state.pendingChecks.delete(url);
    if (existing) upsertRecord(record);
    if (state.ui.view === 'live') render();
  }
}

function exportLibrary() {
  if (!state.library.length) return;
  const data = JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), sources: state.library }, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tvbox-sources-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`已导出 ${state.library.length} 个源`);
}

async function importLibrary(file) {
  try {
    const data = JSON.parse(await file.text());
    const imported = normaliseLibrary(Array.isArray(data) ? data : data.sources);
    if (!imported.length) throw new Error('备份中没有有效源');
    const byUrl = new Map(state.library.map(record => [record.url, record]));
    for (const record of imported) byUrl.set(record.url, record);
    state.library = normaliseLibrary([...byUrl.values()]);
    persistLibrary();
    rebuildSites();
    render();
    toast(`已导入 ${imported.length} 个源`);
  } catch (error) { toast(`导入失败：${error.message}`); }
}

const actions = {
  'open-add': button => openAdd(button.dataset.kind || 'auto'),
  'copy-default': () => copyText(DEFAULT_URL),
  'copy-url': button => copyText(button.dataset.url, button.dataset.label),
  'qr-url': button => showQR(button.dataset.url),
  'rank-detail': button => openRankDetail(button.dataset.category, button.dataset.id),
  'rank-category': button => {
    state.ui.rankCategory = button.dataset.category;
    history.replaceState(null, '', `#rank/${encodeURIComponent(button.dataset.category)}`);
    render();
    document.querySelector(`[data-action="rank-category"][data-category="${CSS.escape(button.dataset.category)}"]`)?.focus();
  },
  'source-filter': button => { state.ui.sourceFilter = button.dataset.filter; render(); },
  'toggle-hosts': button => {
    const details = button.closest('.source-card').querySelector('.host-details');
    details.hidden = !details.hidden;
    button.setAttribute('aria-expanded', String(!details.hidden));
  },
  'reload-data': () => loadData(true),
  'search-rank': () => {
    if (!activeDetail) return;
    state.ui.rankQuery = activeDetail.item.title;
    state.ui.rankCategory = activeDetail.category;
    document.querySelector('#detail-dialog').close();
    location.hash = `#rank/${encodeURIComponent(activeDetail.category)}`;
    render();
  },
  'check-library': button => checkLibrary(button.dataset.id),
  'check-live': button => checkLive(button.dataset.url, button.dataset.id || ''),
  'remove-source': button => {
    const before = state.library.length;
    state.library = state.library.filter(record => record.id !== button.dataset.id);
    if (state.library.length !== before) {
      persistLibrary(); rebuildSites(); render(); toast('已从当前浏览器删除');
    }
  },
  'save-direct': () => submitSource(true),
  'export-library': exportLibrary,
  'import-library': () => document.querySelector('#library-import').click(),
};

document.addEventListener('click', event => {
  // In-app hash links replace history instead of pushing: browser back
  // gesture then leaves the site instead of paging through old views
  // (which feels like the page "keeps reloading" on mobile).
  const internalLink = event.target.closest('a[href^="#"]');
  if (internalLink) {
    const hash = internalLink.getAttribute('href');
    if (hash.length > 1) {
      event.preventDefault();
      if (location.hash !== hash) history.replaceState(null, '', hash);
      routeFromHash();
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
  }
  const close = event.target.closest('[data-close-dialog]');
  if (close) { close.closest('dialog')?.close(); return; }
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const action = actions[button.dataset.action];
  if (action) action(button);
});

document.querySelector('#source-form').addEventListener('submit', event => {
  event.preventDefault();
  submitSource(false);
});

document.querySelector('#library-import').addEventListener('change', event => {
  const [file] = event.target.files;
  if (file) importLibrary(file);
  event.target.value = '';
});

document.addEventListener('input', event => {
  if (!['rank-search', 'source-search'].includes(event.target.id)) return;
  clearTimeout(searchTimer);
  const id = event.target.id;
  const value = event.target.value;
  searchTimer = setTimeout(() => {
    if (id === 'rank-search') state.ui.rankQuery = value;
    else state.ui.sourceQuery = value;
    render({ preserveFocus: id });
  }, 120);
});

document.addEventListener('change', event => {
  if (event.target.id === 'available-only') {
    state.ui.availableOnly = event.target.checked;
    render();
  }
});

window.addEventListener('hashchange', () => {
  routeFromHash();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
});

document.querySelectorAll('dialog').forEach(dialog => {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
});

// Directional focus for poster walls: Enter uses native button activation,
// while arrows choose the nearest card in the requested direction.
document.addEventListener('keydown', event => {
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
});

routeFromHash();
updateLibraryCount();
loadData();

import { detectSourceKind, parsePlaylist, parseTVBoxConfig } from '../lib/core.js';

const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

async function fetchPreview(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'follow',
      referrerPolicy: 'no-referrer',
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
  } finally {
    clearTimeout(timer);
  }
}

export function readFailure(error) {
  if (error?.code === 'http') return `服务器返回 ${error.message}；URL 已保留，可在客户端再次验证。`;
  if (error?.name === 'AbortError') return '浏览器读取超时；可能是网络或跨域限制，不代表源已失效。';
  if (error instanceof TypeError) return '浏览器无法读取（可能是 CORS、混合内容或网络限制）；不代表源已失效。';
  return `${error.message || '内容格式无法识别'}；可尝试直接保存后交给客户端解析。`;
}

export function blankRecord(url, name = '', kind = 'tvbox') {
  return {
    id: globalThis.crypto?.randomUUID?.() || `source_${Date.now()}`,
    name: name.trim() || new URL(url).hostname,
    url,
    kind,
    addedAt: new Date().toISOString(),
    lastChecked: '',
    check: { state: 'unknown', message: '尚未检测', ms: null },
    siteCount: 0,
    liveCount: 0,
    channelCount: 0,
    sites: [],
    lives: [],
    channels: [],
  };
}

export async function inspectRecord(record, preference = 'auto') {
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
      state: 'ok',
      ms: preview.ms,
      message: channels.length ? `读取成功 · 解析到 ${channels.length} 个频道${preview.truncated ? '（前 2 MB）' : ''}` : 'M3U 可读取；未发现绝对地址频道，可能是媒体播放列表',
    };
  } else {
    let data;
    try { data = JSON.parse(preview.text); } catch { throw new Error('返回内容不是有效的 TVBox JSON'); }
    const summary = parseTVBoxConfig(data);
    Object.assign(record, summary, { channels: [], channelCount: 0 });
    record.check = {
      state: 'ok',
      ms: preview.ms,
      message: `读取成功 · ${summary.siteCount} 个站源 · ${summary.liveCount} 个直播入口`,
    };
  }
  return record;
}

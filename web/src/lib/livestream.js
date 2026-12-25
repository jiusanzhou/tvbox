// 直播：m3u/txt 解析 + 浏览器直连可播性判定 + 收藏存储。
// 直连版（无代理）：HTTP 与非 HTTP(S) 协议流在 HTTPS 页面必然不可播，判定阶段直接标灰。

const FAVS_KEY = 'tvbox.livefavs.v1';

function attr(line, name) {
  const match = line.match(new RegExp(`${name}="([^"]*)"`));
  return match ? match[1] : '';
}

/** 取 FongMi 多线路串的第一条（`url1#url2` / `url1;http://url2`），前缀非法时返回空。 */
function firstLineUrl(raw) {
  const cut = String(raw || '')
    .split(/;(?=https?:\/\/)/i)[0]
    .split('#')[0]
    .trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(cut)) return '';
  return cut;
}

/**
 * 解析 m3u / FongMi txt 两种直播列表。
 * - m3u：`#EXTINF` 行取频道名与 group-title / tvg-logo 属性，其后第一行是流地址
 * - txt：`组名,#genre#` 行声明分组，`频道名,地址` 行声明频道
 * 返回 [{ name, url, group, logo }]；同一文件的行序保留。
 */
export function parseLivePlaylist(text, cap = 4000) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const channels = [];
  let pending = null;
  let txtGroup = '';
  for (const line of lines) {
    if (line.startsWith('#EXTINF')) {
      const comma = line.indexOf(',');
      pending = {
        name: comma >= 0 ? line.slice(comma + 1).trim() : '',
        group: attr(line, 'group-title'),
        logo: attr(line, 'tvg-logo'),
      };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(line)) {
      push(channels, pending?.name || '', firstLineUrl(line), pending?.group || txtGroup, pending?.logo || '', cap);
      pending = null;
      continue;
    }
    const match = line.match(/^(.+?)[,，](.+)$/);
    if (!match) { pending = null; continue; }
    const name = match[1].trim();
    const rest = match[2].trim();
    if (rest === '#genre#') { txtGroup = name; pending = null; continue; }
    push(channels, name, firstLineUrl(rest), pending?.group || txtGroup, pending?.logo || '', cap);
    pending = null;
  }
  return channels;
}

function push(channels, name, url, group, logo, cap) {
  if (!url || channels.length >= cap) return;
  channels.push({ name: name.trim() || `频道 ${channels.length + 1}`, url, group: group.trim(), logo: logo.trim() });
}

/**
 * 浏览器直连可播性：HTTPS 是硬门槛，再按扩展名选引擎。
 * 返回 { state: 'ok' | 'blocked', engine: 'hls' | 'native' | null, reason }
 */
export function classifyStream(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl || '')); } catch { return { state: 'blocked', engine: null, reason: '地址无效' }; }
  if (url.protocol === 'http:') return { state: 'blocked', engine: null, reason: 'HTTP 流在 HTTPS 页面会被浏览器拦截（混合内容）' };
  if (url.protocol !== 'https:') return { state: 'blocked', engine: null, reason: `浏览器不支持 ${url.protocol.replace(':', '').toUpperCase()} 协议` };
  const path = url.pathname.toLowerCase();
  if (/\.m3u8?$/.test(path)) return { state: 'ok', engine: 'hls', reason: '' };
  if (/\.mp4$/.test(path)) return { state: 'ok', engine: 'native', reason: '' };
  if (/\.(mp3|aac|m4a|ogg)$/.test(path)) return { state: 'ok', engine: 'native', reason: '' };
  if (/\.flv$/.test(path)) return { state: 'blocked', engine: null, reason: 'FLV 直链需要转换器，暂不支持' };
  if (/\.ts$/.test(path)) return { state: 'blocked', engine: null, reason: 'TS 裸流暂不支持' };
  return { state: 'ok', engine: 'hls', reason: '' };
}

export function loadLiveFavs() {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(FAVS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(channel => channel?.url).slice(0, 200) : [];
  } catch { return []; }
}

export function saveLiveFavs(favs) {
  try { globalThis.localStorage?.setItem(FAVS_KEY, JSON.stringify(favs.slice(0, 200))); } catch { /* 隐私模式等场景忽略 */ }
}

/** 收藏以流地址为唯一键：加入或移除，返回新数组。 */
export function toggleLiveFav(favs, channel) {
  if (!channel?.url) return favs;
  if (favs.some(item => item.url === channel.url)) return favs.filter(item => item.url !== channel.url);
  return [{ name: channel.name, url: channel.url, group: channel.group || '', logo: channel.logo || '' }, ...favs].slice(0, 200);
}

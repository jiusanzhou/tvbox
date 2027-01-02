const FONGMI_COMMANDS = new Set(['play', 'pause', 'stop', 'prev', 'next', 'repeat_on', 'repeat_off', 'seek', 'speed']);

async function request(base, path, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, { ...options, headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(options.headers || {}) } });
  if (!response.ok) throw new Error(`设备返回 HTTP ${response.status}`);
  const text = await response.text();
  try { return JSON.parse(text); } catch { return text; }
}

export const fongmiAdapter = {
  id: 'fongmi', name: 'FongMi / NewTV2', ports: Array.from({ length: 22 }, (_, i) => 9978 + i),
  async identify(base) { try { const value = await request(base, '/device'); return { matched: true, name: 'FongMi / TVBox', info: value }; } catch { try { const value = await request(base, '/remote/info'); return { matched: true, name: 'FongMi / TVBox', info: value }; } catch { return { matched: false }; } } },
  async info(base) { return request(base, '/remote/info'); },
  async command(base, type, params = {}) { if (!FONGMI_COMMANDS.has(type)) throw new Error('不支持的播放控制'); return request(base, `/remote?type=${encodeURIComponent(type)}${params.position != null ? `&position=${encodeURIComponent(params.position)}` : ''}`, { method: 'POST', body: '' }); },
  async key(base, key, action = 'press') { return request(base, `/remote/key?key=${encodeURIComponent(key)}&action=${encodeURIComponent(action)}`, { method: 'POST', body: '' }); },
  async addSource(base, url, name = 'tvbox 聚合订阅') { return request(base, '/action', { method: 'POST', body: new URLSearchParams({ do: 'setting', text: url, name }).toString() }); },
};

export const remoteAdapters = [fongmiAdapter];
export function adapterById(id) { return remoteAdapters.find(adapter => adapter.id === id) || fongmiAdapter; }

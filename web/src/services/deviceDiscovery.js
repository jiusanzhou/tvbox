const DEFAULT_PORTS = [9978, 8080, 8899, 9000];

export function parseSubnet(value) {
  const match = String(value || '').trim().match(/^(\d+\.\d+\.\d+)\.(\d+)\/(\d+)$/);
  if (!match) throw new Error('请输入类似 192.168.1.0/24 的局域网网段');
  const [, prefix, start, bits] = match;
  const size = 2 ** (32 - Number(bits));
  if (Number(bits) < 20 || Number(bits) > 30 || size > 1024) throw new Error('仅支持 /20 到 /30 网段');
  const first = Math.max(1, Number(start));
  return Array.from({ length: size }, (_, i) => `${prefix}.${(first + i) % 256}`).slice(0, 1024);
}

async function probe(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 900);
  try {
    const checks = [`${url}/device`, `${url}/remote/info`];
    for (const endpoint of checks) {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, mode: 'cors', cache: 'no-store' });
        if (!response.ok) continue;
        const text = (await response.text()).slice(0, 16000);
        const lower = text.toLowerCase();
        const hit = /tvbox|fongmi|影视仓|catvod|device|playback|android/.test(lower);
        if (hit) return { ok: true, hit: true, status: response.status, title: 'FongMi / TVBox', endpoint };
      } catch { /* try the next signature endpoint */ }
    }
    return { ok: false, hit: false };
  } finally { clearTimeout(timer); }
}

export async function scanDevices(subnet, ports = DEFAULT_PORTS, onProgress) {
  const hosts = parseSubnet(subnet);
  const jobs = hosts.flatMap(host => ports.map(port => ({ host, port, url: `http://${host}:${port}` })));
  const found = [];
  let done = 0;
  const worker = async () => {
    while (jobs.length) {
      const job = jobs.shift();
      const result = await probe(job.url);
      done += 1;
      onProgress?.(done, jobs.length + done);
      if (result.ok && result.hit) found.push({ ...job, ...result, name: result.title || 'TVBox / FongMi 设备' });
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  return found;
}

export async function probeDevice(url) {
  const clean = String(url).trim().replace(/\/$/, '');
  const result = await probe(clean);
  if (!result.ok) throw new Error('设备不可访问，可能是 CORS 或防火墙限制');
  return { url: clean, ...result, name: result.title || 'TVBox / FongMi 设备' };
}

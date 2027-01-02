import { useState } from 'react';
import { Icon, EmptyState } from '../components/Icon.jsx';
import { probeDevice, scanDevices } from '../services/deviceDiscovery.js';
import { RemotePad } from '../components/RemotePad.jsx';
const DEFAULT_SOURCE = 'https://zoe.im/tvbox/tvbox.json';

export function Devices() {
  const [subnet, setSubnet] = useState(localStorage.getItem('tvbox.device.subnet') || '192.168.1.0/24');
  const [manual, setManual] = useState('');
  const [devices, setDevices] = useState([]);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false); const [selected, setSelected] = useState(null);
  const add = device => setDevices(previous => previous.some(item => item.url === device.url) ? previous : [...previous, device]);
  const scan = async () => { setBusy(true); setDevices([]); setProgress(0); setStatus('正在扫描…'); try { localStorage.setItem('tvbox.device.subnet', subnet); const result = await scanDevices(subnet, undefined, (done, total) => setProgress(Math.round(done / total * 100))); result.map(item => ({ ...item, adapter: 'fongmi' })).forEach(add); setStatus(result.length ? `发现 ${result.length} 台设备` : '没有发现可识别设备'); } catch (error) { setStatus(error.message); } finally { setBusy(false); } };
  const addManual = async () => { if (!manual.trim()) return; try { add({ ...(await probeDevice(manual)), adapter: 'fongmi' }); setManual(''); setStatus('设备已添加'); } catch (error) { setStatus(error.message); } };
  return <div className="page-view devices-view"><div className="page-heading"><div><span className="eyebrow">LOCAL DEVICES</span><h1>电视设备</h1><p>扫描局域网中的 TVBox、FongMi 和同源应用，并打开设备管理页面。</p></div><button className="button button-primary" onClick={scan} disabled={busy}><Icon name="search" />{busy ? `扫描中 ${progress}%` : '扫描局域网'}</button></div><div className="device-toolbar"><input value={subnet} onChange={event => setSubnet(event.target.value)} aria-label="局域网网段" placeholder="192.168.1.0/24" /><button className="button button-secondary" onClick={scan} disabled={busy}>开始探测</button><input value={manual} onChange={event => setManual(event.target.value)} aria-label="设备地址" placeholder="http://192.168.1.20:9978" /><button className="button button-ghost" onClick={addManual}>添加地址</button></div><p className="device-status">{status || '支持常见端口 9978、8080、8899、9000。浏览器权限或设备 CORS 可能影响探测结果。'}</p>{devices.length ? <div className="device-grid">{devices.map(device => <article className="device-card" key={device.url}><div className="device-icon"><Icon name="tv" /></div><div><h2>{device.name}</h2><p>{device.url}</p><span className="badge ok">可访问</span></div><div className="device-actions"><button className="button button-secondary" onClick={() => setSelected(selected?.url === device.url ? null : device)}>遥控</button><a className="button button-ghost" href={device.url} target="_blank" rel="noreferrer">打开管理</a></div>{selected?.url === device.url ? <RemotePad device={device} sourceUrl={DEFAULT_SOURCE} onMessage={setStatus} /> : null}</article>)}</div> : <EmptyState title={busy ? '正在寻找设备' : '还没有设备'} description="请确保手机或电脑与电视处于同一 Wi‑Fi，并允许浏览器访问局域网地址。" />}</div>;
}

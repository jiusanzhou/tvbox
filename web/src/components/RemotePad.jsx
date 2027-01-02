import { useState } from 'react';
import { Icon } from './Icon.jsx';
import { adapterById } from '../services/remoteAdapters.js';
export function RemotePad({ device, onMessage, sourceUrl }) {
  const [busy, setBusy] = useState(false); const adapter = adapterById(device.adapter);
  const addSource = async () => { try { await adapter.addSource(device.url, sourceUrl); onMessage?.('订阅已发送到电视'); } catch (e) { onMessage?.(e.message); } };
  const send = async (kind, value) => { setBusy(true); try { if (kind === 'key') await adapter.key(device.url, value); else await adapter.command(device.url, value); onMessage?.('指令已发送'); } catch (e) { onMessage?.(e.message); } finally { setBusy(false); } };
  return <div className="remote-pad" aria-label="电视遥控器"><div className="remote-row"><button disabled={busy} onClick={() => send('command', 'prev')}>上一集</button><button disabled={busy} onClick={() => send('command', 'play')}>播放</button><button disabled={busy} onClick={() => send('command', 'pause')}>暂停</button><button disabled={busy} onClick={() => send('command', 'next')}>下一集</button></div><div className="remote-dpad"><button onClick={() => send('key','up')}>↑</button><button onClick={() => send('key','left')}>←</button><button className="remote-ok" onClick={() => send('key','ok')}>OK</button><button onClick={() => send('key','right')}>→</button><button onClick={() => send('key','down')}>↓</button></div><div className="remote-row"><button onClick={addSource}>一键添加当前订阅</button><button onClick={() => send('key','back')}>返回</button><button onClick={() => send('key','menu')}>菜单</button><button disabled={busy} onClick={() => send('command','stop')}>停止</button></div></div>;
}

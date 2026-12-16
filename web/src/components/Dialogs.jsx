import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { displayName, getRankCategories, validateHttpUrl } from '../lib/core.js';
import { mediaUrl } from '../lib/format.js';
import { blankRecord, inspectRecord, readFailure } from '../services/inspection.js';
import { Badge, Icon } from './Icon.jsx';

function Dialog({ id, className = '', labelledBy, open, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return <dialog ref={ref} className={`dialog ${className}`} id={id} aria-labelledby={labelledBy} onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose} onClick={event => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
  }}>
    <button className="icon-button dialog-close" data-close-dialog aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
    {children}
  </dialog>;
}

export function DetailDialog({ detail, onClose, onSearch }) {
  const item = detail?.item;
  const category = detail?.category;
  const backdrop = mediaUrl(item?.backdropPath, 'w1280');
  const sites = item?.searchSites || [];
  const label = category ? getRankCategories({ categories: { [category]: {} } })[0]?.label : '热榜详情';
  return <Dialog id="detail-dialog" className="detail-dialog" labelledBy="detail-title" open={Boolean(detail)} onClose={onClose}>
    {item ? <div id="detail-content">
      <div className="detail-backdrop">{backdrop ? <img src={backdrop} alt="" onError={event => { event.currentTarget.style.display = 'none'; }} /> : null}<div className="detail-heading"><span className="eyebrow">{label || '热榜详情'} · TOP {item.rank || '—'}</span><h2 id="detail-title">{item.title}</h2><p>{item.originalTitle && item.originalTitle !== item.title ? item.originalTitle : `${item.releaseDate || ''} · ${item.genreTitle || ''}`}</p></div></div>
      <div className="detail-body"><div className="detail-meta">{item.searchable === true ? <Badge status="ok">播放预检通过</Badge> : item.searchable === false ? <Badge status="error">预检未找到</Badge> : <Badge status="unknown">未做播放预检</Badge>}{item.rating ? <span className="badge info">评分 {Number(item.rating).toFixed(1)}</span> : null}{item.releaseDate ? <span className="badge info">{item.releaseDate}</span> : null}{item.genreTitle ? <span className="badge info">{item.genreTitle}</span> : null}</div><p className="detail-description">{item.description || '暂无简介。'}</p>
        {item.directors?.length ? <p className="detail-credit"><strong>导演</strong> · {item.directors.map(person => person.name).join('、')}</p> : null}{item.actors?.length ? <p className="detail-credit"><strong>主演</strong> · {item.actors.slice(0, 8).map(person => person.name).join('、')}</p> : null}
        <p className="detail-credit"><strong>播放预检</strong> · {sites.length ? `命中 ${sites.map(site => displayName(site.name || site.key || site)).join('、')}` : item.searchable == null ? '本次热榜任务未执行采集站搜索，无法据此判断是否可播。' : '未在已预检的采集站中搜索到。'}</p>
        <div className="source-actions"><button className="button button-primary" data-action="search-rank" data-query={item.title} onClick={() => onSearch(item, category)}><Icon name="search" />在热榜中搜索</button><button className="button button-secondary" data-close-dialog onClick={onClose}>关闭</button></div>
      </div>
    </div> : null}
  </Dialog>;
}

const initialMessage = '检测需要目标站点允许浏览器跨域读取；不允许时仍可保存并复制到客户端使用。';

export function AddDialog({ open, initialKind = 'auto', onClose, onSave, toast }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState(initialKind);
  const [message, setMessage] = useState(initialMessage);
  const [messageState, setMessageState] = useState('');
  const [pending, setPending] = useState(false);
  const closeTimer = useRef(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setUrl('');
    setKind(initialKind);
    setMessage(initialMessage);
    setMessageState('');
    setPending(false);
    const timer = setTimeout(() => document.querySelector('#source-url')?.focus(), 50);
    return () => clearTimeout(timer);
  }, [open, initialKind]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  async function submit(direct) {
    let validUrl;
    try { validUrl = validateHttpUrl(url).href; } catch (error) {
      setMessageState('is-error');
      setMessage(error.message);
      document.querySelector('#source-url')?.focus();
      return;
    }
    const record = blankRecord(validUrl, name, kind === 'auto' ? 'tvbox' : kind);
    if (direct) {
      onSave(record);
      onClose();
      toast('已保存，未执行浏览器检测');
      return;
    }
    setPending(true);
    setMessageState('');
    setMessage('正在读取并识别源内容…');
    try {
      await inspectRecord(record, kind);
      setMessageState('is-ok');
      setMessage(record.check.message);
      toast('检测完成，源已保存');
    } catch (error) {
      record.lastChecked = new Date().toISOString();
      record.check = { state: 'error', message: readFailure(error), ms: null };
      setMessageState('is-error');
      setMessage(record.check.message);
      toast('已保存 URL；浏览器读取受限');
    } finally {
      onSave(record);
      setPending(false);
      closeTimer.current = setTimeout(onClose, 650);
    }
  }

  return <Dialog id="add-dialog" className="add-dialog" labelledBy="add-title" open={open} onClose={onClose}>
    <div className="dialog-heading"><span className="eyebrow">PERSONAL LIBRARY</span><h2 id="add-title">添加你的源</h2><p>支持 TVBox JSON、M3U / M3U8 与常见 TXT 直播列表。</p></div>
    <form id="source-form" noValidate onSubmit={event => { event.preventDefault(); submit(false); }}>
      <label>名称 <span className="optional">选填</span><input id="source-name" name="name" autoComplete="off" placeholder="例如：客厅备用订阅" maxLength={60} value={name} onChange={event => setName(event.target.value)} /></label>
      <label>源 URL<input id="source-url" name="url" type="url" inputMode="url" autoComplete="off" placeholder="https://example.com/tvbox.json" required value={url} onChange={event => setUrl(event.target.value)} /></label>
      <label>类型<select id="source-kind" name="kind" value={kind} onChange={event => setKind(event.target.value)}><option value="auto">自动识别</option><option value="tvbox">TVBox 配置</option><option value="live">直播列表</option></select></label>
      <div className={`form-message${messageState ? ` ${messageState}` : ''}`} id="source-message" role="status">{message}</div>
      <div className="dialog-actions"><button type="button" className="button button-secondary" data-action="save-direct" onClick={() => submit(true)}>直接保存</button><button type="submit" className="button button-primary" id="check-add-button" disabled={pending}><Icon name="search" />检测并添加</button></div>
    </form>
  </Dialog>;
}

export function QRDialog({ url, onClose, onCopy, toast }) {
  const svg = useMemo(() => {
    if (!url) return '';
    try {
      validateHttpUrl(url);
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      return qr.createSvgTag({ cellSize: 5, margin: 6, scalable: true });
    } catch (error) {
      queueMicrotask(() => toast(`无法生成二维码：${error.message}`));
      return '';
    }
  }, [url, toast]);

  return <Dialog id="qr-dialog" className="qr-dialog" labelledBy="qr-title" open={Boolean(url)} onClose={onClose}>
    <div className="dialog-heading"><span className="eyebrow">SCAN TO CONNECT</span><h2 id="qr-title">扫码导入</h2></div>
    <div className="qr-canvas" id="qr-canvas" dangerouslySetInnerHTML={{ __html: svg }} />
    <p className="qr-url" id="qr-url">{url}</p>
    <button className="button button-primary" id="qr-copy" onClick={() => onCopy(url)}><Icon name="copy" />复制 URL</button>
  </Dialog>;
}

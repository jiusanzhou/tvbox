import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { classifyStream } from '../lib/livestream.js';
import { hostOf } from '../lib/format.js';
import { Icon } from './Icon.jsx';

const HLS_TIMEOUTS = {
  manifestLoadingTimeOut: 10000,
  manifestLoadingMaxRetry: 2,
  levelLoadingTimeOut: 12000,
  fragLoadingTimeOut: 15000,
};

function errorText(detail) {
  if (/manifest/i.test(detail)) return '直播清单加载失败：源失效、防盗链或跨域限制。';
  if (/frag|level/i.test(detail)) return '直播分片加载失败：源不稳定或已断流。';
  return `拉流失败（${detail}）`;
}

/**
 * 全屏直播播放器（浏览器直连）：m3u8 走 hls.js（Safari 用原生 HLS），
 * mp4/音频直接交给 video 元素；不可播的地址给出原因卡片。
 */
export function LivePlayer({ channel, favourite, onToggleFav, onClose, onPrev, onNext }) {
  const videoRef = useRef(null);
  const shellRef = useRef(null);
  const hlsRef = useRef(null);
  const [status, setStatus] = useState('loading'); // loading | playing | error
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(true);
  const mutedRef = useRef(true);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !channel) return undefined;
    let cancelled = false;
    let hls = null;
    setStatus('loading');
    setError('');
    // 换台沿用观众的选择：只有第一次打开默认静音（保证自动播放），此后保持当前静音偏好
    video.muted = mutedRef.current;
    setMuted(mutedRef.current);
    const cls = classifyStream(channel.url);
    if (cls.state === 'blocked') {
      setStatus('error');
      setError(cls.reason);
      return undefined;
    }
    const onPlaying = () => setStatus('playing');
    const onWait = () => setStatus(current => (current === 'error' ? current : 'loading'));
    const onFail = () => { setStatus('error'); setError('源无法播放（可能已失效或限制跨域）。'); };
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWait);
    video.addEventListener('error', onFail);
    (async () => {
      const nativeHls = video.canPlayType('application/vnd.apple.mpegurl');
      if (cls.engine === 'native' || (cls.engine === 'hls' && nativeHls)) {
        video.src = channel.url;
        video.play().catch(() => {});
        return;
      }
      const { default: Hls } = await import('hls.js');
      if (cancelled) return;
      if (!Hls.isSupported()) { setStatus('error'); setError('当前浏览器不支持 MSE，无法播放。'); return; }
      hls = new Hls(HLS_TIMEOUTS);
      hlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        setStatus('error');
        setError(errorText(String(data.details || 'networkError')));
      });
      hls.loadSource(channel.url);
      hls.attachMedia(video);
      video.play().catch(() => {});
    })();
    return () => {
      cancelled = true;
      if (hls) { hls.destroy(); hlsRef.current = null; }
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWait);
      video.removeEventListener('error', onFail);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [channel?.url]);

  useEffect(() => {
    if (!channel) return undefined;
    const onKey = event => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowUp' && onPrev) onPrev();
      if (event.key === 'ArrowDown' && onNext) onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [channel, onClose, onPrev, onNext]);

  if (!channel) return null;
  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    mutedRef.current = video.muted;
    setMuted(video.muted);
  };
  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else shellRef.current?.requestFullscreen?.().catch(() => {});
  };

  // .view 的入场动画会创建 stacking context，覆盖层必须挂到 body 才能压过固定顶栏
  return createPortal(<div className="live-player" ref={shellRef} role="dialog" aria-modal="true" aria-label={`正在播放 ${channel.name}`} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="live-player-body">
      <header className="live-player-head">
        <div className="live-player-title">
          {channel.logo ? <img src={channel.logo} alt="" loading="lazy" onError={event => { event.currentTarget.style.display = 'none'; }} /> : null}
          <div>
            <h2>{channel.name}</h2>
            <span>{[channel.group, hostOf(channel.url)].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
        <button className="icon-button" data-action="close-player" aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
      </header>
      <div className="live-player-video">
        <video ref={videoRef} playsInline autoPlay controls={false} onClick={toggleMute} />
        {status === 'loading' ? <div className="live-player-status"><Icon name="refresh" /><p>正在拉流…超过 10 秒未出画面多为源慢，可换台试试</p></div> : null}
        {status === 'error' ? <div className="live-player-status is-error"><Icon name="alert" /><p>{error}</p><small>直播源随时可能失效，换一条线路或换台即可。</small></div> : null}
        {status === 'playing' && muted ? <button className="unmute-hint" data-action="unmute" onClick={toggleMute}><Icon name="volume" />点击开启声音</button> : null}
      </div>
      <footer className="live-player-controls">
        <div className="channel-switch">
          <button className="button button-secondary" data-action="prev-channel" onClick={onPrev || undefined} disabled={!onPrev}><Icon name="chevron" className="flip-x" />上一台</button>
          <button className="button button-secondary" data-action="next-channel" onClick={onNext || undefined} disabled={!onNext}>下一台<Icon name="chevron" /></button>
        </div>
        <div className="utility-switch">
          <button className="button button-ghost" data-action="mute" onClick={toggleMute}><Icon name="volume" />{muted ? '已静音' : '有声音'}</button>
          <button className="button button-ghost" data-action="fav-player" onClick={() => onToggleFav(channel)}><Icon name="star" className={favourite ? 'is-fav' : ''} />{favourite ? '已收藏' : '收藏'}</button>
          <button className="button button-ghost" data-action="fullscreen" onClick={fullscreen}><Icon name="expand" />全屏</button>
        </div>
      </footer>
    </div>
  </div>, document.body);
}

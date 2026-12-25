import { useEffect, useState } from 'react';
import { mediaUrl } from '../lib/format.js';

export function PosterCard({ item, category, onDetail }) {
  const image = mediaUrl(item.posterPath || item.backdropPath, 'w342');
  const fallback = mediaUrl(item.backdropPath, 'w342');
  const [src, setSrc] = useState(image);
  useEffect(() => setSrc(image), [image]);
  const searchable = item.searchable;
  const availability = searchable === true ? 'ok' : searchable === false ? 'missing' : 'unknown';
  const availabilityLabel = searchable === true ? '播放预检通过' : searchable === false ? '播放预检未找到' : '未做播放预检';

  return <button className="poster-card" data-action="rank-detail" data-category={category} data-id={item.id} aria-label={`查看 ${item.title} 详情`} onClick={() => onDetail(category, item.id)}>
    <span className="poster-art">
      <span className="poster-fallback">{item.title}</span>
      {src ? <img src={src} alt="" loading="lazy" data-poster data-fallback={fallback && fallback !== src ? fallback : undefined} onError={() => {
        if (fallback && fallback !== src) setSrc(fallback);
        else setSrc('');
      }} /> : null}
      <span className="poster-rank">{item.rank ?? '—'}</span>
      <span className={`poster-availability is-${availability}`} title={availabilityLabel}></span>
    </span>
    <span className="poster-info">
      <span className="poster-title">{item.title}</span>
      <span className="poster-meta"><span>{item.genreTitle || item.releaseDate || '影视作品'}</span>{item.rating ? <span className="rating">{Number(item.rating).toFixed(1)}</span> : null}</span>
    </span>
  </button>;
}

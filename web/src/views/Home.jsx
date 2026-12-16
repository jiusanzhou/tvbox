import { useState } from 'react';
import { filterRankItems, getRankCategories } from '../lib/core.js';
import { mediaUrl } from '../lib/format.js';
import { EmptyState, Icon } from '../components/Icon.jsx';
import { PosterCard } from '../components/PosterCard.jsx';
import { SourceCard } from '../components/SourceCard.jsx';

function Hero({ item, category, rank, config, onDetail, onCopyDefault }) {
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const backdrop = mediaUrl(item.backdropPath, 'original');
  const logo = mediaUrl(item.logoPath, 'w500');
  const categories = getRankCategories(rank);

  return <section className="hero" aria-labelledby="hero-title">
    {backdrop && !backdropFailed ? <img className={`hero-backdrop${backdropLoaded ? ' is-loaded' : ''}`} src={backdrop} alt="" data-hero-backdrop onLoad={() => setBackdropLoaded(true)} onError={() => setBackdropFailed(true)} /> : null}
    <div className="hero-content">
      <div className="hero-kicker"><span className="rank-pill">TOP {item.rank || 1}</span><span>{categories.find(entry => entry.key === category)?.label || '今日热榜'}</span></div>
      {logo && !logoFailed ? <><img className="hero-logo" src={logo} alt={item.title} data-hero-logo onError={() => setLogoFailed(true)} /><h1 id="hero-title" hidden>{item.title}</h1></> : <h1 className="hero-title" id="hero-title">{item.title}</h1>}
      <div className="hero-meta">{item.rating ? <span className="rating">{Number(item.rating).toFixed(1)}</span> : null}<span>{item.releaseDate || '近期'}</span><span>{item.genreTitle || '影视'}</span><span>{item.originalTitle && item.originalTitle !== item.title ? item.originalTitle : ''}</span></div>
      <p className="hero-description">{item.description || '今日热门影视作品，详情与播放预检状态一目了然。'}</p>
      <div className="hero-actions"><button className="button button-light" data-action="rank-detail" data-category={category} data-id={item.id} onClick={() => onDetail(category, item.id)}><Icon name="info" />查看详情</button><button className="button button-secondary" data-action="copy-default" onClick={onCopyDefault}><Icon name="copy" />复制订阅</button></div>
    </div>
    <div className="hero-facts"><div className="hero-fact"><strong>{config?.sites?.length || 0}</strong><span>收录站源</span></div><div className="hero-fact"><strong>{config?.lives?.length || 0}</strong><span>直播入口</span></div><div className="hero-fact"><strong>{rank?.date || '每日'}</strong><span>热榜更新</span></div></div>
  </section>;
}

export function Home({ rank, config, sites, onDetail, onCopyDefault }) {
  const categories = getRankCategories(rank);
  const featuredCategory = categories.find(entry => rank.categories[entry.key]?.items?.some(item => item.backdropPath))?.key || categories[0]?.key;
  const featured = rank?.categories?.[featuredCategory]?.items?.find(item => item.backdropPath) || rank?.categories?.[featuredCategory]?.items?.[0];
  if (!featured) return <div className="page-view"><EmptyState title="热榜暂不可用" description="仓库还没有生成热榜数据，请稍后刷新。" /></div>;

  return <div className="view home-view">
    <Hero key={`${featuredCategory}:${featured.id}`} item={featured} category={featuredCategory} rank={rank} config={config} onDetail={onDetail} onCopyDefault={onCopyDefault} />
    {categories.map(({ key, label, count }) => {
      const items = filterRankItems(rank, key).slice(0, 12);
      if (!items.length) return null;
      return <section className="home-section" data-category={key} key={key}>
        <div className="section-heading"><div><h2>{label}</h2><p>{count} 部作品 · {rank.date} · 支持方向键浏览</p></div><a className="section-link" href={`#rank/${encodeURIComponent(key)}`}>查看全部<Icon name="chevron" /></a></div>
        <div className="rail" aria-label={label}>{items.map(item => <PosterCard key={item.id} item={item} category={key} onDetail={onDetail} />)}</div>
      </section>;
    })}
    <section className="home-section"><div className="section-heading"><div><h2>源状态速览</h2><p>仓库定时探活，与浏览器即时检测分开显示</p></div><a className="section-link" href="#sources">全部站源<Icon name="chevron" /></a></div><div className="rail" style={{ gridAutoColumns: 'clamp(300px,32vw,500px)' }}>{sites.slice(0, 6).map(site => <SourceCard key={site.key} site={site} />)}</div></section>
  </div>;
}

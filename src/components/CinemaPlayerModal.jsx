import React, { useEffect, useState } from 'react';
import {
  X,
  Maximize2,
  Minimize2,
  Bookmark,
  BookmarkCheck,
  ShieldCheck,
  Info,
  Trash2,
  Heart,
  Bell,
  BellRing,
  VolumeX,
} from 'lucide-react';
import { getSectionLabel, getSubSectionLabel } from '../lib/i18n';

function getEmbedSrc(item) {
  if (item.platform === 'dailymotion') {
    return `https://geo.dailymotion.com/player.html?video=${encodeURIComponent(item.externalId)}`;
  }
  return `https://www.youtube.com/embed/${encodeURIComponent(
    item.externalId
  )}?autoplay=1&rel=0&modestbranding=1&hl=ar&cc_lang_pref=ar&cc_load_policy=1`;
}

export function CinemaPlayerModal({
  item,
  relatedItems,
  t,
  lang,
  isFavorite,
  isLiked,
  likesCount = 0,
  isSubscribed,
  onClose,
  onSelectItem,
  onToggleFavorite,
  onToggleLike,
  onSubscribeChannel,
  onDeleteUserMedia,
}) {
  const [theaterMode, setTheaterMode] = useState(false);
  const [subBusy, setSubBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!item) return null;

  const title = lang === 'ar' ? item.titleAr : item.titleEn || item.titleAr;
  const description =
    lang === 'ar' ? item.descriptionAr : item.descriptionEn || item.descriptionAr;

  const handleSub = async () => {
    if (!onSubscribeChannel || subBusy) return;
    setSubBusy(true);
    try {
      await onSubscribeChannel(item);
    } finally {
      setSubBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`player-modal ${theaterMode ? 'theater' : ''}`}>
        <div className="player-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="meta-chip gold">
              {item.platform === 'dailymotion' ? 'Dailymotion' : 'YouTube'}
            </span>
            {item.musicFree && (
              <span className="meta-chip emerald">
                <VolumeX size={13} />
                <span>{t.musicFreeShort}</span>
              </span>
            )}
            <span className="player-topbar-title">{title}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 34, padding: '0 12px', fontSize: '0.8rem' }}
              onClick={() => setTheaterMode((prev) => !prev)}
            >
              {theaterMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              <span className="hide-mobile">{theaterMode ? t.exitTheater : t.theaterMode}</span>
            </button>

            <button
              type="button"
              id="btn-close-player"
              className="btn btn-secondary btn-icon-only"
              style={{ width: 34, height: 34 }}
              onClick={onClose}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="player-layout">
          <div className="player-stage">
            <div className="video-frame-wrapper">
              <iframe
                key={`${item.platform}-${item.externalId}`}
                src={getEmbedSrc(item)}
                title={title}
                className="video-iframe"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>

            <div className="player-details">
              <div className="hero-meta-row" style={{ marginBottom: 8 }}>
                <span className="meta-chip gold">{getSectionLabel(item.section, t)}</span>
                <span className="meta-chip emerald">{getSubSectionLabel(item.subSection, t)}</span>
                {item.scholarOrChannel && (
                  <span className="meta-chip">{item.scholarOrChannel}</span>
                )}
              </div>

              <h2 className="player-heading">{title}</h2>

              <div className="player-actions-bar">
                <button
                  type="button"
                  id="player-like-btn"
                  className={`btn ${isLiked ? 'btn-like-active' : 'btn-secondary'}`}
                  onClick={() => onToggleLike && onToggleLike(item)}
                >
                  <Heart size={17} fill={isLiked ? 'currentColor' : 'none'} />
                  <span>
                    {isLiked ? t.likedBtn : t.likeBtn} {likesCount > 0 ? `(${likesCount})` : ''}
                  </span>
                </button>

                {item.platform === 'youtube' && onSubscribeChannel && (
                  <button
                    type="button"
                    id="player-subscribe-btn"
                    className={`btn ${isSubscribed ? 'btn-emerald' : 'btn-primary'}`}
                    disabled={subBusy}
                    onClick={handleSub}
                  >
                    {isSubscribed ? <BellRing size={17} /> : <Bell size={17} />}
                    <span>{isSubscribed ? t.subscribedBtn : t.subscribeBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`btn ${isFavorite ? 'btn-emerald' : 'btn-secondary'}`}
                  onClick={() => onToggleFavorite(item)}
                >
                  {isFavorite ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
                  <span>{isFavorite ? t.inMyList : t.addToList}</span>
                </button>

                {item.isUserMedia && onDeleteUserMedia && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ color: '#F87171' }}
                    onClick={() => {
                      onDeleteUserMedia(item);
                      onClose();
                    }}
                  >
                    <Trash2 size={16} />
                    <span>{t.deleteMyVideo}</span>
                  </button>
                )}
              </div>

              {description && <p className="player-desc">{description}</p>}

              <div className="player-note">
                <ShieldCheck size={15} style={{ color: 'var(--emerald-bright)', flexShrink: 0 }} />
                <span>{t.inAppPlaybackNote}</span>
              </div>
              <div className="player-note" style={{ marginTop: 6 }}>
                <Info size={14} style={{ flexShrink: 0 }} />
                <span>{t.embedFallbackHint}</span>
              </div>
            </div>
          </div>

          {!theaterMode && (
            <aside className="up-next-sidebar">
              <div className="up-next-title">{t.upNext}</div>
              <div className="up-next-list">
                {relatedItems.map((rel) => {
                  const relTitle = lang === 'ar' ? rel.titleAr : rel.titleEn || rel.titleAr;
                  const fallback =
                    rel.section === 'kids' ? '/images/kids-banner.jpg' : '/images/hero-cinema.jpg';
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      className="up-next-item"
                      onClick={() => onSelectItem(rel)}
                    >
                      <img
                        src={rel.thumbnailUrl || fallback}
                        alt={relTitle}
                        className="up-next-thumb"
                        onError={(e) => {
                          e.currentTarget.src = fallback;
                        }}
                      />
                      <div className="up-next-info">
                        <h4>{relTitle}</h4>
                        <span>
                          {rel.scholarOrChannel || 'YouTube'} •{' '}
                          {getSubSectionLabel(rel.subSection, t)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

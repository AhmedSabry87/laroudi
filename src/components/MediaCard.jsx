import React, { useState } from 'react';
import {
  Play,
  Bookmark,
  BookmarkCheck,
  Trash2,
  Heart,
  Bell,
  BellRing,
  VolumeX,
  ListVideo,
  BadgeCheck,
} from 'lucide-react';
import { getSectionLabel, getSubSectionLabel } from '../lib/i18n';

export function MediaCard({
  item,
  t,
  lang,
  scholars,
  isFavorite,
  isLiked,
  likesCount = 0,
  isSubscribed,
  onPlay,
  onToggleFavorite,
  onToggleLike,
  onSubscribeChannel,
  onDeleteUserMedia,
}) {
  const fallbackImg =
    item.section === 'kids' ? '/images/kids-banner.jpg' : '/images/hero-cinema.jpg';
  const [imgSrc, setImgSrc] = useState(item.thumbnailUrl || fallbackImg);
  const [subBusy, setSubBusy] = useState(false);

  const title = lang === 'ar' ? item.titleAr : item.titleEn || item.titleAr;

  const handleSubClick = async (e) => {
    e.stopPropagation();
    if (!onSubscribeChannel || subBusy) return;
    setSubBusy(true);
    try {
      await onSubscribeChannel(item);
    } finally {
      setSubBusy(false);
    }
  };

  return (
    <article
      className={`media-card card-enter ${item.isPlaylist ? 'media-card-playlist' : ''}`}
      tabIndex={0}
      role="button"
      onClick={() => onPlay(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay(item);
        }
      }}
    >
      <div className="card-thumb-wrap">
        <img
          src={imgSrc}
          alt={title}
          className="card-thumb"
          loading="lazy"
          onError={() => {
            if (imgSrc !== fallbackImg) setImgSrc(fallbackImg);
          }}
        />

        <div className="card-play-overlay">
          <div className="play-circle" aria-hidden="true">
            {item.isPlaylist ? <ListVideo size={22} /> : <Play size={22} fill="currentColor" />}
          </div>
        </div>

        <div className="card-badges-top">
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {item.musicFree && (
              <span className="source-badge music-free-pill" title={t.musicFreeBadge}>
                <VolumeX size={11} />
                <span>{t.musicFreeShort}</span>
              </span>
            )}
          </div>

          <button
            type="button"
            className={`fav-btn-card ${isFavorite ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(item);
            }}
            aria-label={isFavorite ? t.inMyList : t.addToList}
            title={isFavorite ? t.inMyList : t.addToList}
          >
            {isFavorite ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
          </button>
        </div>

        {item.isPlaylist ? (
          <span className="playlist-thumb-badge">
            <ListVideo size={14} />
            <span>{item.playlistCountLabel || t.playlistBadge}</span>
          </span>
        ) : (
          item.durationLabel && <span className="duration-badge">{item.durationLabel}</span>
        )}
      </div>

      <div className="card-body">
        <div className="card-tags">
          <span className="tiny-tag">{getSectionLabel(item.section, t)}</span>
          <span className="tiny-tag sub">{getSubSectionLabel(item.subSection, t, scholars)}</span>
          {item.isPlaylist && (
            <span className="tiny-tag playlist-tag">
              <ListVideo size={11} />
              <span>{t.playlistBadge}</span>
            </span>
          )}
          {item.isOfficialChannel && (
            <span className="tiny-tag official-tag">
              <BadgeCheck size={11} />
              <span>{t.officialChannelBadge}</span>
            </span>
          )}
          {item.language && !item.isPlaylist && (
            <span className="tiny-tag">{item.language === 'en' ? 'EN' : 'عربي'}</span>
          )}
        </div>

        <h3 className="card-title">{title}</h3>

        <div className="card-channel">
          <span className="channel-name-truncate">
            {item.scholarOrChannel || 'YouTube'}
          </span>
          {item.isUserMedia && onDeleteUserMedia && (
            <button
              type="button"
              className="btn btn-icon-only"
              style={{ width: 26, height: 26, color: '#F87171' }}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteUserMedia(item);
              }}
              title={t.deleteMyVideo}
              aria-label={t.deleteMyVideo}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>

        {/* Social Actions: Like + Subscribe */}
        <div className="card-social-bar" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`social-pill-btn like ${isLiked ? 'active' : ''}`}
            onClick={() => onToggleLike && onToggleLike(item)}
            aria-label={t.likeBtn}
          >
            <Heart size={14} fill={isLiked ? 'currentColor' : 'none'} />
            <span>{likesCount > 0 ? likesCount : t.likeBtn}</span>
          </button>

          {item.platform === 'youtube' && onSubscribeChannel && (
            <button
              type="button"
              className={`social-pill-btn sub ${isSubscribed ? 'active' : ''}`}
              disabled={subBusy}
              onClick={handleSubClick}
              title={t.subscribeTooltip}
              aria-label={isSubscribed ? t.subscribedBtn : t.subscribeBtn}
            >
              {isSubscribed ? <BellRing size={13} /> : <Bell size={13} />}
              <span>{isSubscribed ? t.subscribedBtn : t.subscribeBtn}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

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
  ListVideo,
  ChevronRight,
  ChevronLeft,
  Loader2,
  BadgeCheck,
} from 'lucide-react';
import { getSectionLabel, getSubSectionLabel } from '../lib/i18n';

function getEmbedSrc(target) {
  if (target.platform === 'archive') {
    return `https://archive.org/embed/${encodeURIComponent(target.externalId)}`;
  }
  if (target.platform === 'dailymotion') {
    return `https://geo.dailymotion.com/player.html?video=${encodeURIComponent(target.externalId)}`;
  }
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    hl: 'ar',
    cc_lang_pref: 'ar',
    cc_load_policy: '1',
    enablejsapi: '1',
  });
  if (target.playlistId) {
    params.set('list', target.playlistId);
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    target.externalId
  )}?${params.toString()}`;
}

export function CinemaPlayerModal({
  item,
  relatedItems,
  t,
  lang,
  scholars,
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
  const [activeItem, setActiveItem] = useState(item);
  const [playlistEpisodes, setPlaylistEpisodes] = useState([]);
  const [playlistTitle, setPlaylistTitle] = useState(item?.playlistTitle || item?.titleAr || '');
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [archiveFiles, setArchiveFiles] = useState([]);
  const [selectedArchiveUrl, setSelectedArchiveUrl] = useState('');
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  const [autoNext, setAutoNext] = useState(true);
  const [copiedShare, setCopiedShare] = useState(false);
  const videoRef = React.useRef(null);
  const iframeRef = React.useRef(null);
  const playerWrapperRef = React.useRef(null);

  useEffect(() => {
    setActiveItem(item);
    setPlaylistEpisodes([]);
    setPlaylistTitle(item?.playlistTitle || item?.titleAr || '');

    if (!item?.playlistId) {
      setLoadingPlaylist(false);
      return;
    }

    const controller = new AbortController();
    setLoadingPlaylist(true);
    fetch(
      `/api/playlist/${encodeURIComponent(item.playlistId)}?v=${encodeURIComponent(
        item.externalId || ''
      )}`,
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.items) || data.items.length === 0) return;
        const resolvedTitle = data.title || item.playlistTitle || item.titleAr || '';
        setPlaylistTitle(resolvedTitle);
        const normalized = data.items.map((ep, idx) => ({
          ...ep,
          section: item.section,
          subSection: item.subSection,
          isOfficialChannel: Boolean(item.isOfficialChannel || ep.isOfficialChannel),
          playlistId: item.playlistId,
          playlistTitle: resolvedTitle,
          episodeIndex: ep.episodeIndex || idx + 1,
        }));
        setPlaylistEpisodes(normalized);
        if (item.isPlaylist) {
          const match = normalized.find((ep) => ep.externalId === item.externalId);
          setActiveItem(match || normalized[0]);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          console.error('Playlist load error:', err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingPlaylist(false);
        }
      });

    return () => controller.abort();
  }, [item?.id, item?.playlistId, item?.externalId]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!item || !activeItem) return null;

  const isPlaylistMode = Boolean(item.playlistId);
  const title = lang === 'ar' ? activeItem.titleAr : activeItem.titleEn || activeItem.titleAr;
  const description =
    lang === 'ar'
      ? activeItem.descriptionAr
      : activeItem.descriptionEn || activeItem.descriptionAr;

  const currentEpIndex = isPlaylistMode
    ? playlistEpisodes.findIndex((ep) => ep.externalId === activeItem.externalId)
    : -1;

  const handlePrevEp = () => {
    if (currentEpIndex > 0) {
      setActiveItem(playlistEpisodes[currentEpIndex - 1]);
    }
  };

  const handleNextEp = () => {
    if (currentEpIndex >= 0 && currentEpIndex < playlistEpisodes.length - 1) {
      setActiveItem(playlistEpisodes[currentEpIndex + 1]);
    }
  };

  const handleSub = async () => {
    if (!onSubscribeChannel || subBusy) return;
    setSubBusy(true);
    try {
      await onSubscribeChannel(activeItem);
    } finally {
      setSubBusy(false);
    }
  };

  const PrevIcon = lang === 'ar' ? ChevronRight : ChevronLeft;
  const NextIcon = lang === 'ar' ? ChevronLeft : ChevronRight;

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
              {activeItem.platform === 'dailymotion' ? 'Dailymotion' : 'YouTube'}
            </span>
            {isPlaylistMode && (
              <span className="meta-chip gold">
                <ListVideo size={13} />
                <span>{t.playlistBadge}</span>
              </span>
            )}
            {activeItem.musicFree && (
              <span className="meta-chip emerald">
                <VolumeX size={13} />
                <span>{t.musicFreeShort}</span>
              </span>
            )}
            <span className="player-topbar-title">{title}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              id="btn-theater-toggle"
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
            <div className="video-frame-wrapper" ref={playerWrapperRef}>
              {activeItem.platform === 'archive' && selectedArchiveUrl ? (
                <video
                  ref={videoRef}
                  key={selectedArchiveUrl}
                  src={selectedArchiveUrl}
                  controls
                  autoPlay
                  playsInline
                  className="video-iframe"
                  onEnded={() => {
                    if (autoNext && isPlaylistMode && currentEpIndex < playlistEpisodes.length - 1) {
                      handleNextEp();
                    }
                  }}
                />
              ) : (
                <iframe
                  ref={iframeRef}
                  key={`${activeItem.platform}-${activeItem.externalId}-${activeItem.playlistId || ''}`}
                  src={getEmbedSrc(activeItem)}
                  title={title}
                  className="video-iframe"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              )}
            </div>

            <div className="video-pro-controls">
              <div className="video-pro-group">
                {activeItem.platform === 'archive' && selectedArchiveUrl && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary video-ctrl-pill"
                      onClick={() => {
                        if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
                      }}
                    >
                      -10s
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary video-ctrl-pill"
                      onClick={() => {
                        if (videoRef.current) videoRef.current.currentTime += 10;
                      }}
                    >
                      +10s
                    </button>
                  </>
                )}

                <select
                  className="filter-select video-ctrl-select"
                  value={playbackSpeed}
                  onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                  aria-label={lang === 'ar' ? 'سرعة التشغيل' : 'Playback speed'}
                >
                  {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}x
                    </option>
                  ))}
                </select>

                {activeItem.platform === 'archive' && archiveFiles.length > 0 && (
                  <select
                    className="filter-select video-ctrl-select"
                    value={selectedArchiveUrl}
                    onChange={(e) => setSelectedArchiveUrl(e.target.value)}
                    aria-label={lang === 'ar' ? 'الجودة' : 'Quality'}
                  >
                    {archiveFiles.map((f, i) => (
                      <option key={`${f.url}-${i}`} value={f.url}>
                        {f.label} {f.sizeMb ? `(${f.sizeMb}MB)` : ''}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  className="filter-select video-ctrl-select"
                  value={sleepMinutes}
                  onChange={(e) => setSleepMinutes(Number(e.target.value))}
                  aria-label={lang === 'ar' ? 'مؤقت النوم' : 'Sleep timer'}
                >
                  <option value={0}>{lang === 'ar' ? 'مؤقت: إيقاف' : 'Timer: Off'}</option>
                  <option value={15}>15 {lang === 'ar' ? 'د' : 'min'}</option>
                  <option value={30}>30 {lang === 'ar' ? 'د' : 'min'}</option>
                  <option value={60}>60 {lang === 'ar' ? 'د' : 'min'}</option>
                </select>
              </div>

              <div className="video-pro-group">
                {isPlaylistMode && (
                  <button
                    type="button"
                    className={`btn video-ctrl-pill ${autoNext ? 'btn-emerald' : 'btn-secondary'}`}
                    onClick={() => setAutoNext((v) => !v)}
                  >
                    {lang === 'ar' ? 'تشغيل تلقائي' : 'Auto-next'}
                  </button>
                )}

                {activeItem.platform === 'archive' && selectedArchiveUrl && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary video-ctrl-pill"
                      onClick={() => {
                        if (videoRef.current?.requestPictureInPicture) {
                          videoRef.current.requestPictureInPicture().catch(() => {});
                        }
                      }}
                    >
                      PiP
                    </button>
                    <a
                      href={selectedArchiveUrl}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary video-ctrl-pill"
                    >
                      {lang === 'ar' ? 'تحميل' : 'Download'}
                    </a>
                  </>
                )}

                <button
                  type="button"
                  className="btn btn-secondary video-ctrl-pill"
                  onClick={() => {
                    const el = playerWrapperRef.current;
                    if (el?.requestFullscreen) el.requestFullscreen().catch(() => {});
                  }}
                >
                  {lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary video-ctrl-pill"
                  onClick={() => {
                    const shareUrl =
                      activeItem.platform === 'archive'
                        ? `https://archive.org/details/${encodeURIComponent(activeItem.externalId)}`
                        : `https://www.youtube.com/watch?v=${encodeURIComponent(activeItem.externalId)}`;
                    navigator.clipboard?.writeText(shareUrl).then(() => {
                      setCopiedShare(true);
                      setTimeout(() => setCopiedShare(false), 1800);
                    }).catch(() => {});
                  }}
                >
                  {copiedShare ? (lang === 'ar' ? 'تم النسخ ✓' : 'Copied ✓') : lang === 'ar' ? 'مشاركة' : 'Share'}
                </button>
              </div>
            </div>

            <div className="player-details">
              <div className="hero-meta-row" style={{ marginBottom: 8 }}>
                <span className="meta-chip gold">{getSectionLabel(activeItem.section, t)}</span>
                <span className="meta-chip emerald">
                  {getSubSectionLabel(activeItem.subSection, t, scholars)}
                </span>
                {activeItem.isOfficialChannel && (
                  <span className="meta-chip emerald">
                    <BadgeCheck size={13} />
                    <span>{t.officialChannelBadge}</span>
                  </span>
                )}
                {activeItem.scholarOrChannel && (
                  <span className="meta-chip">{activeItem.scholarOrChannel}</span>
                )}
              </div>

              <h2 className="player-heading">{title}</h2>

              <div className="player-actions-bar">
                <button
                  type="button"
                  id="player-like-btn"
                  className={`btn ${isLiked ? 'btn-like-active' : 'btn-secondary'}`}
                  onClick={() => onToggleLike && onToggleLike(activeItem)}
                >
                  <Heart size={17} fill={isLiked ? 'currentColor' : 'none'} />
                  <span>
                    {isLiked ? t.likedBtn : t.likeBtn} {likesCount > 0 ? `(${likesCount})` : ''}
                  </span>
                </button>

                {activeItem.platform === 'youtube' && onSubscribeChannel && (
                  <button
                    type="button"
                    id="player-subscribe-btn"
                    className={`btn ${isSubscribed ? 'btn-emerald' : 'btn-primary'}`}
                    disabled={subBusy}
                    title={t.subscribeTooltip}
                    onClick={handleSub}
                  >
                    {isSubscribed ? <BellRing size={17} /> : <Bell size={17} />}
                    <span>{isSubscribed ? t.subscribedBtn : t.subscribeBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`btn ${isFavorite ? 'btn-emerald' : 'btn-secondary'}`}
                  onClick={() => onToggleFavorite(activeItem)}
                >
                  {isFavorite ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
                  <span>{isFavorite ? t.inMyList : t.addToList}</span>
                </button>

                {activeItem.isUserMedia && onDeleteUserMedia && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ color: '#F87171' }}
                    onClick={() => {
                      onDeleteUserMedia(activeItem);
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
              {isPlaylistMode ? (
                <>
                  <div className="playlist-sidebar-header">
                    <div className="playlist-sidebar-title-row">
                      <span className="up-next-title playlist-title-flex">
                        <ListVideo size={16} />
                        <span>{t.playlistEpisodesTitle}</span>
                      </span>
                      {playlistEpisodes.length > 0 && (
                        <span className="playlist-counter-badge">
                          {currentEpIndex >= 0 ? `${currentEpIndex + 1} / ` : ''}
                          {playlistEpisodes.length}
                        </span>
                      )}
                    </div>
                    {playlistTitle && (
                      <div className="playlist-sidebar-subtitle">{playlistTitle}</div>
                    )}
                    {playlistEpisodes.length > 1 && (
                      <div className="playlist-nav-row">
                        <button
                          type="button"
                          className="btn btn-secondary playlist-nav-btn"
                          disabled={currentEpIndex <= 0}
                          onClick={handlePrevEp}
                        >
                          <PrevIcon size={15} />
                          <span>{t.prevEpisode}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary playlist-nav-btn"
                          disabled={
                            currentEpIndex < 0 || currentEpIndex >= playlistEpisodes.length - 1
                          }
                          onClick={handleNextEp}
                        >
                          <span>{t.nextEpisode}</span>
                          <NextIcon size={15} />
                        </button>
                      </div>
                    )}
                  </div>

                  {loadingPlaylist ? (
                    <div className="playlist-loading-state">
                      <Loader2 size={20} className="spin-icon" />
                      <span>{t.loadingPlaylist}</span>
                    </div>
                  ) : playlistEpisodes.length > 0 ? (
                    <div className="up-next-list">
                      {playlistEpisodes.map((ep, idx) => {
                        const isActive = ep.externalId === activeItem.externalId;
                        const epTitle = lang === 'ar' ? ep.titleAr : ep.titleEn || ep.titleAr;
                        const fallback =
                          ep.section === 'kids'
                            ? '/images/kids-banner.jpg'
                            : '/images/hero-cinema.jpg';
                        return (
                          <button
                            key={`${ep.externalId}-${idx}`}
                            type="button"
                            className={`up-next-item ${isActive ? 'active' : ''}`}
                            onClick={() => setActiveItem(ep)}
                          >
                            <div className="up-next-thumb-wrap">
                              <img
                                src={ep.thumbnailUrl || fallback}
                                alt={epTitle}
                                className="up-next-thumb"
                                onError={(e) => {
                                  e.currentTarget.src = fallback;
                                }}
                              />
                              <span className="playlist-ep-num">{ep.episodeIndex || idx + 1}</span>
                              {ep.durationLabel && (
                                <span className="up-next-duration">{ep.durationLabel}</span>
                              )}
                            </div>
                            <div className="up-next-info">
                              <h4>{epTitle}</h4>
                              <span>{ep.scholarOrChannel || 'YouTube'}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      <div className="up-next-title" style={{ marginTop: 8 }}>
                        {t.upNext}
                      </div>
                      <div className="up-next-list">
                        {relatedItems.map((rel) => {
                          const relTitle = lang === 'ar' ? rel.titleAr : rel.titleEn || rel.titleAr;
                          const fallback =
                            rel.section === 'kids'
                              ? '/images/kids-banner.jpg'
                              : '/images/hero-cinema.jpg';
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
                                  {getSubSectionLabel(rel.subSection, t, scholars)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="up-next-title">{t.upNext}</div>
                  <div className="up-next-list">
                    {relatedItems.map((rel) => {
                      const relTitle = lang === 'ar' ? rel.titleAr : rel.titleEn || rel.titleAr;
                      const fallback =
                        rel.section === 'kids'
                          ? '/images/kids-banner.jpg'
                          : '/images/hero-cinema.jpg';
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
                              {getSubSectionLabel(rel.subSection, t, scholars)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

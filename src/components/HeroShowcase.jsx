import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Bookmark,
  BookmarkCheck,
  Users,
  Baby,
  Sparkles,
  User,
  HeartHandshake,
  ShieldCheck,
  Clock,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { getSectionLabel, getSubSectionLabel } from '../lib/i18n';

export function HeroShowcase({
  t,
  lang,
  featuredItems = [],
  featuredItem = null,
  isPersonalized = false,
  isFavorite,
  favoriteIds,
  onPlay,
  onToggleFavorite,
  activeProfile,
  onSelectProfile,
  kidsLockEnabled,
}) {
  const slides = useMemo(() => {
    const list = Array.isArray(featuredItems) && featuredItems.length > 0
      ? featuredItems
      : featuredItem
      ? [featuredItem]
      : [];
    return list.slice(0, 6);
  }, [featuredItems, featuredItem]);

  const [slideIndex, setSlideIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartRef = React.useRef(null);

  useEffect(() => {
    setSlideIndex(0);
  }, [slides.map((s) => s.id).join('|')]);

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const id = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slides.length);
    }, 10000);
    return () => clearInterval(id);
  }, [paused, slides.length]);

  const currentItem = slides[slideIndex] || slides[0];
  if (!currentItem) return null;

  const isKidsHero = kidsLockEnabled || activeProfile === 'kids_boys' || activeProfile === 'kids_girls';
  const heroBg =
    currentItem.thumbnailUrl && !isKidsHero
      ? currentItem.thumbnailUrl
      : isKidsHero
      ? '/images/kids-banner.jpg'
      : '/images/hero-cinema.jpg';
  const title = lang === 'ar' ? currentItem.titleAr : currentItem.titleEn || currentItem.titleAr;
  const description =
    lang === 'ar'
      ? currentItem.descriptionAr
      : currentItem.descriptionEn || currentItem.descriptionAr;
  const favActive = favoriteIds
    ? favoriteIds.has(currentItem.mediaId || currentItem.id)
    : Boolean(isFavorite);

  const profiles = [
    { id: 'family', label: t.profileFamily, icon: HeartHandshake, lockedOut: kidsLockEnabled },
    { id: 'kids_boys', label: t.profileBoys, icon: Baby, lockedOut: false },
    { id: 'kids_girls', label: t.profileGirls, icon: Sparkles, lockedOut: false },
    { id: 'adults_men', label: t.profileMen, icon: User, lockedOut: kidsLockEnabled },
    { id: 'adults_women', label: t.profileWomen, icon: Users, lockedOut: kidsLockEnabled },
  ];

  const PrevIcon = lang === 'ar' ? ChevronRight : ChevronLeft;
  const NextIcon = lang === 'ar' ? ChevronLeft : ChevronRight;

  const handleTouchStart = (e) => {
    setPaused(true);
    const t0 = e.touches?.[0];
    if (t0) {
      touchStartRef.current = { x: t0.clientX, y: t0.clientY };
    }
  };

  const handleTouchEnd = (e) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (start && slides.length > 1 && e.changedTouches?.[0]) {
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        const goNext = lang === 'ar' ? dx > 0 : dx < 0;
        setSlideIndex((prev) =>
          goNext ? (prev + 1) % slides.length : (prev - 1 + slides.length) % slides.length
        );
      }
    }
    setPaused(false);
  };

  return (
    <section
      className="hero-section"
      aria-label="Featured Content"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <img
        key={currentItem.id}
        src={heroBg}
        alt=""
        className="hero-backdrop hero-fade"
        onError={(e) => {
          e.currentTarget.src = isKidsHero ? '/images/kids-banner.jpg' : '/images/hero-cinema.jpg';
        }}
      />
      <div className="hero-vignette" />

      <div className="hero-content">
        <div>
          <div className="hero-meta-row">
            {isPersonalized && (
              <span className="meta-chip gold">
                <Sparkles size={12} />
                <span>{lang === 'ar' ? 'مقترح لك بناءً على اهتماماتك' : 'Recommended for you'}</span>
              </span>
            )}
            <span className="meta-chip gold">{getSectionLabel(currentItem.section, t)}</span>
            <span className="meta-chip emerald">
              {getSubSectionLabel(currentItem.subSection, t)}
            </span>
            <span className="meta-chip">
              {currentItem.platform === 'archive' ? 'Archive.org' : 'YouTube'}
            </span>
            {currentItem.durationLabel && (
              <span
                className="meta-chip"
                title={lang === 'ar' ? 'مدة الفيديو' : 'Video duration'}
              >
                <Clock size={12} />
                <span>{currentItem.durationLabel}</span>
              </span>
            )}
          </div>

          <h1 className="hero-title">{title}</h1>
          <p className="hero-description">{description}</p>

          <div className="hero-cta-group">
            <button
              type="button"
              id="hero-watch-btn"
              className="btn btn-primary"
              onClick={() => onPlay(currentItem)}
            >
              <Play size={18} fill="currentColor" />
              <span>{t.watchNow}</span>
            </button>

            <button
              type="button"
              id="hero-fav-btn"
              className="btn btn-secondary"
              onClick={() => onToggleFavorite(currentItem)}
            >
              {favActive ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
              <span>{favActive ? t.inMyList : t.addToList}</span>
            </button>

            {slides.length > 1 && (
              <div className="hero-carousel-controls">
                <button
                  type="button"
                  className="hero-arrow-btn"
                  onClick={() => setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length)}
                  aria-label="Previous featured"
                >
                  <PrevIcon size={18} />
                </button>
                <div className="hero-dots">
                  {slides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`hero-dot ${idx === slideIndex ? 'active' : ''}`}
                      onClick={() => setSlideIndex(idx)}
                      aria-label={`Slide ${idx + 1}`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="hero-arrow-btn"
                  onClick={() => setSlideIndex((prev) => (prev + 1) % slides.length)}
                  aria-label="Next featured"
                >
                  <NextIcon size={18} />
                </button>
              </div>
            )}
          </div>
        </div>

        <aside className="audience-panel" aria-label={t.profileSwitcherTitle}>
          <div className="audience-panel-title">
            <span>{t.profileSwitcherTitle}</span>
            {kidsLockEnabled && (
              <span className="meta-chip emerald" style={{ fontSize: '0.72rem' }}>
                <ShieldCheck size={13} />
                {t.kidsModeOn}
              </span>
            )}
          </div>
          <div className="audience-grid">
            {profiles.map((prof) => {
              const Icon = prof.icon;
              return (
                <button
                  key={prof.id}
                  type="button"
                  id={`profile-${prof.id}`}
                  disabled={prof.lockedOut}
                  className={`audience-tile ${activeProfile === prof.id ? 'active' : ''}`}
                  onClick={() => onSelectProfile(prof.id)}
                >
                  <Icon size={20} />
                  <span>{prof.label}</span>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </section>
  );
}

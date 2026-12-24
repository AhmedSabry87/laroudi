import React from 'react';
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
} from 'lucide-react';
import { getSectionLabel, getSubSectionLabel } from '../lib/i18n';

export function HeroShowcase({
  t,
  lang,
  featuredItem,
  isFavorite,
  onPlay,
  onToggleFavorite,
  activeProfile,
  onSelectProfile,
  kidsLockEnabled,
}) {
  if (!featuredItem) return null;

  const isKidsHero = kidsLockEnabled || activeProfile === 'kids_boys' || activeProfile === 'kids_girls';
  const heroBg = isKidsHero ? '/images/kids-banner.jpg' : '/images/hero-cinema.jpg';
  const title = lang === 'ar' ? featuredItem.titleAr : featuredItem.titleEn || featuredItem.titleAr;
  const description =
    lang === 'ar'
      ? featuredItem.descriptionAr
      : featuredItem.descriptionEn || featuredItem.descriptionAr;

  const profiles = [
    { id: 'family', label: t.profileFamily, icon: HeartHandshake, lockedOut: kidsLockEnabled },
    { id: 'kids_boys', label: t.profileBoys, icon: Baby, lockedOut: false },
    { id: 'kids_girls', label: t.profileGirls, icon: Sparkles, lockedOut: false },
    { id: 'adults_men', label: t.profileMen, icon: User, lockedOut: kidsLockEnabled },
    { id: 'adults_women', label: t.profileWomen, icon: Users, lockedOut: kidsLockEnabled },
  ];

  return (
    <section className="hero-section" aria-label="Featured Content">
      <img src={heroBg} alt="" className="hero-backdrop" />
      <div className="hero-vignette" />

      <div className="hero-content">
        <div>
          <div className="hero-meta-row">
            <span className="meta-chip gold">{getSectionLabel(featuredItem.section, t)}</span>
            <span className="meta-chip emerald">
              {getSubSectionLabel(featuredItem.subSection, t)}
            </span>
            <span className="meta-chip">
              {featuredItem.platform === 'dailymotion' ? 'Dailymotion' : 'YouTube'}
            </span>
            {featuredItem.durationLabel && (
              <span
                className="meta-chip"
                title={lang === 'ar' ? 'مدة الفيديو' : 'Video duration'}
              >
                <Clock size={12} />
                <span>{featuredItem.durationLabel}</span>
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
              onClick={() => onPlay(featuredItem)}
            >
              <Play size={18} fill="currentColor" />
              <span>{t.watchNow}</span>
            </button>

            <button
              type="button"
              id="hero-fav-btn"
              className="btn btn-secondary"
              onClick={() => onToggleFavorite(featuredItem)}
            >
              {isFavorite ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
              <span>{isFavorite ? t.inMyList : t.addToList}</span>
            </button>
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

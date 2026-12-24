import React from 'react';
import {
  Search,
  Plus,
  Shield,
  ShieldCheck,
  Globe,
  LogIn,
  LogOut,
  Home,
  Baby,
  Users,
  HeartHandshake,
  Bookmark,
  Youtube,
  Tv,
  VolumeX,
  Info,
} from 'lucide-react';

export function Header({
  t,
  lang,
  onToggleLang,
  activeSection,
  onSelectSection,
  searchQuery,
  onSearchChange,
  kidsLockEnabled,
  musicFreeOnly,
  onToggleMusicFree,
  onOpenParental,
  onOpenAddVideo,
  onOpenYouTubeSync,
  onOpenAbout,
  channelsCount,
  user,
  onSignIn,
  onSignOut,
}) {
  const navItems = [
    { id: 'home', label: t.navHome, icon: Home, disabled: kidsLockEnabled },
    { id: 'kids', label: t.navKids, icon: Baby, disabled: false },
    { id: 'adults', label: t.navAdults, icon: Users, disabled: kidsLockEnabled },
    { id: 'family', label: t.navFamily, icon: HeartHandshake, disabled: kidsLockEnabled },
    { id: 'channels', label: t.navChannels, icon: Tv, disabled: false, badge: channelsCount },
    { id: 'library', label: t.navLibrary, icon: Bookmark, disabled: false },
  ];

  return (
    <header className="noor-header">
      <div className="noor-header-inner">
        <button
          type="button"
          className="brand-lockup"
          onClick={() => onSelectSection(kidsLockEnabled ? 'kids' : 'home')}
          aria-label={t.brandName}
        >
          <img src="/images/app-icon.jpg" alt={t.brandName} className="brand-emblem" />
          <div className="brand-text">
            <span className="brand-title">{t.brandName}</span>
            <span className="brand-subtitle">{t.brandTag}</span>
          </div>
        </button>

        <nav className="desktop-nav" aria-label="Main navigation">
          {navItems.map((item) => {
            if (item.disabled) return null;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                id={`nav-${item.id}`}
                className={`nav-item ${activeSection === item.id ? 'active' : ''}`}
                onClick={() => onSelectSection(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
                {item.badge > 0 && <span className="nav-count-badge">{item.badge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="header-actions">
          <div className="search-box">
            <Search size={16} className="search-icon" />
            <input
              id="global-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
            />
          </div>

          <button
            type="button"
            id="btn-header-music-free"
            className={`btn ${musicFreeOnly ? 'btn-emerald' : 'btn-secondary'} btn-icon-only`}
            onClick={onToggleMusicFree}
            title={t.musicFreeTooltip}
            aria-label={t.musicFreeBtn}
          >
            <VolumeX size={17} />
          </button>

          <button
            type="button"
            id="btn-connect-youtube"
            className="btn btn-emerald header-action-collapsible"
            onClick={onOpenYouTubeSync}
            title={t.connectYtBtn}
          >
            <Youtube size={17} />
            <span className="hide-compact">{t.connectYtBtn}</span>
          </button>

          <button
            type="button"
            id="btn-add-video"
            className="btn btn-primary header-action-collapsible"
            onClick={onOpenAddVideo}
            title={t.addVideoBtn}
          >
            <Plus size={17} />
            <span className="hide-compact">{t.addVideoBtn}</span>
          </button>

          <button
            type="button"
            id="btn-parental-lock"
            className={`btn ${kidsLockEnabled ? 'btn-emerald' : 'btn-secondary'} btn-icon-only`}
            onClick={onOpenParental}
            title={kidsLockEnabled ? t.kidsModeOn : t.kidsModeOff}
            aria-label={kidsLockEnabled ? t.kidsModeOn : t.kidsModeOff}
          >
            {kidsLockEnabled ? <ShieldCheck size={17} /> : <Shield size={17} />}
          </button>

          <button
            type="button"
            id="btn-about-modal"
            className="btn btn-secondary btn-icon-only"
            onClick={onOpenAbout}
            title={t.aboutBtn}
            aria-label={t.aboutBtn}
          >
            <Info size={16} />
          </button>

          <button
            type="button"
            id="btn-toggle-lang"
            className="btn btn-secondary btn-icon-only"
            onClick={onToggleLang}
            title={lang === 'ar' ? 'Switch to English' : 'التبديل للعربية'}
            aria-label="Toggle Language"
          >
            <Globe size={17} />
          </button>

          {user ? (
            <div className="user-pill">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'User'}
                  className="user-avatar"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="user-avatar" />
              )}
              <span className="user-name">{user.displayName || user.email}</span>
              <button
                type="button"
                id="btn-sign-out"
                className="btn btn-icon-only"
                style={{ width: 28, height: 28 }}
                onClick={onSignOut}
                title={t.signOutBtn}
                aria-label={t.signOutBtn}
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="btn-sign-in"
              className="btn btn-secondary"
              onClick={onSignIn}
            >
              <LogIn size={16} />
              <span className="hide-compact">{t.signInBtn}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

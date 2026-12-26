import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  BookOpen,
  ChevronDown,
  Check,
  Headphones,
} from 'lucide-react';
import { SCHOLARS } from '../data/globalChannels';

export function Header({
  t,
  lang,
  scholars = SCHOLARS,
  onToggleLang,
  activeSection,
  activeSubSection,
  onSelectSection,
  onSelectScholar,
  onOpenAddScholar,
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
  const [scholarsOpen, setScholarsOpen] = useState(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const scholarsMenuRef = useRef(null);
  const submenuRef = useRef(null);

  useEffect(() => {
    if (!scholarsOpen) return;
    const handlePointerDown = (e) => {
      if (scholarsMenuRef.current && !scholarsMenuRef.current.contains(e.target)) {
        setScholarsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setScholarsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [scholarsOpen]);

  useLayoutEffect(() => {
    if (!scholarsOpen) {
      setAlignEnd(false);
      return;
    }
    if (window.innerWidth > 768 && submenuRef.current) {
      const rect = submenuRef.current.getBoundingClientRect();
      if (rect.left < 12 || rect.right > window.innerWidth - 12) {
        setAlignEnd(true);
      }
    }
  }, [scholarsOpen]);

  const navItems = [
    { id: 'home', label: t.navHome, icon: Home, disabled: kidsLockEnabled },
    { id: 'kids', label: t.navKids, icon: Baby, disabled: false },
    { id: 'adults', label: t.navAdults, icon: Users, disabled: kidsLockEnabled },
    { id: 'family', label: t.navFamily, icon: HeartHandshake, disabled: kidsLockEnabled },
    { id: 'audio', label: t.navAudio, icon: Headphones, disabled: false },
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
              <React.Fragment key={item.id}>
                <button
                  type="button"
                  id={`nav-${item.id}`}
                  className={`nav-item ${activeSection === item.id ? 'active' : ''}`}
                  onClick={() => onSelectSection(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                  {item.badge > 0 && <span className="nav-count-badge">{item.badge}</span>}
                </button>

                {item.id === 'family' && !kidsLockEnabled && (
                  <div className="nav-dropdown-wrap" ref={scholarsMenuRef}>
                    <button
                      type="button"
                      id="nav-scholars"
                      className={`nav-item ${activeSection === 'scholars' ? 'active' : ''}`}
                      aria-haspopup="menu"
                      aria-expanded={scholarsOpen}
                      onClick={() => setScholarsOpen((prev) => !prev)}
                    >
                      <BookOpen size={16} />
                      <span>{t.navScholars}</span>
                      <ChevronDown
                        size={14}
                        className={`submenu-chevron ${scholarsOpen ? 'open' : ''}`}
                      />
                    </button>

                    {scholarsOpen && (
                      <div
                        ref={submenuRef}
                        className={`scholars-submenu header-submenu ${alignEnd ? 'align-end' : ''}`}
                        role="menu"
                        aria-label={t.sectionScholars}
                      >
                        <div className="scholars-submenu-header">
                          <span>{t.sectionScholars}</span>
                          <span className="scholars-submenu-hint">{t.chooseScholar}</span>
                        </div>
                        <div className="scholars-submenu-list">
                          {scholars.map((sch) => {
                            const isSelected =
                              activeSection === 'scholars' && activeSubSection === sch.id;
                            return (
                              <button
                                key={sch.id}
                                type="button"
                                role="menuitem"
                                id={`nav-scholar-${sch.id}`}
                                className={`scholars-submenu-item ${isSelected ? 'active' : ''}`}
                                onClick={() => {
                                  onSelectScholar(sch.id, true);
                                  setScholarsOpen(false);
                                }}
                              >
                                <span className="scholar-item-dot" />
                                <span className="scholar-item-name">
                                  {lang === 'ar' ? sch.ar : sch.en}
                                </span>
                                {isSelected && <Check size={14} className="scholar-item-check" />}
                              </button>
                            );
                          })}
                        </div>
                        <div className="scholars-submenu-footer">
                          <button
                            type="button"
                            id="btn-nav-add-scholar"
                            className="scholars-add-trigger"
                            onClick={() => {
                              setScholarsOpen(false);
                              onOpenAddScholar?.();
                            }}
                          >
                            <Plus size={15} />
                            <span>{t.addScholarBtn}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </nav>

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

        <div className="header-actions">
          <button
            type="button"
            id="btn-header-music-free"
            className={`btn ${musicFreeOnly ? 'btn-emerald' : 'btn-secondary'} btn-icon-only hide-mobile`}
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
            className="btn btn-secondary btn-icon-only hide-mobile"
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

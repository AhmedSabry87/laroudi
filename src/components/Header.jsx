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
  SlidersHorizontal,
  LayoutGrid,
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
  onOpenHub,
  channelsCount,
  user,
  onSignIn,
  onSignOut,
}) {
  const [scholarsOpen, setScholarsOpen] = useState(false);
  const [kidsOpen, setKidsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const scholarsMenuRef = useRef(null);
  const kidsMenuRef = useRef(null);
  const moreMenuRef = useRef(null);
  const submenuRef = useRef(null);

  useEffect(() => {
    if (!kidsOpen) return;
    const handlePointerDown = (e) => {
      if (kidsMenuRef.current && !kidsMenuRef.current.contains(e.target)) {
        setKidsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setKidsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [kidsOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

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
            if (item.id === 'kids') {
              const kidsActive = activeSection === 'kids' || activeSection === 'kids_tv';
              return (
                <div key={item.id} className="nav-dropdown-wrap" ref={kidsMenuRef}>
                  <button
                    type="button"
                    id="nav-kids"
                    className={`nav-item ${kidsActive ? 'active' : ''}`}
                    aria-haspopup="menu"
                    aria-expanded={kidsOpen}
                    onClick={() => setKidsOpen((prev) => !prev)}
                  >
                    <Icon size={16} />
                    <span>{item.label}</span>
                    <ChevronDown
                      size={14}
                      className={`submenu-chevron ${kidsOpen ? 'open' : ''}`}
                    />
                  </button>

                  {kidsOpen && (
                    <div
                      className="scholars-submenu header-submenu"
                      role="menu"
                      aria-label={t.navKids}
                      style={{ width: 240 }}
                    >
                      <div className="scholars-submenu-header">
                        <span>{t.navKids}</span>
                      </div>
                      <div className="scholars-submenu-list">
                        <button
                          type="button"
                          role="menuitem"
                          id="nav-kids-main"
                          className={`scholars-submenu-item ${activeSection === 'kids' ? 'active' : ''}`}
                          onClick={() => {
                            onSelectSection('kids');
                            setKidsOpen(false);
                          }}
                        >
                          <Baby size={16} />
                          <span className="scholar-item-name">
                            {lang === 'ar' ? 'محتوى الأطفال' : 'Kids Content'}
                          </span>
                          {activeSection === 'kids' && <Check size={14} className="scholar-item-check" />}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          id="nav-kids-tv"
                          className={`scholars-submenu-item ${activeSection === 'kids_tv' ? 'active' : ''}`}
                          onClick={() => {
                            onSelectSection('kids_tv');
                            setKidsOpen(false);
                          }}
                        >
                          <Tv size={16} />
                          <span className="scholar-item-name">
                            {lang === 'ar' ? 'كيدز TV (بث + حماية)' : 'Kids TV (Live + Guard)'}
                          </span>
                          {activeSection === 'kids_tv' && <Check size={14} className="scholar-item-check" />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            }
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
          <div className="nav-dropdown-wrap" ref={moreMenuRef}>
            <button
              type="button"
              id="btn-header-more-menu"
              className={`btn btn-secondary ${musicFreeOnly || kidsLockEnabled ? 'btn-emerald' : ''}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
              title={lang === 'ar' ? 'الإعدادات والمزيد' : 'Settings & More'}
            >
              <SlidersHorizontal size={16} />
              <span className="hide-compact">{lang === 'ar' ? 'المزيد' : 'More'}</span>
              <ChevronDown
                size={14}
                className={`submenu-chevron ${menuOpen ? 'open' : ''}`}
              />
            </button>

            {menuOpen && (
              <div
                className="scholars-submenu header-submenu align-end"
                role="menu"
                aria-label={lang === 'ar' ? 'الإعدادات والمزيد' : 'Settings & More'}
                style={{ width: 255 }}
              >
                <div className="scholars-submenu-header">
                  <span>{lang === 'ar' ? 'الإعدادات والأدوات' : 'Settings & Tools'}</span>
                </div>
                <div className="scholars-submenu-list">
                  <button
                    type="button"
                    role="menuitem"
                    id="btn-header-laroudi-hub"
                    className="scholars-submenu-item"
                    onClick={() => {
                      onOpenHub?.();
                      setMenuOpen(false);
                    }}
                  >
                    <LayoutGrid size={16} />
                    <span className="scholar-item-name">
                      {lang === 'ar' ? 'بوابة لارودي (Hub)' : 'Laroudi Hub'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-header-kids-tv"
                    className={`scholars-submenu-item ${activeSection === 'kids_tv' ? 'active' : ''}`}
                    onClick={() => {
                      onSelectSection('kids_tv');
                      setMenuOpen(false);
                    }}
                  >
                    <Tv size={16} />
                    <span className="scholar-item-name">
                      {lang === 'ar' ? 'كيدز TV (بث + حماية)' : 'Kids TV (Live + Guard)'}
                    </span>
                    {activeSection === 'kids_tv' && <Check size={14} className="scholar-item-check" />}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-header-music-free"
                    className={`scholars-submenu-item ${musicFreeOnly ? 'active' : ''}`}
                    onClick={() => {
                      onToggleMusicFree();
                      setMenuOpen(false);
                    }}
                  >
                    <VolumeX size={16} />
                    <span className="scholar-item-name">{t.musicFreeBtn}</span>
                    {musicFreeOnly && <Check size={14} className="scholar-item-check" />}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-parental-lock"
                    className={`scholars-submenu-item ${kidsLockEnabled ? 'active' : ''}`}
                    onClick={() => {
                      onOpenParental();
                      setMenuOpen(false);
                    }}
                  >
                    {kidsLockEnabled ? <ShieldCheck size={16} /> : <Shield size={16} />}
                    <span className="scholar-item-name">
                      {kidsLockEnabled ? t.kidsModeOn : t.kidsModeOff}
                    </span>
                    {kidsLockEnabled && <Check size={14} className="scholar-item-check" />}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-connect-youtube"
                    className="scholars-submenu-item"
                    onClick={() => {
                      onOpenYouTubeSync();
                      setMenuOpen(false);
                    }}
                  >
                    <Youtube size={16} />
                    <span className="scholar-item-name">{t.connectYtBtn}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-add-video"
                    className="scholars-submenu-item"
                    onClick={() => {
                      onOpenAddVideo();
                      setMenuOpen(false);
                    }}
                  >
                    <Plus size={16} />
                    <span className="scholar-item-name">{t.addVideoBtn}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-toggle-lang"
                    className="scholars-submenu-item"
                    onClick={() => {
                      onToggleLang();
                      setMenuOpen(false);
                    }}
                  >
                    <Globe size={16} />
                    <span className="scholar-item-name">
                      {lang === 'ar' ? 'Switch to English' : 'التبديل للعربية'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-about-modal"
                    className="scholars-submenu-item"
                    onClick={() => {
                      onOpenAbout();
                      setMenuOpen(false);
                    }}
                  >
                    <Info size={16} />
                    <span className="scholar-item-name">{t.aboutBtn}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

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

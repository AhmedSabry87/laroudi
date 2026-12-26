import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { VolumeX, Heart, BookOpen, ChevronDown, Check, Plus, X } from 'lucide-react';
import { SCHOLARS } from '../data/globalChannels';

export function SectionFilterBar({
  t,
  lang,
  scholars = SCHOLARS,
  activeSection,
  onSelectSection,
  activeSubSection,
  onSelectSubSection,
  onSelectScholar,
  onOpenAddScholar,
  langFilter,
  onLangFilterChange,
  musicFreeOnly,
  onToggleMusicFree,
  sortBy,
  onSortChange,
  categoryFilter = 'all',
  onCategoryFilterChange,
  kidsLockEnabled,
}) {
  const [scholarsOpen, setScholarsOpen] = useState(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const scholarDropdownRef = useRef(null);
  const submenuRef = useRef(null);

  useEffect(() => {
    if (!scholarsOpen) return;
    const handlePointerDown = (e) => {
      if (scholarDropdownRef.current && !scholarDropdownRef.current.contains(e.target)) {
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

  useEffect(() => {
    if (!scholarsOpen || window.innerWidth > 768) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [scholarsOpen]);

  const mainTabs = kidsLockEnabled
    ? [{ id: 'kids', label: t.sectionKids }]
    : [
        { id: 'home', label: t.allSections },
        { id: 'kids', label: t.sectionKids },
        { id: 'adults', label: t.sectionAdults },
        { id: 'family', label: t.sectionFamily },
      ];

  const activeScholar = scholars.find((x) => x.id === activeSubSection) || null;

  let subTabs = [];
  if (activeSection === 'kids') {
    subTabs = [
      { id: 'all', label: t.subAll },
      { id: 'boys', label: t.subBoys },
      { id: 'girls', label: t.subGirls },
    ];
  } else if (activeSection === 'adults') {
    subTabs = [
      { id: 'all', label: t.subAll },
      { id: 'men', label: t.subMen },
      { id: 'women', label: t.subWomen },
    ];
  } else if (activeSection === 'scholars') {
    subTabs = [];
  } else if (activeSection === 'family') {
    subTabs = [
      { id: 'all', label: t.subFamilyAll },
      { id: 'men', label: t.subMen },
      { id: 'women', label: t.subWomen },
      { id: 'boys', label: t.subBoys },
      { id: 'girls', label: t.subGirls },
    ];
  } else {
    subTabs = [
      { id: 'all', label: t.subAll },
      { id: 'boys', label: t.subBoys },
      { id: 'girls', label: t.subGirls },
      { id: 'men', label: t.subMen },
      { id: 'women', label: t.subWomen },
    ];
  }

  return (
    <div id="content-filter-bar" className="filter-bar" role="region" aria-label="Content Filters">
      <div className="filter-row">
        <div className="pill-group">
          {mainTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              id={`filter-section-${tab.id}`}
              className={`filter-pill ${activeSection === tab.id ? 'active' : ''}`}
              onClick={() => onSelectSection(tab.id)}
            >
              {tab.label}
            </button>
          ))}

          {!kidsLockEnabled && (
            <div className="filter-dropdown-wrap" ref={scholarDropdownRef}>
              <button
                type="button"
                id="filter-section-scholars"
                className={`filter-pill scholars-trigger ${
                  activeSection === 'scholars' ? 'active' : ''
                }`}
                aria-haspopup="menu"
                aria-expanded={scholarsOpen}
                onClick={() => setScholarsOpen((prev) => !prev)}
              >
                <BookOpen size={15} />
                <span>
                  {activeSection === 'scholars' && activeScholar
                    ? `${t.sectionScholars}: ${lang === 'ar' ? activeScholar.ar : activeScholar.en}`
                    : t.sectionScholars}
                </span>
                <ChevronDown
                  size={15}
                  className={`submenu-chevron ${scholarsOpen ? 'open' : ''}`}
                />
              </button>

              {scholarsOpen && (
                <>
                  <div
                    className="scholars-sheet-backdrop"
                    onClick={() => setScholarsOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    ref={submenuRef}
                    className={`scholars-submenu filter-submenu ${alignEnd ? 'align-end' : ''}`}
                    role="menu"
                    aria-label={t.sectionScholars}
                  >
                    <div className="scholars-submenu-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{t.chooseScholar}</span>
                        <span className="scholars-submenu-count">{scholars.length}</span>
                      </div>
                      <button
                        type="button"
                        className="scholars-submenu-close"
                        onClick={() => setScholarsOpen(false)}
                        aria-label="Close"
                      >
                        <X size={18} />
                      </button>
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
                            id={`filter-sub-${sch.id}`}
                            className={`scholars-submenu-item ${isSelected ? 'active' : ''}`}
                            onClick={() => {
                              onSelectScholar(sch.id, false);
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
                        id="btn-filter-add-scholar"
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
                </>
              )}
            </div>
          )}
        </div>

        <div className="pill-group">
          <button
            type="button"
            id="btn-music-free-filter"
            className={`filter-pill music-free-toggle ${musicFreeOnly ? 'active' : ''}`}
            onClick={onToggleMusicFree}
            title={t.musicFreeTooltip}
          >
            <VolumeX size={15} />
            <span>{t.musicFreeBtn}</span>
          </button>

          <button
            type="button"
            id="btn-sort-top-liked"
            className={`filter-pill ${sortBy === 'top_liked' ? 'active' : ''}`}
            onClick={() => onSortChange(sortBy === 'top_liked' ? 'default' : 'top_liked')}
          >
            <Heart size={14} fill={sortBy === 'top_liked' ? 'currentColor' : 'none'} />
            <span>{t.sortTopLiked}</span>
          </button>

          <select
            id="filter-language"
            className="filter-select"
            value={langFilter}
            onChange={(e) => onLangFilterChange(e.target.value)}
            aria-label={t.langAll}
          >
            <option value="all">{t.langAll}</option>
            <option value="ar">{t.langAr}</option>
            <option value="en">{t.langEn}</option>
          </select>
        </div>
      </div>

      {subTabs.length > 0 && (
        <div className="filter-row filter-row-scroll">
          <div className="pill-group pill-group-scroll">
            {subTabs.map((sub) => (
              <button
                key={sub.id}
                type="button"
                id={`filter-sub-${sub.id}`}
                className={`filter-pill sub ${activeSubSection === sub.id ? 'active' : ''}`}
                onClick={() => onSelectSubSection(sub.id)}
              >
                {sub.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {onCategoryFilterChange && activeSection !== 'scholars' && (
        <div className="filter-row filter-row-scroll category-strip-row">
          <div className="pill-group pill-group-scroll">
            {[
              { id: 'all', ar: 'كل التصنيفات', en: 'All Types' },
              { id: 'quran', ar: 'قرآن كريم', en: 'Quran' },
              { id: 'cartoon', ar: 'كرتون', en: 'Cartoons' },
              { id: 'kids_stories', ar: 'قصص أطفال', en: 'Kids Stories' },
              { id: 'programs', ar: 'برامج دينية', en: 'Programs' },
              { id: 'lectures', ar: 'محاضرات ودروس', en: 'Lectures' },
              { id: 'seerah', ar: 'سيرة وتاريخ', en: 'Seerah & History' },
              { id: 'documentaries', ar: 'وثائقيات', en: 'Documentaries' },
              { id: 'nasheed', ar: 'أناشيد بدون موسيقى', en: 'Nasheeds' },
            ]
              .filter((c) => !kidsLockEnabled || ['all', 'quran', 'cartoon', 'kids_stories', 'nasheed'].includes(c.id))
              .map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  id={`filter-cat-${cat.id}`}
                  className={`filter-pill category-chip ${categoryFilter === cat.id ? 'active' : ''}`}
                  onClick={() => onCategoryFilterChange(cat.id)}
                >
                  {lang === 'ar' ? cat.ar : cat.en}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

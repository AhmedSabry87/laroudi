import React from 'react';
import { VolumeX, Heart } from 'lucide-react';
import { SCHOLARS } from '../data/globalChannels';

export function SectionFilterBar({
  t,
  activeSection,
  onSelectSection,
  activeSubSection,
  onSelectSubSection,
  langFilter,
  onLangFilterChange,
  musicFreeOnly,
  onToggleMusicFree,
  sortBy,
  onSortChange,
  kidsLockEnabled,
}) {
  const mainTabs = kidsLockEnabled
    ? [{ id: 'kids', label: t.sectionKids }]
    : [
        { id: 'home', label: t.allSections },
        { id: 'kids', label: t.sectionKids },
        { id: 'adults', label: t.sectionAdults },
        { id: 'family', label: t.sectionFamily },
        { id: 'scholars', label: t.sectionScholars },
      ];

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
    const isAr = /[\u0600-\u06FF]/.test(t.sectionScholars);
    subTabs = [
      { id: 'all', label: t.subAll },
      ...SCHOLARS.map((x) => ({ id: x.id, label: isAr ? x.ar : x.en })),
    ];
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
    <div className="filter-bar" role="region" aria-label="Content Filters">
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

      <div className="filter-row">
        <div className="pill-group">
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
    </div>
  );
}

import React from 'react';

export function SearchMotionLoader({ t, query, sectionLabel, compact = false }) {
  if (compact) {
    return (
      <div className="motion-ribbon-wrap" role="status" aria-live="polite">
        <div className="motion-ribbon-track">
          <div className="motion-ribbon-beam" />
        </div>
      </div>
    );
  }

  return (
    <div className="motion-search-stage" role="status" aria-live="polite">
      <div className="motion-emblem-box" aria-hidden="true">
        <svg viewBox="0 0 160 160" className="motion-svg">
          <defs>
            <radialGradient id="noorAura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#E8C96D" stopOpacity="0.45" />
              <stop offset="55%" stopColor="#14B8A6" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#090B0E" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="80" cy="80" r="68" fill="url(#noorAura)" className="motion-aura" />
          {/* Outer rotating Islamic 8-point octagram */}
          <g className="motion-orbit-outer" transform-origin="80 80">
            <rect
              x="44"
              y="44"
              width="72"
              height="72"
              rx="6"
              fill="none"
              stroke="#D4AF37"
              strokeWidth="1.5"
              strokeOpacity="0.7"
            />
            <rect
              x="44"
              y="44"
              width="72"
              height="72"
              rx="6"
              fill="none"
              stroke="#D4AF37"
              strokeWidth="1.5"
              strokeOpacity="0.7"
              transform="rotate(45 80 80)"
            />
          </g>
          {/* Inner counter-rotating emerald filigree ring */}
          <g className="motion-orbit-inner" transform-origin="80 80">
            <circle
              cx="80"
              cy="80"
              r="34"
              fill="none"
              stroke="#14B8A6"
              strokeWidth="1.4"
              strokeDasharray="6 6"
              strokeOpacity="0.85"
            />
          </g>
          {/* Glowing Crescent Core */}
          <path
            d="M86 60a21 21 0 1 0 12 37.5A17.5 17.5 0 1 1 86 60z"
            fill="#E8C96D"
            className="motion-crescent"
          />
          <circle cx="91" cy="74" r="3" fill="#F5F2EB" className="motion-star" />
        </svg>
      </div>

      <h3 className="motion-title">
        {query
          ? `${t.searchingFor} "${query}"`
          : t.loadingSection}
      </h3>
      <p className="motion-subtitle">
        {sectionLabel
          ? `${t.searchingInScope} ${sectionLabel}`
          : t.sunniVerifiedNote}
      </p>

      <div className="shimmer-grid">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="shimmer-card" style={{ animationDelay: `${n * 110}ms` }}>
            <div className="shimmer-thumb" />
            <div className="shimmer-lines">
              <div className="shimmer-line short" />
              <div className="shimmer-line" />
              <div className="shimmer-line medium" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

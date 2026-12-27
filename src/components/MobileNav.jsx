import React from 'react';
import { Home, Baby, Users, Headphones, Tv, Bookmark } from 'lucide-react';

export function MobileNav({ t, activeSection, onSelectSection, kidsLockEnabled }) {
  const items = [
    { id: 'home', label: t.navHome, icon: Home, disabled: kidsLockEnabled },
    { id: 'kids', label: t.navKids, icon: Baby, disabled: false },
    { id: 'kids_tv', label: 'Kids TV', icon: Tv, disabled: false },
    { id: 'audio', label: t.navAudio || 'صوتيات', icon: Headphones, disabled: false },
    { id: 'adults', label: t.navAdults, icon: Users, disabled: kidsLockEnabled },
    { id: 'channels', label: t.navChannels, icon: Tv, disabled: false },
    { id: 'library', label: t.navLibrary, icon: Bookmark, disabled: false },
  ];

  return (
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <div className="mobile-nav-inner" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              className={`mobile-nav-btn ${activeSection === item.id ? 'active' : ''}`}
              style={{ opacity: item.disabled ? 0.3 : 1 }}
              onClick={() => onSelectSection(item.id)}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

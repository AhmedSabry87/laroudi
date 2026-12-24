import React, { useEffect } from 'react';
import { X, HeartHandshake, ShieldCheck, Sparkles } from 'lucide-react';

export function AboutModal({ t, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.aboutTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-card">
        <div className="dialog-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img src="/images/app-icon.jpg" alt={t.brandName} className="brand-emblem" />
            <div>
              <h2 className="dialog-title">{t.aboutTitle}</h2>
              <p className="dialog-sub">{t.brandTag}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon-only"
            style={{ width: 34, height: 34 }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="about-section-block">
          <div className="about-section-head">
            <HeartHandshake size={18} style={{ color: 'var(--gold)' }} />
            <h3>{t.aboutMissionTitle}</h3>
          </div>
          <p>{t.aboutMissionText}</p>
        </div>

        <div className="about-section-block">
          <div className="about-section-head">
            <ShieldCheck size={18} style={{ color: 'var(--emerald-bright)' }} />
            <h3>{t.aboutMethodologyTitle}</h3>
          </div>
          <p>{t.aboutMethodologyText}</p>
        </div>

        <div className="about-section-block">
          <div className="about-section-head">
            <Sparkles size={18} style={{ color: 'var(--gold-bright)' }} />
            <h3>{t.aboutFeaturesTitle}</h3>
          </div>
          <p>{t.aboutFeaturesText}</p>
        </div>
      </div>
    </div>
  );
}

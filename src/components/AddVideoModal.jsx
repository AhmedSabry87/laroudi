import React, { useState } from 'react';
import { X, Link2, Sparkles, Play } from 'lucide-react';

const SUBSECTION_OPTIONS = {
  kids: [
    { value: 'boys', key: 'subBoys' },
    { value: 'girls', key: 'subGirls' },
  ],
  adults: [
    { value: 'men', key: 'subMen' },
    { value: 'women', key: 'subWomen' },
  ],
  family: [
    { value: 'all', key: 'subFamilyAll' },
    { value: 'men', key: 'subMen' },
    { value: 'women', key: 'subWomen' },
    { value: 'boys', key: 'subBoys' },
    { value: 'girls', key: 'subGirls' },
  ],
};

export function AddVideoModal({ t, kidsLockEnabled, onClose, onResolveUrl, onSaveVideo }) {
  const [url, setUrl] = useState('');
  const [resolved, setResolved] = useState(null);
  const [titleAr, setTitleAr] = useState('');
  const [scholarOrChannel, setScholarOrChannel] = useState('');
  const [section, setSection] = useState(kidsLockEnabled ? 'kids' : 'family');
  const [subSection, setSubSection] = useState(kidsLockEnabled ? 'boys' : 'all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSectionChange = (nextSection) => {
    setSection(nextSection);
    const firstSub = SUBSECTION_OPTIONS[nextSection]?.[0]?.value || 'all';
    setSubSection(firstSub);
  };

  const handleFetch = async () => {
    setError('');
    if (!url.trim()) return;
    setLoading(true);
    try {
      const data = await onResolveUrl(url.trim());
      if (!data) {
        setError('يرجى تسجيل الدخول بحساب Google أولاً ثم إدخال رابط YouTube أو Dailymotion.');
        return;
      }
      setResolved(data);
      setTitleAr(data.title || '');
      setScholarOrChannel(data.author || '');
    } catch (err) {
      setError(err?.message || 'تعذر قراءة الرابط، تأكد أنه رابط YouTube أو Dailymotion صحيح.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    let meta = resolved;
    if (!meta && url.trim()) {
      setLoading(true);
      try {
        meta = await onResolveUrl(url.trim());
      } catch (err) {
        setError(err?.message || 'يرجى إدخال رابط YouTube أو Dailymotion صحيح.');
        setLoading(false);
        return;
      }
      setLoading(false);
    }

    if (!meta) {
      setError('يرجى إدخال رابط فيديو صحيح من YouTube أو Dailymotion.');
      return;
    }

    setSaving(true);
    try {
      await onSaveVideo({
        titleAr: (titleAr.trim() || meta.title).slice(0, 180),
        titleEn: (titleAr.trim() || meta.title).slice(0, 180),
        descriptionAr: `فيديو محفوظ للمشاهدة المباشرة من ${meta.platform === 'dailymotion' ? 'Dailymotion' : 'YouTube'}`,
        section: kidsLockEnabled ? 'kids' : section,
        subSection,
        category: 'custom',
        platform: meta.platform,
        externalId: meta.externalId,
        thumbnailUrl: meta.thumbnailUrl,
        scholarOrChannel: (scholarOrChannel.trim() || meta.author || meta.platform).slice(0, 120),
        language: 'ar',
        durationLabel: 'HD',
      });
      onClose();
    } catch (err) {
      setError(err?.message || 'تعذر حفظ الفيديو، حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.addModalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-card">
        <div className="dialog-header">
          <div>
            <h2 className="dialog-title">{t.addModalTitle}</h2>
            <p className="dialog-sub">{t.addModalSub}</p>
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

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="video-url-input" className="form-label">
              {t.urlLabel}
            </label>
            <div className="url-input-row">
              <input
                id="video-url-input"
                type="url"
                className="form-input"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setResolved(null);
                }}
                placeholder={t.urlPlaceholder}
                required
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleFetch}
                disabled={loading || !url.trim()}
              >
                <Link2 size={16} />
                <span>{loading ? t.fetchingUrl : t.fetchUrlBtn}</span>
              </button>
            </div>
          </div>

          {resolved && (
            <div className="preview-strip">
              <img src={resolved.thumbnailUrl} alt={resolved.title} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--emerald-bright)', fontWeight: 700 }}>
                  <Sparkles size={12} style={{ display: 'inline', marginInlineEnd: 4 }} />
                  {resolved.platform === 'dailymotion' ? 'Dailymotion' : 'YouTube'}
                </div>
                <div style={{ fontSize: '0.86rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {resolved.title}
                </div>
              </div>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="video-title-input" className="form-label">
              {t.titleLabel}
            </label>
            <input
              id="video-title-input"
              type="text"
              className="form-input"
              maxLength={180}
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder="مثال: قصة سيدنا يوسف كاملة أو محاضرة..."
            />
          </div>

          <div className="form-group">
            <label htmlFor="video-channel-input" className="form-label">
              {t.channelLabel}
            </label>
            <input
              id="video-channel-input"
              type="text"
              className="form-input"
              maxLength={120}
              value={scholarOrChannel}
              onChange={(e) => setScholarOrChannel(e.target.value)}
              placeholder="اسم الشيخ أو القناة"
            />
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label htmlFor="video-section-select" className="form-label">
                {t.sectionLabel}
              </label>
              <select
                id="video-section-select"
                className="form-select"
                value={section}
                disabled={kidsLockEnabled}
                onChange={(e) => handleSectionChange(e.target.value)}
              >
                <option value="family">{t.sectionFamily}</option>
                <option value="kids">{t.sectionKids}</option>
                <option value="adults">{t.sectionAdults}</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="video-subsection-select" className="form-label">
                {t.subSectionLabel}
              </label>
              <select
                id="video-subsection-select"
                className="form-select"
                value={subSection}
                onChange={(e) => setSubSection(e.target.value)}
              >
                {(SUBSECTION_OPTIONS[section] || []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t[opt.key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && <div className="error-text">{error}</div>}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t.subAll === 'الكل' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              id="btn-save-custom-video"
              className="btn btn-primary"
              disabled={saving || loading}
            >
              <Play size={16} fill="currentColor" />
              <span>{t.saveAndWatch}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

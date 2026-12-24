import React, { useState } from 'react';
import {
  X,
  Youtube,
  Plus,
  Check,
  Trash2,
  Upload,
  Info,
  Tv,
} from 'lucide-react';
import { GLOBAL_ISLAMIC_CHANNELS } from '../data/globalChannels';
import { getSectionLabel, getSubSectionLabel } from '../lib/i18n';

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

function parseSubscriptionsCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const parsed = [];
  const seen = new Set();

  for (const line of lines) {
    // Match UC... channel ID anywhere in the CSV row
    const idMatch = line.match(/(UC[a-zA-Z0-9_-]{20,30})/);
    if (!idMatch) continue;
    const channelId = idMatch[1];
    if (seen.has(channelId)) continue;
    seen.add(channelId);

    const parts = line.split(',');
    const rawTitle = parts.length >= 3 ? parts.slice(2).join(',') : parts[1] || channelId;
    const channelTitle = rawTitle.replace(/^"|"$/g, '').trim().slice(0, 140) || channelId;

    parsed.push({ channelId, channelTitle });
  }
  return parsed;
}

export function YouTubeSyncModal({
  t,
  lang,
  kidsLockEnabled,
  userChannels,
  onClose,
  onResolveChannel,
  onSaveChannel,
  onBulkImportChannels,
  onRemoveChannel,
}) {
  const [tab, setTab] = useState('add');
  const [channelInput, setChannelInput] = useState('');
  const [section, setSection] = useState(kidsLockEnabled ? 'kids' : 'family');
  const [subSection, setSubSection] = useState(kidsLockEnabled ? 'boys' : 'all');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const followedIds = new Set(userChannels.map((c) => c.channelId));

  const handleSectionChange = (nextSec) => {
    setSection(nextSec);
    setSubSection(SUBSECTION_OPTIONS[nextSec]?.[0]?.value || 'all');
  };

  const handleFollowByInput = async (e) => {
    e.preventDefault();
    if (!channelInput.trim()) return;
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const resolved = await onResolveChannel(channelInput.trim());
      if (!resolved) {
        setErrorMsg('يرجى تسجيل الدخول أولاً ثم إدخال رابط أو معرف القناة.');
        return;
      }
      await onSaveChannel({
        channelId: resolved.channelId,
        channelTitle: resolved.channelTitle,
        channelHandle: resolved.channelHandle || '',
        thumbnailUrl: resolved.thumbnailUrl || '',
        section: kidsLockEnabled ? 'kids' : section,
        subSection,
        source: 'handle',
      });
      setChannelInput('');
      setStatusMsg(
        lang === 'ar'
          ? `تمت إضافة قناة "${resolved.channelTitle}" (${resolved.previewCount} فيديو جاهز للمشاهدة داخل التطبيق)!`
          : `Added "${resolved.channelTitle}" (${resolved.previewCount} live videos ready in-app)!`
      );
    } catch (err) {
      setErrorMsg(err?.message || 'تعذر العثور على القناة.');
    } finally {
      setBusy(false);
    }
  };

  const handleFollowFeatured = async (ch) => {
    if (kidsLockEnabled && ch.section !== 'kids') return;
    setErrorMsg('');
    setBusy(true);
    try {
      await onSaveChannel({
        channelId: ch.channelId,
        channelTitle: lang === 'ar' ? ch.titleAr : ch.titleEn,
        channelHandle: ch.handle || '',
        thumbnailUrl: '',
        section: ch.section,
        subSection: ch.subSection,
        source: 'featured',
      });
    } catch (err) {
      setErrorMsg(err?.message || 'تعذر متابعة القناة.');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const text = await file.text();
      const channels = parseSubscriptionsCsv(text);
      if (channels.length === 0) {
        setErrorMsg('لم يتم العثور على قنوات YouTube داخل الملف. تأكد أنه ملف subscriptions.csv.');
        return;
      }
      const count = await onBulkImportChannels(
        channels.slice(0, 60),
        kidsLockEnabled ? 'kids' : section,
        subSection
      );
      setStatusMsg(
        lang === 'ar'
          ? `تم استيراد ${count} قناة من اشتراكاتك بنجاح! ستظهر كل فيديوهاتها وتُحدَّث تلقائياً كل 5 دقائق.`
          : `Imported ${count} YouTube channels! Their latest videos are now syncing every 5 minutes.`
      );
    } catch (err) {
      setErrorMsg(err?.message || 'تعذر قراءة ملف الاشتراكات.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const directoryChannels = kidsLockEnabled
    ? GLOBAL_ISLAMIC_CHANNELS.filter((c) => c.section === 'kids')
    : GLOBAL_ISLAMIC_CHANNELS;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.ytSyncTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-card dialog-wide">
        <div className="dialog-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Youtube size={24} style={{ color: 'var(--gold)' }} />
            <div>
              <h2 className="dialog-title">{t.ytSyncTitle}</h2>
              <p className="dialog-sub">{t.ytSyncSub}</p>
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

        <div className="sync-tabs">
          <button
            type="button"
            className={`filter-pill ${tab === 'add' ? 'active' : ''}`}
            onClick={() => setTab('add')}
          >
            <Tv size={15} />
            <span>{t.ytTabAdd}</span>
          </button>
          <button
            type="button"
            className={`filter-pill ${tab === 'csv' ? 'active' : ''}`}
            onClick={() => setTab('csv')}
          >
            <Upload size={15} />
            <span>{t.ytTabCsv}</span>
          </button>
        </div>

        {statusMsg && (
          <div className="sync-info-box">
            <Info size={16} style={{ flexShrink: 0, color: 'var(--emerald-bright)' }} />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && <div className="error-text">{errorMsg}</div>}

        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">{t.sectionLabel}</label>
            <select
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
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">{t.subSectionLabel}</label>
            <select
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

        {tab === 'add' && (
          <div className="sync-panel">
            <form onSubmit={handleFollowByInput} style={{ marginBottom: 18 }}>
              <div className="url-input-row">
                <input
                  type="text"
                  className="form-input"
                  value={channelInput}
                  onChange={(e) => setChannelInput(e.target.value)}
                  placeholder={t.ytChannelPlaceholder}
                  required
                />
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  <Plus size={16} />
                  <span>{t.ytFollowBtn}</span>
                </button>
              </div>
            </form>

            <div className="form-label" style={{ marginBottom: 10 }}>
              {t.ytDirectoryTitle}
            </div>
            <div className="channel-directory-list">
              {directoryChannels.map((ch) => {
                const isFollowed = followedIds.has(ch.channelId);
                return (
                  <div key={ch.channelId} className="channel-row-item">
                    <div style={{ minWidth: 0 }}>
                      <div className="channel-row-title">
                        {lang === 'ar' ? ch.titleAr : ch.titleEn}
                      </div>
                      <div className="channel-row-meta">
                        {ch.handle} • {getSectionLabel(ch.section, t)} /{' '}
                        {getSubSectionLabel(ch.subSection, t)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`btn ${isFollowed ? 'btn-emerald' : 'btn-secondary'}`}
                      style={{ height: 32, padding: '0 12px', fontSize: '0.78rem' }}
                      disabled={busy || isFollowed}
                      onClick={() => handleFollowFeatured(ch)}
                    >
                      {isFollowed ? <Check size={14} /> : <Plus size={14} />}
                      <span>{isFollowed ? t.ytFollowing : t.ytFollowBtn}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'csv' && (
          <div className="sync-panel">
            <p className="dialog-sub" style={{ marginBottom: 14 }}>
              {t.ytCsvHint}
            </p>
            <label className="btn btn-primary" style={{ width: '100%', height: 46, cursor: 'pointer' }}>
              <Upload size={17} />
              <span>{t.ytCsvBtn}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                style={{ display: 'none' }}
                disabled={busy}
                onChange={handleCsvFile}
              />
            </label>
          </div>
        )}

        {userChannels.length > 0 && (
          <div style={{ marginTop: 18, borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
            <div className="form-label" style={{ marginBottom: 10 }}>
              {t.ytConnectedChannelsTitle} ({userChannels.length})
            </div>
            <div className="connected-chips">
              {userChannels.map((ch) => (
                <div key={ch.id} className="connected-chip">
                  <span>{ch.channelTitle}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveChannel(ch)}
                    aria-label="Remove channel"
                    style={{ color: '#F87171', display: 'inline-flex' }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

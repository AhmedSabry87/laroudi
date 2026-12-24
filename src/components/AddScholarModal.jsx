import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Search,
  BadgeCheck,
  ExternalLink,
  CheckCircle2,
  Loader2,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';

export function AddScholarModal({
  t,
  lang,
  user,
  customScholars = [],
  onClose,
  onSearchScholars,
  onConfirmAddScholar,
  onOpenExistingScholar,
  onDeleteScholar,
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState([]);
  const [alreadyExists, setAlreadyExists] = useState(null);
  const [selectedChannel, setSelectedChannel] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState('');

  const abortRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const runSearch = async (rawTerm) => {
    const term = rawTerm.trim();
    if (term.length < 2) {
      setResults([]);
      setAlreadyExists(null);
      setSelectedChannel(null);
      setHasSearched(false);
      setBlocked(false);
      setError('');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSearching(true);
    setBlocked(false);
    setError('');

    try {
      const data = await onSearchScholars(term, controller.signal);
      if (controller.signal.aborted) return;
      const channels = Array.isArray(data?.channels) ? data.channels : [];
      setAlreadyExists(data?.alreadyExists || null);
      setBlocked(Boolean(data?.blocked));
      setResults(channels);
      setSelectedChannel(channels[0] || null);
      setHasSearched(true);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || t.noChannelsFound);
      }
    } finally {
      if (!controller.signal.aborted) {
        setSearching(false);
      }
    }
  };

  // Automatic debounced lookup while typing
  useEffect(() => {
    const term = query.trim();
    if (term.length < 3) {
      abortRef.current?.abort();
      setSearching(false);
      if (term.length === 0) {
        setResults([]);
        setAlreadyExists(null);
        setSelectedChannel(null);
        setHasSearched(false);
        setBlocked(false);
        setError('');
      }
      return undefined;
    }

    const timer = setTimeout(() => {
      runSearch(term);
    }, 550);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSubmit = (e) => {
    e.preventDefault();
    runSearch(query);
  };

  const handleConfirm = async () => {
    if (!selectedChannel || saving) return;
    const displayName = (query.trim() || selectedChannel.title || '').slice(0, 80);
    setSaving(true);
    setError('');
    try {
      await onConfirmAddScholar({ name: displayName, channel: selectedChannel });
    } catch (err) {
      setError(
        err?.message ||
          (lang === 'ar' ? 'تعذر إضافة الشيخ، حاول مرة أخرى.' : 'Failed to add scholar.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (scholarId) => {
    if (!onDeleteScholar || deletingId) return;
    setDeletingId(scholarId);
    setError('');
    try {
      await onDeleteScholar(scholarId);
    } catch (err) {
      setError(err?.message || (lang === 'ar' ? 'تعذر حذف الشيخ.' : 'Failed to delete scholar.'));
    } finally {
      setDeletingId('');
    }
  };

  const displayName = (query.trim() || selectedChannel?.title || '').slice(0, 80);
  const myCustomScholars = user
    ? customScholars.filter((s) => s.createdBy === user.uid)
    : [];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.addScholarModalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-card dialog-wide">
        <div className="dialog-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <UserPlus size={22} style={{ color: 'var(--gold)' }} />
            <div>
              <h2 className="dialog-title">{t.addScholarModalTitle}</h2>
              <p className="dialog-sub">{t.addScholarModalSub}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon-only"
            style={{ width: 34, height: 34, flexShrink: 0 }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-group">
          <label htmlFor="scholar-name-input" className="form-label">
            {t.scholarNameLabel}
          </label>
          <div className="url-input-row">
            <input
              id="scholar-name-input"
              type="text"
              className="form-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.scholarNamePlaceholder}
              autoFocus
              maxLength={80}
            />
            <button
              type="submit"
              id="btn-search-scholar-channel"
              className="btn btn-secondary"
              disabled={searching || query.trim().length < 2}
            >
              {searching ? <Loader2 size={16} className="spin-icon" /> : <Search size={16} />}
              <span>{lang === 'ar' ? 'بحث' : 'Search'}</span>
            </button>
          </div>
        </form>

        {error && <div className="error-text">{error}</div>}

        {alreadyExists && (
          <div className="scholar-exists-banner" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <CheckCircle2 size={17} style={{ color: 'var(--emerald-bright)', flexShrink: 0 }} />
              <span>
                {t.scholarAlreadyExists}:{' '}
                <strong>{lang === 'ar' ? alreadyExists.ar : alreadyExists.en}</strong>
              </span>
            </div>
            <button
              type="button"
              id="btn-open-existing-scholar"
              className="btn btn-emerald"
              style={{ height: 34, padding: '0 14px', fontSize: '0.8rem' }}
              onClick={() => {
                onOpenExistingScholar?.(alreadyExists.id);
                onClose();
              }}
            >
              {t.openScholarPage}
            </button>
          </div>
        )}

        {searching && (
          <div className="playlist-loading-state">
            <Loader2 size={18} className="spin-icon" />
            <span>{t.searchingOfficialChannel}</span>
          </div>
        )}

        {!searching && hasSearched && results.length === 0 && !alreadyExists && (
          <div className="sync-panel" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
            {blocked ? t.blockedScholarSearch : t.noChannelsFound}
          </div>
        )}

        {!searching && selectedChannel && (
          <div className="scholar-official-card">
            <div className="scholar-official-label-row">
              <span className="scholar-official-label">{t.officialChannelFound}</span>
              {selectedChannel.verified && (
                <span className="scholar-verified-pill">
                  <BadgeCheck size={13} />
                  <span>{t.verifiedOfficial}</span>
                </span>
              )}
            </div>

            <div className="scholar-official-top">
              {selectedChannel.avatar ? (
                <img
                  src={selectedChannel.avatar}
                  alt={selectedChannel.title}
                  className="scholar-avatar"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="scholar-avatar scholar-avatar-fallback">
                  <Users size={24} />
                </div>
              )}

              <div className="scholar-official-info">
                <div className="scholar-official-name">
                  <span>{selectedChannel.title}</span>
                  {selectedChannel.verified && (
                    <BadgeCheck size={16} style={{ color: 'var(--emerald-bright)', flexShrink: 0 }} />
                  )}
                </div>
                <div className="scholar-official-meta">
                  {selectedChannel.handle && <span>{selectedChannel.handle}</span>}
                  {selectedChannel.handle && selectedChannel.subsText && <span>•</span>}
                  {selectedChannel.subsText && <span>{selectedChannel.subsText}</span>}
                </div>
                {selectedChannel.desc && (
                  <p className="scholar-official-desc">{selectedChannel.desc}</p>
                )}
              </div>
            </div>

            <div className="scholar-official-links">
              <a
                href={selectedChannel.channelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                style={{ height: 36, fontSize: '0.82rem' }}
              >
                <ExternalLink size={15} />
                <span>{t.previewYoutubePage}</span>
              </a>
            </div>

            <button
              type="button"
              id="btn-confirm-add-scholar"
              className="btn btn-primary scholar-confirm-btn"
              disabled={saving || selectedChannel.alreadyInList}
              onClick={handleConfirm}
            >
              {saving ? (
                <>
                  <Loader2 size={17} className="spin-icon" />
                  <span>{t.addingScholar}</span>
                </>
              ) : selectedChannel.alreadyInList ? (
                <>
                  <CheckCircle2 size={17} />
                  <span>{t.scholarAlreadyExists}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={17} />
                  <span>
                    {t.confirmAddScholarPrefix} {displayName} {t.confirmAddScholarSuffix}
                  </span>
                </>
              )}
            </button>
          </div>
        )}

        {!searching && results.length > 1 && (
          <div style={{ marginTop: 14 }}>
            <div className="form-label" style={{ marginBottom: 8 }}>
              {t.otherChannelMatches}
            </div>
            <div className="scholar-alt-list">
              {results.map((ch) => {
                const isSelected = selectedChannel?.channelId === ch.channelId;
                return (
                  <button
                    key={ch.channelId}
                    type="button"
                    className={`scholar-alt-item ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedChannel(ch)}
                  >
                    {ch.avatar ? (
                      <img
                        src={ch.avatar}
                        alt={ch.title}
                        className="scholar-alt-avatar"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="scholar-alt-avatar scholar-avatar-fallback">
                        <Users size={14} />
                      </div>
                    )}
                    <div className="scholar-alt-info">
                      <span className="scholar-alt-title">
                        {ch.title}
                        {ch.verified && (
                          <BadgeCheck
                            size={13}
                            style={{ color: 'var(--emerald-bright)', flexShrink: 0 }}
                          />
                        )}
                      </span>
                      <span className="scholar-alt-meta">
                        {[ch.handle, ch.subsText].filter(Boolean).join(' • ')}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {myCustomScholars.length > 0 && (
          <div style={{ marginTop: 18, borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
            <div className="form-label" style={{ marginBottom: 10 }}>
              {t.myAddedScholarsTitle} ({myCustomScholars.length})
            </div>
            <div className="connected-chips">
              {myCustomScholars.map((sch) => (
                <div key={sch.id} className="connected-chip">
                  <button
                    type="button"
                    style={{ color: 'inherit', fontWeight: 600 }}
                    onClick={() => {
                      onOpenExistingScholar?.(sch.id);
                      onClose();
                    }}
                  >
                    {lang === 'ar' ? sch.ar : sch.en}
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === sch.id}
                    onClick={() => handleDelete(sch.id)}
                    aria-label={t.removeScholar}
                    title={t.removeScholar}
                    style={{ color: '#F87171', display: 'inline-flex' }}
                  >
                    {deletingId === sch.id ? (
                      <Loader2 size={13} className="spin-icon" />
                    ) : (
                      <Trash2 size={13} />
                    )}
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

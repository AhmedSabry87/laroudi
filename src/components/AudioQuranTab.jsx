import React, { useEffect, useMemo, useState } from 'react';
import {
  Headphones,
  Play,
  Pause,
  Download,
  Radio,
  Search,
  Loader2,
  ExternalLink,
  BookOpen,
  ShieldCheck,
  Mic,
} from 'lucide-react';

function padSurahId(id) {
  return String(id).padStart(3, '0');
}

export function AudioQuranTab({
  t,
  lang,
  currentTrack,
  isPlaying,
  onPlayQueue,
  onTogglePlay,
}) {
  const [subTab, setSubTab] = useState('quran'); // 'quran' | 'radios' | 'lessons'
  const [quranLoading, setQuranLoading] = useState(true);
  const [reciters, setReciters] = useState([]);
  const [suwar, setSuwar] = useState([]);
  const [radios, setRadios] = useState([]);

  const [reciterSearch, setReciterSearch] = useState('');
  const [selectedReciterId, setSelectedReciterId] = useState(null);
  const [selectedMoshafId, setSelectedMoshafId] = useState(null);
  const [surahSearch, setSurahSearch] = useState('');

  // Archive.org + IslamWay lessons
  const [lessonQuery, setLessonQuery] = useState('');
  const [lessons, setLessons] = useState([]);
  const [islamwayLinks, setIslamwayLinks] = useState([]);
  const [lessonsLoading, setLessonsLoading] = useState(false);
  const [lessonsBlocked, setLessonsBlocked] = useState(false);
  const [loadingArchiveId, setLoadingArchiveId] = useState('');

  useEffect(() => {
    let active = true;
    setQuranLoading(true);
    fetch(`/api/audio/quran/init?lang=${lang === 'en' ? 'en' : 'ar'}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const recs = Array.isArray(data.reciters) ? data.reciters : [];
        setReciters(recs);
        setSuwar(Array.isArray(data.suwar) ? data.suwar : []);
        setRadios(Array.isArray(data.radios) ? data.radios : []);
        if (recs.length > 0) {
          // Prefer Mishary Alafasy or Yasser Al-Dosari if available, else first reciter
          const preferred =
            recs.find((r) => /العفاسي|Alafasy/i.test(r.name)) ||
            recs.find((r) => /ياسر الدوسري|Dosari/i.test(r.name)) ||
            recs[0];
          setSelectedReciterId(preferred.id);
          setSelectedMoshafId(preferred.moshaf?.[0]?.id || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setQuranLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lang]);

  const fetchLessons = async (q = '') => {
    setLessonsLoading(true);
    setLessonsBlocked(false);
    try {
      const r = await fetch(`/api/audio/search?q=${encodeURIComponent(q)}`);
      if (!r.ok) return;
      const data = await r.json();
      setLessonsBlocked(Boolean(data.blocked));
      setLessons(Array.isArray(data.items) ? data.items : []);
      setIslamwayLinks(Array.isArray(data.islamway) ? data.islamway : []);
    } catch {
      // Non-blocking
    } finally {
      setLessonsLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'lessons' && lessons.length === 0 && !lessonsLoading && !lessonsBlocked) {
      fetchLessons('');
    }
  }, [subTab]);

  const filteredReciters = useMemo(() => {
    const q = reciterSearch.trim().toLowerCase();
    if (!q) return reciters;
    return reciters.filter((r) => r.name.toLowerCase().includes(q));
  }, [reciters, reciterSearch]);

  const selectedReciter = useMemo(
    () => reciters.find((r) => r.id === selectedReciterId) || reciters[0] || null,
    [reciters, selectedReciterId]
  );

  const selectedMoshaf = useMemo(() => {
    if (!selectedReciter?.moshaf?.length) return null;
    return (
      selectedReciter.moshaf.find((m) => m.id === selectedMoshafId) ||
      selectedReciter.moshaf[0]
    );
  }, [selectedReciter, selectedMoshafId]);

  const availableSuwar = useMemo(() => {
    if (!selectedMoshaf || !suwar.length) return [];
    const allowedIds = new Set(
      String(selectedMoshaf.surahList || '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter(Boolean)
    );
    const base = allowedIds.size > 0 ? suwar.filter((s) => allowedIds.has(s.id)) : suwar;
    const q = surahSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((s) => s.name.toLowerCase().includes(q) || String(s.id) === q);
  }, [selectedMoshaf, suwar, surahSearch]);

  const handlePlaySurah = (surah) => {
    if (!selectedReciter || !selectedMoshaf) return;
    const base = String(selectedMoshaf.server || '').endsWith('/')
      ? selectedMoshaf.server
      : `${selectedMoshaf.server}/`;
    const queue = availableSuwar.map((s) => ({
      id: `mp3q_${selectedReciter.id}_${selectedMoshaf.id}_${s.id}`,
      title: `${lang === 'ar' ? 'سورة' : 'Surah'} ${s.name}`,
      artist: `${selectedReciter.name} — ${selectedMoshaf.name}`,
      url: `${base}${padSurahId(s.id)}.mp3`,
      downloadUrl: `${base}${padSurahId(s.id)}.mp3`,
      source: 'MP3Quran',
      isLive: false,
    }));
    const startIdx = Math.max(
      0,
      queue.findIndex((x) => x.id === `mp3q_${selectedReciter.id}_${selectedMoshaf.id}_${surah.id}`)
    );
    if (currentTrack?.id === queue[startIdx]?.id) {
      onTogglePlay();
    } else {
      onPlayQueue(queue, startIdx);
    }
  };

  const handlePlayRadio = (radio) => {
    const queue = radios.map((r) => ({
      id: `radio_${r.id}`,
      title: r.name,
      artist: lang === 'ar' ? 'إذاعة مباشرة — بدون إعلانات' : 'Live Radio — Ad-Free',
      url: r.url,
      downloadUrl: '',
      source: 'MP3Quran Radio',
      isLive: true,
    }));
    const startIdx = Math.max(0, queue.findIndex((x) => x.id === `radio_${radio.id}`));
    if (currentTrack?.id === queue[startIdx]?.id) {
      onTogglePlay();
    } else {
      onPlayQueue(queue, startIdx);
    }
  };

  const handlePlayArchiveAudio = async (item) => {
    setLoadingArchiveId(item.externalId);
    try {
      const r = await fetch(`/api/archive/metadata/${encodeURIComponent(item.externalId)}`);
      if (!r.ok) return;
      const data = await r.json();
      const files = Array.isArray(data.audioFiles) ? data.audioFiles : [];
      if (files.length === 0) return;
      const queue = files.map((f, idx) => ({
        id: `archaud_${item.externalId}_${idx}`,
        title: f.title || `${item.titleAr} (${idx + 1})`,
        artist: item.scholarOrChannel || data.creator || 'Archive.org',
        url: f.url,
        downloadUrl: f.url,
        source: 'Archive.org',
        isLive: false,
      }));
      onPlayQueue(queue, 0);
    } finally {
      setLoadingArchiveId('');
    }
  };

  return (
    <div className="audio-hub">
      <div className="section-header" style={{ marginBottom: 16 }}>
        <div>
          <h1 className="section-heading" style={{ fontSize: '1.55rem' }}>
            <span className="section-accent-bar" />
            <Headphones size={22} style={{ color: 'var(--gold)' }} />
            <span>{t.audioTabTitle}</span>
          </h1>
          <p className="audio-hub-sub">{t.audioTabSub}</p>
        </div>
        <span className="meta-chip emerald">
          <ShieldCheck size={14} />
          <span>{t.adFreeBadge}</span>
        </span>
      </div>

      <div className="pill-group" style={{ marginBottom: 20 }}>
        <button
          type="button"
          className={`filter-pill ${subTab === 'quran' ? 'active' : ''}`}
          onClick={() => setSubTab('quran')}
        >
          <BookOpen size={15} />
          <span>{t.audioSubQuran}</span>
        </button>
        <button
          type="button"
          className={`filter-pill ${subTab === 'radios' ? 'active' : ''}`}
          onClick={() => setSubTab('radios')}
        >
          <Radio size={15} />
          <span>{t.audioSubRadios}</span>
        </button>
        <button
          type="button"
          className={`filter-pill ${subTab === 'lessons' ? 'active' : ''}`}
          onClick={() => setSubTab('lessons')}
        >
          <Mic size={15} />
          <span>{t.audioSubLessons}</span>
        </button>
      </div>

      {subTab === 'quran' && (
        <div>
          {quranLoading ? (
            <div className="playlist-loading-state">
              <Loader2 size={20} className="spin-icon" />
              <span>{lang === 'ar' ? 'جاري تحميل المصاحف والقراء...' : 'Loading reciters & surahs...'}</span>
            </div>
          ) : (
            <>
              <div className="audio-controls-grid">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{lang === 'ar' ? 'ابحث عن القارئ' : 'Search Reciter'}</label>
                  <input
                    type="search"
                    className="form-input"
                    value={reciterSearch}
                    onChange={(e) => setReciterSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: العفاسي، المنشاوي، الحصري، الدوسري...' : 'e.g. Alafasy, Minshawi, Husary...'}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{lang === 'ar' ? 'القارئ' : 'Reciter'}</label>
                  <select
                    className="form-select"
                    value={selectedReciter?.id || ''}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      setSelectedReciterId(nextId);
                      const rec = reciters.find((r) => r.id === nextId);
                      setSelectedMoshafId(rec?.moshaf?.[0]?.id || null);
                    }}
                  >
                    {filteredReciters.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{lang === 'ar' ? 'الرواية / المصحف' : 'Rewayah / Moshaf'}</label>
                  <select
                    className="form-select"
                    value={selectedMoshaf?.id || ''}
                    onChange={(e) => setSelectedMoshafId(Number(e.target.value))}
                  >
                    {(selectedReciter?.moshaf || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.surahTotal})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{lang === 'ar' ? 'ابحث عن السورة' : 'Search Surah'}</label>
                  <input
                    type="search"
                    className="form-input"
                    value={surahSearch}
                    onChange={(e) => setSurahSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'اسم أو رقم السورة...' : 'Surah name or number...'}
                  />
                </div>
              </div>

              <div className="surah-grid">
                {availableSuwar.map((s) => {
                  const base = String(selectedMoshaf?.server || '').endsWith('/')
                    ? selectedMoshaf.server
                    : `${selectedMoshaf?.server || ''}/`;
                  const mp3Url = `${base}${padSurahId(s.id)}.mp3`;
                  const trackId = `mp3q_${selectedReciter?.id}_${selectedMoshaf?.id}_${s.id}`;
                  const isActive = currentTrack?.id === trackId;

                  return (
                    <div key={s.id} className={`surah-card ${isActive ? 'active' : ''}`}>
                      <button
                        type="button"
                        className="surah-play-area"
                        onClick={() => handlePlaySurah(s)}
                      >
                        <span className="surah-num">{s.id}</span>
                        <div className="surah-info">
                          <span className="surah-name">
                            {lang === 'ar' ? `سورة ${s.name}` : s.name}
                          </span>
                          <span className="surah-meta">
                            {s.makkia
                              ? lang === 'ar'
                                ? 'مكية'
                                : 'Makki'
                              : lang === 'ar'
                              ? 'مدنية'
                              : 'Madani'}
                          </span>
                        </div>
                        <span className="surah-play-icon">
                          {isActive && isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                        </span>
                      </button>
                      <a
                        href={mp3Url}
                        download={`${s.name}.mp3`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="surah-download-btn"
                        title={t.downloadMp3}
                        aria-label={t.downloadMp3}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Download size={15} />
                      </a>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'radios' && (
        <div className="surah-grid">
          {radios.map((radio) => {
            const isActive = currentTrack?.id === `radio_${radio.id}`;
            return (
              <button
                key={radio.id}
                type="button"
                className={`surah-card ${isActive ? 'active' : ''}`}
                style={{ padding: '12px 14px' }}
                onClick={() => handlePlayRadio(radio)}
              >
                <span className="surah-num">
                  <Radio size={15} />
                </span>
                <div className="surah-info">
                  <span className="surah-name">{radio.name}</span>
                  <span className="surah-meta">{lang === 'ar' ? 'بث مباشر 24/7' : 'Live 24/7'}</span>
                </div>
                <span className="surah-play-icon">
                  {isActive && isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {subTab === 'lessons' && (
        <div>
          <form
            className="url-input-row"
            style={{ marginBottom: 18 }}
            onSubmit={(e) => {
              e.preventDefault();
              fetchLessons(lessonQuery.trim());
            }}
          >
            <input
              type="search"
              className="form-input"
              value={lessonQuery}
              onChange={(e) => setLessonQuery(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'ابحث عن دروس صوتية: فقه، سيرة، عقيدة، ابن عثيمين، ابن باز...'
                  : 'Search ad-free audio lessons (Archive.org)...'
              }
            />
            <button type="submit" className="btn btn-primary" disabled={lessonsLoading}>
              {lessonsLoading ? <Loader2 size={16} className="spin-icon" /> : <Search size={16} />}
              <span>{lang === 'ar' ? 'بحث' : 'Search'}</span>
            </button>
          </form>

          {lessonsBlocked && (
            <div className="empty-state" style={{ marginBottom: 18 }}>
              <div className="empty-state-policy-badge">
                <ShieldCheck size={15} />
                <span>{t.sunniBadge}</span>
              </div>
              <h3>{t.islamicSearchOnlyTitle}</h3>
              <p>{t.islamicSearchOnlySub}</p>
            </div>
          )}

          {lessonsLoading ? (
            <div className="playlist-loading-state">
              <Loader2 size={20} className="spin-icon" />
              <span>{lang === 'ar' ? 'جاري البحث في Archive.org...' : 'Searching Archive.org...'}</span>
            </div>
          ) : (
            <div className="surah-grid" style={{ marginBottom: 24 }}>
              {lessons.map((item) => (
                <div key={item.id} className="surah-card" style={{ padding: '12px 14px' }}>
                  <button
                    type="button"
                    className="surah-play-area"
                    style={{ padding: 0 }}
                    disabled={loadingArchiveId === item.externalId}
                    onClick={() => handlePlayArchiveAudio(item)}
                  >
                    <span className="surah-num">
                      {loadingArchiveId === item.externalId ? (
                        <Loader2 size={15} className="spin-icon" />
                      ) : (
                        <Play size={14} fill="currentColor" />
                      )}
                    </span>
                    <div className="surah-info">
                      <span className="surah-name">{item.titleAr}</span>
                      <span className="surah-meta">{item.scholarOrChannel} • Archive.org</span>
                    </div>
                  </button>
                </div>
              ))}
            </div>
          )}

          {islamwayLinks.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="section-header" style={{ marginBottom: 12 }}>
                <h2 className="section-heading" style={{ fontSize: '1.1rem' }}>
                  <span className="section-accent-bar" />
                  <span>{lang === 'ar' ? 'مكتبة طريق الإسلام (IslamWay)' : 'IslamWay Audio Library'}</span>
                </h2>
              </div>
              <div className="surah-grid">
                {islamwayLinks.map((col) => (
                  <a
                    key={col.id}
                    href={col.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="surah-card"
                    style={{ padding: '12px 14px', textDecoration: 'none' }}
                  >
                    <span className="surah-num">
                      <ExternalLink size={14} />
                    </span>
                    <div className="surah-info">
                      <span className="surah-name">{lang === 'ar' ? col.titleAr : col.titleEn}</span>
                      <span className="surah-meta">{col.scholarOrChannel}</span>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

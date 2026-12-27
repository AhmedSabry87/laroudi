import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Tv,
  Film,
  Volume2,
  VolumeX,
  ShieldAlert,
  FastForward,
  Plus,
  Trash2,
  RefreshCw,
  Play,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';

const HLS_SCRIPT_SRC = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';

function loadHlsLibrary() {
  return new Promise((resolve, reject) => {
    if (window.Hls) {
      resolve(window.Hls);
      return;
    }
    const existing = document.querySelector(`script[src="${HLS_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Hls));
      existing.addEventListener('error', reject);
      return;
    }
    const script = document.createElement('script');
    script.src = HLS_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve(window.Hls);
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const SCENE_GUARD_STORAGE_KEY = 'laroudi_scene_guard_v1';

function loadAllSavedSegments() {
  try {
    const raw = localStorage.getItem(SCENE_GUARD_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAllSavedSegments(map) {
  try {
    localStorage.setItem(SCENE_GUARD_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function parseClientM3u(text = '') {
  const lines = String(text).split(/\r?\n/);
  const items = [];
  let current = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const title = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : 'Video';
      const logoMatch = line.match(/tvg-logo="([^"]+)"/);
      current = {
        title,
        thumbnail: logoMatch?.[1] || '',
      };
    } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
      items.push({
        id: `local_${items.length}_${line.slice(0, 24)}`,
        title: current?.title || line.split('/').pop() || 'Local Stream',
        thumbnail: current?.thumbnail || '',
        directUrl: line,
        platform: 'local',
      });
      current = null;
    }
  }
  return items;
}

export function KidsTvHub({ lang = 'ar' }) {
  const isAr = lang === 'ar';
  const [subTab, setSubTab] = useState('vod'); // 'vod' | 'live'

  // Live IPTV state
  const [channels, setChannels] = useState([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [channelsError, setChannelsError] = useState('');
  const [selectedChannel, setSelectedChannel] = useState(null);
  const [streamError, setStreamError] = useState('');
  const [liveMuted, setLiveMuted] = useState(false);
  const liveVideoRef = useRef(null);
  const hlsInstanceRef = useRef(null);

  // Recorded Safe VOD state
  const [vodItems, setVodItems] = useState([]);
  const [loadingVod, setLoadingVod] = useState(false);
  const [selectedVod, setSelectedVod] = useState(null);
  const [vodStreamUrl, setVodStreamUrl] = useState('');
  const [vodLoadingStream, setVodLoadingStream] = useState(false);
  const [vodMuted, setVodMuted] = useState(false);
  const vodVideoRef = useRef(null);

  // Scene Guard state (persisted per video in localStorage)
  const [guardMode, setGuardMode] = useState('shield'); // 'shield' | 'skip'
  const [segmentsByVideo, setSegmentsByVideo] = useState(() => loadAllSavedSegments());
  const currentVideoKey = selectedVod?.id || 'default';
  const segments = segmentsByVideo[currentVideoKey] || [];
  const updateCurrentSegments = (updater) => {
    setSegmentsByVideo((prev) => {
      const current = prev[currentVideoKey] || [];
      const next = typeof updater === 'function' ? updater(current) : updater;
      const updated = { ...prev, [currentVideoKey]: next };
      saveAllSavedSegments(updated);
      return updated;
    });
  };
  const [activeShield, setActiveShield] = useState(null); // { endSec, remaining, label }
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [newLabel, setNewLabel] = useState('');

  // Local-only direct stream URL (never sent to server)
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [customStreamActive, setCustomStreamActive] = useState(false);

  // Modern Islamic kids cartoons (YouTube official safe sources)
  const [modernItems, setModernItems] = useState([]);
  const [loadingModern, setLoadingModern] = useState(false);
  const [selectedModern, setSelectedModern] = useState(null);

  // Load IPTV-org filtered Islamic kids channels
  const fetchChannels = async () => {
    setLoadingChannels(true);
    setChannelsError('');
    try {
      const res = await fetch('/api/kids-tv/channels');
      if (!res.ok) throw new Error('Failed to load channels');
      const data = await res.json();
      const list = Array.isArray(data.channels) ? data.channels : [];
      setChannels(list);
      if (list.length > 0 && !selectedChannel) {
        setSelectedChannel(list[0]);
      }
    } catch {
      setChannelsError(
        isAr ? 'تعذر تحميل قنوات iptv-org حالياً. حاول مرة أخرى.' : 'Could not load iptv-org channels right now.'
      );
    } finally {
      setLoadingChannels(false);
    }
  };

  useEffect(() => {
    fetchChannels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load Archive.org ad-free Islamic kids cartoons from dedicated /api/kids-tv/vod
  useEffect(() => {
    if (vodItems.length > 0) return;
    let active = true;
    async function loadVod() {
      setLoadingVod(true);
      try {
        const res = await fetch('/api/kids-tv/vod');
        if (!res.ok) return;
        const data = await res.json();
        const items = Array.isArray(data.items) ? data.items : [];
        if (active) {
          setVodItems(items);
          if (items.length > 0) {
            setSelectedVod(items[0]);
          }
        }
      } catch {
        // Non-blocking
      } finally {
        if (active) setLoadingVod(false);
      }
    }
    loadVod();
    return () => {
      active = false;
    };
  }, [vodItems.length]);

  // Attach HLS player for Live Channels
  useEffect(() => {
    if (subTab !== 'live' || !selectedChannel?.url || !liveVideoRef.current) return;
    const video = liveVideoRef.current;
    setStreamError('');

    if (hlsInstanceRef.current) {
      hlsInstanceRef.current.destroy();
      hlsInstanceRef.current = null;
    }

    let cancelled = false;
    const url = selectedChannel.url;

    const attach = async () => {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
        video.play().catch(() => {});
        return;
      }
      try {
        const Hls = await loadHlsLibrary();
        if (cancelled || !liveVideoRef.current) return;
        if (Hls && Hls.isSupported()) {
          const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
          hlsInstanceRef.current = hls;
          hls.loadSource(url);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            video.play().catch(() => {});
          });
          hls.on(Hls.Events.ERROR, (_, data) => {
            if (data?.fatal) {
              setStreamError(
                isAr
                  ? 'البث المباشر لهذه القناة متوقف مؤقتاً من المصدر. جرّب قناة أخرى.'
                  : 'This live stream is temporarily unavailable from the source. Try another channel.'
              );
            }
          });
        } else {
          video.src = url;
        }
      } catch {
        if (!cancelled) {
          setStreamError(
            isAr ? 'تعذر تشغيل مشغل HLS على هذا المتصفح.' : 'Could not initialize HLS player in this browser.'
          );
        }
      }
    };

    attach();

    return () => {
      cancelled = true;
      if (hlsInstanceRef.current) {
        hlsInstanceRef.current.destroy();
        hlsInstanceRef.current = null;
      }
    };
  }, [subTab, selectedChannel, isAr]);

  // Load direct MP4 stream for selected Archive.org VOD item (or local playlist item)
  useEffect(() => {
    if (subTab !== 'vod' || !selectedVod) return;
    if (selectedVod.platform === 'local') {
      if (selectedVod.directUrl) {
        setVodStreamUrl(selectedVod.directUrl);
        setActiveShield(null);
      }
      return;
    }
    let active = true;
    async function loadMeta() {
      setVodLoadingStream(true);
      setVodStreamUrl('');
      setActiveShield(null);
      try {
        const identifier = selectedVod.externalId || selectedVod.id;
        const res = await fetch(`/api/archive/metadata/${encodeURIComponent(identifier)}`);
        if (!res.ok) return;
        const data = await res.json();
        const files = Array.isArray(data.videoFiles)
          ? data.videoFiles
          : Array.isArray(data.files)
            ? data.files
            : [];
        const mp4 = files.find((f) => String(f.name || f.url || '').toLowerCase().endsWith('.mp4')) || files[0];
        const url = mp4?.url || data.streamUrl || '';
        if (active && url) setVodStreamUrl(url);
      } catch {
        // Ignore
      } finally {
        if (active) setVodLoadingStream(false);
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, [subTab, selectedVod]);

  const sortedSegments = useMemo(
    () => [...segments].sort((a, b) => a.startSec - b.startSec),
    [segments]
  );

  // Scene Guard timeupdate handler
  const handleVodTimeUpdate = () => {
    const video = vodVideoRef.current;
    if (!video) return;
    const t = video.currentTime;

    const hit = sortedSegments.find((seg) => t >= seg.startSec && t < seg.endSec);
    if (!hit) {
      if (activeShield) setActiveShield(null);
      return;
    }

    if (guardMode === 'skip') {
      video.currentTime = hit.endSec + 0.1;
      setActiveShield(null);
    } else {
      const remaining = Math.max(1, Math.ceil(hit.endSec - t));
      setActiveShield({
        endSec: hit.endSec,
        remaining,
        label: hit.label || (isAr ? 'مشهد غير مناسب للأطفال' : 'Unsuitable scene'),
      });
    }
  };

  const handleAddSegment = (e) => {
    e.preventDefault();
    const s = Number(newStart);
    const end = Number(newEnd);
    if (!Number.isFinite(s) || !Number.isFinite(end) || end <= s || s < 0) return;
    updateCurrentSegments((prev) => [
      ...prev,
      {
        id: `seg-${Date.now()}`,
        startSec: s,
        endSec: end,
        label: newLabel.trim() || (isAr ? 'مقطع محجوب' : 'Blocked segment'),
      },
    ]);
    setNewStart('');
    setNewEnd('');
    setNewLabel('');
  };

  const handleQuickTest = () => {
    const video = vodVideoRef.current;
    if (!video) return;
    const start = Math.floor(video.currentTime) + 1;
    const end = start + 8;
    updateCurrentSegments((prev) => [
      ...prev.filter((x) => x.id !== 'quick-test'),
      { id: 'quick-test', startSec: start, endSec: end, label: isAr ? 'اختبار الحماية' : 'Guard test' },
    ]);
    video.play().catch(() => {});
  };

  // Load modern Islamic kids cartoons from official safe YouTube discovery
  useEffect(() => {
    if (subTab !== 'modern' || modernItems.length > 0) return;
    let active = true;
    async function loadModern() {
      setLoadingModern(true);
      try {
        const res = await fetch(
          `/api/discover?section=kids&q=${encodeURIComponent('كرتون إسلامي للأطفال')}&page=1&kidsOnly=1`
        );
        if (!res.ok) return;
        const data = await res.json();
        const items = (Array.isArray(data.items) ? data.items : []).filter(
          (item) => item.platform === 'youtube' && (item.externalId || item.id)
        );
        if (active) {
          setModernItems(items);
          if (items.length > 0) setSelectedModern(items[0]);
        }
      } catch {
        // Non-blocking
      } finally {
        if (active) setLoadingModern(false);
      }
    }
    loadModern();
    return () => {
      active = false;
    };
  }, [subTab, modernItems.length]);

  const handlePlayCustomUrl = async (e) => {
    e.preventDefault();
    const trimmed = customUrlInput.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    setActiveShield(null);

    if (/\.m3u(\?.*)?$/i.test(trimmed) && !/\.m3u8(\?.*)?$/i.test(trimmed)) {
      setVodLoadingStream(true);
      try {
        const res = await fetch(trimmed);
        if (!res.ok) throw new Error('Failed to fetch M3U');
        const text = await res.text();
        const parsed = parseClientM3u(text);
        if (parsed.length > 0) {
          setVodItems(parsed);
          setSelectedVod(parsed[0]);
          setVodStreamUrl(parsed[0].directUrl);
          setCustomStreamActive(true);
          setSubTab('vod');
          return;
        }
      } catch {
        // Fall through to showing error if CORS blocks it
      } finally {
        setVodLoadingStream(false);
      }
      return;
    }

    setSelectedVod({
      id: `local_${trimmed.slice(0, 48)}`,
      title: isAr ? 'رابط محلي مباشر' : 'Local Direct Stream',
      directUrl: trimmed,
      platform: 'local',
    });
    setVodStreamUrl(trimmed);
    setCustomStreamActive(true);
    setSubTab('vod');
  };

  return (
    <section className="kids-tv-shell" aria-label={isAr ? 'لارودي كيدز تي في' : 'Laroudi Kids TV'}>
      <div className="kids-tv-header">
        <div>
          <div className="kids-tv-eyebrow">
            <ShieldCheck size={15} />
            <span>{isAr ? 'بث آمن ومُفلتر · أهل السنة والجماعة' : 'Safe & Filtered · Ahl al-Sunnah'}</span>
          </div>
          <h1 className="kids-tv-title">
            {isAr ? 'لارودي كيدز تي في' : 'Laroudi Kids TV'}
          </h1>
          <p className="kids-tv-desc">
            {isAr
              ? 'قنوات أطفال إسلامية مباشرة عبر iptv-org + مشغل كرتون مسجل آمن بحماية المشاهد (تخطي أو شاشة سوداء بعداد).'
              : 'Live Islamic kids channels from iptv-org plus a safe recorded VOD player with Auto-Skip or Black-Screen Countdown Shield.'}
          </p>
        </div>

        <div className="kids-tv-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'modern'}
            className={`kids-tv-tab ${subTab === 'modern' ? 'active' : ''}`}
            onClick={() => setSubTab('modern')}
          >
            <Play size={16} />
            <span>{isAr ? 'كرتون إسلامي حديث' : 'Modern Islamic Cartoons'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'vod'}
            className={`kids-tv-tab ${subTab === 'vod' ? 'active' : ''}`}
            onClick={() => setSubTab('vod')}
          >
            <Film size={16} />
            <span>{isAr ? 'كرتون مسجل + حماية' : 'Recorded VOD + Guard'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'live'}
            className={`kids-tv-tab ${subTab === 'live' ? 'active' : ''}`}
            onClick={() => setSubTab('live')}
          >
            <Tv size={16} />
            <span>{isAr ? 'قنوات مباشرة (iptv-org)' : 'Live TV (iptv-org)'}</span>
          </button>
        </div>
      </div>

      {/* Local-only direct stream URL bar (runs strictly in browser, never sent to server) */}
      <form className="kids-tv-segment-form" onSubmit={handlePlayCustomUrl} style={{ marginBottom: 4 }}>
        <input
          type="url"
          placeholder={
            isAr
              ? 'رابط مباشر محلي (MP4 أو M3U8) — يعمل في متصفحك فقط ولا يُرسل للسيرفر'
              : 'Local direct URL (MP4 or M3U8) — plays in your browser only, never sent to server'
          }
          value={customUrlInput}
          onChange={(e) => setCustomUrlInput(e.target.value)}
          style={{ flex: '1 1 300px' }}
          required
        />
        <button type="submit" className="btn btn-primary">
          <Play size={15} />
          <span>{isAr ? 'تشغيل محلي مع الحماية' : 'Play Locally'}</span>
        </button>
      </form>

      {subTab === 'modern' ? (
        <div className="kids-tv-layout">
          <div className="kids-tv-player-panel">
            <div className="kids-tv-video-frame">
              {selectedModern ? (
                <iframe
                  title={selectedModern.title}
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                    selectedModern.externalId || selectedModern.id
                  )}?rel=0&modestbranding=1`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  style={{ width: '100%', height: '100%', border: 0 }}
                />
              ) : (
                <div className="kids-tv-overlay-error">
                  <Play size={28} />
                  <p>
                    {loadingModern
                      ? isAr
                        ? 'جاري تحميل الكرتون الإسلامي الحديث...'
                        : 'Loading modern Islamic cartoons...'
                      : isAr
                        ? 'اختر حلقة من القائمة الجانبية'
                        : 'Select an episode from the sidebar'}
                  </p>
                </div>
              )}
            </div>
            {selectedModern && (
              <div className="kids-tv-controls-bar">
                <div>
                  <strong className="kids-tv-now-playing">{selectedModern.title}</strong>
                  <span className="kids-tv-channel-tag">
                    {selectedModern.channelTitle || (isAr ? 'قناة رسمية آمنة' : 'Official Safe Channel')}
                  </span>
                </div>
              </div>
            )}
          </div>

          <aside className="kids-tv-sidebar">
            <h2 className="kids-tv-sidebar-title">
              {isAr ? `كرتون إسلامي حديث (${modernItems.length})` : `Modern Islamic Cartoons (${modernItems.length})`}
            </h2>
            {loadingModern && (
              <p className="kids-tv-muted-text">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
            )}
            <div className="kids-tv-channel-list">
              {modernItems.map((item) => {
                const isSelected = selectedModern?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`kids-tv-channel-item ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedModern(item)}
                  >
                    {item.thumbnail ? (
                      <img src={item.thumbnail} alt={item.title} className="kids-tv-channel-logo" loading="lazy" />
                    ) : (
                      <div className="kids-tv-channel-logo placeholder">
                        <Play size={16} />
                      </div>
                    )}
                    <div className="kids-tv-channel-meta">
                      <span className="name">{item.title}</span>
                      <span className="group">{item.channelTitle || 'YouTube'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : subTab === 'live' ? (
        <div className="kids-tv-layout">
          <div className="kids-tv-player-panel">
            <div className="kids-tv-video-frame">
              <video
                ref={liveVideoRef}
                controls
                autoPlay
                playsInline
                muted={liveMuted}
                className="kids-tv-video"
              />
              {streamError && (
                <div className="kids-tv-overlay-error">
                  <AlertCircle size={28} />
                  <p>{streamError}</p>
                </div>
              )}
            </div>

            <div className="kids-tv-controls-bar">
              <div>
                <strong className="kids-tv-now-playing">
                  {selectedChannel?.name || (isAr ? 'اختر قناة' : 'Select a channel')}
                </strong>
                {selectedChannel?.group && (
                  <span className="kids-tv-channel-tag">{selectedChannel.group}</span>
                )}
              </div>
              <div className="kids-tv-actions">
                <button
                  type="button"
                  className={`btn btn-secondary ${liveMuted ? 'btn-emerald' : ''}`}
                  onClick={() => setLiveMuted((m) => !m)}
                >
                  {liveMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  <span>
                    {liveMuted
                      ? isAr
                        ? 'الصوت مكتوم'
                        : 'Muted'
                      : isAr
                        ? 'كتم الموسيقى'
                        : 'Mute Audio'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={fetchChannels}
                  disabled={loadingChannels}
                >
                  <RefreshCw size={15} />
                  <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                </button>
              </div>
            </div>
          </div>

          <aside className="kids-tv-sidebar">
            <h2 className="kids-tv-sidebar-title">
              {isAr ? `القنوات المتاحة (${channels.length})` : `Available Channels (${channels.length})`}
            </h2>
            {loadingChannels && (
              <p className="kids-tv-muted-text">{isAr ? 'جاري تحميل القنوات...' : 'Loading channels...'}</p>
            )}
            {channelsError && <p className="kids-tv-error-text">{channelsError}</p>}
            <div className="kids-tv-channel-list">
              {channels.map((ch) => {
                const isSelected = selectedChannel?.url === ch.url;
                return (
                  <button
                    key={ch.id || ch.url}
                    type="button"
                    className={`kids-tv-channel-item ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedChannel(ch)}
                  >
                    {ch.logo ? (
                      <img src={ch.logo} alt={ch.name} className="kids-tv-channel-logo" loading="lazy" />
                    ) : (
                      <div className="kids-tv-channel-logo placeholder">
                        <Tv size={16} />
                      </div>
                    )}
                    <div className="kids-tv-channel-meta">
                      <span className="name">{ch.name}</span>
                      <span className="group">{ch.group || 'Islamic TV'}</span>
                    </div>
                    <Play size={14} className="play-icon" />
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : (
        <div className="kids-tv-layout">
          <div className="kids-tv-player-panel">
            <div className="kids-tv-video-frame">
              {vodStreamUrl ? (
                <video
                  ref={vodVideoRef}
                  src={vodStreamUrl}
                  controls
                  playsInline
                  muted={vodMuted}
                  onTimeUpdate={handleVodTimeUpdate}
                  className="kids-tv-video"
                />
              ) : (
                <div className="kids-tv-overlay-error">
                  <Film size={28} />
                  <p>
                    {vodLoadingStream || loadingVod
                      ? isAr
                        ? 'جاري تجهيز الفيديو الآمن من Archive.org...'
                        : 'Preparing safe video from Archive.org...'
                      : isAr
                        ? 'اختر حلقة من القائمة الجانبية'
                        : 'Select an episode from the list'}
                  </p>
                </div>
              )}

              {activeShield && (
                <div className="kids-tv-shield-overlay" role="alert">
                  <ShieldAlert size={44} />
                  <h3>{isAr ? 'مشهد غير مناسب للأطفال' : 'Scene Blocked for Kids'}</h3>
                  <p>{activeShield.label}</p>
                  <div className="kids-tv-countdown">
                    {isAr
                      ? `انتظر ${activeShield.remaining} ثانية...`
                      : `Resuming in ${activeShield.remaining}s...`}
                  </div>
                </div>
              )}
            </div>

            <div className="kids-tv-controls-bar">
              <div className="kids-tv-guard-modes">
                <button
                  type="button"
                  className={`btn btn-secondary ${guardMode === 'shield' ? 'btn-emerald' : ''}`}
                  onClick={() => setGuardMode('shield')}
                >
                  <ShieldAlert size={16} />
                  <span>{isAr ? 'شاشة سوداء بعداد' : 'Black-Screen Shield'}</span>
                </button>
                <button
                  type="button"
                  className={`btn btn-secondary ${guardMode === 'skip' ? 'btn-emerald' : ''}`}
                  onClick={() => setGuardMode('skip')}
                >
                  <FastForward size={16} />
                  <span>{isAr ? 'تخطي تلقائي' : 'Auto-Skip'}</span>
                </button>
              </div>
              <div className="kids-tv-actions">
                <button
                  type="button"
                  className={`btn btn-secondary ${vodMuted ? 'btn-emerald' : ''}`}
                  onClick={() => setVodMuted((m) => !m)}
                >
                  {vodMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  <span>
                    {vodMuted
                      ? isAr
                        ? 'الصوت مكتوم'
                        : 'Muted'
                      : isAr
                        ? 'كتم الموسيقى'
                        : 'Mute Audio'}
                  </span>
                </button>
                <button type="button" className="btn btn-primary" onClick={handleQuickTest}>
                  <span>{isAr ? 'جرّب الحماية الآن' : 'Test Guard Now'}</span>
                </button>
              </div>
            </div>

            <div className="kids-tv-segments-box">
              <h3>{isAr ? 'المقاطع المحجوبة (Scene Guard)' : 'Blocked Segments (Scene Guard)'}</h3>
              <form className="kids-tv-segment-form" onSubmit={handleAddSegment}>
                <input
                  type="number"
                  min="0"
                  placeholder={isAr ? 'من (ثانية)' : 'Start (s)'}
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  required
                />
                <input
                  type="number"
                  min="1"
                  placeholder={isAr ? 'إلى (ثانية)' : 'End (s)'}
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  required
                />
                <input
                  type="text"
                  placeholder={isAr ? 'السبب (اختياري)' : 'Reason (optional)'}
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                />
                <button type="submit" className="btn btn-primary">
                  <Plus size={15} />
                  <span>{isAr ? 'إضافة' : 'Add'}</span>
                </button>
              </form>

              <div className="kids-tv-segments-list">
                {sortedSegments.map((seg) => (
                  <div key={seg.id} className="kids-tv-segment-chip">
                    <span>
                      {formatSec(seg.startSec)} → {formatSec(seg.endSec)} · {seg.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCurrentSegments((prev) => prev.filter((x) => x.id !== seg.id))}
                      aria-label={isAr ? 'حذف' : 'Remove'}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <aside className="kids-tv-sidebar">
            <h2 className="kids-tv-sidebar-title">
              {isAr ? 'مقاطع Archive.org الآمنة' : 'Safe Archive.org Videos'}
            </h2>
            {loadingVod && (
              <p className="kids-tv-muted-text">{isAr ? 'جاري البحث...' : 'Loading videos...'}</p>
            )}
            <div className="kids-tv-channel-list">
              {vodItems.map((item) => {
                const isSelected = selectedVod?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`kids-tv-channel-item ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedVod(item)}
                  >
                    {item.thumbnail ? (
                      <img src={item.thumbnail} alt={item.title} className="kids-tv-channel-logo" loading="lazy" />
                    ) : (
                      <div className="kids-tv-channel-logo placeholder">
                        <Film size={16} />
                      </div>
                    )}
                    <div className="kids-tv-channel-meta">
                      <span className="name">{item.title}</span>
                      <span className="group">Archive.org · MP4</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}

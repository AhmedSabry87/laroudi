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
      const groupMatch = line.match(/group-title="([^"]+)"/);
      current = {
        title,
        thumbnail: logoMatch?.[1] || '',
        group: groupMatch?.[1]?.trim() || 'عام',
      };
    } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
      items.push({
        id: `local_${items.length}_${line.slice(0, 24)}`,
        title: current?.title || line.split('/').pop() || 'Local Stream',
        thumbnail: current?.thumbnail || '',
        group: current?.group || 'عام',
        directUrl: line,
        platform: 'local',
      });
      current = null;
    }
  }
  return items;
}

function getSavedPlaylistsKey(userId) {
  return `laroudi_saved_m3u_v1_${userId || 'guest'}`;
}

function loadSavedPlaylists(userId) {
  try {
    const raw = localStorage.getItem(getSavedPlaylistsKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function persistSavedPlaylists(userId, list) {
  try {
    localStorage.setItem(getSavedPlaylistsKey(userId), JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function KidsTvHub({ lang = 'ar', userId = 'guest' }) {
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

  // Local-only M3U / direct stream tab state (never sent to server)
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [aliasInput, setAliasInput] = useState('');
  const [savedPlaylists, setSavedPlaylists] = useState(() => loadSavedPlaylists(userId));
  const [localItems, setLocalItems] = useState([]);
  const [selectedLocal, setSelectedLocal] = useState(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localMuted, setLocalMuted] = useState(false);
  const [localMusicReduce, setLocalMusicReduce] = useState(false);
  const localVideoRef = useRef(null);
  const localAudioCtxRef = useRef(null);
  const localSourceRef = useRef(null);
  const localFiltersRef = useRef(null);

  const toggleLocalMusicReduce = () => {
    const video = localVideoRef.current;
    if (!video) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!localAudioCtxRef.current) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(video);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 180;
        const peak = ctx.createBiquadFilter();
        peak.type = 'peaking';
        peak.frequency.value = 1800;
        peak.Q.value = 1.0;
        peak.gain.value = 5;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3800;
        localAudioCtxRef.current = ctx;
        localSourceRef.current = source;
        localFiltersRef.current = { hp, peak, lp };
      }
      const ctx = localAudioCtxRef.current;
      const source = localSourceRef.current;
      const { hp, peak, lp } = localFiltersRef.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const nextOn = !localMusicReduce;
      source.disconnect();
      hp.disconnect();
      peak.disconnect();
      lp.disconnect();
      if (nextOn) {
        source.connect(hp);
        hp.connect(peak);
        peak.connect(lp);
        lp.connect(ctx.destination);
      } else {
        source.connect(ctx.destination);
      }
      setLocalMusicReduce(nextOn);
    } catch {
      setLocalError(
        isAr
          ? 'تعذر تفعيل فلتر عزل الموسيقى على هذا البث (قد يكون محظوراً بـ CORS).'
          : 'Could not enable music-reduce filter on this stream (likely CORS-restricted).'
      );
    }
  };

  // Reload saved playlists whenever the signed-in account changes
  useEffect(() => {
    setSavedPlaylists(loadSavedPlaylists(userId));
  }, [userId]);

  const savePlaylistEntry = (entry) => {
    setSavedPlaylists((prev) => {
      const deduped = prev.filter((p) => p.alias !== entry.alias && (!entry.url || p.url !== entry.url));
      const next = [entry, ...deduped].slice(0, 20);
      persistSavedPlaylists(userId, next);
      return next;
    });
  };

  const removeSavedPlaylist = (id) => {
    setSavedPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== id);
      persistSavedPlaylists(userId, next);
      return next;
    });
  };

  const renameSavedPlaylist = (id) => {
    const target = savedPlaylists.find((p) => p.id === id);
    if (!target) return;
    const nextName = window.prompt(
      isAr ? 'اكتب الاسم الجديد للقائمة:' : 'Enter new playlist name:',
      target.alias
    );
    if (!nextName || !nextName.trim()) return;
    setSavedPlaylists((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, alias: nextName.trim() } : p));
      persistSavedPlaylists(userId, next);
      return next;
    });
  };

  // Large M3U search, category, health check & pagination
  const [localSearch, setLocalSearch] = useState('');
  const [localCategory, setLocalCategory] = useState('all');
  const [localHealthFilter, setLocalHealthFilter] = useState('all'); // 'all' | 'working' | 'broken'
  const [localHealthMap, setLocalHealthMap] = useState({});
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthProgress, setHealthProgress] = useState({ done: 0, total: 0 });
  const healthAbortRef = useRef(false);
  const [localVisibleCount, setLocalVisibleCount] = useState(300);

  const localCategories = useMemo(() => {
    const counts = new Map();
    for (const item of localItems) {
      const g = item.group || 'عام';
      counts.set(g, (counts.get(g) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60);
  }, [localItems]);

  const filteredLocalItems = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    return localItems
      .filter((item) => {
        if (localCategory !== 'all' && (item.group || 'عام') !== localCategory) return false;
        if (localHealthFilter === 'working' && localHealthMap[item.id] !== 'working') return false;
        if (localHealthFilter === 'broken' && localHealthMap[item.id] !== 'broken') return false;
        if (q) {
          const hay = `${item.title || ''} ${item.group || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        String(a.title || '').localeCompare(String(b.title || ''), ['ar', 'en'], {
          sensitivity: 'base',
        })
      );
  }, [localItems, localCategory, localHealthFilter, localHealthMap, localSearch]);

  const localWorkingCount = useMemo(
    () => localItems.filter((i) => localHealthMap[i.id] === 'working').length,
    [localItems, localHealthMap]
  );
  const localBrokenCount = useMemo(
    () => localItems.filter((i) => localHealthMap[i.id] === 'broken').length,
    [localItems, localHealthMap]
  );

  const handleStopHealthCheck = () => {
    healthAbortRef.current = true;
  };

  const handleCheckLocalHealth = async () => {
    if (checkingHealth || filteredLocalItems.length === 0) return;
    healthAbortRef.current = false;
    setCheckingHealth(true);
    const batch = filteredLocalItems;
    setHealthProgress({ done: 0, total: batch.length });
    const nextMap = { ...localHealthMap };

    for (let i = 0; i < batch.length; i += 12) {
      if (healthAbortRef.current) break;
      const chunk = batch.slice(i, i + 12);
      await Promise.all(
        chunk.map(async (item) => {
          if (healthAbortRef.current) return;
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 3000);
          try {
            const res = await fetch(item.directUrl, { method: 'GET', signal: ctrl.signal });
            nextMap[item.id] = res.ok ? 'working' : 'broken';
          } catch {
            nextMap[item.id] = 'broken';
          } finally {
            clearTimeout(timer);
          }
        })
      );
      setLocalHealthMap({ ...nextMap });
      setHealthProgress({ done: Math.min(i + chunk.length, batch.length), total: batch.length });
    }
    setCheckingHealth(false);
  };

  // Modern Islamic kids cartoons (YouTube official safe sources)
  const [modernItems, setModernItems] = useState([]);
  const [loadingModern, setLoadingModern] = useState(false);
  const [selectedModern, setSelectedModern] = useState(null);

  // PIN-locked Kids YouTube tab (Parents only)
  const ytPinStorageKey = `laroudi_yt_kids_pin_${userId || 'guest'}`;
  const [ytSavedPin, setYtSavedPin] = useState(() => {
    try {
      return localStorage.getItem(`laroudi_yt_kids_pin_${userId || 'guest'}`) || '';
    } catch {
      return '';
    }
  });
  const [ytUnlocked, setYtUnlocked] = useState(false);
  const [ytPinInput, setYtPinInput] = useState('');
  const [ytPinError, setYtPinError] = useState('');
  const [ytSearchQuery, setYtSearchQuery] = useState('قصص أطفال إسلامية');
  const [ytItems, setYtItems] = useState([]);
  const [ytPage, setYtPage] = useState(1);
  const [ytLoading, setYtLoading] = useState(false);
  const [selectedYt, setSelectedYt] = useState(null);

  useEffect(() => {
    try {
      setYtSavedPin(localStorage.getItem(ytPinStorageKey) || '');
    } catch {
      setYtSavedPin('');
    }
    setYtUnlocked(false);
  }, [ytPinStorageKey]);

  const handleYtSearch = async (queryText, pageNum = 1, append = false) => {
    const q = String(queryText ?? ytSearchQuery).trim() || 'قصص أطفال';
    setYtLoading(true);
    try {
      const res = await fetch(
        `/api/kids-tv/yt-search?q=${encodeURIComponent(q)}&page=${pageNum}`
      );
      if (!res.ok) return;
      const data = await res.json();
      const incoming = Array.isArray(data.items) ? data.items : [];
      setYtPage(pageNum);
      setYtItems((prev) => {
        if (!append) return incoming;
        const seen = new Set(prev.map((x) => x.externalId || x.id));
        const merged = [...prev];
        for (const item of incoming) {
          const k = item.externalId || item.id;
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(item);
          }
        }
        return merged;
      });
      if (!append && incoming.length > 0) setSelectedYt(incoming[0]);
    } catch {
      // Non-blocking
    } finally {
      setYtLoading(false);
    }
  };

  const handleYtPinSubmit = (e) => {
    e.preventDefault();
    const cleaned = ytPinInput.trim();
    if (cleaned.length < 4) {
      setYtPinError(isAr ? 'الرقم السري يجب أن يكون 4 أرقام على الأقل.' : 'PIN must be at least 4 digits.');
      return;
    }
    if (!ytSavedPin) {
      try {
        localStorage.setItem(ytPinStorageKey, cleaned);
      } catch {
        // Ignore
      }
      setYtSavedPin(cleaned);
      setYtUnlocked(true);
      setYtPinInput('');
      setYtPinError('');
      if (ytItems.length === 0) handleYtSearch();
      return;
    }
    if (cleaned !== ytSavedPin) {
      setYtPinError(isAr ? 'الرقم السري غير صحيح. حاول مرة أخرى.' : 'Incorrect PIN. Please try again.');
      return;
    }
    setYtUnlocked(true);
    setYtPinInput('');
    setYtPinError('');
    if (ytItems.length === 0) handleYtSearch();
  };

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

  // Attach HLS player (or direct MP4) for the Local M3U tab
  useEffect(() => {
    if (subTab !== 'local' || !selectedLocal?.directUrl || !localVideoRef.current) return;
    const video = localVideoRef.current;
    const url = selectedLocal.directUrl;
    setLocalError('');

    if (hlsInstanceRef.current) {
      hlsInstanceRef.current.destroy();
      hlsInstanceRef.current = null;
    }

    const isHls = /\.m3u8(\?.*)?$/i.test(url) || (!/\.(mp4|webm|ogg)(\?.*)?$/i.test(url) && /m3u8|hls|stream/i.test(url));
    if (!isHls) {
      video.src = url;
      video.play().catch(() => {});
      return;
    }

    let cancelled = false;
    const attach = async () => {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
        video.play().catch(() => {});
        return;
      }
      try {
        const Hls = await loadHlsLibrary();
        if (cancelled || !localVideoRef.current) return;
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
              setLocalError(
                isAr
                  ? 'تعذر تشغيل هذا البث في المتصفح (قد يكون محجوب جغرافياً Geo-blocked أو محظور بـ CORS).'
                  : 'Could not play this stream in the browser (may be geo-blocked or CORS-restricted).'
              );
            }
          });
        } else {
          video.src = url;
        }
      } catch {
        if (!cancelled) {
          setLocalError(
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
  }, [subTab, selectedLocal, isAr]);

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
    setLocalError('');
    setActiveShield(null);

    if (!/^https?:\/\//i.test(trimmed)) {
      setLocalError(isAr ? 'الرجاء إدخال رابط صحيح يبدأ بـ http:// أو https://' : 'Please enter a valid http(s) URL.');
      return;
    }

    if (/\.m3u(\?.*)?$/i.test(trimmed) && !/\.m3u8(\?.*)?$/i.test(trimmed)) {
      setLocalLoading(true);
      setLocalItems([]);
      setSelectedLocal(null);
      try {
        const res = await fetch(trimmed);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const text = await res.text();
        const parsed = parseClientM3u(text);
        if (parsed.length === 0) {
          setLocalError(
            isAr
              ? 'تم فتح الملف لكن لم يتم العثور على روابط فيديو بداخله (#EXTINF).'
              : 'Playlist fetched, but no playable links were found inside.'
          );
          return;
        }
        const alias = aliasInput.trim() || trimmed.split('/').pop()?.replace(/\?.*$/, '') || 'M3U Playlist';
        savePlaylistEntry({
          id: `pl_${Date.now()}`,
          alias,
          type: 'url',
          url: trimmed,
          count: parsed.length,
          savedAt: Date.now(),
        });
        setAliasInput('');
        setLocalItems(parsed);
        setSelectedLocal(parsed[0]);
        setSubTab('local');
      } catch (err) {
        setLocalError(
          isAr
            ? `تعذر قراءة قائمة M3U مباشرة من المتصفح (غالباً بسبب حظر CORS من السيرفر المستضيف). (${err?.message || 'Error'})`
            : `Could not fetch M3U playlist directly in browser (likely CORS blocked by host). (${err?.message || 'Error'})`
        );
      } finally {
        setLocalLoading(false);
      }
      return;
    }

    const alias = aliasInput.trim() || trimmed.split('/').pop()?.replace(/\?.*$/, '') || (isAr ? 'رابط مباشر' : 'Direct Stream');
    const item = {
      id: `local_${trimmed.slice(0, 48)}`,
      title: alias,
      directUrl: trimmed,
      platform: 'local',
    };
    savePlaylistEntry({
      id: `pl_${Date.now()}`,
      alias,
      type: 'url',
      url: trimmed,
      items: [item],
      count: 1,
      savedAt: Date.now(),
    });
    setAliasInput('');
    setLocalItems([item]);
    setSelectedLocal(item);
    setSubTab('local');
  };

  const handleLocalFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError('');
    setLocalLoading(true);
    try {
      const text = await file.text();
      const parsed = parseClientM3u(text);
      if (parsed.length === 0) {
        setLocalError(
          isAr
            ? 'تم قراءة الملف لكن لم يتم العثور على روابط فيديو بداخله (#EXTINF).'
            : 'File read, but no playable links were found inside.'
        );
        return;
      }
      const alias = aliasInput.trim() || file.name.replace(/\.(m3u8?|txt)$/i, '');
      savePlaylistEntry({
        id: `pl_${Date.now()}`,
        alias,
        type: 'file',
        items: parsed,
        count: parsed.length,
        savedAt: Date.now(),
      });
      setAliasInput('');
      setLocalItems(parsed);
      setSelectedLocal(parsed[0]);
      setSubTab('local');
    } catch {
      setLocalError(isAr ? 'تعذر قراءة الملف من جهازك.' : 'Could not read file from your device.');
    } finally {
      setLocalLoading(false);
    }
  };

  const handleLoadSavedPlaylist = async (pl) => {
    setLocalError('');
    const isTruncated =
      Array.isArray(pl.items) && pl.count && pl.items.length < pl.count;
    if (
      pl.url &&
      (pl.type === 'url' || !Array.isArray(pl.items) || pl.items.length === 0 || isTruncated)
    ) {
      setCustomUrlInput(pl.url);
      setLocalLoading(true);
      try {
        const res = await fetch(pl.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const parsed = parseClientM3u(text);
        if (parsed.length > 0) {
          setLocalItems(parsed);
          setSelectedLocal(parsed[0]);
          setLocalVisibleCount(300);
          setSubTab('local');
          return;
        }
      } catch (err) {
        setLocalError(
          isAr
            ? `تعذر إعادة تحميل الرابط (${err?.message || 'CORS'}).`
            : `Could not reload URL (${err?.message || 'CORS'}).`
        );
      } finally {
        setLocalLoading(false);
      }
      return;
    }
    if (Array.isArray(pl.items) && pl.items.length > 0) {
      setLocalItems(pl.items);
      setSelectedLocal(pl.items[0]);
      setSubTab('local');
    }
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
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'local'}
            className={`kids-tv-tab ${subTab === 'local' ? 'active' : ''}`}
            onClick={() => setSubTab('local')}
          >
            <Play size={16} />
            <span>{isAr ? 'قائمتي المحلية (M3U)' : 'My Local M3U'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'yt_parents'}
            className={`kids-tv-tab ${subTab === 'yt_parents' ? 'active' : ''}`}
            onClick={() => setSubTab('yt_parents')}
          >
            <ShieldCheck size={16} />
            <span>
              {isAr
                ? ytUnlocked
                  ? 'يوتيوب الأطفال (مفتوح)'
                  : 'يوتيوب الأطفال 🔒'
                : ytUnlocked
                  ? 'Kids YouTube (Open)'
                  : 'Kids YouTube 🔒'}
            </span>
          </button>
        </div>
      </div>

      {subTab === 'yt_parents' ? (
        !ytUnlocked ? (
          <div
            className="kids-tv-segments-box"
            style={{ maxWidth: 460, margin: '20px auto', textAlign: 'center', padding: 24 }}
          >
            <ShieldCheck size={36} style={{ color: '#fbbf24', marginBottom: 10 }} />
            <h2 style={{ margin: '0 0 8px' }}>
              {isAr ? 'قسم يوتيوب الأطفال مقفول للأهل' : 'Kids YouTube Locked for Parents'}
            </h2>
            <p className="kids-tv-muted-text" style={{ marginBottom: 16 }}>
              {!ytSavedPin
                ? isAr
                  ? 'عيّن رقماً سرياً (4 أرقام على الأقل) لفتح هذا القسم والتحكم فيه.'
                  : 'Set a 4+ digit PIN to lock and unlock this section.'
                : isAr
                  ? 'أدخل الرقم السري الخاص بالأهل لفتح قسم يوتيوب الأطفال.'
                  : 'Enter your parents PIN to unlock Kids YouTube.'}
            </p>
            <form
              onSubmit={handleYtPinSubmit}
              style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}
            >
              <input
                type="password"
                inputMode="numeric"
                placeholder={isAr ? 'الرقم السري (4 أرقام)' : 'PIN (4+ digits)'}
                value={ytPinInput}
                onChange={(e) => setYtPinInput(e.target.value)}
                style={{
                  width: 170,
                  height: 40,
                  borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  background: 'rgba(0,0,0,0.4)',
                  color: 'var(--text-primary)',
                  textAlign: 'center',
                  fontSize: '1rem',
                  letterSpacing: '0.2em',
                }}
                required
              />
              <button type="submit" className="btn btn-primary">
                <span>{!ytSavedPin ? (isAr ? 'حفظ وفتح' : 'Set & Unlock') : isAr ? 'فتح' : 'Unlock'}</span>
              </button>
            </form>
            {ytPinError && (
              <p className="kids-tv-error-text" style={{ marginTop: 10 }}>
                {ytPinError}
              </p>
            )}
          </div>
        ) : (
          <div className="kids-tv-layout">
            <div className="kids-tv-player-panel">
              <div className="kids-tv-segment-form" style={{ marginBottom: 4 }}>
                <input
                  type="search"
                  placeholder={isAr ? 'ابحث في يوتيوب الأطفال الآمن...' : 'Search safe Kids YouTube...'}
                  value={ytSearchQuery}
                  onChange={(e) => setYtSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleYtSearch(ytSearchQuery);
                    }
                  }}
                  style={{ flex: '1 1 220px' }}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleYtSearch(ytSearchQuery)}
                  disabled={ytLoading}
                >
                  <span>{ytLoading ? (isAr ? 'جاري البحث...' : 'Searching...') : isAr ? 'بحث' : 'Search'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setYtUnlocked(false)}
                >
                  <span>{isAr ? 'قفل التاب 🔒' : 'Lock Tab 🔒'}</span>
                </button>
              </div>

              <div className="kids-tv-video-frame">
                {selectedYt ? (
                  <iframe
                    title={selectedYt.title}
                    src={`https://www.youtube.com/embed/${encodeURIComponent(
                      selectedYt.externalId || selectedYt.id
                    )}?rel=0&modestbranding=1`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    style={{ width: '100%', height: '100%', border: 0 }}
                  />
                ) : (
                  <div className="kids-tv-overlay-error">
                    <Play size={28} />
                    <p>{ytLoading ? (isAr ? 'جاري التحميل...' : 'Loading...') : isAr ? 'اختر فيديو من القائمة' : 'Select a video'}</p>
                  </div>
                )}
              </div>
              {selectedYt && (
                <div className="kids-tv-controls-bar">
                  <div>
                    <strong className="kids-tv-now-playing">{selectedYt.title}</strong>
                    <span className="kids-tv-channel-tag">
                      {selectedYt.channelTitle || 'YouTube'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <aside
              className="kids-tv-sidebar"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (
                  !ytLoading &&
                  ytItems.length > 0 &&
                  ytPage < 10 &&
                  el.scrollTop + el.clientHeight >= el.scrollHeight - 120
                ) {
                  handleYtSearch(ytSearchQuery, ytPage + 1, true);
                }
              }}
            >
              <h2 className="kids-tv-sidebar-title">
                {isAr ? `يوتيوب الأطفال (${ytItems.length})` : `Kids YouTube (${ytItems.length})`}
              </h2>
              <div className="kids-tv-channel-list">
                {ytItems.map((item) => {
                  const isSelected = selectedYt?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`kids-tv-channel-item ${isSelected ? 'active' : ''}`}
                      onClick={() => setSelectedYt(item)}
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
              {ytItems.length > 0 && ytPage < 10 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%', marginTop: 10, height: 36, fontSize: '0.82rem' }}
                  onClick={() => handleYtSearch(ytSearchQuery, ytPage + 1, true)}
                  disabled={ytLoading}
                >
                  {ytLoading
                    ? isAr
                      ? 'جاري التحميل...'
                      : 'Loading...'
                    : isAr
                      ? 'تحميل المزيد من يوتيوب'
                      : 'Load More from YouTube'}
                </button>
              )}
            </aside>
          </div>
        )
      ) : subTab === 'local' ? (
        <div className="kids-tv-layout">
          <div className="kids-tv-player-panel">
            <form className="kids-tv-segment-form" onSubmit={handlePlayCustomUrl}>
              <input
                type="text"
                placeholder={
                  isAr
                    ? 'اسم القائمة (مثلاً: كرتون للبنات)'
                    : 'Nickname / Alias (e.g. Girls Cartoons)'
                }
                value={aliasInput}
                onChange={(e) => setAliasInput(e.target.value)}
                style={{ flex: '1 1 170px' }}
              />
              <input
                type="url"
                placeholder={
                  isAr
                    ? 'ضع رابط .m3u أو .m3u8 أو .mp4 هنا (يعمل محلياً في متصفحك فقط)'
                    : 'Paste .m3u, .m3u8, or .mp4 URL here (plays locally in your browser only)'
                }
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                style={{ flex: '2 1 240px' }}
                required
              />
              <button type="submit" className="btn btn-primary" disabled={localLoading}>
                <Play size={15} />
                <span>{localLoading ? (isAr ? 'جاري التحميل...' : 'Loading...') : isAr ? 'تحميل وحفظ' : 'Load & Save'}</span>
              </button>
              <label
                className="btn btn-secondary"
                style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Plus size={15} />
                <span>{isAr ? 'رفع ملف M3U' : 'Upload M3U'}</span>
                <input
                  type="file"
                  accept=".m3u,.m3u8,.txt"
                  onChange={handleLocalFileUpload}
                  style={{ display: 'none' }}
                />
              </label>
            </form>

            {savedPlaylists.length > 0 && (
              <div className="kids-tv-segments-box" style={{ marginBottom: 4 }}>
                <h3 style={{ marginBottom: 8 }}>
                  {isAr ? `قوائمي المحفوظة (${savedPlaylists.length})` : `My Saved Playlists (${savedPlaylists.length})`}
                </h3>
                <div className="kids-tv-segments-list">
                  {savedPlaylists.map((pl) => (
                    <div key={pl.id} className="kids-tv-segment-chip">
                      <button
                        type="button"
                        onClick={() => handleLoadSavedPlaylist(pl)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'inherit',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        {pl.alias} ({pl.count || pl.items?.length || 1})
                      </button>
                      <button
                        type="button"
                        onClick={() => renameSavedPlaylist(pl.id)}
                        aria-label={isAr ? 'تعديل الاسم' : 'Rename playlist'}
                        title={isAr ? 'تعديل الاسم' : 'Rename'}
                        style={{ color: '#fde68a' }}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSavedPlaylist(pl.id)}
                        aria-label={isAr ? 'حذف القائمة' : 'Delete playlist'}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {localError && (
              <div className="auth-alert" role="alert" style={{ marginBottom: 4 }}>
                <AlertCircle size={18} />
                <span>{localError}</span>
              </div>
            )}

            <div className="kids-tv-video-frame">
              {selectedLocal?.directUrl ? (
                <video
                  ref={localVideoRef}
                  controls
                  autoPlay
                  playsInline
                  muted={localMuted}
                  className="kids-tv-video"
                />
              ) : (
                <div className="kids-tv-overlay-error">
                  <Play size={28} />
                  <p>
                    {localLoading
                      ? isAr
                        ? 'جاري قراءة القائمة...'
                        : 'Loading playlist...'
                      : isAr
                        ? 'ضع رابط .m3u أو .mp4 في الخانة بالأعلى واضغط «تحميل وتشغيل»'
                        : 'Paste an .m3u or .mp4 URL above and click Load & Play'}
                  </p>
                </div>
              )}
            </div>

            {selectedLocal && (
              <div className="kids-tv-controls-bar">
                <div>
                  <strong className="kids-tv-now-playing">{selectedLocal.title}</strong>
                  <span className="kids-tv-channel-tag">
                    {isAr ? 'تشغيل محلي في المتصفح فقط' : 'Local browser-only playback'}
                  </span>
                </div>
                <div className="kids-tv-actions">
                  {selectedLocal.directUrl && (
                    <>
                      <a
                        href={`vlc://${selectedLocal.directUrl}`}
                        className="btn btn-primary"
                        style={{ textDecoration: 'none' }}
                      >
                        <Play size={15} />
                        <span>{isAr ? 'فتح في VLC' : 'Open in VLC'}</span>
                      </a>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          navigator.clipboard?.writeText(selectedLocal.directUrl).catch(() => {});
                        }}
                      >
                        <span>{isAr ? 'نسخ الرابط' : 'Copy URL'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={`btn btn-secondary ${localMusicReduce ? 'btn-emerald' : ''}`}
                    onClick={toggleLocalMusicReduce}
                    title={
                      isAr
                        ? 'فلتر Web Audio لتقليل الموسيقى وإبراز صوت الكلام'
                        : 'Web Audio filter to reduce music and boost speech'
                    }
                  >
                    <Volume2 size={16} />
                    <span>
                      {localMusicReduce
                        ? isAr
                          ? 'عزل الموسيقى: مفعّل'
                          : 'Music Reduce: ON'
                        : isAr
                          ? 'عزل الموسيقى (تجريبي)'
                          : 'Reduce Music'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`btn btn-secondary ${localMuted ? 'btn-emerald' : ''}`}
                    onClick={() => setLocalMuted((m) => !m)}
                  >
                    {localMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                    <span>
                      {localMuted ? (isAr ? 'الصوت مكتوم' : 'Muted') : isAr ? 'كتم الصوت' : 'Mute'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="kids-tv-sidebar">
            <h2 className="kids-tv-sidebar-title">
              {isAr
                ? `عناصر القائمة (${filteredLocalItems.length} / ${localItems.length})`
                : `Playlist (${filteredLocalItems.length} / ${localItems.length})`}
            </h2>

            {localItems.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                <input
                  type="search"
                  placeholder={isAr ? 'ابحث باسم القناة أو التصنيف...' : 'Search channel or category...'}
                  value={localSearch}
                  onChange={(e) => {
                    setLocalSearch(e.target.value);
                    setLocalVisibleCount(80);
                  }}
                  style={{
                    width: '100%',
                    height: 36,
                    borderRadius: 10,
                    border: '1px solid var(--border-subtle)',
                    background: 'rgba(0,0,0,0.35)',
                    color: 'var(--text-primary)',
                    padding: '0 10px',
                    fontSize: '0.84rem',
                  }}
                />

                {localCategories.length > 1 && (
                  <select
                    value={localCategory}
                    onChange={(e) => {
                      setLocalCategory(e.target.value);
                      setLocalVisibleCount(80);
                    }}
                    style={{
                      width: '100%',
                      height: 36,
                      borderRadius: 10,
                      border: '1px solid var(--border-subtle)',
                      background: '#0f141c',
                      color: 'var(--text-primary)',
                      padding: '0 8px',
                      fontSize: '0.82rem',
                    }}
                  >
                    <option value="all">
                      {isAr ? `كل التصنيفات (${localItems.length})` : `All Categories (${localItems.length})`}
                    </option>
                    {localCategories.map(([cat, count]) => (
                      <option key={cat} value={cat}>
                        {cat} ({count})
                      </option>
                    ))}
                  </select>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`filter-pill ${localHealthFilter === 'all' ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={() => setLocalHealthFilter('all')}
                  >
                    {isAr ? 'الكل' : 'All'}
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${localHealthFilter === 'working' ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={() => setLocalHealthFilter('working')}
                  >
                    {isAr ? `شغالة (${localWorkingCount})` : `Working (${localWorkingCount})`}
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${localHealthFilter === 'broken' ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={() => setLocalHealthFilter('broken')}
                  >
                    {isAr ? `غير شغالة (${localBrokenCount})` : `Broken (${localBrokenCount})`}
                  </button>
                </div>

                {checkingHealth ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 34, fontSize: '0.8rem', borderColor: '#ef4444', color: '#fca5a5' }}
                    onClick={handleStopHealthCheck}
                  >
                    <span>
                      {isAr
                        ? `إيقاف (${healthProgress.done} / ${healthProgress.total})`
                        : `Stop (${healthProgress.done} / ${healthProgress.total})`}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 34, fontSize: '0.8rem' }}
                    onClick={handleCheckLocalHealth}
                  >
                    <RefreshCw size={14} />
                    <span>
                      {isAr
                        ? `فحص كل القنوات (${filteredLocalItems.length})`
                        : `Check All (${filteredLocalItems.length})`}
                    </span>
                  </button>
                )}

                {filteredLocalItems.length > localVisibleCount && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1, height: 34, fontSize: '0.78rem' }}
                      onClick={() => setLocalVisibleCount((c) => c + 300)}
                    >
                      {isAr
                        ? `عرض +300 (${localVisibleCount} / ${filteredLocalItems.length})`
                        : `+300 (${localVisibleCount} / ${filteredLocalItems.length})`}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 34, fontSize: '0.78rem' }}
                      onClick={() => setLocalVisibleCount(filteredLocalItems.length)}
                    >
                      {isAr ? 'الكل' : 'All'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {localItems.length === 0 && !localLoading && (
              <p className="kids-tv-muted-text">
                {isAr ? 'لم يتم تحميل أي قائمة بعد.' : 'No playlist loaded yet.'}
              </p>
            )}
            <div className="kids-tv-channel-list">
              {filteredLocalItems.slice(0, localVisibleCount).map((item) => {
                const isSelected = selectedLocal?.id === item.id;
                const status = localHealthMap[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`kids-tv-channel-item ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedLocal(item)}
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
                      <span className="group">
                        {item.group || 'M3U'}
                        {status === 'working' ? ' · ✅' : status === 'broken' ? ' · ❌' : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {filteredLocalItems.length > localVisibleCount && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: '100%', marginTop: 10, height: 36, fontSize: '0.82rem' }}
                onClick={() => setLocalVisibleCount((c) => c + 300)}
              >
                {isAr
                  ? `عرض 300 إضافية (${filteredLocalItems.length - localVisibleCount} متبقية)`
                  : `Load +300 (${filteredLocalItems.length - localVisibleCount} left)`}
              </button>
            )}
          </aside>
        </div>
      ) : subTab === 'modern' ? (
        <div className="kids-tv-layout">
          <div className="kids-tv-player-panel">
            <div className="kids-tv-video-frame">
              {selectedModern ? (
                <iframe
                  title={selectedModern.title}
                  src={`https://www.youtube.com/embed/${encodeURIComponent(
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

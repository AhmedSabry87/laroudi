import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ExternalLink,
  LogIn,
  Plus,
  RefreshCw,
  Youtube,
  Sparkles,
  Heart,
  ShieldCheck,
} from 'lucide-react';
import {
  auth,
  db,
  getStandaloneUrl,
  handleFirestoreError,
  hashPin,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import { TRANSLATIONS, getSectionLabel, getSubSectionLabel } from './lib/i18n';
import { SCHOLARS } from './data/globalChannels';
import { Header } from './components/Header';
import { HeroShowcase } from './components/HeroShowcase';
import { SectionFilterBar } from './components/SectionFilterBar';
import { MediaCard } from './components/MediaCard';
import { CinemaPlayerModal } from './components/CinemaPlayerModal';
import { AddVideoModal } from './components/AddVideoModal';
import { ParentalControlModal } from './components/ParentalControlModal';
import { YouTubeSyncModal } from './components/YouTubeSyncModal';
import { SearchMotionLoader } from './components/SearchMotionLoader';
import { MobileNav } from './components/MobileNav';
import { AboutModal } from './components/AboutModal';
import { AddScholarModal } from './components/AddScholarModal';
import { AudioQuranTab } from './components/AudioQuranTab';
import { PersistentAudioPlayer } from './components/PersistentAudioPlayer';
import { LaroudiHub } from './components/LaroudiHub';
import { KidsTvHub } from './components/KidsTvHub';

const AUTO_REFRESH_SECONDS = 300; // 5 minutes

export function App() {
  const [lang, setLang] = useState('ar');
  const [user, setUser] = useState(null);
  const [authNotice, setAuthNotice] = useState(null);

  const [catalog, setCatalog] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [allScholars, setAllScholars] = useState(SCHOLARS);

  // Endless live discovery state
  const [discoverItems, setDiscoverItems] = useState([]);
  const [discoverPage, setDiscoverPage] = useState(1);
  const [hasMoreDiscover, setHasMoreDiscover] = useState(true);
  const [loadingDiscover, setLoadingDiscover] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Community Likes & Top-Liked Ranking
  const [likesMap, setLikesMap] = useState({});
  const [topLikedItems, setTopLikedItems] = useState([]);
  const [userLikedKeys, setUserLikedKeys] = useState(new Set());

  // Personal Firestore collections
  const [userMedia, setUserMedia] = useState([]);
  const [userChannels, setUserChannels] = useState([]);
  const [subscribedVideos, setSubscribedVideos] = useState([]);
  const [loadingChannelFeed, setLoadingChannelFeed] = useState(false);
  const [selectedChannelFilter, setSelectedChannelFilter] = useState('all');
  const [favorites, setFavorites] = useState([]);
  const [history, setHistory] = useState([]);

  // Navigation & strict filters
  const [activeSection, setActiveSection] = useState('home');
  const [activeSubSection, setActiveSubSection] = useState('all');
  const [activeProfile, setActiveProfile] = useState('family');
  const [langFilter, setLangFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [musicFreeOnly, setMusicFreeOnly] = useState(false);
  const [sortBy, setSortBy] = useState('default'); // 'default' | 'top_liked'
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchBlocked, setSearchBlocked] = useState(false);

  // Parental controls
  const [kidsLockEnabled, setKidsLockEnabled] = useState(false);
  const [parentalPinHash, setParentalPinHash] = useState('');

  // Modals
  const [playingItem, setPlayingItem] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showParentalModal, setShowParentalModal] = useState(false);
  const [showYouTubeModal, setShowYouTubeModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showAddScholarModal, setShowAddScholarModal] = useState(false);
  const [showHubModal, setShowHubModal] = useState(false);

  // Persistent ad-free Audio & Quran Player
  const [audioQueue, setAudioQueue] = useState([]);
  const [audioIndex, setAudioIndex] = useState(0);
  const [audioPlaying, setAudioPlaying] = useState(false);

  // Hero Carousel 30-minute refresh bucket
  const [heroWindowTick, setHeroWindowTick] = useState(() => Math.floor(Date.now() / (30 * 60 * 1000)));
  useEffect(() => {
    const id = setInterval(() => {
      setHeroWindowTick(Math.floor(Date.now() / (30 * 60 * 1000)));
    }, 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const loadMoreRef = useRef(null);
  const discoverAbortRef = useRef(null);
  const lastRefreshTsRef = useRef(Date.now());
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    document.documentElement.dataset.kidsMode = kidsLockEnabled ? 'true' : 'false';
  }, [kidsLockEnabled]);

  // Browser History (Back button) support: close modals first or restore previous section/filter
  const historySyncingRef = useRef(false);
  const openModalRef = useRef(false);
  openModalRef.current = Boolean(
    playingItem ||
      showAddModal ||
      showParentalModal ||
      showYouTubeModal ||
      showAboutModal ||
      showAddScholarModal
  );

  useEffect(() => {
    try {
      window.history.replaceState(
        { noor: true, section: 'home', subSection: 'all', category: 'all' },
        ''
      );
    } catch {
      // Ignore in restricted contexts
    }

    const handlePopState = (e) => {
      if (openModalRef.current) {
        setPlayingItem(null);
        setShowAddModal(false);
        setShowParentalModal(false);
        setShowYouTubeModal(false);
        setShowAboutModal(false);
        setShowAddScholarModal(false);
        return;
      }
      const st = e.state;
      if (st && st.noor) {
        historySyncingRef.current = true;
        setActiveSection(st.section || 'home');
        setActiveSubSection(st.subSection || 'all');
        setCategoryFilter(st.category || 'all');
        setTimeout(() => {
          historySyncingRef.current = false;
        }, 50);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (historySyncingRef.current) return;
    try {
      window.history.pushState(
        {
          noor: true,
          section: activeSection,
          subSection: activeSubSection,
          category: categoryFilter,
        },
        ''
      );
    } catch {
      // Ignore
    }
  }, [activeSection, activeSubSection, categoryFilter]);

  // Smooth debounce for live server search (420ms)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) setSearchBlocked(false);
    const timer = setTimeout(() => setDebouncedSearch(trimmed), 420);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Load curated Sunni catalog & community Top-Liked stats
  const fetchCommunityStats = useCallback(async () => {
    try {
      const res = await fetch('/api/stats');
      if (res.ok) {
        const data = await res.json();
        setLikesMap(data.likesMap || {});
        setTopLikedItems(Array.isArray(data.topLiked) ? data.topLiked : []);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        const res = await fetch('/api/catalog');
        if (res.ok) {
          const data = await res.json();
          if (active && Array.isArray(data.items)) {
            setCatalog(data.items);
          }
        }
      } catch (err) {
        console.error('Catalog API error:', err);
      } finally {
        if (active) setCatalogLoading(false);
      }
    }
    loadInitial();
    fetchCommunityStats();
    return () => {
      active = false;
    };
  }, [fetchCommunityStats]);

  // Load scholars scoped strictly to the signed-in user (guests see base scholars only)
  useEffect(() => {
    let active = true;
    async function loadUserScholars() {
      try {
        const headers = {};
        if (auth.currentUser) {
          const idToken = await auth.currentUser.getIdToken();
          headers.Authorization = `Bearer ${idToken}`;
        }
        const res = await fetch('/api/scholars', { headers });
        if (res.ok) {
          const data = await res.json();
          if (active && Array.isArray(data.scholars) && data.scholars.length > 0) {
            setAllScholars(data.scholars);
          }
        }
      } catch {
        if (active) setAllScholars(SCHOLARS);
      }
    }
    loadUserScholars();
    return () => {
      active = false;
    };
  }, [user?.uid]);

  // Fetch strictly filter-scoped endless YouTube discovery & live search with AbortController
  const fetchDiscoverPage = useCallback(
    async (pageNum, append = false, force = false) => {
      if (
        activeSection === 'library' ||
        activeSection === 'channels' ||
        activeSection === 'audio' ||
        activeSection === 'kids_tv'
      ) {
        return;
      }

      if (!append) {
        discoverAbortRef.current?.abort();
        discoverAbortRef.current = new AbortController();
        setLoadingDiscover(true);
        setSearchBlocked(false);
        // Immediately clear stale cross-filter results when switching filter/search
        setDiscoverItems([]);
      } else {
        setLoadingMore(true);
      }

      const signal = !append ? discoverAbortRef.current?.signal : undefined;

      try {
        const categoryQueryMap = {
          quran: langFilter === 'en' ? 'Quran recitation' : 'تلاوة القرآن الكريم',
          cartoon: langFilter === 'en' ? 'Islamic cartoon kids' : 'كرتون إسلامي للأطفال',
          kids_stories: langFilter === 'en' ? 'Islamic stories for kids' : 'قصص الأنبياء للأطفال',
          programs: langFilter === 'en' ? 'Islamic series program' : 'برنامج إسلامي حلقات',
          lectures: langFilter === 'en' ? 'Islamic lecture fiqh' : 'محاضرات فقه ودروس',
          seerah: langFilter === 'en' ? 'Seerah Islamic history' : 'السيرة النبوية والتاريخ الإسلامي',
          documentaries: langFilter === 'en' ? 'Islamic documentary' : 'وثائقي إسلامي',
          nasheed: langFilter === 'en' ? 'Islamic nasheed no music' : 'أناشيد إسلامية بدون موسيقى',
        };
        const effectiveQ =
          debouncedSearch ||
          (activeSection !== 'scholars' && categoryFilter !== 'all'
            ? categoryQueryMap[categoryFilter] || ''
            : '');

        const params = new URLSearchParams({
          section: kidsLockEnabled ? 'kids' : activeSection,
          subSection: activeSubSection,
          lang: langFilter,
          musicFree: musicFreeOnly ? '1' : '0',
          q: effectiveQ,
          page: String(pageNum),
          kidsOnly: kidsLockEnabled ? '1' : '0',
          force: force ? '1' : '0',
        });

        const res = await fetch(`/api/discover?${params.toString()}`, { signal });
        if (!res.ok) return;
        const data = await res.json();
        const incoming = Array.isArray(data.items) ? data.items : [];

        if (!append) {
          setSearchBlocked(Boolean(debouncedSearch && data.blocked));
        }

        setDiscoverItems((prev) => {
          if (!append) return incoming;
          const toKey = (x) =>
            x.isPlaylist && x.playlistId
              ? `${x.platform || 'youtube'}_pl_${x.playlistId}`
              : `${x.platform || 'youtube'}_${x.externalId}`;
          const seen = new Set(prev.map(toKey));
          const next = [...prev];
          for (const item of incoming) {
            const k = toKey(item);
            if (!seen.has(k)) {
              seen.add(k);
              next.push(item);
            }
          }
          return next;
        });

        setDiscoverPage(pageNum);
        setHasMoreDiscover(Boolean(data.hasMore));
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.error('Discover fetch error:', err);
        }
      } finally {
        setLoadingMore(false);
        setLoadingDiscover(false);
      }
    },
    [
      activeSection,
      activeSubSection,
      langFilter,
      categoryFilter,
      musicFreeOnly,
      debouncedSearch,
      kidsLockEnabled,
    ]
  );

  useEffect(() => {
    fetchDiscoverPage(1, false, false);
  }, [fetchDiscoverPage]);

  // Fetch user's subscribed YouTube channels feed
  const fetchSubscribedChannelsFeed = useCallback(
    async (force = false) => {
      if (!auth.currentUser) {
        setSubscribedVideos([]);
        return;
      }
      setLoadingChannelFeed(true);
      try {
        const idToken = await auth.currentUser.getIdToken();
        const params = new URLSearchParams({
          force: force ? '1' : '0',
          kidsOnly: kidsLockEnabled ? '1' : '0',
          musicFree: musicFreeOnly ? '1' : '0',
        });
        const res = await fetch(`/api/channels/feed?${params.toString()}`, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          setSubscribedVideos(Array.isArray(data.items) ? data.items : []);
        }
      } catch (err) {
        console.error('Subscribed channels feed error:', err);
      } finally {
        setLoadingChannelFeed(false);
      }
    },
    [kidsLockEnabled, musicFreeOnly]
  );

  useEffect(() => {
    if (user && userChannels.length > 0) {
      fetchSubscribedChannelsFeed(false);
    } else if (userChannels.length === 0) {
      setSubscribedVideos([]);
    }
  }, [user, userChannels, fetchSubscribedChannelsFeed]);

  // Silent background 5-minute refresh (paused while tab is hidden)
  useEffect(() => {
    const runAutoRefresh = () => {
      lastRefreshTsRef.current = Date.now();
      fetchDiscoverPage(1, false, false);
      fetchCommunityStats();
      if (auth.currentUser) fetchSubscribedChannelsFeed(false);
    };

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      runAutoRefresh();
    }, AUTO_REFRESH_SECONDS * 1000);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastRefreshTsRef.current >= AUTO_REFRESH_SECONDS * 1000
      ) {
        runAutoRefresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchDiscoverPage, fetchSubscribedChannelsFeed, fetchCommunityStats]);

  // Infinite scroll observer
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMoreDiscover || loadingMore || loadingDiscover) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMoreDiscover && !loadingMore && !loadingDiscover) {
          fetchDiscoverPage(discoverPage + 1, true, false);
        }
      },
      { rootMargin: '320px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMoreDiscover, loadingMore, loadingDiscover, discoverPage, fetchDiscoverPage]);

  // Auth listener & strictly scoped Firestore real-time listeners
  useEffect(() => {
    let unsubMedia = null;
    let unsubChannels = null;
    let unsubLikes = null;
    let unsubFavs = null;
    let unsubHistory = null;
    let unsubProfile = null;

    const cleanupListeners = () => {
      unsubMedia?.();
      unsubChannels?.();
      unsubLikes?.();
      unsubFavs?.();
      unsubHistory?.();
      unsubProfile?.();
      unsubMedia = null;
      unsubChannels = null;
      unsubLikes = null;
      unsubFavs = null;
      unsubHistory = null;
      unsubProfile = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      cleanupListeners();
      setUser(currentUser);

      if (!currentUser) {
        setUserMedia([]);
        setUserChannels([]);
        setUserLikedKeys(new Set());
        setSubscribedVideos([]);
        setFavorites([]);
        setHistory([]);
        return;
      }

      setAuthNotice(null);

      unsubMedia = onSnapshot(
        query(collection(db, 'user_media'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const docs = snap.docs
            .map((d) => ({ id: d.id, ...d.data(), isUserMedia: true }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setUserMedia(docs);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_media')
      );

      unsubChannels = onSnapshot(
        query(collection(db, 'user_channels'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const docs = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setUserChannels(docs);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_channels')
      );

      unsubLikes = onSnapshot(
        query(collection(db, 'user_likes'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          setUserLikedKeys(new Set(snap.docs.map((d) => d.data().videoKey)));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_likes')
      );

      unsubFavs = onSnapshot(
        query(collection(db, 'user_favorites'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const docs = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setFavorites(docs);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_favorites')
      );

      unsubHistory = onSnapshot(
        query(collection(db, 'watch_history'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const docs = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.watchedAt || '').localeCompare(a.watchedAt || ''));
          setHistory(docs);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'watch_history')
      );

      unsubProfile = onSnapshot(
        doc(db, 'user_profiles', currentUser.uid),
        (snap) => {
          if (snap.exists()) {
            const p = snap.data();
            if (p.preferredLang === 'ar' || p.preferredLang === 'en') setLang(p.preferredLang);
            if (typeof p.musicFreeOnly === 'boolean') setMusicFreeOnly(p.musicFreeOnly);
            if (typeof p.kidsLockEnabled === 'boolean') {
              setKidsLockEnabled(p.kidsLockEnabled);
              if (p.kidsLockEnabled) {
                setActiveSection('kids');
                setActiveProfile((prev) =>
                  prev === 'kids_girls' ? 'kids_girls' : 'kids_boys'
                );
              }
            }
            if (typeof p.parentalPinHash === 'string') setParentalPinHash(p.parentalPinHash);
            if (p.activeProfile && !p.kidsLockEnabled) setActiveProfile(p.activeProfile);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `user_profiles/${currentUser.uid}`)
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const ensureSignedIn = async () => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGoogle();
    if (res.user) {
      setAuthNotice(null);
      return res.user;
    }
    if (res.needsStandalone) {
      setAuthNotice({
        needsStandalone: true,
        url: getStandaloneUrl(),
      });
    }
    return null;
  };

  const persistProfileUpdate = async (uid, partial) => {
    const profileRef = doc(db, 'user_profiles', uid);
    const payload = {
      ownerId: uid,
      displayName: (auth.currentUser?.displayName || 'Noor Member').slice(0, 120),
      preferredLang: partial.preferredLang ?? lang,
      activeProfile: partial.activeProfile ?? activeProfile,
      kidsLockEnabled: partial.kidsLockEnabled ?? kidsLockEnabled,
      musicFreeOnly: partial.musicFreeOnly ?? musicFreeOnly,
      parentalPinHash: partial.parentalPinHash ?? parentalPinHash,
      updatedAt: new Date().toISOString(),
    };
    try {
      await setDoc(profileRef, payload, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `user_profiles/${uid}`);
    }
  };

  const handleToggleMusicFree = () => {
    const next = !musicFreeOnly;
    setMusicFreeOnly(next);
    if (auth.currentUser) {
      persistProfileUpdate(auth.currentUser.uid, { musicFreeOnly: next });
    }
  };

  const handleSelectProfile = async (profileId) => {
    if (kidsLockEnabled && profileId !== 'kids_boys' && profileId !== 'kids_girls') return;
    setActiveProfile(profileId);
    if (profileId === 'kids_boys') {
      setActiveSection('kids');
      setActiveSubSection('boys');
    } else if (profileId === 'kids_girls') {
      setActiveSection('kids');
      setActiveSubSection('girls');
    } else if (profileId === 'adults_men') {
      setActiveSection('adults');
      setActiveSubSection('men');
    } else if (profileId === 'adults_women') {
      setActiveSection('adults');
      setActiveSubSection('women');
    } else {
      setActiveSection('home');
      setActiveSubSection('all');
    }
    if (auth.currentUser) {
      persistProfileUpdate(auth.currentUser.uid, { activeProfile: profileId });
    }
  };

  const handleSelectSection = (sec) => {
    if (kidsLockEnabled && sec !== 'kids' && sec !== 'library' && sec !== 'channels' && sec !== 'audio') return;
    setActiveSection(sec);
    setActiveSubSection(sec === 'scholars' ? SCHOLARS[0].id : 'all');
  };

  const handleSelectScholar = (scholarId, shouldScroll = false) => {
    if (kidsLockEnabled) return;
    setActiveSection('scholars');
    setActiveSubSection(scholarId || allScholars[0]?.id || SCHOLARS[0].id);
    if (shouldScroll) {
      requestAnimationFrame(() => {
        document
          .getElementById('content-filter-bar')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  const handleSearchScholarChannels = async (q, signal) => {
    const res = await fetch(`/api/scholars/search?q=${encodeURIComponent(q)}`, { signal });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Failed to search scholars');
    return data;
  };

  const handleConfirmAddScholar = async ({ name, channel }) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) {
      throw new Error(
        lang === 'ar'
          ? 'يرجى تسجيل الدخول بحساب Google أولاً لإضافة شيخ جديد للقائمة.'
          : 'Please sign in with Google first to add a scholar.'
      );
    }
    const idToken = await signedInUser.getIdToken();
    const res = await fetch('/api/scholars', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        name,
        channelId: channel.channelId,
        channelTitle: channel.title,
        channelHandle: channel.handle || '',
        avatarUrl: channel.avatar || '',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Failed to save scholar');
    const saved = data.scholar;
    setAllScholars((prev) => (prev.some((s) => s.id === saved.id) ? prev : [...prev, saved]));
    setShowAddScholarModal(false);
    handleSelectScholar(saved.id, true);
  };

  const handleDeleteCustomScholar = async (scholarId) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return;
    const idToken = await signedInUser.getIdToken();
    const res = await fetch(`/api/scholars/${encodeURIComponent(scholarId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Failed to delete scholar');
    const remaining = allScholars.filter((s) => s.id !== scholarId);
    setAllScholars(remaining);
    if (activeSection === 'scholars' && activeSubSection === scholarId) {
      setActiveSubSection(remaining[0]?.id || 'amgad');
    }
  };

  const handleToggleLang = () => {
    const next = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    if (auth.currentUser) {
      persistProfileUpdate(auth.currentUser.uid, { preferredLang: next });
    }
  };

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.mediaId)), [favorites]);
  const subscribedChannelIds = useMemo(
    () => new Set(userChannels.map((c) => c.channelId)),
    [userChannels]
  );

  const getVideoKey = (item) => `${item.platform || 'youtube'}_${item.externalId}`;
  const getItemKey = (item) =>
    item.isPlaylist && item.playlistId
      ? `${item.platform || 'youtube'}_pl_${item.playlistId}`
      : `${item.platform || 'youtube'}_${item.externalId}`;
  const toFirestoreSection = (sec) =>
    sec === 'kids' || sec === 'adults' || sec === 'family' ? sec : 'adults';
  const toFirestoreSubSection = (sub) =>
    ['boys', 'girls', 'men', 'women', 'all'].includes(sub) ? sub : 'all';

  const allItems = useMemo(() => {
    const seen = new Set();
    const merged = [];
    for (const item of [...userMedia, ...catalog, ...discoverItems]) {
      if (kidsLockEnabled && item.section !== 'kids') continue;
      if (musicFreeOnly && item.musicFree === false) continue;
      const key = getItemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }, [catalog, userMedia, discoverItems, kidsLockEnabled, musicFreeOnly]);

  // STRICT filter enforcement — ZERO cross-section or cross-subsection leakage
  const filteredItems = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (q && searchBlocked) return [];
    const list = allItems.filter((item) => {
      if (activeSection !== 'home' && activeSection !== 'library' && activeSection !== 'channels') {
        if (item.section !== activeSection) return false;
      }
      if (activeSubSection !== 'all') {
        if (item.subSection !== activeSubSection) return false;
      }
      if (langFilter !== 'all' && item.language !== langFilter) return false;
      if (musicFreeOnly && item.musicFree === false) return false;

      if (categoryFilter !== 'all' && activeSection !== 'scholars' && !item.isLiveFeed) {
        const hay = `${item.titleAr || ''} ${item.titleEn || ''} ${item.descriptionAr || ''} ${
          item.scholarOrChannel || ''
        }`.toLowerCase();
        const cat = item.category || '';
        const matchesCat =
          categoryFilter === 'quran'
            ? cat === 'quran' || /قرآن|قران|سورة|تلاوة|المصحف|تجويد|تحفيظ|quran|surah|recitation|tafsir/i.test(hay)
            : categoryFilter === 'cartoon'
            ? cat === 'animation' || /كرتون|كارتون|رسوم متحركة|أنيميشن|انيميشن|cartoon|animated|omar|noor kids/i.test(hay)
            : categoryFilter === 'kids_stories'
            ? /قصص|حكايات|حكاية|أطفال|اطفال|للأطفال|stories|story|kids/i.test(hay)
            : categoryFilter === 'programs'
            ? cat === 'series' || /برنامج|سلسلة|حلقات|حلقة|موسم|بودكاست|program|series|podcast/i.test(hay)
            : categoryFilter === 'lectures'
            ? cat === 'lectures' || cat === 'women_fiqh' || /محاضرة|درس|دروس|خطبة|فقه|فتاوى|فتوى|عقيدة|lecture|khutbah|fiqh|fatwa/i.test(hay)
            : categoryFilter === 'seerah'
            ? cat === 'seerah' || /سيرة|السيرة|غزوة|صحابة|صحابيات|تاريخ|أندلس|الأندلس|خلافة|seerah|history|andalus/i.test(hay)
            : categoryFilter === 'documentaries'
            ? cat === 'documentaries' || /وثائقي|رحلة بصرية|معالم|حضارة|documentary/i.test(hay)
            : categoryFilter === 'nasheed'
            ? /نشيد|أنشودة|انشودة|أناشيد|اناشيد|nasheed/i.test(hay)
            : true;
        if (!matchesCat) return false;
      }

      if (q) {
        // Items returned from live server search for the current query are already section-scoped;
        // local catalog items must match the search term strictly
        if (!item.isLiveFeed) {
          const hay = `${item.titleAr || ''} ${item.titleEn || ''} ${item.descriptionAr || ''} ${
            item.scholarOrChannel || ''
          }`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }
      return true;
    });

    if (sortBy === 'top_liked') {
      return [...list].sort(
        (a, b) => (likesMap[getVideoKey(b)] || 0) - (likesMap[getVideoKey(a)] || 0)
      );
    }
    return list;
  }, [
    allItems,
    activeSection,
    activeSubSection,
    langFilter,
    categoryFilter,
    musicFreeOnly,
    deferredSearch,
    searchBlocked,
    sortBy,
    likesMap,
  ]);

  const filteredTopLiked = useMemo(() => {
    return topLikedItems.filter((item) => {
      if (kidsLockEnabled && item.section !== 'kids') return false;
      if (musicFreeOnly && item.musicFree === false) return false;
      return true;
    });
  }, [topLikedItems, kidsLockEnabled, musicFreeOnly]);

  const { featuredItems, isHeroPersonalized } = useMemo(() => {
    const scopePool =
      kidsLockEnabled || activeSection === 'kids'
        ? allItems.filter((i) => i.section === 'kids')
        : activeSection === 'adults'
        ? allItems.filter((i) => i.section === 'adults')
        : activeSection === 'scholars'
        ? allItems.filter((i) => i.section === 'scholars')
        : allItems;
    const pool = scopePool.length > 0 ? scopePool : allItems;
    if (pool.length === 0) return { featuredItems: [], isHeroPersonalized: false };

    const interestCounts = new Map();
    for (const h of history) {
      if (h.section) interestCounts.set(`s:${h.section}`, (interestCounts.get(`s:${h.section}`) || 0) + 2);
      if (h.subSection) interestCounts.set(`sub:${h.subSection}`, (interestCounts.get(`sub:${h.subSection}`) || 0) + 1);
    }
    for (const f of favorites) {
      if (f.section) interestCounts.set(`s:${f.section}`, (interestCounts.get(`s:${f.section}`) || 0) + 3);
      if (f.subSection) interestCounts.set(`sub:${f.subSection}`, (interestCounts.get(`sub:${f.subSection}`) || 0) + 1);
    }
    const hasInterests = interestCounts.size > 0;

    const scored = pool
      .filter((i) => !i.isPlaylist)
      .map((item, idx) => {
        let score = item.featured ? 3 : 0;
        if (hasInterests) {
          score += interestCounts.get(`s:${item.section}`) || 0;
          score += interestCounts.get(`sub:${item.subSection}`) || 0;
        }
        // Rotate deterministically every 30 minutes
        const rot = (idx + heroWindowTick * 5) % 13;
        return { item, score: score * 10 + rot };
      })
      .sort((a, b) => b.score - a.score);

    const picked = [];
    const seen = new Set();
    for (const entry of scored) {
      if (picked.length >= 6) break;
      const k = entry.item.externalId || entry.item.id;
      if (seen.has(k)) continue;
      seen.add(k);
      picked.push(entry.item);
    }
    return {
      featuredItems: picked.length > 0 ? picked : pool.slice(0, 6),
      isHeroPersonalized: hasInterests && !kidsLockEnabled,
    };
  }, [allItems, history, favorites, activeSection, kidsLockEnabled, heroWindowTick]);

  const featuredItem = featuredItems[0] || null;

  const handlePlay = async (item) => {
    try {
      window.history.pushState({ noor: true, modal: 'player' }, '');
    } catch {
      // Ignore
    }
    setPlayingItem(item);
    if (!auth.currentUser) return;

    const uid = auth.currentUser.uid;
    const mediaId = String(item.mediaId || item.id).slice(0, 96);
    const histDocId = `${uid}_${mediaId}`;
    try {
      await setDoc(doc(db, 'watch_history', histDocId), {
        ownerId: uid,
        mediaId,
        titleAr: (item.titleAr || '').slice(0, 180),
        titleEn: (item.titleEn || item.titleAr || '').slice(0, 180),
        platform: item.platform,
        externalId: item.externalId,
        section: toFirestoreSection(item.section),
        subSection: toFirestoreSubSection(item.subSection),
        thumbnailUrl: (item.thumbnailUrl || '').slice(0, 500),
        scholarOrChannel: (item.scholarOrChannel || '').slice(0, 120),
        durationLabel: (item.durationLabel || '').slice(0, 32),
        watchedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `watch_history/${histDocId}`);
    }
  };

  // Atomic community Like toggle
  const handleToggleLike = async (item) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return;

    const videoKey = getVideoKey(item);
    const wasLiked = userLikedKeys.has(videoKey);

    // Optimistic UI feedback
    setUserLikedKeys((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(videoKey);
      else next.add(videoKey);
      return next;
    });
    setLikesMap((prev) => ({
      ...prev,
      [videoKey]: Math.max(0, (prev[videoKey] || 0) + (wasLiked ? -1 : 1)),
    }));

    try {
      const idToken = await signedInUser.getIdToken();
      const res = await fetch('/api/videos/like', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ item }),
      });
      if (res.ok) {
        const data = await res.json();
        setLikesMap((prev) => ({ ...prev, [data.videoKey]: data.likesCount }));
        fetchCommunityStats();
      }
    } catch (err) {
      console.error('Like error:', err);
    }
  };

  // 1-Click Subscribe to a video's YouTube channel directly from any card or player
  const handleSubscribeFromVideo = async (item) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return;

    let channelId = item.channelId || '';
    let channelTitle = item.scholarOrChannel || '';

    if (!/^UC[a-zA-Z0-9_-]{20,30}$/.test(channelId)) {
      const idToken = await signedInUser.getIdToken();
      const res = await fetch('/api/channels/from-video', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ videoId: item.externalId }),
      });
      if (!res.ok) return;
      const resolved = await res.json();
      channelId = resolved.channelId;
      channelTitle = resolved.channelTitle || channelTitle;
    }

    if (!channelId) return;

    const uid = signedInUser.uid;
    const docId = `${uid}_${channelId}`;

    if (subscribedChannelIds.has(channelId)) {
      try {
        await deleteDoc(doc(db, 'user_channels', docId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `user_channels/${docId}`);
      }
      return;
    }

    const existing = userChannels.find((c) => c.channelId === channelId);
    try {
      await setDoc(doc(db, 'user_channels', docId), {
        ownerId: uid,
        channelId,
        channelTitle: (channelTitle || channelId).slice(0, 140),
        channelHandle: existing?.channelHandle || '',
        thumbnailUrl: existing?.thumbnailUrl || '',
        section: kidsLockEnabled ? 'kids' : toFirestoreSection(item.section || 'family'),
        subSection: toFirestoreSubSection(item.subSection || 'all'),
        source: 'video',
        createdAt: existing?.createdAt || new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `user_channels/${docId}`);
    }
  };

  const handleToggleFavorite = async (item) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return;

    const uid = signedInUser.uid;
    const mediaId = String(item.mediaId || item.id).slice(0, 96);
    const favDocId = `${uid}_${mediaId}`;
    const favRef = doc(db, 'user_favorites', favDocId);

    try {
      if (favoriteIds.has(mediaId)) {
        await deleteDoc(favRef);
      } else {
        await setDoc(favRef, {
          ownerId: uid,
          mediaId,
          titleAr: (item.titleAr || '').slice(0, 180),
          titleEn: (item.titleEn || item.titleAr || '').slice(0, 180),
          platform: item.platform,
          externalId: item.externalId,
          section: toFirestoreSection(item.section),
          subSection: toFirestoreSubSection(item.subSection),
          thumbnailUrl: (item.thumbnailUrl || '').slice(0, 500),
          scholarOrChannel: (item.scholarOrChannel || '').slice(0, 120),
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `user_favorites/${favDocId}`);
    }
  };

  const handleResolveUrl = async (videoUrl) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return null;

    const idToken = await signedInUser.getIdToken();
    const res = await fetch('/api/resolve-url', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ url: videoUrl }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Failed to resolve URL');
    return data;
  };

  const handleSaveCustomVideo = async (videoData) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return;

    const payload = {
      ownerId: signedInUser.uid,
      titleAr: videoData.titleAr,
      titleEn: videoData.titleEn,
      descriptionAr: videoData.descriptionAr,
      section: videoData.section,
      subSection: videoData.subSection,
      category: videoData.category,
      platform: videoData.platform,
      externalId: videoData.externalId,
      thumbnailUrl: videoData.thumbnailUrl,
      scholarOrChannel: videoData.scholarOrChannel,
      language: videoData.language,
      durationLabel: videoData.durationLabel,
      createdAt: new Date().toISOString(),
    };

    try {
      const ref = await addDoc(collection(db, 'user_media'), payload);
      handlePlay({ id: ref.id, ...payload, isUserMedia: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'user_media');
    }
  };

  const handleDeleteUserMedia = async (item) => {
    if (!auth.currentUser || !item.isUserMedia) return;
    try {
      await deleteDoc(doc(db, 'user_media', item.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `user_media/${item.id}`);
    }
  };

  const handleResolveChannel = async (input) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return null;
    const idToken = await signedInUser.getIdToken();
    const res = await fetch('/api/channels/resolve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ input }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Channel not found');
    return data;
  };

  const handleSaveChannel = async (ch) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return;
    const uid = signedInUser.uid;
    const docId = `${uid}_${ch.channelId}`;
    const existing = userChannels.find((c) => c.channelId === ch.channelId);
    try {
      await setDoc(doc(db, 'user_channels', docId), {
        ownerId: uid,
        channelId: ch.channelId,
        channelTitle: (ch.channelTitle || ch.channelId).slice(0, 140),
        channelHandle: (ch.channelHandle || existing?.channelHandle || '').slice(0, 100),
        thumbnailUrl: (ch.thumbnailUrl || existing?.thumbnailUrl || '').slice(0, 500),
        section: ch.section,
        subSection: ch.subSection,
        source: ch.source,
        createdAt: existing?.createdAt || new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `user_channels/${docId}`);
    }
  };

  const handleBulkImportChannels = async (channelsList, targetSection, targetSubSection) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return 0;
    const uid = signedInUser.uid;
    const nowIso = new Date().toISOString();
    const existingById = new Map(userChannels.map((c) => [c.channelId, c]));
    const batch = writeBatch(db);
    let count = 0;

    for (const ch of channelsList) {
      if (!/^UC[a-zA-Z0-9_-]{20,30}$/.test(ch.channelId)) continue;
      const docId = `${uid}_${ch.channelId}`;
      const existing = existingById.get(ch.channelId);
      batch.set(doc(db, 'user_channels', docId), {
        ownerId: uid,
        channelId: ch.channelId,
        channelTitle: (ch.channelTitle || ch.channelId).slice(0, 140),
        channelHandle: existing?.channelHandle || '',
        thumbnailUrl: existing?.thumbnailUrl || '',
        section: targetSection,
        subSection: targetSubSection,
        source: 'csv',
        createdAt: existing?.createdAt || nowIso,
      });
      count += 1;
    }

    if (count > 0) {
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'user_channels');
      }
    }
    return count;
  };

  const handleRemoveChannel = async (ch) => {
    if (!auth.currentUser) return;
    try {
      await deleteDoc(doc(db, 'user_channels', ch.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `user_channels/${ch.id}`);
    }
  };

  const handleToggleParentalLock = async (pin) => {
    const signedInUser = await ensureSignedIn();
    if (!signedInUser) return false;

    const hashed = await hashPin(pin);

    if (!kidsLockEnabled) {
      setParentalPinHash(hashed);
      setKidsLockEnabled(true);
      setActiveSection('kids');
      setActiveSubSection('all');
      setActiveProfile('kids_boys');
      await persistProfileUpdate(signedInUser.uid, {
        kidsLockEnabled: true,
        parentalPinHash: hashed,
        activeProfile: 'kids_boys',
      });
      return true;
    }

    if (parentalPinHash && hashed !== parentalPinHash) {
      return false;
    }

    setKidsLockEnabled(false);
    setActiveSection('home');
    setActiveSubSection('all');
    setActiveProfile('family');
    await persistProfileUpdate(signedInUser.uid, {
      kidsLockEnabled: false,
      activeProfile: 'family',
    });
    return true;
  };

  const relatedItems = useMemo(() => {
    if (!playingItem) return [];
    const currentId = playingItem.mediaId || playingItem.id;
    const pool = activeSection === 'channels' ? [...subscribedVideos, ...allItems] : allItems;
    const sameSub = pool.filter(
      (i) =>
        i.id !== currentId &&
        i.section === playingItem.section &&
        i.subSection === playingItem.subSection
    );
    const sameSec = pool.filter(
      (i) =>
        i.id !== currentId &&
        i.section === playingItem.section &&
        i.subSection !== playingItem.subSection
    );
    return [...sameSub, ...sameSec].slice(0, 10);
  }, [allItems, subscribedVideos, activeSection, playingItem]);

  const showCuratedHomeRows =
    activeSection === 'home' &&
    activeSubSection === 'all' &&
    langFilter === 'all' &&
    sortBy === 'default' &&
    !searchQuery.trim() &&
    !kidsLockEnabled;

  const isTypingOrSearching =
    searchQuery.trim() !== debouncedSearch || (loadingDiscover && Boolean(debouncedSearch));

  const currentScopeLabel = useMemo(() => {
    const sec = getSectionLabel(kidsLockEnabled ? 'kids' : activeSection, t);
    const sub =
      activeSubSection !== 'all'
        ? ` • ${getSubSectionLabel(activeSubSection, t, allScholars)}`
        : '';
    const mf = musicFreeOnly ? ` • ${t.musicFreeBtn}` : '';
    return `${sec}${sub}${mf}`;
  }, [activeSection, activeSubSection, allScholars, kidsLockEnabled, musicFreeOnly, t]);

  const filteredSubscribedVideos = useMemo(() => {
    let list = subscribedVideos;
    if (selectedChannelFilter !== 'all') {
      list = list.filter((v) => v.channelId === selectedChannelFilter);
    }
    if (musicFreeOnly) {
      list = list.filter((v) => v.musicFree !== false);
    }
    if (deferredSearch.trim()) {
      const q = deferredSearch.trim().toLowerCase();
      list = list.filter((v) =>
        `${v.titleAr} ${v.scholarOrChannel}`.toLowerCase().includes(q)
      );
    }
    return list;
  }, [subscribedVideos, selectedChannelFilter, musicFreeOnly, deferredSearch]);

  const renderCard = (item, keyPrefix) => {
    const mediaId = item.mediaId || item.id;
    const vKey = getVideoKey(item);
    return (
      <MediaCard
        key={`${keyPrefix}-${item.id}`}
        item={item}
        t={t}
        lang={lang}
        scholars={allScholars}
        isFavorite={favoriteIds.has(mediaId)}
        isLiked={userLikedKeys.has(vKey)}
        likesCount={likesMap[vKey] || item.likesCount || 0}
        isSubscribed={Boolean(item.channelId && subscribedChannelIds.has(item.channelId))}
        onPlay={handlePlay}
        onToggleFavorite={handleToggleFavorite}
        onToggleLike={handleToggleLike}
        onSubscribeChannel={handleSubscribeFromVideo}
        onDeleteUserMedia={handleDeleteUserMedia}
      />
    );
  };

  const renderCarouselRow = (title, items, idKey, icon = null) => {
    if (!items.length) return null;
    return (
      <section key={idKey} className="media-section-block">
        <div className="section-header">
          <h2 className="section-heading">
            <span className="section-accent-bar" />
            {icon}
            <span>{title}</span>
          </h2>
          <span className="section-count">{items.length}</span>
        </div>
        <div className="media-carousel">{items.slice(0, 18).map((item) => renderCard(item, idKey))}</div>
      </section>
    );
  };

  return (
    <div>
      <Header
        t={t}
        lang={lang}
        scholars={allScholars}
        onToggleLang={handleToggleLang}
        activeSection={activeSection}
        activeSubSection={activeSubSection}
        onSelectSection={handleSelectSection}
        onSelectScholar={handleSelectScholar}
        onOpenAddScholar={() => setShowAddScholarModal(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        kidsLockEnabled={kidsLockEnabled}
        musicFreeOnly={musicFreeOnly}
        onToggleMusicFree={handleToggleMusicFree}
        onOpenParental={() => setShowParentalModal(true)}
        onOpenAddVideo={() => setShowAddModal(true)}
        onOpenYouTubeSync={() => setShowYouTubeModal(true)}
        onOpenAbout={() => setShowAboutModal(true)}
        onOpenHub={() => setShowHubModal(true)}
        channelsCount={userChannels.length}
        user={user}
        onSignIn={ensureSignedIn}
        onSignOut={signOutUser}
      />

      {activeSection !== 'library' &&
        activeSection !== 'channels' &&
        activeSection !== 'audio' &&
        activeSection !== 'kids_tv' &&
        !searchQuery.trim() && (
          <HeroShowcase
            t={t}
            lang={lang}
            featuredItems={featuredItems}
            featuredItem={featuredItem}
            isPersonalized={isHeroPersonalized}
            favoriteIds={favoriteIds}
            isFavorite={featuredItem ? favoriteIds.has(featuredItem.id) : false}
            onPlay={handlePlay}
            onToggleFavorite={handleToggleFavorite}
            activeProfile={activeProfile}
            onSelectProfile={handleSelectProfile}
            kidsLockEnabled={kidsLockEnabled}
          />
        )}

      <main className="main-content">
        {authNotice?.needsStandalone && (
          <div className="auth-alert" role="alert">
            <span>{t.openInBrowserSignIn}</span>
            <a
              href={authNotice.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              style={{ height: 36 }}
            >
              <ExternalLink size={15} />
              <span>{t.openInBrowserSignIn}</span>
            </a>
          </div>
        )}

        {!user && (
          <div className="auth-banner">
            <div className="auth-banner-text">
              <span>{t.signInPromptBanner}</span>
            </div>
            <div className="auth-banner-actions">
              <button
                type="button"
                className="btn btn-emerald"
                style={{ height: 38 }}
                onClick={() => setShowYouTubeModal(true)}
              >
                <Youtube size={16} />
                <span>{t.connectYtBtn}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 38 }}
                onClick={ensureSignedIn}
              >
                <LogIn size={16} />
                <span>{t.signInBtn}</span>
              </button>
            </div>
          </div>
        )}

        {activeSection === 'kids_tv' ? (
          <KidsTvHub lang={lang} userId={user?.uid || 'guest'} />
        ) : activeSection === 'audio' ? (
          <AudioQuranTab
            t={t}
            lang={lang}
            currentTrack={audioQueue[audioIndex] || null}
            isPlaying={audioPlaying}
            onPlayQueue={(queue, startIdx) => {
              setAudioQueue(queue);
              setAudioIndex(startIdx);
              setAudioPlaying(true);
            }}
            onTogglePlay={() => setAudioPlaying((p) => !p)}
          />
        ) : activeSection === 'channels' ? (
          <div>
            <div className="section-header" style={{ marginBottom: 20 }}>
              <h1 className="section-heading" style={{ fontSize: '1.55rem' }}>
                <span className="section-accent-bar" />
                <span>{t.mySubscribedFeed}</span>
              </h1>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowYouTubeModal(true)}
              >
                <Youtube size={17} />
                <span>{t.connectYtBtn}</span>
              </button>
            </div>

            {userChannels.length > 0 && (
              <div className="pill-group" style={{ marginBottom: 22 }}>
                <button
                  type="button"
                  className={`filter-pill ${selectedChannelFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setSelectedChannelFilter('all')}
                >
                  {t.allSections} ({userChannels.length})
                </button>
                {userChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    className={`filter-pill sub ${
                      selectedChannelFilter === ch.channelId ? 'active' : ''
                    }`}
                    onClick={() => setSelectedChannelFilter(ch.channelId)}
                  >
                    {ch.channelTitle}
                  </button>
                ))}
              </div>
            )}

            {!user || userChannels.length === 0 ? (
              <div className="empty-state">
                <h3>{t.ytSyncTitle}</h3>
                <p>{t.emptyChannels}</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowYouTubeModal(true)}
                >
                  <Youtube size={17} />
                  <span>{t.connectYtBtn}</span>
                </button>
              </div>
            ) : loadingChannelFeed && filteredSubscribedVideos.length === 0 ? (
              <SearchMotionLoader t={t} sectionLabel={t.navChannels} />
            ) : (
              <div className="media-grid">
                {filteredSubscribedVideos.map((item) => renderCard(item, 'sub'))}
              </div>
            )}
          </div>
        ) : activeSection === 'library' ? (
          <div>
            <div className="section-header" style={{ marginBottom: 24 }}>
              <h1 className="section-heading" style={{ fontSize: '1.6rem' }}>
                <span className="section-accent-bar" />
                <span>{t.navLibrary}</span>
              </h1>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-emerald"
                  onClick={() => setShowYouTubeModal(true)}
                >
                  <Youtube size={16} />
                  <span>{t.connectYtBtn}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowAddModal(true)}
                >
                  <Plus size={16} />
                  <span>{t.addVideoBtn}</span>
                </button>
              </div>
            </div>

            {!user ? (
              <div className="empty-state">
                <h3>{t.signInBtn}</h3>
                <p>{t.signInPromptBanner}</p>
                <button type="button" className="btn btn-primary" onClick={ensureSignedIn}>
                  <LogIn size={16} />
                  <span>{t.signInBtn}</span>
                </button>
              </div>
            ) : history.length === 0 &&
              favorites.length === 0 &&
              userMedia.length === 0 &&
              subscribedVideos.length === 0 ? (
              <div className="empty-state">
                <h3>{t.navLibrary}</h3>
                <p>{t.emptyLibrary}</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowYouTubeModal(true)}
                >
                  <Youtube size={16} />
                  <span>{t.connectYtBtn}</span>
                </button>
              </div>
            ) : (
              <>
                {renderCarouselRow(
                  t.continueWatching,
                  history.filter((h) => !kidsLockEnabled || h.section === 'kids'),
                  'lib-history'
                )}
                {renderCarouselRow(t.mySubscribedFeed, subscribedVideos, 'lib-subscribed')}
                {renderCarouselRow(
                  t.myAddedVideos,
                  userMedia.filter((m) => !kidsLockEnabled || m.section === 'kids'),
                  'lib-added'
                )}
                {renderCarouselRow(
                  t.myFavorites,
                  favorites.filter((f) => !kidsLockEnabled || f.section === 'kids'),
                  'lib-favs'
                )}
              </>
            )}
          </div>
        ) : (
          <>
            <SectionFilterBar
              t={t}
              lang={lang}
              scholars={allScholars}
              activeSection={activeSection}
              onSelectSection={handleSelectSection}
              activeSubSection={activeSubSection}
              onSelectSubSection={setActiveSubSection}
              onSelectScholar={handleSelectScholar}
              onOpenAddScholar={() => setShowAddScholarModal(true)}
              langFilter={langFilter}
              onLangFilterChange={setLangFilter}
              categoryFilter={categoryFilter}
              onCategoryFilterChange={setCategoryFilter}
              musicFreeOnly={musicFreeOnly}
              onToggleMusicFree={handleToggleMusicFree}
              sortBy={sortBy}
              onSortChange={setSortBy}
              kidsLockEnabled={kidsLockEnabled}
            />

            {(loadingDiscover || isTypingOrSearching) && filteredItems.length > 0 && (
              <SearchMotionLoader t={t} compact />
            )}

            {catalogLoading || (isTypingOrSearching && discoverItems.length === 0) ? (
              <SearchMotionLoader
                t={t}
                query={searchQuery.trim()}
                sectionLabel={currentScopeLabel}
              />
            ) : showCuratedHomeRows ? (
              <>
                {filteredTopLiked.length > 0 &&
                  renderCarouselRow(
                    t.topLikedRow,
                    filteredTopLiked,
                    'row-top-liked',
                    <Heart size={18} style={{ color: '#FB7185' }} fill="currentColor" />
                  )}
                {user && renderCarouselRow(t.mySubscribedFeed, subscribedVideos, 'row-subscribed')}
                {user && renderCarouselRow(t.continueWatching, history.slice(0, 8), 'row-history')}
                {user && renderCarouselRow(t.myAddedVideos, userMedia, 'row-user-media')}
                {renderCarouselRow(
                  t.featuredFamily,
                  allItems.filter((i) => i.section === 'family'),
                  'row-family'
                )}
                {renderCarouselRow(
                  t.featuredKidsBoys,
                  allItems.filter((i) => i.section === 'kids' && i.subSection === 'boys'),
                  'row-kids-boys'
                )}
                {renderCarouselRow(
                  t.featuredKidsGirls,
                  allItems.filter((i) => i.section === 'kids' && i.subSection === 'girls'),
                  'row-kids-girls'
                )}
                {renderCarouselRow(
                  t.featuredAdultsMen,
                  allItems.filter((i) => i.section === 'adults' && i.subSection === 'men'),
                  'row-adults-men'
                )}
                {renderCarouselRow(
                  t.featuredAdultsWomen,
                  allItems.filter((i) => i.section === 'adults' && i.subSection === 'women'),
                  'row-adults-women'
                )}
                {renderCarouselRow(
                  t.quranRow,
                  allItems.filter((i) => i.category === 'quran'),
                  'row-quran'
                )}

                <section className="media-section-block" style={{ marginTop: 48 }}>
                  <div className="section-header">
                    <h2 className="section-heading">
                      <span className="section-accent-bar" />
                      <Sparkles size={19} style={{ color: 'var(--gold)' }} />
                      <span>{t.endlessSectionTitle}</span>
                    </h2>
                    <span className="section-count">{discoverItems.length}+</span>
                  </div>
                  <div className="media-grid">
                    {discoverItems.map((item) => renderCard(item, 'endless'))}
                  </div>
                </section>
              </>
            ) : loadingDiscover && filteredItems.length === 0 ? (
              <SearchMotionLoader
                t={t}
                query={searchQuery.trim()}
                sectionLabel={currentScopeLabel}
              />
            ) : filteredItems.length === 0 ? (
              <div className="empty-state">
                {searchQuery.trim() ? (
                  <>
                    <div className="empty-state-policy-badge">
                      <ShieldCheck size={15} />
                      <span>{t.sunniBadge}</span>
                    </div>
                    <h3>{t.islamicSearchOnlyTitle}</h3>
                    <p>{t.islamicSearchOnlySub}</p>
                    <button
                      type="button"
                      id="btn-clear-blocked-search"
                      className="btn btn-primary"
                      onClick={() => setSearchQuery('')}
                    >
                      <span>{t.clearSearchBtn}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <h3>{t.noResultsTitle}</h3>
                    <p>{t.noResultsSub}</p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setShowAddModal(true)}
                    >
                      <Plus size={16} />
                      <span>{t.addVideoBtn}</span>
                    </button>
                  </>
                )}
              </div>
            ) : activeSection === 'scholars' && !searchQuery.trim() ? (
              (() => {
                const scholarPlaylists = filteredItems.filter((i) => i.isPlaylist);
                const scholarVideos = filteredItems.filter((i) => !i.isPlaylist);
                return (
                  <>
                    {scholarPlaylists.length > 0 && (
                      <section className="media-section-block">
                        <div className="section-header">
                          <h2 className="section-heading">
                            <span className="section-accent-bar" />
                            <span>
                              {currentScopeLabel} — {t.scholarsPlaylistsRow}
                            </span>
                          </h2>
                          <span className="section-count">{scholarPlaylists.length}</span>
                        </div>
                        <div className="media-grid">
                          {scholarPlaylists.map((item) => renderCard(item, 'sch-pl'))}
                        </div>
                      </section>
                    )}
                    {scholarVideos.length > 0 && (
                      <section className="media-section-block">
                        <div className="section-header">
                          <h2 className="section-heading">
                            <span className="section-accent-bar" />
                            <span>
                              {currentScopeLabel} — {t.scholarsVideosRow}
                            </span>
                          </h2>
                          <span className="section-count">{scholarVideos.length}+</span>
                        </div>
                        <div className="media-grid">
                          {scholarVideos.map((item) => renderCard(item, 'sch-vid'))}
                        </div>
                      </section>
                    )}
                  </>
                );
              })()
            ) : (
              <section className="media-section-block">
                <div className="section-header">
                  <h2 className="section-heading">
                    <span className="section-accent-bar" />
                    <span>
                      {searchQuery.trim()
                        ? `"${searchQuery.trim()}" — ${currentScopeLabel}`
                        : currentScopeLabel}
                    </span>
                  </h2>
                  <span className="section-count">{filteredItems.length}+</span>
                </div>
                <div className="media-grid">
                  {filteredItems.map((item) => renderCard(item, 'grid'))}
                </div>
              </section>
            )}

            {hasMoreDiscover && !loadingDiscover && (
              <div ref={loadMoreRef} className="load-more-wrap">
                <button
                  type="button"
                  id="btn-load-more-endless"
                  className="btn btn-secondary"
                  style={{ height: 46, padding: '0 28px' }}
                  disabled={loadingMore}
                  onClick={() => fetchDiscoverPage(discoverPage + 1, true, false)}
                >
                  <RefreshCw size={16} className={loadingMore ? 'spin-icon' : ''} />
                  <span>{loadingMore ? t.loadingMore : t.loadMoreBtn}</span>
                </button>
              </div>
            )}
          </>
        )}
        <footer className="noor-footer">
          <span>
            {t.brandName} — {t.brandTag}
          </span>
          <button
            type="button"
            id="btn-footer-about"
            className="btn btn-secondary"
            style={{ height: 34, padding: '0 14px', fontSize: '0.8rem' }}
            onClick={() => setShowAboutModal(true)}
          >
            {t.aboutBtn}
          </button>
        </footer>
      </main>

      <MobileNav
        t={t}
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        kidsLockEnabled={kidsLockEnabled}
      />

      {playingItem && (
        <CinemaPlayerModal
          item={playingItem}
          relatedItems={relatedItems}
          t={t}
          lang={lang}
          scholars={allScholars}
          isFavorite={favoriteIds.has(playingItem.mediaId || playingItem.id)}
          isLiked={userLikedKeys.has(getVideoKey(playingItem))}
          likesCount={likesMap[getVideoKey(playingItem)] || playingItem.likesCount || 0}
          isSubscribed={Boolean(
            playingItem.channelId && subscribedChannelIds.has(playingItem.channelId)
          )}
          onClose={() => setPlayingItem(null)}
          onSelectItem={handlePlay}
          onToggleFavorite={handleToggleFavorite}
          onToggleLike={handleToggleLike}
          onSubscribeChannel={handleSubscribeFromVideo}
          onDeleteUserMedia={handleDeleteUserMedia}
        />
      )}

      {showAddModal && (
        <AddVideoModal
          t={t}
          kidsLockEnabled={kidsLockEnabled}
          onClose={() => setShowAddModal(false)}
          onResolveUrl={handleResolveUrl}
          onSaveVideo={handleSaveCustomVideo}
        />
      )}

      {showYouTubeModal && (
        <YouTubeSyncModal
          t={t}
          lang={lang}
          kidsLockEnabled={kidsLockEnabled}
          userChannels={userChannels}
          onClose={() => setShowYouTubeModal(false)}
          onResolveChannel={handleResolveChannel}
          onSaveChannel={handleSaveChannel}
          onBulkImportChannels={handleBulkImportChannels}
          onRemoveChannel={handleRemoveChannel}
        />
      )}

      {showParentalModal && (
        <ParentalControlModal
          t={t}
          kidsLockEnabled={kidsLockEnabled}
          onClose={() => setShowParentalModal(false)}
          onToggleLock={handleToggleParentalLock}
        />
      )}

      {showAboutModal && (
        <AboutModal t={t} onClose={() => setShowAboutModal(false)} />
      )}

      {showAddScholarModal && (
        <AddScholarModal
          t={t}
          lang={lang}
          user={user}
          customScholars={allScholars.filter((s) => s.isCustom)}
          onClose={() => setShowAddScholarModal(false)}
          onSearchScholars={handleSearchScholarChannels}
          onConfirmAddScholar={handleConfirmAddScholar}
          onOpenExistingScholar={(scholarId) => handleSelectScholar(scholarId, true)}
          onDeleteScholar={handleDeleteCustomScholar}
        />
      )}

      {showHubModal && (
        <LaroudiHub
          lang={lang}
          activeSection={activeSection}
          onSelectApp={(appId) => handleSelectSection(appId)}
          onClose={() => setShowHubModal(false)}
        />
      )}
      {audioQueue.length > 0 && (
        <PersistentAudioPlayer
          queue={audioQueue}
          currentIndex={audioIndex}
          isPlaying={audioPlaying}
          onChangeIndex={(idx) => {
            setAudioIndex(idx);
            setAudioPlaying(true);
          }}
          onSetPlaying={setAudioPlaying}
          onClose={() => {
            setAudioPlaying(false);
            setAudioQueue([]);
          }}
          lang={lang}
          t={t}
        />
      )}
    </div>
  );
}

export default App;

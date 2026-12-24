import express from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { SEED_CATALOG, CATALOG_VERSION } from './src/data/seedCatalog.js';
import {
  GLOBAL_ISLAMIC_CHANNELS,
  YOUTUBE_ENDLESS_PRESETS,
  SCHOLARS,
} from './src/data/globalChannels.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = getAuth(adminApp);

const app = express();
app.use(compression());
app.use(express.json({ limit: '512kb' }));

// ==================== 5-MINUTE LIVE AUTO-UPDATE CACHE ====================
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const CATALOG_CACHE_TTL_MS = 15 * 60 * 1000;
const STATS_CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_FORCE_COOLDOWN_MS = 30 * 1000;
const YT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const channelVideoCache = new Map();
const searchCache = new Map();
let catalogCache = { items: null, fetchedAt: 0 };
let catalogInFlight = null;
let statsCache = { likesMap: null, topLiked: null, fetchedAt: 0 };
let statsInFlight = null;
let globalRefreshState = {
  lastUpdatedAt: new Date().toISOString(),
  nextUpdateAt: new Date(Date.now() + REFRESH_INTERVAL_MS).toISOString(),
  refreshing: false,
};

// ==================== AHL AL-SUNNAH & CONTENT SAFETY GUARDS ====================
const NON_SUNNI_BLOCKLIST = [
  'لطمية', 'لطميات', 'حسينية', 'حسينيات', 'الرادود', 'رادود', 'باسم الكربلائي',
  'ملا باسم', 'عمار النقشواني', 'ياسر الحبيب', 'الشيرازي', 'السيستاني', 'الخميني',
  'الخامنئي', 'الحوزة العلمية', 'الحوزة', 'المرجعية', 'اثنا عشرية', 'الاثني عشرية',
  'تطبير', 'موكب عزاء', 'عزاء محرم', 'يا حسين لطم', 'عاشوراء لطم', 'فدك الفضائية',
  'قناة الأنوار', 'قناة الكربلاء', 'قناة فدك', 'قناة أهل البيت', 'الشيعية', 'الشيعي',
  'الشيعة', 'مجلس عزاء', 'زيارة عاشوراء', 'دعاء كميل', 'دعاء الندبة', 'مهدي المنتظر الشيعي',
  'المعصومين الأربعة عشر', 'الأئمة الاثني عشر', 'العتبة الحسينية', 'العتبة العباسية',
  'العتبة العلوية', 'النجف الأشرف', 'قم المقدسة', 'معمم', 'سيد صباح شبر', 'كمال الحيدري',
  'أحمد الوائلي', 'مرتضى القزويني', 'محمد باقر الفالي', 'حيدر المولى',
  'shia', 'shiite', 'latmiya', 'latmiyat', 'husayniyya', 'hussainiya', 'hussainiyya',
  'noha', 'majlis ashura', 'ammar nakshawani', 'bassem karbalaei', 'basim karbalaei',
  'sistani', 'shirazi', 'khamenei', 'khomeini', 'yasser al habib', 'ahlulbayt tv',
  'imam hussein tv', 'fadak tv', 'twelver', 'matam', 'azadari', 'ziyarat ashura',
  'dua kumayl', 'hawza', 'ayatollah', 'marja', 'qom', 'karbala tv',
];

const ADULT_ONLY_KEYWORDS = [
  'الطلاق', 'العلاقة الزوجية', 'شبهات', 'الإلحاد', 'مناظرة', 'الزنا', 'الحدود',
  'فتاوى الزواج', 'الميراث', 'الربا', 'السياسة', 'حرب', 'جريمة', 'عنف', 'اكتئاب',
  'divorce', 'intimacy', 'atheism', 'debate', 'politics', 'depression', 'marital',
];

const KIDS_POSITIVE_KEYWORDS = [
  'أطفال', 'اطفال', 'للأطفال', 'للاطفال', 'كرتون', 'كارتون', 'رسوم متحركة', 'المصحف المعلم',
  'ترديد', 'تحفيظ', 'صغار', 'للصغار', 'أولاد', 'بنات', 'براعم', 'المجد للأطفال', 'عمر وهناء',
  'حكايات', 'قصص الأطفال', 'تعليم الأطفال', 'أسرتنا', 'أميرات', 'بنين وبنات',
  'kids', 'children', 'cartoon', 'animation', 'animated', 'omar & hana', 'omar and hana',
  'noor kids', 'muslim kids', 'yaqeen kids', 'one4kids', 'bedtime', 'for kids',
];

const MUSIC_EXPLICIT_FREE_KEYWORDS = [
  'بدون موسيقى', 'بلا موسيقى', 'بدون ايقاع', 'بدون إيقاع', 'دف فقط', 'قرآن', 'قران',
  'تلاوة', 'سورة', 'المصحف', 'تفسير', 'محاضرة', 'درس', 'خطبة', 'فتاوى', 'فقه', 'سيرة',
  'no music', 'no instruments', 'vocals only', 'without music', 'quran', 'surah', 'tafsir',
  'recitation', 'lecture', 'khutbah', 'seerah', 'reminder', 'hadith', 'fiqh',
];

const MUSIC_CONTAINING_KEYWORDS = [
  'موسيقى', 'معازف', 'أغنية', 'اغنية', 'أغاني', 'اغاني', 'كليب غنائي', 'موسيقية',
  'music video', 'official song', 'with music', 'instrumental', 'soundtrack', 'orchestra',
  'piano', 'guitar', 'violin', 'beats', 'remix',
];

function isStrictlySunniContent(title = '', channel = '') {
  const text = `${title} ${channel}`.toLowerCase();
  for (const term of NON_SUNNI_BLOCKLIST) {
    if (text.includes(term.toLowerCase())) return false;
  }
  return true;
}

function isMusicFreeItem(title = '', channel = '', defaultMusicFree = true) {
  const text = `${title} ${channel}`.toLowerCase();
  for (const explicit of MUSIC_EXPLICIT_FREE_KEYWORDS) {
    if (text.includes(explicit.toLowerCase())) return true;
  }
  for (const m of MUSIC_CONTAINING_KEYWORDS) {
    if (text.includes(m.toLowerCase())) return false;
  }
  return Boolean(defaultMusicFree);
}

function isKidsAppropriate(title = '', channel = '', isVerifiedKidsChannel = false) {
  const text = `${title} ${channel}`.toLowerCase();
  for (const adultWord of ADULT_ONLY_KEYWORDS) {
    if (text.includes(adultWord.toLowerCase())) return false;
  }
  if (isVerifiedKidsChannel) return true;
  for (const kidWord of KIDS_POSITIVE_KEYWORDS) {
    if (text.includes(kidWord.toLowerCase())) return true;
  }
  return false;
}

let seededPromise = null;

async function ensureCatalogSeeded() {
  if (seededPromise) return seededPromise;
  seededPromise = (async () => {
    try {
      const metaRef = adminDb.collection('_system_meta').doc('catalog');
      const metaSnap = await metaRef.get();
      const currentVer = metaSnap.exists ? metaSnap.data()?.version : 0;

      if (currentVer < CATALOG_VERSION) {
        const col = adminDb.collection('media_items');
        const existingSnap = await col.get();
        const seedIds = new Set(SEED_CATALOG.map((item) => item.id));
        const batch = adminDb.batch();

        // Remove outdated/broken Dailymotion docs from v1
        for (const docSnap of existingSnap.docs) {
          if (!seedIds.has(docSnap.id)) {
            batch.delete(docSnap.ref);
          }
        }
        // Upsert all verified v2 Sunni YouTube items
        for (const item of SEED_CATALOG) {
          const { id, ...docData } = item;
          batch.set(col.doc(id), docData, { merge: false });
        }
        batch.set(metaRef, { version: CATALOG_VERSION, updatedAt: new Date().toISOString() });
        await batch.commit();
        console.log(`Synced v${CATALOG_VERSION} Sunni catalog (${SEED_CATALOG.length} verified items).`);
      }
    } catch (err) {
      seededPromise = null;
      console.error('Catalog seed sync failed:', err?.message || err);
    }
  })();
  return seededPromise;
}

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractYouTubeVideosFromHtml(html, maxItems = 24) {
  const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/s);
  if (!match) return [];

  let data;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return [];
  }

  const found = [];
  const seen = new Set();

  function walk(node) {
    if (!node || typeof node !== 'object' || found.length >= maxItems) return;

    if (node.lockupViewModel?.contentId) {
      const lm = node.lockupViewModel;
      const vid = lm.contentId;
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
        seen.add(vid);
        const meta = lm.metadata?.lockupMetadataViewModel;
        const title = meta?.title?.content || '';
        const overlays = lm.contentImage?.thumbnailViewModel?.overlays || [];
        let duration = '';
        for (const o of overlays) {
          const b =
            o?.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel?.text ||
            o?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text;
          if (b && /\d/.test(b)) duration = b;
        }
        if (title) {
          found.push({ videoId: vid, title: title.slice(0, 175), durationLabel: duration });
        }
      }
      return;
    }

    if (node.videoRenderer?.videoId) {
      const vr = node.videoRenderer;
      const vid = vr.videoId;
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
        seen.add(vid);
        const title = vr.title?.runs?.[0]?.text || vr.title?.simpleText || '';
        const duration = vr.lengthText?.simpleText || '';
        const channelName = vr.ownerText?.runs?.[0]?.text || '';
        const channelId =
          vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
        if (title) {
          found.push({
            videoId: vid,
            title: title.slice(0, 175),
            durationLabel: duration,
            channelName: channelName.slice(0, 120),
            channelId: /^UC[a-zA-Z0-9_-]{20,30}$/.test(channelId) ? channelId : '',
          });
        }
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const child of node) {
        if (found.length >= maxItems) break;
        walk(child);
      }
    } else {
      for (const key of Object.keys(node)) {
        if (found.length >= maxItems) break;
        walk(node[key]);
      }
    }
  }

  walk(data);
  return found;
}

async function fetchYouTubeChannelVideos(channelMeta, force = false, maxItems = 18) {
  const { channelId } = channelMeta;
  if (!/^UC[a-zA-Z0-9_-]{20,30}$/.test(channelId)) return [];

  const cached = channelVideoCache.get(channelId);
  const ttl = force ? MIN_FORCE_COOLDOWN_MS : REFRESH_INTERVAL_MS;
  if (cached && Date.now() - cached.fetchedAt < ttl) {
    return cached.videos;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`https://www.youtube.com/channel/${channelId}/videos`, {
      signal: controller.signal,
      headers: {
        'User-Agent': YT_USER_AGENT,
        'Accept-Language': 'ar,en;q=0.9',
      },
    });
    clearTimeout(timeout);
    if (!res.ok) return cached?.videos || [];

    const html = await res.text();
    const rawVideos = extractYouTubeVideosFromHtml(html, maxItems);
    const channelTitle =
      channelMeta.titleAr || channelMeta.channelTitle || channelMeta.handle || 'YouTube';

    const mapped = rawVideos
      .filter((v) => isStrictlySunniContent(v.title, channelTitle))
      .map((v, idx) => ({
        id: `yt_${v.videoId}`,
        titleAr: v.title,
        titleEn: v.title,
        descriptionAr: `${channelTitle} — تشغيل مباشر داخل نُور`,
        descriptionEn: `${channelMeta.titleEn || channelTitle} — Direct in-app playback`,
        section: channelMeta.section || 'family',
        subSection: channelMeta.subSection || 'all',
        category: channelMeta.category || 'lectures',
        platform: 'youtube',
        externalId: v.videoId,
        channelId,
        thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
        scholarOrChannel: channelTitle,
        language: channelMeta.language || (/[\u0600-\u06FF]/.test(v.title) ? 'ar' : 'en'),
        durationLabel: v.durationLabel || '',
        musicFree: isMusicFreeItem(v.title, channelTitle, channelMeta.musicFree !== false),
        isPublic: true,
        isLiveFeed: true,
        order: 100 + idx,
      }));

    channelVideoCache.set(channelId, { videos: mapped, fetchedAt: Date.now() });
    return mapped;
  } catch {
    return cached?.videos || [];
  }
}

async function fetchYouTubeLiveSearch(
  queryStr,
  targetSection,
  targetSubSection,
  targetLang = 'all',
  musicFreeOnly = false,
  force = false
) {
  const cacheKey = `${queryStr}::${targetSection}::${targetSubSection}::${targetLang}::${musicFreeOnly}`;
  const cached = searchCache.get(cacheKey);
  const ttl = force ? MIN_FORCE_COOLDOWN_MS : REFRESH_INTERVAL_MS;
  if (cached && Date.now() - cached.fetchedAt < ttl) {
    return cached.items;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(queryStr)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': YT_USER_AGENT,
          'Accept-Language': targetLang === 'en' ? 'en-US,en;q=0.9' : 'ar,en;q=0.9',
        },
      }
    );
    clearTimeout(timeout);
    if (!res.ok) return cached?.items || [];

    const html = await res.text();
    const rawVideos = extractYouTubeVideosFromHtml(html, 26);

    const mapped = rawVideos
      .filter((v) => isStrictlySunniContent(v.title, v.channelName))
      .filter((v) => {
        if (targetSection === 'kids') {
          return isKidsAppropriate(v.title, v.channelName, false);
        }
        return true;
      })
      .map((v, idx) => {
        const detectedLang = /[\u0600-\u06FF]/.test(v.title) ? 'ar' : 'en';
        const musicFree = isMusicFreeItem(v.title, v.channelName, true);
        return {
          id: `yt_${v.videoId}`,
          titleAr: v.title,
          titleEn: v.title,
          descriptionAr: `${v.channelName || 'YouTube'} — محتوى إسلامي على منهج أهل السنة والجماعة`,
          descriptionEn: `${v.channelName || 'YouTube'} — Verified Islamic content`,
          section: targetSection === 'home' ? 'family' : targetSection,
          subSection:
            targetSubSection === 'all'
              ? targetSection === 'kids'
                ? 'boys'
                : targetSection === 'adults'
                ? 'men'
                : 'all'
              : targetSubSection,
          category: 'discover',
          platform: 'youtube',
          externalId: v.videoId,
          channelId: v.channelId || '',
          thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          scholarOrChannel: v.channelName || 'YouTube',
          language: detectedLang,
          durationLabel: v.durationLabel || '',
          musicFree,
          isPublic: true,
          isLiveFeed: true,
          order: 250 + idx,
        };
      })
      .filter((item) => {
        if (targetLang !== 'all' && item.language !== targetLang) return false;
        if (musicFreeOnly && !item.musicFree) return false;
        return true;
      });

    searchCache.set(cacheKey, { items: mapped, fetchedAt: Date.now() });
    return mapped;
  } catch {
    return cached?.items || [];
  }
}

async function refreshGlobalChannels(force = false) {
  if (globalRefreshState.refreshing) return;
  globalRefreshState.refreshing = true;
  try {
    for (let i = 0; i < GLOBAL_ISLAMIC_CHANNELS.length; i += 6) {
      const batch = GLOBAL_ISLAMIC_CHANNELS.slice(i, i + 6);
      await Promise.all(batch.map((ch) => fetchYouTubeChannelVideos(ch, force, 18)));
    }
    const now = Date.now();
    globalRefreshState = {
      lastUpdatedAt: new Date(now).toISOString(),
      nextUpdateAt: new Date(now + REFRESH_INTERVAL_MS).toISOString(),
      refreshing: false,
    };
  } catch (err) {
    globalRefreshState.refreshing = false;
    console.error('Global channel refresh error:', err?.message || err);
  }
}

setInterval(() => {
  refreshGlobalChannels(true);
}, REFRESH_INTERVAL_MS);

function parseMediaUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live', 'v'].includes(segments[0])) {
        videoId = segments[1] || '';
      }
    }
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        platform: 'youtube',
        externalId: videoId,
        canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
        fallbackThumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  }

  if (host === 'dailymotion.com' || host === 'dai.ly' || host === 'geo.dailymotion.com') {
    let videoId = '';
    if (host === 'dai.ly') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (host === 'geo.dailymotion.com') {
      videoId = parsed.searchParams.get('video') || '';
    } else {
      const segments = parsed.pathname.split('/').filter(Boolean);
      const vidIdx = segments.indexOf('video');
      if (vidIdx !== -1 && segments[vidIdx + 1]) {
        videoId = segments[vidIdx + 1].split('_')[0];
      }
    }
    if (/^[a-zA-Z0-9_-]{4,24}$/.test(videoId)) {
      return {
        platform: 'dailymotion',
        externalId: videoId,
        canonicalUrl: `https://www.dailymotion.com/video/${videoId}`,
        fallbackThumbnail: `https://www.dailymotion.com/thumbnail/video/${videoId}`,
      };
    }
  }

  return null;
}

async function resolveYouTubeChannelInput(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  let targetUrl = '';
  let handleHint = '';

  if (/^UC[a-zA-Z0-9_-]{20,30}$/.test(trimmed)) {
    targetUrl = `https://www.youtube.com/channel/${trimmed}/videos`;
  } else if (/^@[a-zA-Z0-9._-]{2,60}$/.test(trimmed)) {
    handleHint = trimmed;
    targetUrl = `https://www.youtube.com/${trimmed}/videos`;
  } else {
    let u;
    try {
      u = new URL(
        trimmed.startsWith('http')
          ? trimmed
          : `https://www.youtube.com/${trimmed.replace(/^\/+/, '')}`
      );
    } catch {
      return null;
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'youtube.com' && host !== 'm.youtube.com') return null;

    const segs = u.pathname.split('/').filter(Boolean);
    if (segs[0]?.startsWith('@')) {
      handleHint = segs[0];
      targetUrl = `https://www.youtube.com/${segs[0]}/videos`;
    } else if (segs[0] === 'channel' && /^UC[a-zA-Z0-9_-]{20,30}$/.test(segs[1] || '')) {
      targetUrl = `https://www.youtube.com/channel/${segs[1]}/videos`;
    } else if (segs[0] === 'c' || segs[0] === 'user') {
      targetUrl = `https://www.youtube.com/${segs[0]}/${segs[1] || ''}/videos`;
    } else {
      return null;
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  const res = await fetch(targetUrl, {
    signal: controller.signal,
    headers: { 'User-Agent': YT_USER_AGENT, 'Accept-Language': 'ar,en;q=0.9' },
  });
  clearTimeout(timeout);
  if (!res.ok) return null;

  const html = await res.text();
  const channelId =
    (html.match(/"channelId":"(UC[a-zA-Z0-9_-]{20,30})"/) ||
      html.match(/"externalId":"(UC[a-zA-Z0-9_-]{20,30})"/))?.[1] || '';

  if (!channelId) return null;

  const titleMatch = html.match(/<meta property="og:title" content="([^"]+)"/);
  const imgMatch = html.match(/<meta property="og:image" content="([^"]+)"/);
  const rawVideos = extractYouTubeVideosFromHtml(html, 18);

  return {
    channelId,
    channelTitle: decodeHtmlEntities(titleMatch?.[1] || handleHint || channelId).slice(0, 140),
    channelHandle: handleHint.slice(0, 100),
    thumbnailUrl: (imgMatch?.[1] || '').startsWith('https://') ? imgMatch[1].slice(0, 500) : '',
    previewCount: rawVideos.length,
  };
}

async function resolveChannelFromVideoId(videoId) {
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
    signal: controller.signal,
    headers: { 'User-Agent': YT_USER_AGENT, 'Accept-Language': 'ar,en;q=0.9' },
  });
  clearTimeout(timeout);
  if (!res.ok) return null;

  const html = await res.text();
  const channelId =
    (html.match(/"channelId":"(UC[a-zA-Z0-9_-]{20,30})"/) ||
      html.match(/"externalChannelId":"(UC[a-zA-Z0-9_-]{20,30})"/))?.[1] || '';
  if (!channelId) return null;

  const authorMatch =
    html.match(/"ownerChannelName":"([^"]+)"/) || html.match(/"author":"([^"]+)"/);
  const channelTitle = decodeHtmlEntities(authorMatch?.[1] || channelId).slice(0, 140);
  return { channelId, channelTitle };
}

async function verifyBearerUser(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const idToken = header.slice(7).trim();
  try {
    req.user = await adminAuth.verifyIdToken(idToken);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

// ==================== API ROUTES ====================

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    lastUpdatedAt: globalRefreshState.lastUpdatedAt,
    nextUpdateAt: globalRefreshState.nextUpdateAt,
  });
});

app.get('/api/catalog', async (_req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    if (catalogCache.items && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
      return res.json({
        items: catalogCache.items,
        channelsDirectory: GLOBAL_ISLAMIC_CHANNELS,
        lastUpdatedAt: globalRefreshState.lastUpdatedAt,
        nextUpdateAt: globalRefreshState.nextUpdateAt,
      });
    }

    if (!catalogInFlight) {
      catalogInFlight = (async () => {
        await ensureCatalogSeeded();
        const snap = await adminDb
          .collection('media_items')
          .where('isPublic', '==', true)
          .get();

        const items = snap.docs
          .map((doc) => ({ id: doc.id, ...doc.data() }))
          .sort((a, b) => (a.order || 999) - (b.order || 999));

        catalogCache = { items, fetchedAt: Date.now() };
        return items;
      })().finally(() => {
        catalogInFlight = null;
      });
    }

    const items = await catalogInFlight;
    return res.json({
      items,
      channelsDirectory: GLOBAL_ISLAMIC_CHANNELS,
      lastUpdatedAt: globalRefreshState.lastUpdatedAt,
      nextUpdateAt: globalRefreshState.nextUpdateAt,
    });
  } catch (err) {
    console.error('Error loading catalog:', err?.message || err);
    if (catalogCache.items) {
      return res.json({
        items: catalogCache.items,
        channelsDirectory: GLOBAL_ISLAMIC_CHANNELS,
        lastUpdatedAt: globalRefreshState.lastUpdatedAt,
        nextUpdateAt: globalRefreshState.nextUpdateAt,
      });
    }
    return res.status(500).json({ error: 'Failed to load catalog' });
  }
});

// Community Likes Map + Top Liked Videos Ranking
app.get('/api/stats', async (_req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    if (statsCache.likesMap && Date.now() - statsCache.fetchedAt < STATS_CACHE_TTL_MS) {
      return res.json({
        likesMap: statsCache.likesMap,
        topLiked: statsCache.topLiked,
      });
    }

    if (!statsInFlight) {
      statsInFlight = (async () => {
        const snap = await adminDb.collection('video_stats').get();
        const likesMap = {};
        const topLiked = [];

        for (const d of snap.docs) {
          const data = d.data();
          const count = Number(data.likesCount) || 0;
          if (count > 0) {
            likesMap[d.id] = count;
            topLiked.push({
              id: `yt_${data.externalId}`,
              videoKey: d.id,
              likesCount: count,
              platform: data.platform || 'youtube',
              externalId: data.externalId,
              titleAr: data.titleAr || '',
              titleEn: data.titleEn || data.titleAr || '',
              section: data.section || 'family',
              subSection: data.subSection || 'all',
              thumbnailUrl:
                data.thumbnailUrl || `https://i.ytimg.com/vi/${data.externalId}/hqdefault.jpg`,
              scholarOrChannel: data.scholarOrChannel || '',
              channelId: data.channelId || '',
              durationLabel: data.durationLabel || 'HD',
              language: data.language || 'ar',
              musicFree: data.musicFree !== false,
            });
          }
        }

        topLiked.sort((a, b) => b.likesCount - a.likesCount);
        const topSlice = topLiked.slice(0, 30);
        statsCache = { likesMap, topLiked: topSlice, fetchedAt: Date.now() };
        return statsCache;
      })().finally(() => {
        statsInFlight = null;
      });
    }

    const data = await statsInFlight;
    return res.json({ likesMap: data.likesMap, topLiked: data.topLiked });
  } catch (err) {
    console.error('Stats load error:', err?.message || err);
    return res.json({
      likesMap: statsCache.likesMap || {},
      topLiked: statsCache.topLiked || [],
    });
  }
});

// Atomic Server-Side Like Toggle Transaction (tamper-proof community likes)
app.post('/api/videos/like', verifyBearerUser, async (req, res) => {
  const uid = req.user.uid;
  const item = req.body?.item;
  if (!item?.externalId || !/^[a-zA-Z0-9_-]{4,64}$/.test(String(item.externalId))) {
    return res.status(400).json({ error: 'Invalid video item' });
  }

  const platform = item.platform === 'dailymotion' ? 'dailymotion' : 'youtube';
  const externalId = String(item.externalId).slice(0, 64);
  const videoKey = `${platform}_${externalId}`;
  const likeDocId = `${uid}_${videoKey}`;

  const likeRef = adminDb.collection('user_likes').doc(likeDocId);
  const statsRef = adminDb.collection('video_stats').doc(videoKey);

  try {
    const result = await adminDb.runTransaction(async (tx) => {
      const likeSnap = await tx.get(likeRef);
      const statsSnap = await tx.get(statsRef);
      const currentLikes = statsSnap.exists ? Number(statsSnap.data()?.likesCount) || 0 : 0;
      const nowIso = new Date().toISOString();

      if (likeSnap.exists) {
        const nextCount = Math.max(0, currentLikes - 1);
        tx.delete(likeRef);
        tx.set(
          statsRef,
          {
            videoKey,
            likesCount: nextCount,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        return { liked: false, likesCount: nextCount };
      }

      const nextCount = currentLikes + 1;
      tx.set(likeRef, {
        ownerId: uid,
        videoKey,
        platform,
        externalId,
        createdAt: nowIso,
      });
      tx.set(
        statsRef,
        {
          videoKey,
          likesCount: nextCount,
          platform,
          externalId,
          titleAr: String(item.titleAr || '').slice(0, 180),
          titleEn: String(item.titleEn || item.titleAr || '').slice(0, 180),
          section: ['kids', 'adults', 'family'].includes(item.section) ? item.section : 'family',
          subSection: ['boys', 'girls', 'men', 'women', 'all'].includes(item.subSection)
            ? item.subSection
            : 'all',
          thumbnailUrl: String(item.thumbnailUrl || '').slice(0, 500),
          scholarOrChannel: String(item.scholarOrChannel || '').slice(0, 120),
          channelId: /^UC[a-zA-Z0-9_-]{20,30}$/.test(String(item.channelId || ''))
            ? String(item.channelId)
            : '',
          durationLabel: String(item.durationLabel || 'HD').slice(0, 32),
          language: ['ar', 'en', 'multi'].includes(item.language) ? item.language : 'ar',
          musicFree: item.musicFree !== false,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      return { liked: true, likesCount: nextCount };
    });

    statsCache.fetchedAt = 0;
    return res.json({ videoKey, ...result });
  } catch (err) {
    console.error('Like transaction error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to update like' });
  }
});

// Strict Filter-Scoped, Ahl al-Sunnah Verified Endless YouTube Discovery & Live Search
app.get('/api/discover', async (req, res) => {
  try {
    await ensureCatalogSeeded();

    const kidsOnly = req.query.kidsOnly === '1';
    const section = kidsOnly ? 'kids' : String(req.query.section || 'home');
    const subSection = String(req.query.subSection || 'all');
    const lang = String(req.query.lang || 'all');
    const musicFreeOnly = req.query.musicFree === '1';
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, Math.min(50, Number(req.query.page) || 1));
    const force = req.query.force === '1';

    // 1. Live verified Sunni channels matching current section/subSection/lang/musicFree
    const matchingChannels = GLOBAL_ISLAMIC_CHANNELS.filter((ch) => {
      if (kidsOnly && ch.section !== 'kids') return false;
      if (section !== 'home' && ch.section !== section) return false;
      if (subSection !== 'all' && ch.subSection !== subSection) return false;
      if (lang !== 'all' && ch.language !== lang) return false;
      if (musicFreeOnly && !ch.musicFree) return false;
      return true;
    });

    const channelVideosNested = await Promise.all(
      matchingChannels.map((ch) => fetchYouTubeChannelVideos(ch, force, 18))
    );
    const channelVideosFlat = [];
    for (const list of channelVideosNested) {
      channelVideosFlat.push(...list);
    }

    // Interleave across channels
    const byChannel = new Map();
    for (const item of channelVideosFlat) {
      if (musicFreeOnly && !item.musicFree) continue;
      const k = item.channelId || 'misc';
      if (!byChannel.has(k)) byChannel.set(k, []);
      byChannel.get(k).push(item);
    }
    const interleavedChannels = [];
    let round = 0;
    let added = true;
    while (added) {
      added = false;
      for (const arr of byChannel.values()) {
        if (arr[round]) {
          interleavedChannels.push(arr[round]);
          added = true;
        }
      }
      round += 1;
    }

    // 2. Strict Filter-Scoped Live YouTube Search (when searching OR loading endless pages)
    let searchItems = [];
    let hasMoreSearch = false;

    if (section === 'scholars') {
      const list = subSection === 'all' ? SCHOLARS : SCHOLARS.filter((x) => x.id === subSection);
      const sch = list.length ? list[(page - 1) % list.length] : SCHOLARS[0];
      const variants = ['دروس ومحاضرات', 'خطبة', 'سلسلة كاملة', 'شرح', 'مواعظ'];
      const v = variants[Math.floor((page - 1) / list.length) % variants.length];
      const musicMod = musicFreeOnly ? ' بدون موسيقى' : '';
      const raw = await fetchYouTubeLiveSearch(
        `${sch.q} ${q || v}${musicMod}`,
        'scholars',
        sch.id,
        'all',
        musicFreeOnly,
        force
      );
      searchItems = raw.filter((it) => {
        const hay = `${it.titleAr} ${it.titleEn} ${it.scholarOrChannel}`.toLowerCase();
        return sch.match.some((m) => hay.includes(m.toLowerCase()));
      }).map((it) => ({ ...it, section: 'scholars', subSection: sch.id, language: 'ar' }));
      hasMoreSearch = page < 40;
    } else if (q) {
      // Build strictly scoped query so Kids filter NEVER brings adult videos, Women filter brings women's content, etc.
      const isEnQuery = lang === 'en' || (!/[\u0600-\u06FF]/.test(q) && lang !== 'ar');
      let scopeModifier = '';

      if (section === 'kids' || kidsOnly) {
        if (subSection === 'girls') {
          scopeModifier = isEnQuery ? 'for muslim girls kids cartoon' : 'للاطفال للبنات كرتون ترديد';
        } else if (subSection === 'boys') {
          scopeModifier = isEnQuery ? 'for muslim kids boys cartoon' : 'للاطفال اولاد كرتون المصحف المعلم ترديد';
        } else {
          scopeModifier = isEnQuery ? 'for muslim kids children' : 'للاطفال ترديد كرتون المصحف المعلم';
        }
      } else if (section === 'adults') {
        if (subSection === 'women') {
          scopeModifier = isEnQuery ? 'for muslim women lecture sunni' : 'للنساء المرأة المسلمة محاضرة';
        } else if (subSection === 'men') {
          scopeModifier = isEnQuery ? 'islamic lecture tafsir sunni' : 'محاضرة تفسير اهل السنة';
        } else {
          scopeModifier = isEnQuery ? 'islamic lecture sunni' : 'محاضرة اسلامية اهل السنة';
        }
      } else if (section === 'family') {
        scopeModifier = isEnQuery ? 'islamic family sunni' : 'اسلامي للأسرة اهل السنة';
      } else {
        scopeModifier = isEnQuery ? 'islam sunni' : 'اسلامي اهل السنة';
      }

      const musicModifier = musicFreeOnly ? (isEnQuery ? 'no music vocals only' : 'بدون موسيقى') : '';
      const pageVariant = page > 1 ? (isEnQuery ? `part ${page}` : `كامل ${page}`) : '';
      const fullQuery = [q, scopeModifier, musicModifier, pageVariant].filter(Boolean).join(' ');

      searchItems = await fetchYouTubeLiveSearch(
        fullQuery,
        section,
        subSection,
        lang,
        musicFreeOnly,
        force
      );
      hasMoreSearch = page < 8 && searchItems.length >= 6;
    } else {
      // Endless paginated Sunni YouTube preset discovery
      const presetKey =
        section === 'kids' && subSection === 'boys'
          ? 'kids_boys'
          : section === 'kids' && subSection === 'girls'
          ? 'kids_girls'
          : section === 'kids'
          ? 'kids_boys'
          : section === 'adults' && subSection === 'men'
          ? 'adults_men'
          : section === 'adults' && subSection === 'women'
          ? 'adults_women'
          : section === 'adults'
          ? 'adults_men'
          : section === 'family'
          ? 'family_all'
          : 'home_all';

      const presets = YOUTUBE_ENDLESS_PRESETS[presetKey] || YOUTUBE_ENDLESS_PRESETS.home_all;
      const langPresets = lang === 'all' ? presets : presets.filter((p) => p.language === lang);
      const activePresets = langPresets.length ? langPresets : presets;

      const selectedPreset = activePresets[(page - 1) % activePresets.length];
      const extraMusic = musicFreeOnly && !selectedPreset.q.includes('بدون موسيقى') && !selectedPreset.q.includes('no music')
        ? selectedPreset.language === 'en'
          ? ' no music'
          : ' بدون موسيقى'
        : '';

      searchItems = await fetchYouTubeLiveSearch(
        `${selectedPreset.q}${extraMusic}`,
        selectedPreset.section,
        selectedPreset.subSection,
        lang,
        musicFreeOnly,
        force
      );
      hasMoreSearch = page < 25;
    }

    const filteredChannelVideos = q
      ? interleavedChannels.filter((item) =>
          `${item.titleAr} ${item.titleEn} ${item.scholarOrChannel}`
            .toLowerCase()
            .includes(q.toLowerCase())
        )
      : interleavedChannels;

    const CHANNEL_PAGE_SIZE = 16;
    const channelSlice = filteredChannelVideos.slice(
      (page - 1) * CHANNEL_PAGE_SIZE,
      page * CHANNEL_PAGE_SIZE
    );
    const hasMoreChannels = page * CHANNEL_PAGE_SIZE < filteredChannelVideos.length;

    // Merge & deduplicate
    const seen = new Set();
    const merged = [];
    for (const item of [...channelSlice, ...searchItems]) {
      if (kidsOnly && item.section !== 'kids') continue;
      if (section !== 'home' && item.section !== section) continue;
      if (subSection !== 'all' && item.subSection !== subSection) continue;
      if (lang !== 'all' && item.language !== lang) continue;
      if (musicFreeOnly && !item.musicFree) continue;

      const key = `${item.platform}_${item.externalId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }

    const now = Date.now();
    if (force) {
      globalRefreshState.lastUpdatedAt = new Date(now).toISOString();
      globalRefreshState.nextUpdateAt = new Date(now + REFRESH_INTERVAL_MS).toISOString();
    }

    if (!force) {
      res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=180');
    }

    res.json({
      items: merged,
      page,
      hasMore: hasMoreChannels || hasMoreSearch,
      channelsCount: GLOBAL_ISLAMIC_CHANNELS.length,
      lastUpdatedAt: globalRefreshState.lastUpdatedAt,
      nextUpdateAt: globalRefreshState.nextUpdateAt,
      refreshIntervalSeconds: REFRESH_INTERVAL_MS / 1000,
    });
  } catch (err) {
    console.error('Discover API error:', err?.message || err);
    res.status(500).json({ error: 'Failed to load discovery feed' });
  }
});

app.post('/api/resolve-url', verifyBearerUser, async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  const parsed = parseMediaUrl(rawUrl);

  if (!parsed) {
    return res.status(400).json({
      error: 'يرجى إدخال رابط فيديو صحيح من YouTube',
    });
  }

  let title = '';
  let author = '';
  let thumbnailUrl = parsed.fallbackThumbnail;

  const oembedEndpoint =
    parsed.platform === 'youtube'
      ? `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`
      : `https://www.dailymotion.com/services/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(oembedEndpoint, { signal: controller.signal });
    clearTimeout(timeout);

    if (resp.ok) {
      const data = await resp.json();
      if (typeof data.title === 'string') title = data.title.slice(0, 175);
      if (typeof data.author_name === 'string') author = data.author_name.slice(0, 115);
      if (typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')) {
        thumbnailUrl = data.thumbnail_url.slice(0, 490);
      }
    }
  } catch {
    // Graceful fallback
  }

  return res.json({
    platform: parsed.platform,
    externalId: parsed.externalId,
    title: title || 'فيديو إسلامي',
    author: author || parsed.platform,
    thumbnailUrl,
  });
});

app.post('/api/channels/resolve', verifyBearerUser, async (req, res) => {
  const rawInput = typeof req.body?.input === 'string' ? req.body.input : '';
  try {
    const info = await resolveYouTubeChannelInput(rawInput);
    if (!info) {
      return res.status(400).json({
        error: 'تعذر العثور على القناة. أدخل رابط قناة YouTube أو معرفها مثل @halasamir أو @AlmajdKids.',
      });
    }
    return res.json(info);
  } catch {
    return res.status(500).json({ error: 'حدث خطأ أثناء جلب بيانات القناة.' });
  }
});

// Resolve YouTube channel directly from a video ID (powers 1-click Subscribe button on any video!)
app.post('/api/channels/from-video', verifyBearerUser, async (req, res) => {
  const videoId = typeof req.body?.videoId === 'string' ? req.body.videoId.trim() : '';
  try {
    const info = await resolveChannelFromVideoId(videoId);
    if (!info) {
      return res.status(404).json({ error: 'تعذر تحديد قناة هذا الفيديو.' });
    }
    return res.json(info);
  } catch {
    return res.status(500).json({ error: 'تعذر جلب بيانات القناة.' });
  }
});

app.post('/api/youtube/sync-subscriptions', verifyBearerUser, async (req, res) => {
  const youtubeAccessToken =
    typeof req.body?.youtubeAccessToken === 'string' ? req.body.youtubeAccessToken.trim() : '';
  const defaultSection = ['kids', 'adults', 'family'].includes(req.body?.section)
    ? req.body.section
    : 'family';
  const defaultSubSection = ['boys', 'girls', 'men', 'women', 'all'].includes(req.body?.subSection)
    ? req.body.subSection
    : 'all';

  if (!youtubeAccessToken) {
    return res.status(400).json({ error: 'YouTube OAuth token is required.' });
  }

  try {
    const imported = [];
    let pageToken = '';
    let pages = 0;

    while (pages < 3) {
      pages += 1;
      const params = new URLSearchParams({
        part: 'snippet',
        mine: 'true',
        maxResults: '50',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/subscriptions?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${youtubeAccessToken}` },
        }
      );

      const ytJson = await ytRes.json();

      if (!ytRes.ok) {
        const reason = ytJson?.error?.errors?.[0]?.reason || ytJson?.error?.status || '';
        const msg = ytJson?.error?.message || '';
        if (
          ytRes.status === 403 &&
          (reason === 'accessNotConfigured' ||
            reason === 'SERVICE_DISABLED' ||
            msg.includes('has not been used in project') ||
            msg.includes('is disabled'))
        ) {
          return res.json({
            synced: false,
            apiNotEnabled: true,
            importedCount: 0,
            message:
              'مزامنة اشتراكات YouTube التلقائية عبر API تتطلب تفعيل YouTube Data API v3 على المشروع. يمكنك الآن الاشتراك في أي قناة مباشرة من زر "اشتراك" على الفيديوهات أو استيراد ملف subscriptions.csv أو متابعة أي قناة بالـ @handle فوراً!',
          });
        }
        return res.status(ytRes.status).json({
          synced: false,
          error: msg || 'تعذر الاتصال بحساب YouTube.',
        });
      }

      const items = Array.isArray(ytJson.items) ? ytJson.items : [];
      for (const sub of items) {
        const cid = sub?.snippet?.resourceId?.channelId;
        const title = sub?.snippet?.title || cid;
        const thumb =
          sub?.snippet?.thumbnails?.medium?.url ||
          sub?.snippet?.thumbnails?.default?.url ||
          '';
        if (cid && /^UC[a-zA-Z0-9_-]{20,30}$/.test(cid) && isStrictlySunniContent(title, '')) {
          imported.push({
            channelId: cid,
            channelTitle: String(title).slice(0, 140),
            channelHandle: '',
            thumbnailUrl: thumb.startsWith('https://') ? thumb.slice(0, 500) : '',
          });
        }
      }

      pageToken = ytJson.nextPageToken || '';
      if (!pageToken) break;
    }

    if (imported.length > 0) {
      const uid = req.user.uid;
      const nowIso = new Date().toISOString();
      const col = adminDb.collection('user_channels');
      for (let i = 0; i < imported.length; i += 400) {
        const batch = adminDb.batch();
        for (const ch of imported.slice(i, i + 400)) {
          const docId = `${uid}_${ch.channelId}`;
          batch.set(
            col.doc(docId),
            {
              ownerId: uid,
              channelId: ch.channelId,
              channelTitle: ch.channelTitle,
              channelHandle: ch.channelHandle,
              thumbnailUrl: ch.thumbnailUrl,
              section: defaultSection,
              subSection: defaultSubSection,
              source: 'oauth',
              createdAt: nowIso,
            },
            { merge: true }
          );
        }
        await batch.commit();
      }
    }

    return res.json({
      synced: true,
      apiNotEnabled: false,
      importedCount: imported.length,
    });
  } catch (err) {
    console.error('YouTube sync error:', err?.message || err);
    return res.status(500).json({ synced: false, error: 'تعذر مزامنة اشتراكات YouTube حالياً.' });
  }
});

app.get('/api/channels/feed', verifyBearerUser, async (req, res) => {
  try {
    const uid = req.user.uid;
    const force = req.query.force === '1';
    const kidsOnly = req.query.kidsOnly === '1';
    const musicFreeOnly = req.query.musicFree === '1';

    const snap = await adminDb
      .collection('user_channels')
      .where('ownerId', '==', uid)
      .get();

    const channels = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((ch) => !kidsOnly || ch.section === 'kids');

    if (channels.length === 0) {
      return res.json({
        items: [],
        channelsCount: 0,
        lastUpdatedAt: new Date().toISOString(),
        nextUpdateAt: new Date(Date.now() + REFRESH_INTERVAL_MS).toISOString(),
      });
    }

    const targetChannels = channels.slice(0, 25);
    const allVideos = [];
    for (let i = 0; i < targetChannels.length; i += 6) {
      const batch = targetChannels.slice(i, i + 6);
      const batchRes = await Promise.all(
        batch.map((ch) =>
          fetchYouTubeChannelVideos(
            {
              channelId: ch.channelId,
              channelTitle: ch.channelTitle,
              titleAr: ch.channelTitle,
              titleEn: ch.channelTitle,
              handle: ch.channelHandle,
              section: ch.section || 'family',
              subSection: ch.subSection || 'all',
              category: 'subscription',
              musicFree: true,
            },
            force,
            12
          )
        )
      );
      for (const vids of batchRes) {
        allVideos.push(...vids);
      }
    }

    const byCh = new Map();
    for (const v of allVideos) {
      if (musicFreeOnly && !v.musicFree) continue;
      if (!byCh.has(v.channelId)) byCh.set(v.channelId, []);
      byCh.get(v.channelId).push(v);
    }
    const interleaved = [];
    let round = 0;
    let more = true;
    while (more) {
      more = false;
      for (const list of byCh.values()) {
        if (list[round]) {
          interleaved.push(list[round]);
          more = true;
        }
      }
      round += 1;
    }

    const now = Date.now();
    return res.json({
      items: interleaved,
      channelsCount: channels.length,
      lastUpdatedAt: new Date(now).toISOString(),
      nextUpdateAt: new Date(now + REFRESH_INTERVAL_MS).toISOString(),
    });
  } catch (err) {
    console.error('Channel feed error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to load channel videos' });
  }
});

// Serve static Vite build
const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, { maxAge: '1d', index: false }));

app.get('*', (_req, res) => {
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    res.sendFile(indexHtml);
  } else {
    res.status(503).send('Application build not found.');
  }
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Noor Islamic Stream listening on http://localhost:${port}`);
  ensureCatalogSeeded();
  refreshGlobalChannels(false);
});

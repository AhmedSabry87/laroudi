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
const channelTabCache = new Map();
const playlistItemsCache = new Map();
const searchCache = new Map();
const scholarSearchCache = new Map();
const CHANNEL_TAB_TTL_MS = 15 * 60 * 1000;
let customScholarsCache = { items: null, fetchedAt: 0 };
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
function normalizeArabic(str = '') {
  return String(str)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForGuard(str = '') {
  const clean = normalizeArabic(str)
    .replace(/[^\p{L}\p{N}\sﷺ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? ` ${clean} ` : ' ';
}

function escapeRegExp(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildEnglishWordRegex(terms) {
  const pattern = terms
    .map((t) => escapeRegExp(t.toLowerCase()))
    .sort((a, b) => b.length - a.length)
    .join('|');
  return new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, 'i');
}

function buildNormalizedPhraseRegex(terms) {
  const normalized = [...new Set(terms.map((t) => normalizeArabic(t)).filter(Boolean))];
  const pattern = normalized
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegExp(t))
    .join('|');
  return new RegExp(`\\s(?:${pattern})\\s`);
}

function hasNormalizedPhrase(paddedText, phrase) {
  const norm = normalizeArabic(phrase);
  if (!norm) return false;
  return paddedText.includes(` ${norm} `);
}

const NON_SUNNI_AR_TERMS = [
  // Sect names & terms
  'شيعه', 'شيعي', 'شيعيه', 'الشيعه', 'الشيعي', 'الشيعيه', 'التشيع', 'متشيع',
  'رافضه', 'رافضي', 'الرافضه', 'اثنا عشريه', 'الاثني عشريه', 'جعفري', 'جعفريه',
  'المذهب الجعفري', 'اماميه', 'الاماميه', 'اسماعيليه', 'زيديه', 'نصيريه',
  'بهائيه', 'احمديه', 'قاديانيه', 'القرانيين',
  // Rituals & sectarian doctrines (safe: no bare عاشوراء, علي, الحسين, فاطمه, اهل البيت)
  'لطميه', 'لطميات', 'حسينيه', 'حسينيات', 'رادود', 'الرادود', 'تطبير',
  'موكب عزاء', 'عزاء محرم', 'عزاء الحسين', 'مجلس عزاء', 'مجلس حسيني', 'ماتم',
  'مواكب الحسين', 'لطم عاشوراء', 'عزاء عاشوراء', 'يا حسين لطم', 'زياره عاشوراء',
  'دعاء كميل', 'دعاء الندبه', 'دعاء التوسل', 'دعاء العهد', 'مقتل الحسين',
  'العتبه الحسينيه', 'العتبه العباسيه', 'العتبه العلويه', 'العتبه الرضويه',
  'العتبه الكاظميه', 'المعصومين الاربعه عشر', 'الائمه الاثني عشر',
  'المهدي المنتظر الشيعي', 'الحوزه العلميه', 'حوزه النجف', 'حوزه قم',
  'المرجعيه', 'مرجع شيعي', 'المرجع الديني', 'ايه الله', 'سماحه السيد',
  'الاسلام المحمدي الاصيل', 'حجه الاسلام', 'معمم', 'معممين',
  'ولايه الفقيه', 'الولي الفقيه', 'اربعينيه الحسين', 'زياره الاربعين',
  'يا علي مدد', 'يا مهدي ادركنا', 'كسر الضلع', 'مظلوميه الزهراء', 'عيد الغدير',
  // Figures & sectarian / Iranian channels
  'باسم الكربلائي', 'ملا باسم', 'عمار النقشواني', 'ياسر الحبيب', 'الشيرازي', 'شيرازي',
  'السيستاني', 'سيستاني', 'الخميني', 'خميني', 'الخامنئي', 'خامنئي', 'خامنائي',
  'حسن نصر الله', 'نصرالله', 'حزب الله', 'نعيم قاسم', 'الحوثي', 'الحوثيين', 'حوثي',
  'الحشد الشعبي', 'مقتدي الصدر', 'كمال الحيدري', 'السيد الحيدري', 'احمد الوائلي',
  'الوائلي', 'مرتضي القزويني', 'القزويني', 'عبدالحميد المهاجر', 'محمد باقر الفالي',
  'الفالي', 'صباح شبر', 'حيدر المولي', 'حيدر الموسوي', 'منير الخباز', 'علي الكوراني',
  'الكوراني', 'جعفر الابراهيمي', 'حسين الفهيد', 'حسن اللهياري', 'اللهياري',
  'امير القريشي', 'القريشي', 'كاظم الحائري', 'محمد حسين فضل الله',
  'عدنان ابراهيم', 'حسن فرحان المالكي', 'احمد القبانجي',
  'فدك الفضائيه', 'قناه فدك', 'قناه الانوار', 'قناه كربلاء', 'قناه الكربلاء',
  'قناه اهل البيت', 'قناه الكوثر', 'قناه العالم', 'قناه المنار', 'قناه الميادين',
  'قناه العهد', 'قناه الغدير', 'قناه النجباء', 'قناه الفرات', 'قناه الولايه',
  'قناه المعارف', 'قناه الصراط', 'قناه الامام الحسين', 'قناه الشعائر', 'قناه العقيله',
  // Iran / sectarian phrases
  'قم المقدسه', 'مشهد المقدسه', 'الحرس الثوري', 'فيلق القدس', 'قاسم سليماني',
  'الجمهوريه الاسلاميه الايرانيه', 'نظام الملالي', 'ملالي ايران', 'الثوره الايرانيه',
];

const NON_SUNNI_EN_TERMS = [
  'shia', 'shiite', "shi'a", "shi'ite", 'shias', 'iran', 'iranian', 'tehran',
  'qom', 'karbala', 'najaf', 'mashhad', 'latmiya', 'latmiyat', 'husayniyya',
  'hussainiya', 'hussainiyya', 'noha', 'majlis ashura', 'ammar nakshawani',
  'nakshawani', 'bassem karbalaei', 'basim karbalaei', 'sistani', 'shirazi',
  'khamenei', 'khomeini', 'nasrallah', 'hezbollah', 'hizbollah', 'houthi',
  'houthis', 'yasser al habib', 'qazwini', 'modarresi', 'fadlallah',
  'ahlulbayt tv', 'imam hussein tv', 'fadak tv', 'al-manar', 'al manar',
  'al-mayadeen', 'al mayadeen', 'press tv', 'al-alam', 'twelver',
  'ithna ashari', 'jafari', 'matam', 'tatbir', 'azadari', 'ziyarat ashura',
  'dua kumayl', 'dua nudba', 'hawza', 'ayatollah', 'marja',
  'wilayat al-faqih', 'irgc', 'soleimani', 'rafida', 'rafidi', 'ahmadiyya',
  'qadiani', 'bahai', 'ismaili', 'alawite', 'zaydi', 'adnan ibrahim',
];

const IRAN_GEO_AR_REGEX =
  /(?:^|\s)(?:(?:ال)?ايران(?:ي|يه|يين|يات|يون)?|(?:ال)?(?:طهران|كربلاء?|كربلائي|نجف|نجفي|اصفهان))(?=\s|$)/;
const NON_SUNNI_AR_REGEX = buildNormalizedPhraseRegex(NON_SUNNI_AR_TERMS);
const NON_SUNNI_EN_REGEX = buildEnglishWordRegex(NON_SUNNI_EN_TERMS);

const NEGATED_MUSIC_PHRASES = [
  'بدون موسيقي', 'بلا موسيقي', 'من غير موسيقي', 'دون موسيقي',
  'بدون ايقاع', 'بلا ايقاع', 'بدون معازف',
  'no music', 'without music', 'music free', 'music-free',
];

const SECULAR_ENTERTAINMENT_AR_TERMS = [
  // Movies / TV / Cinema
  'فيلم', 'افلام', 'مسلسل', 'مسلسلات', 'مسرحيه', 'مسرحيات', 'سينما', 'السبكي',
  'روتانا سينما', 'تريلر', 'برومو', 'نتفلكس', 'نتفليكس', 'شاهد vip', 'واتش ات',
  'ايجي بست', 'ماي سيما', 'كوميديا', 'كوميدي', 'كوميديه', 'ستاند اب', 'اسكتش',
  'تيك توك', 'تيكتوك', 'مقلب', 'مقالب', 'فلوج', 'فلوغ', 'رياكت',
  'بطوله', 'اخراج', 'تاليف', 'سيناريست', 'ممثل', 'ممثله', 'مخرج', 'فنان', 'الفنان', 'فنانه',
  // Songs / Music / Dance
  'اغنيه', 'اغاني', 'مهرجان', 'مهرجانات', 'فيديو كليب', 'كليب', 'البوم',
  'كلمات اغنيه', 'توزيع موسيقي', 'موسيقي تصويريه', 'الحان', 'ملحن', 'مطرب',
  'مطربه', 'مغني', 'مغنيه', 'تراب', 'راب', 'رقص', 'راقصه', 'حفله غنائيه',
  'حفل غنائي', 'مزيكا', 'ميلودي', 'روتانا موسيقي', 'عالم الفن', 'نجوم اف ام',
  'كاريوكي', 'ريمكس', 'دي جي', 'دبكه', 'طرب', 'شيلات',
  // Sports / Gaming
  'مباراه', 'ملخص مباراه', 'اهداف مباراه', 'كوره', 'كره القدم', 'الدوري الانجليزي',
  'الدوري الاسباني', 'الدوري المصري', 'دوري ابطال', 'الاهلي والزمالك', 'فيفا',
  'ببجي', 'فورتنايت', 'ماين كرافت', 'فري فاير', 'جيمينج', 'بلايستيشن', 'مصارعه',
  // Famous secular movie/artist names
  'عوكل', 'عكل', 'حاحا وتفاحه', 'سهر الليالي', 'اللمبي', 'بوحه', 'مرجان احمد مرجان',
  'عسل اسود', 'الناظر', 'فول الصين العظيم', 'غبي منه فيه', 'عمرو دياب', 'تامر حسني',
  'محمد رمضان', 'ويجز', 'شاكوش', 'حمو بيكا', 'عمر كمال', 'شيرين عبد الوهاب',
  'اليسا', 'نانسي عجرم', 'هيفاء وهبي', 'كاظم الساهر', 'ام كلثوم', 'عبد الحليم حافظ',
  'فريد الاطرش', 'محمد عبده', 'ماجد المهندس', 'عادل امام', 'احمد حلمي', 'محمد هنيدي',
  'محمد سعد', 'كريم عبد العزيز', 'احمد عز', 'احمد السقا', 'رامز جلال',
];

const SECULAR_ENTERTAINMENT_EN_TERMS = [
  'movie', 'movies', 'full movie', 'film', 'films', 'cinema', 'trailer', 'teaser',
  'netflix', 'bollywood', 'hollywood', 'kdrama', 'anime', 'tv series', 'sitcom',
  'comedy', 'stand up', 'standup', 'song', 'songs', 'music video', 'official video',
  'official audio', 'lyrics', 'lyric video', 'vevo', 'album', 'remix', 'dj',
  'hip hop', 'hiphop', 'rap', 'pop music', 'pop singer', 'singer', 'actor',
  'actress', 'rapper', 'musician', 'rock', 'concert', 'karaoke', 'dance', 'dancing',
  'tiktok', 'prank', 'pranks', 'vlog', 'gameplay', 'gaming', 'pubg', 'fortnite',
  'minecraft', 'fifa', 'football match', 'soccer', 'highlights', 'wwe', 'ufc',
  'soundtrack', 'ost', 'watch it',
];

const SECULAR_AR_REGEX = buildNormalizedPhraseRegex(SECULAR_ENTERTAINMENT_AR_TERMS);
const SECULAR_EN_REGEX = buildEnglishWordRegex(SECULAR_ENTERTAINMENT_EN_TERMS);

const SAFE_NON_SECULAR_FILM_PHRASES = [
  'فيلم كرتون', 'فيلم كارتون', 'فيلم رسوم متحركه', 'فيلم وثايقي', 'فيلم اسلامي',
  'animated film', 'documentary film', 'islamic film',
];

const ISLAMIC_TOPIC_AR_SIGNALS = [
  'اسلام', 'اسلامي', 'اسلاميه', 'الاسلام', 'الاسلامي', 'الاسلاميه',
  'المسلم', 'المسلمه', 'المسلمين', 'المسلمات', 'للمسلمين', 'للمسلمات',
  'مسلم', 'مسلمه', 'قران', 'القران', 'قراني', 'قرانيه', 'القرانيه', 'مصحف', 'المصحف', 'تلاوه',
  'تلاوات', 'سوره', 'تفسير', 'تجويد', 'تحفيظ', 'تدبر', 'الحديث', 'احاديث', 'البخاري',
  'صحيح مسلم', 'رياض الصالحين', 'الاربعين النوويه', 'السنه النبويه', 'اهل السنه',
  'السلف الصالح', 'سيره', 'السيره', 'الرسول', 'النبي', 'رسول الله', 'صلي الله عليه وسلم',
  'الصحابه', 'الصحابيات', 'امهات المؤمنين', 'الخلفاء الراشدين', 'قصص الانبياء',
  'قصص القران', 'الانبياء', 'غزوه', 'غزوات', 'الهجره النبويه', 'الاسراء والمعراج',
  'ابو بكر الصديق', 'عمر بن الخطاب', 'عثمان بن عفان', 'علي بن ابي طالب',
  'خالد بن الوليد', 'صلاح الدين', 'الاندلس', 'المسجد الاقصي', 'الحضاره الاسلاميه',
  'التاريخ الاسلامي', 'عقيده', 'العقيده', 'التوحيد', 'اسماء الله الحسني', 'فقه', 'الفقه',
  'فتوي', 'فتاوي', 'الفتاوي', 'شريعه', 'الشريعه', 'شرعي', 'شرعيه', 'حلال', 'حرام',
  'ابن تيميه', 'ابن القيم', 'ابن كثير', 'النووي', 'الذهبي', 'ابن حجر', 'الامام احمد',
  'الشافعي', 'ابو حنيفه', 'الامام مالك', 'صلاه', 'الصلاه', 'الوضوء', 'الطهاره',
  'الزكاه', 'الصدقه', 'الصيام', 'صيام', 'رمضان', 'ليله القدر', 'الاعتكاف', 'الحج',
  'العمره', 'الكعبه', 'مكه المكرمه', 'المدينه المنوره', 'الحرم المكي', 'الحرم النبوي',
  'يوم عرفه', 'صيام عاشوراء', 'عيد الفطر', 'عيد الاضحي', 'خطبه', 'خطب', 'المنبر',
  'مسجد', 'المسجد', 'الاذان', 'قيام الليل', 'التراويح', 'التهجد', 'الخشوع', 'الدعاء',
  'دعاء', 'ادعيه', 'اذكار', 'الاذكار', 'الاستغفار', 'التسبيح', 'الرقيه', 'الرقيه الشرعيه',
  'الاستخاره', 'توبه', 'التوبه', 'الايمان', 'ايمانيه', 'الاحسان', 'التقوي', 'تزكيه',
  'التزكيه', 'رقائق', 'موعظه', 'مواعظ', 'دعوه', 'دعوي', 'دعويه', 'الدعوه', 'داعيه',
  'للداعيه', 'درس ديني', 'دروس دينيه', 'محاضره', 'محاضرات', 'مجلس علم', 'طلب العلم',
  'طالب علم', 'شرح كتاب', 'سلسله دروس', 'دوره شرعيه', 'اكاديميه زاد', 'زاد المعاد', 'الجنه',
  'البرزخ', 'عذاب القبر', 'اشراط الساعه', 'علامات الساعه', 'يوم القيامه', 'الملائكه',
  'التوكل', 'الاخلاص', 'بر الوالدين', 'صله الرحم', 'الاخلاق الاسلاميه', 'الحجاب',
  'النقاب', 'الاسره المسلمه', 'التربيه الاسلاميه', 'فقه المراه', 'المراه المسلمه',
  'بدون موسيقي', 'انشوده', 'اناشيد', 'المصحف المعلم', 'الشيخ', 'شيخ', 'للشيخ', 'فضيله الشيخ',
  'العلامه', 'المفتي', 'الامام', 'الداعيه', 'القارئ', 'للقارئ', 'دار الافتاء', 'الازهر',
  'هيئه كبار العلماء', 'اذاعه القران', 'قناه المجد', 'قناه الرحمه', 'قناه الناس',
  'قناه الندي', 'قناه الحكمه', 'قناه الرساله', 'قناه اقرا', 'قناه زاد', 'قناه القران',
  'اسرتنا', 'عمر وهناء', 'نور كيدز', 'يقين كيدز', 'بودكاست وعي', 'منهاج النبوه',
  'صدقه جاريه', 'دعا الي الله', 'حب الله ورسوله', 'اللهم', 'سيدنا', 'عليه السلام',
  'رضي الله عنه', 'رحمه الله', 'سبحان الله', 'الحمد لله', 'استغفر الله',
];

const ISLAMIC_TOPIC_EN_SIGNALS = [
  'islam', 'islamic', 'muslim', 'muslims', 'quran', "qur'an", 'koran', 'surah',
  'sura', 'ayah', 'ayat', 'tafsir', 'tafseer', 'tajweed', 'hifz', 'recitation',
  'qari', 'hadith', 'hadeeth', 'sunnah', 'sunni', 'bukhari', 'sahih', 'seerah',
  'sirah', 'prophet', 'prophets', 'sahaba', 'sahabah', 'companions', 'fiqh',
  'aqeedah', 'aqidah', 'tawheed', 'tawhid', 'shariah', 'sharia', 'halal', 'haram',
  'fatwa', 'fatwas', 'khutbah', 'khutba', 'jummah', 'jumuah', 'salah', 'salat',
  'namaz', 'wudu', 'zakat', 'zakah', 'sadaqah', 'sawm', 'ramadan', 'ramadhan',
  'hajj', 'umrah', 'kaaba', 'makkah', 'mecca', 'madinah', 'medina', 'masjid',
  'mosque', 'adhan', 'azan', 'dua', 'duaa', 'adhkar', 'azkar', 'dhikr', 'zikr',
  'istighfar', 'ruqyah', 'tawbah', 'taubah', 'iman', 'emaan', 'taqwa', 'ihsan',
  'dawah', 'jannah', 'jahannam', 'akhirah', 'qiyamah', 'barzakh', 'hijab',
  'nasheed', 'nasheeds', 'sheikh', 'shaykh', 'mufti', 'imam', 'ustadh', 'ustadha',
  'maulana', 'allah', 'bismillah', 'alhamdulillah', 'subhanallah', 'astaghfirullah',
  'inshallah', 'yaqeen', 'bayyinah', 'mercifulservant', 'onepath', 'islamqa',
  'zad academy', 'noorkids', 'noor kids', 'one4kids', 'omar & hana', 'omar and hana',
  'muslim kids', 'almaghrib', 'qalam', 'no music', 'vocals only',
];

const KNOWN_SUNNI_SCHOLARS_AR_SIGNALS = [
  'الشعراوي', 'ابن باز', 'ابن عثيمين', 'العثيمين', 'الالباني', 'الفوزان',
  'عثمان الخميس', 'بدر المشاري', 'عمر عبد الكافي', 'سعيد الكملي', 'سمير مصطفي',
  'امجد سمير', 'حازم شومان', 'امير منير', 'الحويني', 'محمد حسان', 'محمد حسين يعقوب',
  'مصطفي العدوي', 'محمد الغليظ', 'ايمن عبد الرحيم', 'هاله سمير', 'مصطفي حسني',
  'نبيل العوضي', 'طارق السويدان', 'راغب السرجاني', 'اياد قنيبي', 'علاء حامد',
  'فهد الكندري', 'نايف الصحفي', 'منصور السالمي', 'خالد الراشد', 'ياسر ممدوح',
  'عبد الله رشدي', 'محمد العريفي', 'عائض القرني', 'صالح المغامسي', 'عبد الرزاق البدر',
  'سليمان الرحيلي', 'الشنقيطي', 'وجدي غنيم', 'محمود المصري', 'ابراهيم الدويش',
  'مشاري الخراز', 'عبد المحسن الاحمد', 'ياسر الدوسري', 'مشاري العفاسي', 'العفاسي',
  'المنشاوي', 'الحصري', 'عبد الباسط عبد الصمد', 'ماهر المعيقلي', 'فارس عباد',
  'اسلام صبحي', 'احمد العجمي', 'سعد الغامدي', 'ناصر القطامي', 'ادريس ابكر',
  'هزاع البلوشي', 'خالد الجليل', 'محمد اللحيدان', 'محمد ايوب', 'علي جابر',
  'السديس', 'الشريم', 'بندر بليله', 'عبد الله الجهني', 'هيثم الدخين', 'رعد الكردي',
  'احمد النفيس', 'عمر القزابري', 'العيون الكوشي', 'محمد رفعت', 'مصطفي اسماعيل',
  'محمود علي البنا', 'محمد الطبلاوي', 'ايمن سويد', 'النابلسي', 'عبد الحميد كشك',
  'كشك', 'محمد الغزالي', 'عبد الرحمن ذاكر', 'خالد السبت', 'سعد الشثري',
  'وليد السعيدان', 'عزيز فرحان العنزي', 'وحيد عبد السلام بالي',
];

const KNOWN_SUNNI_SCHOLARS_EN_SIGNALS = [
  'mufti menk', 'nouman ali khan', 'omar suleiman', 'assim al hakeem',
  'haifaa younis', 'yasir qadhi', 'bilal philips', 'zakir naik', 'hamza yusuf',
  'yasmin mogahed', 'fatima barkatulla', 'alafasy', 'mishary', 'dosari',
  'sudais', 'minshawi', 'husary', 'muaiqly', 'shuraim', 'othman al-khamis',
];

const ISLAMIC_TOPIC_AR_REGEX = buildNormalizedPhraseRegex(ISLAMIC_TOPIC_AR_SIGNALS);
const ISLAMIC_TOPIC_EN_REGEX = buildEnglishWordRegex(ISLAMIC_TOPIC_EN_SIGNALS);
const SCHOLARS_AR_REGEX = buildNormalizedPhraseRegex(KNOWN_SUNNI_SCHOLARS_AR_SIGNALS);
const SCHOLARS_EN_REGEX = buildEnglishWordRegex(KNOWN_SUNNI_SCHOLARS_EN_SIGNALS);

const QUERY_STOPWORDS = new Set([
  'في', 'من', 'عن', 'علي', 'الي', 'مع', 'او', 'هل', 'ما', 'لا', 'ان', 'انت',
  'انا', 'هو', 'هي', 'هم', 'هذا', 'هذه', 'التي', 'الذي', 'كان', 'كيف', 'ماذا',
  'لماذا', 'the', 'and', 'for', 'of', 'in', 'to', 'on', 'is', 'are', 'how',
  'what', 'why', 'with',
]);

const ADULT_ONLY_KEYWORDS = [
  'الطلاق', 'العلاقة الزوجية', 'شبهات', 'الإلحاد', 'مناظرة', 'الزنا', 'الحدود',
  'فتاوى الزواج', 'الميراث', 'الربا', 'السياسة', 'حرب', 'جريمة', 'عنف', 'اكتئاب',
  'divorce', 'intimacy', 'atheism', 'debate', 'politics', 'depression', 'marital',
];

const KIDS_POSITIVE_KEYWORDS = [
  'أطفال', 'اطفال', 'للأطفال', 'للاطفال', 'طفل', 'الطفل', 'للطفل', 'طفولة', 'نشء', 'للنشء',
  'كرتون', 'كارتون', 'رسوم متحركة', 'أنيميشن', 'انيميشن', 'المصحف المعلم', 'ترديد', 'تحفيظ',
  'صغار', 'للصغار', 'المسلم الصغير', 'أولاد', 'بنات', 'براعم', 'المجد للأطفال', 'عمر وهناء',
  'حكايات', 'حكاية', 'قصص الأطفال', 'قصص للاطفال', 'تعليم الأطفال', 'تعليم الوضوء',
  'تعليم الصلاة', 'تعليم الحروف', 'أسرتنا', 'أميرات', 'بنين وبنات', 'آدم ومشمش', 'فوانيس',
  'kids', 'children', 'child', 'cartoon', 'cartoons', 'animation', 'animated',
  'omar & hana', 'omar and hana', 'noor kids', 'muslim kids', 'yaqeen kids',
  'one4kids', 'bedtime', 'for kids', 'little muslim', 'learn quran',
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

function stripNegatedMusic(paddedText) {
  let cleaned = paddedText;
  for (const phrase of NEGATED_MUSIC_PHRASES) {
    cleaned = cleaned.replaceAll(` ${normalizeArabic(phrase)} `, ' ');
  }
  return cleaned;
}

function isStrictlySunniContent(title = '', channel = '') {
  const rawCombined = `${title} ${channel}`;
  const padded = normalizeForGuard(rawCombined);
  if (NON_SUNNI_AR_REGEX.test(padded)) return false;
  if (IRAN_GEO_AR_REGEX.test(padded)) return false;
  if (NON_SUNNI_EN_REGEX.test(rawCombined)) return false;
  return true;
}

function isNotSecularEntertainment(title = '', channel = '') {
  const rawCombined = `${title} ${channel}`;
  let padded = stripNegatedMusic(normalizeForGuard(rawCombined));
  for (const phrase of SAFE_NON_SECULAR_FILM_PHRASES) {
    padded = padded.replaceAll(` ${normalizeArabic(phrase)} `, ' ');
  }
  if (SECULAR_AR_REGEX.test(padded)) return false;
  if (SECULAR_EN_REGEX.test(padded)) return false;
  return true;
}

function hasIslamicTopicSignal(title = '', channelOrDesc = '') {
  const rawCombined = `${title} ${channelOrDesc}`;
  if (rawCombined.includes('ﷺ')) return true;
  const padded = normalizeForGuard(rawCombined);
  if (ISLAMIC_TOPIC_AR_REGEX.test(padded)) return true;
  if (ISLAMIC_TOPIC_EN_REGEX.test(rawCombined)) return true;
  return false;
}

function isVerifiedIslamicItem(
  title = '',
  channelName = '',
  channelId = '',
  trustedChannelIds = null,
  dynamicScholarTerms = null
) {
  if (!isStrictlySunniContent(title, channelName)) return false;
  if (!isNotSecularEntertainment(title, channelName)) return false;
  if (channelId && trustedChannelIds && trustedChannelIds.has(channelId)) return true;
  if (hasIslamicTopicSignal(title, channelName)) return true;

  const rawCombined = `${title} ${channelName}`;
  const padded = normalizeForGuard(rawCombined);
  if (SCHOLARS_AR_REGEX.test(padded)) return true;
  if (SCHOLARS_EN_REGEX.test(rawCombined)) return true;
  if (dynamicScholarTerms && dynamicScholarTerms.length > 0) {
    for (const term of dynamicScholarTerms) {
      if (term && hasNormalizedPhrase(padded, term)) return true;
    }
  }
  return false;
}

function stemArabicToken(token) {
  let t = token;
  if (t.length >= 4 && t.startsWith('ال')) t = t.slice(2);
  else if (t.length >= 5 && /^[وبلف]ال/.test(t)) t = t.slice(3);
  else if (t.length >= 4 && /^[وبلف]/.test(t)) {
    const stripped = t.slice(1);
    if (stripped.length >= 3) t = stripped;
  }
  return t;
}

function matchesUserQueryTokens(title = '', channelName = '', q = '') {
  const cleanQ = normalizeForGuard(q).trim();
  if (!cleanQ) return true;

  const hayPadded = normalizeForGuard(`${title} ${channelName}`);
  const hayTokens = hayPadded.trim().split(' ').filter(Boolean);
  const hayTokenSet = new Set(hayTokens);
  const hayStems = hayTokens.map((tk) => stemArabicToken(tk));
  const hayStemSet = new Set(hayStems);

  const qTokens = cleanQ.split(' ').filter(Boolean);
  const sigTokens = qTokens.filter((tk) => tk.length >= 2 && !QUERY_STOPWORDS.has(tk));

  if (sigTokens.length === 0) {
    return hayPadded.includes(` ${cleanQ} `);
  }

  let matchedCount = 0;
  for (const tk of sigTokens) {
    const stem = stemArabicToken(tk);
    const hasExact = hayTokenSet.has(tk) || hayStemSet.has(stem) || hayTokenSet.has(stem);
    // Allow Arabic derivative forms like فقه -> فقهي / فقهية / فقهيات
    const hasDerived =
      !hasExact &&
      stem.length >= 3 &&
      hayStems.some((hs) => hs.startsWith(stem) && hs.length - stem.length <= 3);
    if (hasExact || hasDerived) {
      matchedCount += 1;
    }
  }

  const required = sigTokens.length <= 2 ? sigTokens.length : Math.max(2, Math.ceil(sigTokens.length * 0.65));
  return matchedCount >= required;
}

function evaluateSearchQuery(q = '') {
  const trimmed = String(q || '').trim();
  if (!trimmed) return { allowed: true };
  if (!isStrictlySunniContent(trimmed, '') || !isNotSecularEntertainment(trimmed, '')) {
    return { allowed: false, reason: 'islamic_sunni_only' };
  }
  return { allowed: true };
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
  const norm = normalizeArabic(`${title} ${channel}`);
  for (const adultWord of ADULT_ONLY_KEYWORDS) {
    if (norm.includes(normalizeArabic(adultWord))) return false;
  }
  if (isVerifiedKidsChannel) return true;
  for (const kidWord of KIDS_POSITIVE_KEYWORDS) {
    if (norm.includes(normalizeArabic(kidWord))) return true;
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

function parseArabicInt(str = '') {
  const normalized = String(str).replace(/[٠-٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
  const m = normalized.replace(/,/g, '').match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

function extractYtInitialData(html) {
  const match = String(html || '').match(/var ytInitialData = (\{.+?\});<\/script>/s);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function extractContinuationToken(data) {
  let token = '';
  function walk(node) {
    if (!node || typeof node !== 'object' || token) return;
    const t = node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (typeof t === 'string' && t) {
      token = t;
      return;
    }
    const vals = Array.isArray(node) ? node : Object.values(node);
    for (const child of vals) {
      if (token) break;
      walk(child);
    }
  }
  walk(data);
  return token;
}

function extractYouTubeVideosFromData(data, maxItems = 40) {
  if (!data) return [];
  const found = [];
  const seen = new Set();

  function walk(node) {
    if (!node || typeof node !== 'object' || found.length >= maxItems) return;

    if (
      node.lockupViewModel?.contentId &&
      node.lockupViewModel?.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST'
    ) {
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
        const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
        const channelName = rows[0]?.metadataParts?.[0]?.text?.content || '';
        const channelId =
          rows[0]?.metadataParts?.[0]?.text?.commandRuns?.[0]?.onTap?.innertubeCommand
            ?.browseEndpoint?.browseId || '';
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

    if (node.gridVideoRenderer?.videoId) {
      const gvr = node.gridVideoRenderer;
      const vid = gvr.videoId;
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
        seen.add(vid);
        const title = gvr.title?.runs?.[0]?.text || gvr.title?.simpleText || '';
        const duration =
          gvr.thumbnailOverlays?.find((o) => o.thumbnailOverlayTimeStatusRenderer)
            ?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText || '';
        if (title) {
          found.push({ videoId: vid, title: title.slice(0, 175), durationLabel: duration });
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

function extractYouTubeVideosFromHtml(html, maxItems = 24) {
  const data = extractYtInitialData(html);
  if (!data) return [];
  return extractYouTubeVideosFromData(data, maxItems);
}

function extractYouTubePlaylistsFromData(data, maxItems = 40) {
  if (!data) return [];
  const found = [];
  const seen = new Set();

  function pushPlaylist(pl) {
    if (!pl.playlistId || !/^[a-zA-Z0-9_-]{10,64}$/.test(pl.playlistId)) return;
    if (!pl.firstVideoId || !/^[a-zA-Z0-9_-]{11}$/.test(pl.firstVideoId)) return;
    if (!pl.title || seen.has(pl.playlistId)) return;
    seen.add(pl.playlistId);
    found.push({
      playlistId: pl.playlistId,
      firstVideoId: pl.firstVideoId,
      title: String(pl.title).slice(0, 175),
      videoCountLabel: String(pl.videoCountLabel || '').slice(0, 48),
      videoCount: parseArabicInt(pl.videoCountLabel || ''),
      thumbnailUrl: `https://i.ytimg.com/vi/${pl.firstVideoId}/hqdefault.jpg`,
      channelName: String(pl.channelName || '').slice(0, 120),
      channelId: /^UC[a-zA-Z0-9_-]{20,30}$/.test(pl.channelId || '') ? pl.channelId : '',
    });
  }

  function walk(node) {
    if (!node || typeof node !== 'object' || found.length >= maxItems) return;

    if (node.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      const lm = node.lockupViewModel;
      const playlistId = lm.contentId || '';
      const thumbVm = lm.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel;
      const firstThumb = thumbVm?.image?.sources?.[0]?.url || '';
      const vidFromThumb = (firstThumb.match(/\/vi\/([a-zA-Z0-9_-]{11})\//) || [])[1] || '';
      const firstVideoId =
        lm.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId ||
        vidFromThumb;
      const overlays = thumbVm?.overlays || [];
      let badge = '';
      for (const o of overlays) {
        const b =
          o?.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel?.text ||
          o?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text;
        if (b) badge = b;
      }
      const meta = lm.metadata?.lockupMetadataViewModel;
      const title = meta?.title?.content || '';
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const channelName = rows[0]?.metadataParts?.[0]?.text?.content || '';
      const channelId =
        rows[0]?.metadataParts?.[0]?.text?.commandRuns?.[0]?.onTap?.innertubeCommand
          ?.browseEndpoint?.browseId || '';
      pushPlaylist({ playlistId, firstVideoId, title, videoCountLabel: badge, channelName, channelId });
      return;
    }

    if (node.gridPlaylistRenderer?.playlistId) {
      const gp = node.gridPlaylistRenderer;
      const thumb = gp.thumbnail?.thumbnails?.[0]?.url || '';
      const vidFromThumb = (thumb.match(/\/vi\/([a-zA-Z0-9_-]{11})\//) || [])[1] || '';
      const firstVideoId = gp.navigationEndpoint?.watchEndpoint?.videoId || vidFromThumb;
      const title = gp.title?.runs?.[0]?.text || gp.title?.simpleText || '';
      const countLabel =
        gp.videoCountText?.runs?.map((r) => r.text).join('') ||
        gp.videoCountShortText?.simpleText ||
        '';
      pushPlaylist({
        playlistId: gp.playlistId,
        firstVideoId,
        title,
        videoCountLabel: countLabel,
      });
      return;
    }

    if (node.playlistRenderer?.playlistId) {
      const pr = node.playlistRenderer;
      const thumb = pr.thumbnails?.[0]?.thumbnails?.[0]?.url || '';
      const vidFromThumb = (thumb.match(/\/vi\/([a-zA-Z0-9_-]{11})\//) || [])[1] || '';
      const firstVideoId = pr.navigationEndpoint?.watchEndpoint?.videoId || vidFromThumb;
      const title = pr.title?.simpleText || pr.title?.runs?.[0]?.text || '';
      const countNum = pr.videoCount || '';
      const countLabel = countNum ? `${countNum} فيديو` : '';
      const channelName = pr.shortBylineText?.runs?.[0]?.text || '';
      const channelId =
        pr.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
      pushPlaylist({
        playlistId: pr.playlistId,
        firstVideoId,
        title,
        videoCountLabel: countLabel,
        channelName,
        channelId,
      });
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

async function fetchChannelTabPages(channelId, tab = 'videos', targetPages = 1, force = false) {
  if (!/^UC[a-zA-Z0-9_-]{20,30}$/.test(channelId)) return [];
  const wantedPages = Math.max(1, Math.min(6, targetPages));
  const cacheKey = `${channelId}::${tab}`;
  const cached = channelTabCache.get(cacheKey);
  const ttl = force ? MIN_FORCE_COOLDOWN_MS : CHANNEL_TAB_TTL_MS;

  let entry = cached;
  if (!entry || Date.now() - entry.fetchedAt >= ttl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7500);
      const res = await fetch(`https://www.youtube.com/channel/${channelId}/${tab}`, {
        signal: controller.signal,
        headers: {
          'User-Agent': YT_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
        },
      });
      clearTimeout(timeout);
      if (!res.ok) return cached?.items || [];

      const html = await res.text();
      const data = extractYtInitialData(html);
      if (!data) return cached?.items || [];

      const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '';
      const clientVersion =
        (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20261222.00.00';
      const items =
        tab === 'playlists'
          ? extractYouTubePlaylistsFromData(data, 40)
          : extractYouTubeVideosFromData(data, 40);
      const nextToken = extractContinuationToken(data);

      entry = {
        items,
        nextToken,
        apiKey,
        clientVersion,
        pagesFetched: 1,
        fetchedAt: Date.now(),
      };
      channelTabCache.set(cacheKey, entry);
    } catch {
      return cached?.items || [];
    }
  }

  while (entry.pagesFetched < wantedPages && entry.nextToken && entry.apiKey) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7500);
      const res = await fetch(
        `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(entry.apiKey)}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': YT_USER_AGENT,
            'Accept-Language': 'ar,en;q=0.9',
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: entry.clientVersion,
                hl: 'ar',
                gl: 'EG',
              },
            },
            continuation: entry.nextToken,
          }),
        }
      );
      clearTimeout(timeout);
      if (!res.ok) break;

      const json = await res.json();
      const more =
        tab === 'playlists'
          ? extractYouTubePlaylistsFromData(json, 40)
          : extractYouTubeVideosFromData(json, 40);
      const seen = new Set(
        entry.items.map((x) => (tab === 'playlists' ? x.playlistId : x.videoId))
      );
      for (const item of more) {
        const k = tab === 'playlists' ? item.playlistId : item.videoId;
        if (!seen.has(k)) {
          seen.add(k);
          entry.items.push(item);
        }
      }
      entry.nextToken = extractContinuationToken(json);
      entry.pagesFetched += 1;
      entry.fetchedAt = Date.now();
    } catch {
      break;
    }
  }

  return entry.items;
}

function mapPlaylistItem(pl, opts = {}) {
  const {
    section = 'scholars',
    subSection = 'all',
    language = 'ar',
    channelTitle = '',
    channelId = '',
    isOfficialChannel = false,
    order = 100,
  } = opts;
  const resolvedChannel = channelTitle || pl.channelName || 'YouTube';
  const countLabel = pl.videoCountLabel || 'قائمة تشغيل';
  return {
    id: `ytpl_${pl.playlistId}`,
    titleAr: pl.title,
    titleEn: pl.title,
    descriptionAr: `${resolvedChannel} — قائمة تشغيل (${countLabel})`,
    descriptionEn: `${resolvedChannel} — Playlist (${countLabel})`,
    section,
    subSection,
    category: 'series',
    platform: 'youtube',
    externalId: pl.firstVideoId,
    playlistId: pl.playlistId,
    playlistTitle: pl.title,
    playlistCountLabel: countLabel,
    playlistCount: pl.videoCount || 0,
    isPlaylist: true,
    isOfficialChannel: Boolean(isOfficialChannel),
    channelId: channelId || pl.channelId || '',
    thumbnailUrl: pl.thumbnailUrl || `https://i.ytimg.com/vi/${pl.firstVideoId}/hqdefault.jpg`,
    scholarOrChannel: resolvedChannel,
    language,
    durationLabel: countLabel,
    musicFree: isMusicFreeItem(pl.title, resolvedChannel, true),
    isPublic: true,
    isLiveFeed: true,
    order,
  };
}

async function fetchYouTubePlaylistSearch(
  queryStr,
  targetSection,
  targetSubSection,
  musicFreeOnly = false,
  force = false,
  guardOpts = {}
) {
  const {
    trustedChannelIds = null,
    dynamicScholarTerms = null,
    skipIslamicTopicCheck = false,
  } = guardOpts;
  const cacheKey = `v2::plsearch::${queryStr}::${targetSection}::${targetSubSection}::${musicFreeOnly}::${skipIslamicTopicCheck}`;
  const cached = searchCache.get(cacheKey);
  const ttl = force ? MIN_FORCE_COOLDOWN_MS : REFRESH_INTERVAL_MS;
  if (cached && Date.now() - cached.fetchedAt < ttl) {
    return cached.items;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(
        queryStr
      )}&sp=EgIQAw%253D%253D`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': YT_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
        },
      }
    );
    clearTimeout(timeout);
    if (!res.ok) return cached?.items || [];

    const html = await res.text();
    const data = extractYtInitialData(html);
    const rawPlaylists = extractYouTubePlaylistsFromData(data, 20);

    const mapped = rawPlaylists
      .filter((pl) =>
        skipIslamicTopicCheck
          ? isStrictlySunniContent(pl.title, pl.channelName) &&
            isNotSecularEntertainment(pl.title, pl.channelName)
          : isVerifiedIslamicItem(
              pl.title,
              pl.channelName,
              pl.channelId,
              trustedChannelIds,
              dynamicScholarTerms
            )
      )
      .map((pl, idx) =>
        mapPlaylistItem(pl, {
          section: targetSection === 'home' ? 'family' : targetSection,
          subSection: targetSubSection,
          language: /[\u0600-\u06FF]/.test(pl.title) ? 'ar' : 'en',
          order: 180 + idx,
        })
      )
      .filter((item) => (!musicFreeOnly ? true : item.musicFree));

    searchCache.set(cacheKey, { items: mapped, fetchedAt: Date.now() });
    return mapped;
  } catch {
    return cached?.items || [];
  }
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
      .filter((v) => isStrictlySunniContent(v.title, channelTitle) && isNotSecularEntertainment(v.title, channelTitle))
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
  force = false,
  guardOpts = {}
) {
  const { userQuery = '', trustedChannelIds = null, dynamicScholarTerms = null } = guardOpts;
  const cacheKey = `v2::${queryStr}::${userQuery}::${targetSection}::${targetSubSection}::${targetLang}::${musicFreeOnly}`;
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
    const data = extractYtInitialData(html);
    const rawPlaylists = extractYouTubePlaylistsFromData(data, 12);
    const rawVideos = extractYouTubeVideosFromData(data, 40);

    const mappedPlaylists = rawPlaylists
      .filter((pl) =>
        isVerifiedIslamicItem(
          pl.title,
          pl.channelName,
          pl.channelId,
          trustedChannelIds,
          dynamicScholarTerms
        )
      )
      .filter((pl) =>
        userQuery && targetSection !== 'scholars'
          ? matchesUserQueryTokens(pl.title, pl.channelName, userQuery)
          : true
      )
      .filter((pl) =>
        targetSection === 'kids' ? isKidsAppropriate(pl.title, pl.channelName, false) : true
      )
      .map((pl, idx) =>
        mapPlaylistItem(pl, {
          section: targetSection === 'home' ? 'family' : targetSection,
          subSection:
            targetSubSection === 'all'
              ? targetSection === 'kids'
                ? 'boys'
                : targetSection === 'adults'
                ? 'men'
                : 'all'
              : targetSubSection,
          language: /[\u0600-\u06FF]/.test(pl.title) ? 'ar' : 'en',
          order: 220 + idx,
        })
      );

    const mappedVideos = rawVideos
      .filter((v) =>
        isVerifiedIslamicItem(
          v.title,
          v.channelName,
          v.channelId,
          trustedChannelIds,
          dynamicScholarTerms
        )
      )
      .filter((v) =>
        userQuery && targetSection !== 'scholars'
          ? matchesUserQueryTokens(v.title, v.channelName, userQuery)
          : true
      )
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
      });

    const mapped = [...mappedPlaylists, ...mappedVideos].filter((item) => {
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

async function fetchScholarFeed(
  sch,
  page = 1,
  q = '',
  musicFreeOnly = false,
  force = false,
  guardOpts = {}
) {
  const officialChannels = Array.isArray(sch.officialChannels) ? sch.officialChannels : [];
  const officialIds = new Set(officialChannels.map((c) => c.channelId));
  const musicMod = musicFreeOnly ? ' بدون موسيقى' : '';
  const targetPages = Math.min(Math.max(1, page), 6);
  const qLower = q.trim().toLowerCase();

  const matchesScholar = (it) => {
    const hay = `${it.titleAr || ''} ${it.titleEn || ''} ${it.scholarOrChannel || ''}`.toLowerCase();
    return sch.match.some((m) => hay.includes(m.toLowerCase()));
  };

  const mapOfficialVideo = (v, ch, idx) => ({
    id: `yt_${v.videoId}`,
    titleAr: v.title,
    titleEn: v.title,
    descriptionAr: `${ch.titleAr} — قناة رسمية`,
    descriptionEn: `${ch.titleEn || ch.titleAr} — Official channel`,
    section: 'scholars',
    subSection: sch.id,
    category: 'lectures',
    platform: 'youtube',
    externalId: v.videoId,
    channelId: ch.channelId,
    isOfficialChannel: true,
    thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    scholarOrChannel: ch.titleAr,
    language: 'ar',
    durationLabel: v.durationLabel || '',
    musicFree: isMusicFreeItem(v.title, ch.titleAr, true),
    isPublic: true,
    isLiveFeed: true,
    order: 40 + idx,
  });

  const videoVariants = ['دروس ومحاضرات', 'خطبة', 'سلسلة كاملة', 'شرح', 'مواعظ', 'تفسير', 'سيرة'];
  const plVariants = ['سلسلة', 'شرح', 'دورة'];

  const officialPlaylistsPromise = Promise.all(
    officialChannels.map(async (ch) => {
      const raw = await fetchChannelTabPages(ch.channelId, 'playlists', targetPages, force);
      return raw
        .filter((pl) => isStrictlySunniContent(pl.title, ch.titleAr) && isNotSecularEntertainment(pl.title, ch.titleAr))
        .map((pl, idx) =>
          mapPlaylistItem(pl, {
            section: 'scholars',
            subSection: sch.id,
            language: 'ar',
            channelTitle: ch.titleAr,
            channelId: ch.channelId,
            isOfficialChannel: true,
            order: 10 + idx,
          })
        );
    })
  );

  const officialVideosPromise = Promise.all(
    officialChannels.map(async (ch) => {
      const raw = await fetchChannelTabPages(ch.channelId, 'videos', targetPages, force);
      return raw
        .filter((v) => isStrictlySunniContent(v.title, ch.titleAr) && isNotSecularEntertainment(v.title, ch.titleAr))
        .map((v, idx) => mapOfficialVideo(v, ch, idx));
    })
  );

  const searchQueryStr =
    page === 1 || qLower
      ? `${sch.q} ${q || videoVariants[0]}${musicMod}`
      : `${sch.q} ${videoVariants[(page - 1) % videoVariants.length]}${musicMod}`;

  const playlistQueryStr =
    page === 1 || qLower
      ? `${sch.q}${q ? ` ${q}` : ''}`
      : `${sch.q} ${plVariants[(page - 2) % plVariants.length]}`;

  const [offPlNested, offVidNested, webPlaylistsRaw, webSearchRaw] = await Promise.all([
    officialPlaylistsPromise,
    officialVideosPromise,
    fetchYouTubePlaylistSearch(playlistQueryStr, 'scholars', sch.id, musicFreeOnly, force, {
      ...guardOpts,
      skipIslamicTopicCheck: true,
    }),
    fetchYouTubeLiveSearch(searchQueryStr, 'scholars', sch.id, 'all', musicFreeOnly, force, {
      ...guardOpts,
      userQuery: '',
    }),
  ]);

  let offPlaylists = offPlNested.flat();
  let offVideos = offVidNested.flat();

  if (qLower) {
    offPlaylists = offPlaylists.filter((it) =>
      `${it.titleAr} ${it.scholarOrChannel}`.toLowerCase().includes(qLower)
    );
    offVideos = offVideos.filter((it) =>
      `${it.titleAr} ${it.scholarOrChannel}`.toLowerCase().includes(qLower)
    );
  } else if (page > 1) {
    const plPerPage = 24 * Math.max(1, officialChannels.length);
    const vidPerPage = 24 * Math.max(1, officialChannels.length);
    offPlaylists = offPlaylists.slice((page - 1) * plPerPage, page * plPerPage);
    offVideos = offVideos.slice((page - 1) * vidPerPage, page * vidPerPage);
  }

  const webPlaylists = webPlaylistsRaw
    .filter(matchesScholar)
    .map((it) => ({
      ...it,
      section: 'scholars',
      subSection: sch.id,
      language: 'ar',
      isOfficialChannel: Boolean(it.channelId && officialIds.has(it.channelId)),
    }));

  const webSearchPlaylists = webSearchRaw
    .filter((it) => it.isPlaylist && matchesScholar(it))
    .map((it) => ({
      ...it,
      section: 'scholars',
      subSection: sch.id,
      language: 'ar',
      isOfficialChannel: Boolean(it.channelId && officialIds.has(it.channelId)),
    }));

  const webVideos = webSearchRaw
    .filter((it) => !it.isPlaylist && matchesScholar(it))
    .map((it) => ({
      ...it,
      section: 'scholars',
      subSection: sch.id,
      language: 'ar',
      isOfficialChannel: Boolean(it.channelId && officialIds.has(it.channelId)),
    }));

  // Keep official web results ahead of non-official web results
  const officialWebPl = webPlaylists.filter((x) => x.isOfficialChannel);
  const otherWebPl = webPlaylists.filter((x) => !x.isOfficialChannel);
  const officialSearchPl = webSearchPlaylists.filter((x) => x.isOfficialChannel);
  const otherSearchPl = webSearchPlaylists.filter((x) => !x.isOfficialChannel);
  const officialWebVid = webVideos.filter((x) => x.isOfficialChannel);
  const otherWebVid = webVideos.filter((x) => !x.isOfficialChannel);

  const ordered = qLower
    ? [
        ...offPlaylists,
        ...officialWebPl,
        ...officialSearchPl,
        ...offVideos,
        ...officialWebVid,
        ...otherWebPl,
        ...otherSearchPl,
        ...otherWebVid,
      ]
    : [
        ...offPlaylists,
        ...officialWebPl,
        ...officialSearchPl,
        ...otherWebPl,
        ...otherSearchPl,
        ...offVideos,
        ...officialWebVid,
        ...otherWebVid,
      ];

  const seen = new Set();
  const deduped = [];
  for (const item of ordered) {
    if (musicFreeOnly && !item.musicFree) continue;
    const key = item.isPlaylist && item.playlistId ? `pl_${item.playlistId}` : `v_${item.externalId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  return deduped;
}

function parseSubscriberCount(str = '') {
  const clean = String(str).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const numMatch = clean.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return 0;
  const val = Number(numMatch[1]);
  if (/مليار|billion|\bB\b/i.test(clean)) return Math.round(val * 1e9);
  if (/مليون|million|\bM\b/i.test(clean)) return Math.round(val * 1e6);
  if (/ألف|الف|thousand|\bK\b/i.test(clean)) return Math.round(val * 1e3);
  return Math.round(val);
}

function safeDecodeHandle(raw = '') {
  try {
    return decodeURIComponent(raw).slice(0, 100);
  } catch {
    return String(raw).slice(0, 100);
  }
}

function buildScholarMatchTerms(name, channelTitle = '') {
  const terms = new Set();
  const addTerm = (t) => {
    const clean = String(t || '').trim();
    if (clean.length >= 3) terms.add(clean);
  };
  addTerm(name);
  addTerm(normalizeArabic(name));
  const stripped = String(name || '')
    .replace(/^(الشيخ\s+د\.\s*|الشيخ\s+دكتور\s*|الشيخ\s+|فضيلة\s+الشيخ\s+|د\.\s*|دكتور\s+|م\.\s*|المهندس\s+)/i, '')
    .trim();
  addTerm(stripped);
  addTerm(normalizeArabic(stripped));
  if (channelTitle) {
    addTerm(channelTitle);
    addTerm(normalizeArabic(channelTitle));
  }
  return [...terms].slice(0, 10);
}

async function getCustomScholars(force = false) {
  if (!force && customScholarsCache.items && Date.now() - customScholarsCache.fetchedAt < REFRESH_INTERVAL_MS) {
    return customScholarsCache.items;
  }
  try {
    const snap = await adminDb.collection('custom_scholars').get();
    const items = snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data(), isCustom: true }))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    customScholarsCache = { items, fetchedAt: Date.now() };
    return items;
  } catch (err) {
    console.error('Error loading custom scholars:', err?.message || err);
    return customScholarsCache.items || [];
  }
}

async function getAllScholars(force = false) {
  const custom = await getCustomScholars(force);
  return [...SCHOLARS, ...custom];
}

async function searchYouTubeScholarChannels(queryStr) {
  const cacheKey = normalizeArabic(queryStr);
  const cached = scholarSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < REFRESH_INTERVAL_MS) {
    return cached.channels;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(
        queryStr
      )}&sp=EgIQAg%253D%253D`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': YT_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
        },
      }
    );
    clearTimeout(timeout);
    if (!res.ok) return cached?.channels || [];

    const html = await res.text();
    const data = extractYtInitialData(html);
    if (!data) return cached?.channels || [];

    const raw = [];
    const seen = new Set();
    function walk(node) {
      if (!node || typeof node !== 'object' || raw.length >= 12) return;
      if (node.channelRenderer?.channelId) {
        const c = node.channelRenderer;
        const cid = c.channelId;
        if (/^UC[a-zA-Z0-9_-]{20,30}$/.test(cid) && !seen.has(cid)) {
          seen.add(cid);
          const title = c.title?.simpleText || c.title?.runs?.[0]?.text || '';
          const canonicalBaseUrl = c.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || '';
          const handle = canonicalBaseUrl.startsWith('/@')
            ? safeDecodeHandle(canonicalBaseUrl.slice(1))
            : '';
          const channelUrl = canonicalBaseUrl
            ? `https://www.youtube.com${canonicalBaseUrl}`
            : `https://www.youtube.com/channel/${cid}`;
          const subsText =
            c.videoCountText?.simpleText || c.subscriberCountText?.simpleText || '';
          const subsCount = parseSubscriberCount(subsText);
          const desc = (c.descriptionSnippet?.runs || [])
            .map((r) => r.text)
            .join('')
            .slice(0, 160);
          const verified = Boolean(
            c.ownerBadges?.some((b) => /VERIFIED/i.test(JSON.stringify(b)))
          );
          const thumbs = c.thumbnail?.thumbnails || [];
          let avatar = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
          if (avatar.startsWith('//')) avatar = `https:${avatar}`;
          if (!avatar.startsWith('https://')) avatar = '';

          if (
            title &&
            isStrictlySunniContent(title, desc) &&
            isNotSecularEntertainment(title, desc) &&
            hasIslamicTopicSignal(title, desc)
          ) {
            raw.push({
              channelId: cid,
              title: title.slice(0, 140),
              handle,
              channelUrl,
              subsText: subsText.slice(0, 64),
              subsCount,
              desc,
              verified,
              avatar: avatar.slice(0, 500),
            });
          }
        }
        return;
      }
      const vals = Array.isArray(node) ? node : Object.values(node);
      for (const child of vals) {
        if (raw.length >= 12) break;
        walk(child);
      }
    }
    walk(data);

    const qNorm = normalizeArabic(queryStr);
    const ranked = raw
      .map((ch) => {
        const titleNorm = normalizeArabic(ch.title);
        const descMatch = /الرسمية|رسمية|official/i.test(`${ch.title} ${ch.desc}`);
        const titleMatch = qNorm.length >= 2 && titleNorm.includes(qNorm);
        const score =
          (ch.verified ? 1000 : 0) +
          (descMatch ? 300 : 0) +
          (titleMatch ? 280 : 0) +
          Math.log10(Math.max(1, ch.subsCount)) * 45;
        return { ch, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((x) => x.ch);

    scholarSearchCache.set(cacheKey, { channels: ranked, fetchedAt: Date.now() });
    return ranked;
  } catch {
    return cached?.channels || [];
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

    if (q && !evaluateSearchQuery(q).allowed) {
      return res.json({
        items: [],
        page,
        hasMore: false,
        blocked: true,
        blockReason: 'islamic_sunni_only',
        channelsCount: GLOBAL_ISLAMIC_CHANNELS.length,
        lastUpdatedAt: globalRefreshState.lastUpdatedAt,
        nextUpdateAt: globalRefreshState.nextUpdateAt,
        refreshIntervalSeconds: REFRESH_INTERVAL_MS / 1000,
      });
    }

    const allScholars = await getAllScholars();
    const trustedChannelIds = new Set();
    const dynamicScholarTerms = [];
    for (const ch of GLOBAL_ISLAMIC_CHANNELS) {
      if (ch.channelId) trustedChannelIds.add(ch.channelId);
    }
    for (const s of allScholars) {
      for (const ch of s.officialChannels || []) {
        if (ch.channelId) trustedChannelIds.add(ch.channelId);
      }
      for (const term of s.match || []) {
        if (term) dynamicScholarTerms.push(term);
      }
    }
    const guardOpts = {
      userQuery: q,
      trustedChannelIds,
      dynamicScholarTerms,
    };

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
      const list = subSection === 'all' ? allScholars : allScholars.filter((x) => x.id === subSection);
      if (list.length === 1) {
        searchItems = await fetchScholarFeed(list[0], page, q, musicFreeOnly, force, guardOpts);
      } else {
        const sch = list.length ? list[(page - 1) % list.length] : allScholars[0];
        searchItems = await fetchScholarFeed(
          sch,
          Math.ceil(page / Math.max(1, list.length)),
          q,
          musicFreeOnly,
          force,
          guardOpts
        );
      }
      hasMoreSearch = page < 15;
    } else if (q) {
      // Build clean, non-conflicting scoped query so Kids/Adults searches don't over-constrain YouTube
      const isEnQuery = lang === 'en' || (!/[\u0600-\u06FF]/.test(q) && lang !== 'ar');
      let scopeModifier = '';

      if (section === 'kids' || kidsOnly) {
        if (subSection === 'girls') {
          scopeModifier = isEnQuery ? 'muslim kids girls' : 'للاطفال للبنات';
        } else if (subSection === 'boys') {
          scopeModifier = isEnQuery ? 'muslim kids boys' : 'للاطفال';
        } else {
          scopeModifier = isEnQuery ? 'muslim kids' : 'للاطفال';
        }
      } else if (section === 'adults') {
        if (subSection === 'women') {
          scopeModifier = isEnQuery ? 'muslim women islam' : 'للنساء اسلامي';
        } else if (subSection === 'men') {
          scopeModifier = isEnQuery ? 'islamic lecture sunni' : 'اسلامي اهل السنة';
        } else {
          scopeModifier = isEnQuery ? 'islamic sunni' : 'اسلامي';
        }
      } else if (section === 'family') {
        scopeModifier = isEnQuery ? 'islamic family' : 'اسلامي';
      } else {
        scopeModifier = isEnQuery ? 'islam' : 'اسلامي';
      }

      const musicModifier = musicFreeOnly ? (isEnQuery ? 'no music' : 'بدون موسيقى') : '';
      const pageVariant = page > 1 ? (isEnQuery ? `part ${page}` : `حلقة ${page}`) : '';
      const fullQuery = [q, scopeModifier, musicModifier, pageVariant].filter(Boolean).join(' ');

      const [ytItems, archiveItems] = await Promise.all([
        fetchYouTubeLiveSearch(
          fullQuery,
          section,
          subSection,
          lang,
          musicFreeOnly,
          force,
          guardOpts
        ),
        fetchArchiveOrgSearch(q, 'movies', section, subSection, musicFreeOnly, page, guardOpts),
      ]);
      searchItems = [...ytItems, ...archiveItems];
      hasMoreSearch = page < 10 && searchItems.length >= 4;
    } else {
      // Endless paginated Sunni YouTube + Archive.org preset discovery
      let presets;
      if (section === 'kids' && subSection === 'boys') {
        presets = YOUTUBE_ENDLESS_PRESETS.kids_boys;
      } else if (section === 'kids' && subSection === 'girls') {
        presets = YOUTUBE_ENDLESS_PRESETS.kids_girls;
      } else if (section === 'kids') {
        presets = [
          ...(YOUTUBE_ENDLESS_PRESETS.kids_boys || []),
          ...(YOUTUBE_ENDLESS_PRESETS.kids_girls || []),
        ];
      } else if (section === 'adults' && subSection === 'men') {
        presets = YOUTUBE_ENDLESS_PRESETS.adults_men;
      } else if (section === 'adults' && subSection === 'women') {
        presets = YOUTUBE_ENDLESS_PRESETS.adults_women;
      } else if (section === 'adults') {
        presets = [
          ...(YOUTUBE_ENDLESS_PRESETS.adults_men || []),
          ...(YOUTUBE_ENDLESS_PRESETS.adults_women || []),
        ];
      } else if (section === 'family') {
        presets = YOUTUBE_ENDLESS_PRESETS.family_all;
      } else {
        presets = YOUTUBE_ENDLESS_PRESETS.home_all;
      }

      const langPresets = lang === 'all' ? presets : presets.filter((p) => p.language === lang);
      const activePresets = langPresets.length ? langPresets : presets;

      const selectedPreset = activePresets[(page - 1) % activePresets.length];
      const extraMusic = musicFreeOnly && !selectedPreset.q.includes('بدون موسيقى') && !selectedPreset.q.includes('no music')
        ? selectedPreset.language === 'en'
          ? ' no music'
          : ' بدون موسيقى'
        : '';

      const [ytItems, archiveItems] = await Promise.all([
        fetchYouTubeLiveSearch(
          `${selectedPreset.q}${extraMusic}`,
          selectedPreset.section,
          selectedPreset.subSection,
          lang,
          musicFreeOnly,
          force,
          { ...guardOpts, userQuery: '' }
        ),
        fetchArchiveOrgSearch(
          selectedPreset.q,
          'movies',
          selectedPreset.section,
          selectedPreset.subSection,
          musicFreeOnly,
          page,
          { ...guardOpts, userQuery: '' }
        ),
      ]);
      searchItems = [...ytItems, ...archiveItems];
      hasMoreSearch = page < 25;
    }

    const qNorm = normalizeArabic(q);
    const filteredChannelVideos = qNorm
      ? interleavedChannels.filter((item) =>
          normalizeArabic(`${item.titleAr} ${item.titleEn} ${item.scholarOrChannel}`).includes(qNorm)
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

      const key =
        item.isPlaylist && item.playlistId
          ? `${item.platform}_pl_${item.playlistId}`
          : `${item.platform}_${item.externalId}`;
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

  if (
    (title || author) &&
    (!isStrictlySunniContent(title, author) || !isNotSecularEntertainment(title, author))
  ) {
    return res.status(400).json({
      error:
        'عذراً، منصة نُور مخصصة للمحتوى الإسلامي على منهج أهل السنة والجماعة فقط ولا تقبل الأفلام أو الأغاني أو المحتوى المخالف.',
    });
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
    if (
      !isStrictlySunniContent(info.channelTitle, info.channelHandle) ||
      !isNotSecularEntertainment(info.channelTitle, info.channelHandle)
    ) {
      return res.status(400).json({
        error:
          'عذراً، منصة نُور مخصصة للمحتوى الإسلامي على منهج أهل السنة والجماعة فقط ولا تقبل الأفلام أو الأغاني أو المحتوى المخالف.',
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

function extractPlaylistEpisodesFromData(data, maxItems = 200) {
  if (!data) return [];
  const episodes = [];
  const seen = new Set();

  function pushEp(ep) {
    if (!ep.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(ep.videoId)) return;
    if (!ep.title || seen.has(ep.videoId)) return;
    seen.add(ep.videoId);
    episodes.push({
      videoId: ep.videoId,
      title: String(ep.title).slice(0, 175),
      duration: String(ep.duration || '').slice(0, 32),
      channel: String(ep.channel || '').slice(0, 120),
      channelId: /^UC[a-zA-Z0-9_-]{20,30}$/.test(ep.channelId || '') ? ep.channelId : '',
    });
  }

  function walk(node) {
    if (!node || typeof node !== 'object' || episodes.length >= maxItems) return;

    if (node.playlistVideoRenderer?.videoId) {
      const pvr = node.playlistVideoRenderer;
      pushEp({
        videoId: pvr.videoId,
        title: pvr.title?.runs?.[0]?.text || pvr.title?.simpleText || '',
        duration: pvr.lengthText?.simpleText || '',
        channel: pvr.shortBylineText?.runs?.[0]?.text || '',
        channelId:
          pvr.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '',
      });
      return;
    }

    if (node.playlistPanelVideoRenderer?.videoId) {
      const pvr = node.playlistPanelVideoRenderer;
      pushEp({
        videoId: pvr.videoId,
        title: pvr.title?.simpleText || pvr.title?.runs?.[0]?.text || '',
        duration: pvr.lengthText?.simpleText || '',
        channel: pvr.shortBylineText?.runs?.[0]?.text || '',
        channelId:
          pvr.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '',
      });
      return;
    }

    if (
      node.lockupViewModel?.contentId &&
      node.lockupViewModel?.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST'
    ) {
      const lm = node.lockupViewModel;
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
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const channel = rows[0]?.metadataParts?.[0]?.text?.content || '';
      const channelId =
        rows[0]?.metadataParts?.[0]?.text?.commandRuns?.[0]?.onTap?.innertubeCommand
          ?.browseEndpoint?.browseId || '';
      pushEp({ videoId: lm.contentId, title, duration, channel, channelId });
      return;
    }

    if (Array.isArray(node)) {
      for (const child of node) {
        if (episodes.length >= maxItems) break;
        walk(child);
      }
    } else {
      for (const key of Object.keys(node)) {
        if (episodes.length >= maxItems) break;
        walk(node[key]);
      }
    }
  }

  walk(data);
  return episodes;
}

app.get('/api/playlist/:playlistId', async (req, res) => {
  const playlistId = String(req.params.playlistId || '').trim();
  const fallbackVideoId = String(req.query.v || '').trim();

  if (!/^[a-zA-Z0-9_-]{10,64}$/.test(playlistId)) {
    return res.status(400).json({ error: 'Invalid playlistId' });
  }

  const cached = playlistItemsCache.get(playlistId);
  if (cached && Date.now() - cached.fetchedAt < CHANNEL_TAB_TTL_MS) {
    res.set('Cache-Control', 'public, max-age=300');
    return res.json(cached.payload);
  }

  try {
    let playlistTitle = '';
    let episodes = [];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`, {
      signal: controller.signal,
      headers: { 'User-Agent': YT_USER_AGENT, 'Accept-Language': 'ar,en;q=0.9' },
    });
    clearTimeout(timeout);

    if (resp.ok) {
      const html = await resp.text();
      const data = extractYtInitialData(html);
      if (data) {
        playlistTitle = String(data?.metadata?.playlistMetadataRenderer?.title || '').slice(0, 175);
        episodes = extractPlaylistEpisodesFromData(data, 200);
        const nextToken = extractContinuationToken(data);
        const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '';
        const clientVersion =
          (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20261222.00.00';

        if (nextToken && apiKey && episodes.length < 120) {
          try {
            const c2 = new AbortController();
            const t2 = setTimeout(() => c2.abort(), 7500);
            const r2 = await fetch(
              `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                signal: c2.signal,
                headers: {
                  'Content-Type': 'application/json',
                  'User-Agent': YT_USER_AGENT,
                  'Accept-Language': 'ar,en;q=0.9',
                },
                body: JSON.stringify({
                  context: {
                    client: { clientName: 'WEB', clientVersion, hl: 'ar', gl: 'EG' },
                  },
                  continuation: nextToken,
                }),
              }
            );
            clearTimeout(t2);
            if (r2.ok) {
              const j2 = await r2.json();
              const more = extractPlaylistEpisodesFromData(j2, 200);
              const seen = new Set(episodes.map((e) => e.videoId));
              for (const ep of more) {
                if (!seen.has(ep.videoId)) {
                  seen.add(ep.videoId);
                  episodes.push(ep);
                }
              }
            }
          } catch {
            // Keep first page episodes
          }
        }
      }
    }

    if (episodes.length === 0 && /^[a-zA-Z0-9_-]{11}$/.test(fallbackVideoId)) {
      const c3 = new AbortController();
      const t3 = setTimeout(() => c3.abort(), 8000);
      const r3 = await fetch(
        `https://www.youtube.com/watch?v=${encodeURIComponent(fallbackVideoId)}&list=${encodeURIComponent(playlistId)}`,
        {
          signal: c3.signal,
          headers: { 'User-Agent': YT_USER_AGENT, 'Accept-Language': 'ar,en;q=0.9' },
        }
      );
      clearTimeout(t3);
      if (r3.ok) {
        const h3 = await r3.text();
        const d3 = extractYtInitialData(h3);
        if (d3) {
          episodes = extractPlaylistEpisodesFromData(d3, 200);
        }
      }
    }

    const items = episodes
      .filter((ep) => isStrictlySunniContent(ep.title, ep.channel) && isNotSecularEntertainment(ep.title, ep.channel))
      .map((ep, idx) => ({
        id: `yt_${ep.videoId}`,
        platform: 'youtube',
        externalId: ep.videoId,
        playlistId,
        playlistTitle,
        episodeIndex: idx + 1,
        titleAr: ep.title,
        titleEn: ep.title,
        descriptionAr: `${ep.channel || 'YouTube'}${playlistTitle ? ` — ${playlistTitle}` : ''}`,
        descriptionEn: `${ep.channel || 'YouTube'}${playlistTitle ? ` — ${playlistTitle}` : ''}`,
        durationLabel: ep.duration || '',
        channelId: ep.channelId || '',
        scholarOrChannel: ep.channel || 'YouTube',
        language: /[\u0600-\u06FF]/.test(ep.title) ? 'ar' : 'en',
        thumbnailUrl: `https://i.ytimg.com/vi/${ep.videoId}/hqdefault.jpg`,
        musicFree: isMusicFreeItem(ep.title, ep.channel, true),
        isPublic: true,
        isLiveFeed: true,
      }));

    const payload = {
      playlistId,
      title: playlistTitle,
      totalCount: items.length,
      items,
    };
    if (items.length > 0) {
      playlistItemsCache.set(playlistId, { payload, fetchedAt: Date.now() });
    }

    res.set('Cache-Control', 'public, max-age=300');
    return res.json(payload);
  } catch (err) {
    console.error('Playlist fetch error:', err?.message || err);
    if (cached) return res.json(cached.payload);
    return res.status(500).json({ error: 'Failed to load playlist' });
  }
});

// ==================== CUSTOM SCHOLARS API ====================

async function getOptionalUid(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(header.slice(7).trim());
    return decoded?.uid || null;
  } catch {
    return null;
  }
}

app.get('/api/scholars', async (req, res) => {
  try {
    const uid = await getOptionalUid(req);
    res.set('Cache-Control', 'private, no-store');
    if (!uid) {
      return res.json({ scholars: SCHOLARS });
    }
    const custom = await getCustomScholars();
    const userCustom = custom.filter((s) => s.createdBy === uid);
    return res.json({ scholars: [...SCHOLARS, ...userCustom] });
  } catch (err) {
    console.error('Scholars load error:', err?.message || err);
    return res.json({ scholars: SCHOLARS });
  }
});

app.get('/api/scholars/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2 || q.length > 100) {
    return res.status(400).json({ error: 'Scholar name must be between 2 and 100 characters' });
  }

  if (!evaluateSearchQuery(q).allowed) {
    return res.json({ query: q, alreadyExists: null, channels: [], blocked: true });
  }

  try {
    const uid = await getOptionalUid(req);
    const custom = uid ? (await getCustomScholars()).filter((s) => s.createdBy === uid) : [];
    const allScholars = [...SCHOLARS, ...custom];
    const qNorm = normalizeArabic(q);

    const alreadyExists =
      allScholars.find((s) => {
        const arNorm = normalizeArabic(s.ar);
        const enNorm = normalizeArabic(s.en);
        if (arNorm === qNorm || enNorm === qNorm) return true;
        if (qNorm.length >= 4 && (arNorm.includes(qNorm) || enNorm.includes(qNorm))) return true;
        return (s.match || []).some((m) => {
          const mNorm = normalizeArabic(m);
          return mNorm === qNorm || (qNorm.length >= 4 && mNorm.length >= 4 && (mNorm.includes(qNorm) || qNorm.includes(mNorm)));
        });
      }) || null;

    let channels = await searchYouTubeScholarChannels(q);
    if (channels.length === 0 && !q.includes('الشيخ')) {
      channels = await searchYouTubeScholarChannels(`الشيخ ${q}`);
    }

    const existingChannelIds = new Set();
    for (const s of allScholars) {
      for (const ch of s.officialChannels || []) {
        if (ch.channelId) existingChannelIds.add(ch.channelId);
      }
    }

    const annotated = channels.map((ch) => ({
      ...ch,
      alreadyInList: existingChannelIds.has(ch.channelId),
    }));

    return res.json({
      query: q,
      alreadyExists: alreadyExists
        ? { id: alreadyExists.id, ar: alreadyExists.ar, en: alreadyExists.en }
        : null,
      channels: annotated,
    });
  } catch (err) {
    console.error('Scholar search error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to search YouTube channels' });
  }
});

app.post('/api/scholars', verifyBearerUser, async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const channelId = String(req.body?.channelId || '').trim();
  const channelTitle = String(req.body?.channelTitle || name).trim().slice(0, 140);
  const channelHandle = String(req.body?.channelHandle || '').trim().slice(0, 100);
  const rawAvatar = String(req.body?.avatarUrl || '').trim();
  const avatarUrl = rawAvatar.startsWith('https://') ? rawAvatar.slice(0, 500) : '';

  if (name.length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الشيخ بشكل صحيح.' });
  }
  if (!/^UC[a-zA-Z0-9_-]{20,30}$/.test(channelId)) {
    return res.status(400).json({ error: 'معرّف قناة YouTube غير صالح.' });
  }
  if (!isStrictlySunniContent(name, channelTitle) || !isNotSecularEntertainment(name, channelTitle)) {
    return res.status(400).json({ error: 'لا يمكن إضافة هذه القناة وفق سياسة المحتوى.' });
  }

  try {
    const uid = req.user.uid;
    const custom = (await getCustomScholars(true)).filter((s) => s.createdBy === uid);
    const userScholars = [...SCHOLARS, ...custom];
    const existingByChannel = userScholars.find((s) =>
      (s.officialChannels || []).some((ch) => ch.channelId === channelId)
    );
    if (existingByChannel) {
      return res.json({ scholar: existingByChannel, alreadyExisted: true });
    }

    const id = `custom_${uid.slice(0, 8)}_${channelId.slice(2, 14).toLowerCase()}`;
    const q = /^(الشيخ|د\.|د\s|م\.)/.test(name) ? name : `الشيخ ${name}`;
    const scholarDoc = {
      ar: name,
      en: name,
      q,
      match: buildScholarMatchTerms(name, channelTitle),
      officialChannels: [
        {
          channelId,
          titleAr: channelTitle || name,
          titleEn: channelTitle || name,
          handle: channelHandle,
          avatarUrl,
        },
      ],
      isCustom: true,
      createdBy: uid,
      createdAt: new Date().toISOString(),
    };

    await adminDb.collection('custom_scholars').doc(id).set(scholarDoc);
    customScholarsCache = { items: null, fetchedAt: 0 };

    return res.status(201).json({
      scholar: { id, ...scholarDoc },
      alreadyExisted: false,
    });
  } catch (err) {
    console.error('Create custom scholar error:', err?.message || err);
    return res.status(500).json({ error: 'تعذر حفظ الشيخ الجديد.' });
  }
});

app.delete('/api/scholars/:scholarId', verifyBearerUser, async (req, res) => {
  const scholarId = String(req.params.scholarId || '').trim();
  if (!/^custom_[a-zA-Z0-9_-]{4,40}$/.test(scholarId)) {
    return res.status(400).json({ error: 'Invalid scholarId' });
  }

  try {
    const ref = adminDb.collection('custom_scholars').doc(scholarId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Scholar not found' });
    }
    if (snap.data()?.createdBy !== req.user.uid) {
      return res.status(403).json({ error: 'Not allowed to delete this scholar' });
    }

    await ref.delete();
    customScholarsCache = { items: null, fetchedAt: 0 };
    return res.json({ deleted: true, id: scholarId });
  } catch (err) {
    console.error('Delete custom scholar error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to delete scholar' });
  }
});

// ==================== ARCHIVE.ORG & AD-FREE AUDIO / QURAN APIS ====================
const archiveSearchCache = new Map();
const archiveMetaCache = new Map();
const mp3QuranCache = { ar: null, en: null };
const AUDIO_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

const ISLAMWAY_CURATED_COLLECTIONS = [
  {
    id: 'iw_quran_lessons',
    titleAr: 'دروس وتلاوات القرآن الكريم — طريق الإسلام',
    titleEn: 'Quran Lessons & Recitations — IslamWay',
    scholarOrChannel: 'طريق الإسلام (IslamWay)',
    url: 'https://ar.islamway.net/quran',
    category: 'quran',
  },
  {
    id: 'iw_fiqh_lessons',
    titleAr: 'سلاسل الفقه الإسلامي الميسر — طريق الإسلام',
    titleEn: 'Islamic Fiqh Audio Series — IslamWay',
    scholarOrChannel: 'طريق الإسلام (IslamWay)',
    url: 'https://ar.islamway.net/lessons/tag/فقه',
    category: 'fiqh',
  },
  {
    id: 'iw_seerah_lessons',
    titleAr: 'السيرة النبوية والقصص — طريق الإسلام',
    titleEn: 'Seerah & Islamic Stories — IslamWay',
    scholarOrChannel: 'طريق الإسلام (IslamWay)',
    url: 'https://ar.islamway.net/lessons/tag/السيرة%20النبوية',
    category: 'seerah',
  },
  {
    id: 'iw_aqeedah_lessons',
    titleAr: 'العقيدة والتوحيد — طريق الإسلام',
    titleEn: 'Aqeedah & Tawheed — IslamWay',
    scholarOrChannel: 'طريق الإسلام (IslamWay)',
    url: 'https://ar.islamway.net/lessons/tag/العقيدة',
    category: 'aqeedah',
  },
  {
    id: 'iw_fatwas',
    titleAr: 'الفتاوى الشرعية الموثقة — طريق الإسلام',
    titleEn: 'Verified Fatwas — IslamWay',
    scholarOrChannel: 'طريق الإسلام (IslamWay)',
    url: 'https://ar.islamway.net/fatawa',
    category: 'fatwa',
  },
];

async function fetchArchiveOrgSearch(
  queryStr,
  mediatype = 'movies',
  targetSection = 'family',
  targetSubSection = 'all',
  musicFreeOnly = false,
  page = 1,
  guardOpts = {}
) {
  const { userQuery = '', trustedChannelIds = null, dynamicScholarTerms = null } = guardOpts;
  const cleanQ = String(queryStr || '').trim();
  if (!cleanQ) return [];

  const rows = mediatype === 'audio' ? 24 : 10;
  const cacheKey = `arch::${mediatype}::${cleanQ}::${targetSection}::${targetSubSection}::${page}::${musicFreeOnly}`;
  const cached = archiveSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < REFRESH_INTERVAL_MS * 2) {
    return cached.items;
  }

  try {
    const safeQ = cleanQ.replace(/["()]/g, ' ').trim();
    const archiveQuery = `(${safeQ}) AND mediatype:${mediatype}`;
    const url =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(archiveQuery)}` +
      `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=description&fl[]=downloads` +
      `&sort[]=downloads+desc&rows=${rows}&page=${Math.max(1, Math.min(20, page))}&output=json`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': YT_USER_AGENT },
    });
    clearTimeout(timeout);
    if (!res.ok) return cached?.items || [];

    const json = await res.json();
    const docs = Array.isArray(json?.response?.docs) ? json.response.docs : [];

    const mapped = [];
    for (let i = 0; i < docs.length; i += 1) {
      const doc = docs[i];
      const identifier = String(doc.identifier || '').trim();
      if (!/^[a-zA-Z0-9._-]{2,120}$/.test(identifier)) continue;
      const rawTitle = Array.isArray(doc.title) ? doc.title[0] : doc.title;
      const rawCreator = Array.isArray(doc.creator) ? doc.creator.join('، ') : doc.creator;
      const title = String(rawTitle || '').trim().slice(0, 175);
      const creator = String(rawCreator || 'Archive.org').trim().slice(0, 120);
      if (!title) continue;

      if (!isVerifiedIslamicItem(title, creator, '', trustedChannelIds, dynamicScholarTerms)) {
        continue;
      }
      if (userQuery && targetSection !== 'scholars' && !matchesUserQueryTokens(title, creator, userQuery)) {
        continue;
      }
      if (targetSection === 'kids' && !isKidsAppropriate(title, creator, false)) {
        continue;
      }

      const musicFree = isMusicFreeItem(title, creator, true);
      if (musicFreeOnly && !musicFree) continue;

      const detectedLang = /[\u0600-\u06FF]/.test(title) ? 'ar' : 'en';
      mapped.push({
        id: `arch_${mediatype}_${identifier}`,
        titleAr: title,
        titleEn: title,
        descriptionAr: `${creator} — Archive.org (بدون إعلانات)`,
        descriptionEn: `${creator} — Archive.org (Ad-Free)`,
        section: targetSection === 'home' ? 'family' : targetSection,
        subSection:
          targetSubSection === 'all'
            ? targetSection === 'kids'
              ? 'boys'
              : targetSection === 'adults'
              ? 'men'
              : 'all'
            : targetSubSection,
        category: mediatype === 'audio' ? 'audio' : 'discover',
        platform: 'archive',
        mediatype,
        externalId: identifier,
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        scholarOrChannel: creator,
        language: detectedLang,
        durationLabel: mediatype === 'audio' ? 'MP3' : 'بدون إعلانات',
        musicFree,
        adFree: true,
        isPublic: true,
        isLiveFeed: true,
        order: 350 + i,
      });
    }

    archiveSearchCache.set(cacheKey, { items: mapped, fetchedAt: Date.now() });
    return mapped;
  } catch {
    return cached?.items || [];
  }
}

app.get('/api/archive/metadata/:identifier', async (req, res) => {
  const identifier = String(req.params.identifier || '').trim();
  if (!/^[a-zA-Z0-9._-]{2,120}$/.test(identifier)) {
    return res.status(400).json({ error: 'Invalid archive identifier' });
  }

  const cached = archiveMetaCache.get(identifier);
  if (cached && Date.now() - cached.fetchedAt < AUDIO_CACHE_TTL_MS) {
    return res.json(cached.payload);
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
      signal: controller.signal,
      headers: { 'User-Agent': YT_USER_AGENT },
    });
    clearTimeout(timeout);
    if (!resp.ok) return res.status(502).json({ error: 'Failed to load archive metadata' });

    const data = await resp.json();
    const files = Array.isArray(data?.files) ? data.files : [];
    const base = `https://archive.org/download/${encodeURIComponent(identifier)}`;

    const videoFiles = [];
    const audioFiles = [];

    for (const f of files) {
      const name = String(f?.name || '');
      if (!name || name.startsWith('.')) continue;
      const lower = name.toLowerCase();
      const format = String(f?.format || '');
      const url = `${base}/${name.split('/').map(encodeURIComponent).join('/')}`;
      const sizeMb = f?.size ? Math.round((Number(f.size) / (1024 * 1024)) * 10) / 10 : 0;
      const label = f?.height ? `${f.height}p` : format || lower.split('.').pop().toUpperCase();

      if (lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.m4v')) {
        videoFiles.push({
          name,
          title: String(f?.title || name.replace(/\.[^.]+$/, '')),
          format,
          label,
          height: Number(f?.height) || 0,
          sizeMb,
          url,
        });
      } else if (lower.endsWith('.mp3') || lower.endsWith('.m4a') || lower.endsWith('.ogg')) {
        audioFiles.push({
          name,
          title: String(f?.title || name.replace(/\.[^.]+$/, '')),
          format,
          duration: String(f?.length || ''),
          sizeMb,
          url,
        });
      }
    }

    videoFiles.sort((a, b) => (b.height || 0) - (a.height || 0));

    const payload = {
      identifier,
      title: String(data?.metadata?.title || identifier),
      creator: String(data?.metadata?.creator || 'Archive.org'),
      embedUrl: `https://archive.org/embed/${encodeURIComponent(identifier)}`,
      videoFiles: videoFiles.slice(0, 12),
      audioFiles: audioFiles.slice(0, 200),
    };

    archiveMetaCache.set(identifier, { payload, fetchedAt: Date.now() });
    res.set('Cache-Control', 'public, max-age=600');
    return res.json(payload);
  } catch (err) {
    console.error('Archive metadata error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to load archive metadata' });
  }
});

app.get('/api/audio/quran/init', async (req, res) => {
  const lang = req.query.lang === 'en' ? 'eng' : 'ar';
  const cacheKey = lang === 'eng' ? 'en' : 'ar';
  const cached = mp3QuranCache[cacheKey];
  if (cached && Date.now() - cached.fetchedAt < AUDIO_CACHE_TTL_MS * 6) {
    res.set('Cache-Control', 'public, max-age=3600');
    return res.json(cached.payload);
  }

  try {
    const [recRes, suwRes, radRes] = await Promise.all([
      fetch(`https://www.mp3quran.net/api/v3/reciters?language=${lang}`),
      fetch(`https://www.mp3quran.net/api/v3/suwar?language=${lang}`),
      fetch(`https://www.mp3quran.net/api/v3/radios?language=${lang}`),
    ]);

    const [recJson, suwJson, radJson] = await Promise.all([
      recRes.ok ? recRes.json() : { reciters: [] },
      suwRes.ok ? suwRes.json() : { suwar: [] },
      radRes.ok ? radRes.json() : { radios: [] },
    ]);

    const reciters = (recJson.reciters || [])
      .filter((r) => isStrictlySunniContent(r.name || '', ''))
      .map((r) => ({
        id: r.id,
        name: r.name,
        letter: r.letter || '',
        moshaf: (r.moshaf || []).map((m) => ({
          id: m.id,
          name: m.name,
          server: m.server,
          surahTotal: Number(m.surah_total) || 0,
          surahList: String(m.surah_list || ''),
        })),
      }));

    const payload = {
      reciters,
      suwar: (suwJson.suwar || []).map((s) => ({
        id: s.id,
        name: s.name,
        makkia: Boolean(s.makkia),
      })),
      radios: (radJson.radios || []).slice(0, 40).map((r) => ({
        id: r.id,
        name: r.name,
        url: r.url,
      })),
    };

    mp3QuranCache[cacheKey] = { payload, fetchedAt: Date.now() };
    res.set('Cache-Control', 'public, max-age=3600');
    return res.json(payload);
  } catch (err) {
    console.error('MP3Quran init error:', err?.message || err);
    if (cached) return res.json(cached.payload);
    return res.status(502).json({ error: 'Failed to load MP3Quran catalog' });
  }
});

app.get('/api/audio/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, Math.min(20, Number(req.query.page) || 1));

  if (q && !evaluateSearchQuery(q).allowed) {
    return res.json({ items: [], islamway: [], blocked: true, hasMore: false });
  }

  try {
    const allScholars = await getAllScholars();
    const dynamicScholarTerms = [];
    for (const s of allScholars) {
      for (const term of s.match || []) {
        if (term) dynamicScholarTerms.push(term);
      }
    }

    const effectiveQ = q || 'دروس فقه عقيدة سيرة الشيخ';
    const items = await fetchArchiveOrgSearch(
      effectiveQ,
      'audio',
      'family',
      'all',
      true,
      page,
      { userQuery: q, dynamicScholarTerms }
    );

    const qNorm = normalizeArabic(q);
    const islamway = qNorm
      ? ISLAMWAY_CURATED_COLLECTIONS.filter((c) =>
          normalizeArabic(`${c.titleAr} ${c.titleEn} ${c.category}`).includes(qNorm)
        )
      : ISLAMWAY_CURATED_COLLECTIONS;

    res.set('Cache-Control', 'public, max-age=180');
    return res.json({
      items,
      islamway,
      blocked: false,
      page,
      hasMore: items.length >= 6 && page < 10,
    });
  } catch (err) {
    console.error('Audio search error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to search audio library' });
  }
});

// ==================== LAROUDI KIDS TV (IPTV-ORG SAFE CHANNELS) ====================
let kidsTvCache = { channels: null, fetchedAt: 0 };
const KIDS_TV_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

const CURATED_IPTV_KIDS_CHANNELS = [
  {
    id: 'iptv_almajd_kids',
    name: 'قناة المجد للأطفال — Almajd Kids TV',
    category: 'islamic_kids',
    language: 'ar',
    musicFree: true,
    matchTerms: ['almajd kids', 'majd kids', 'المجد للاطفال', 'المجد للأطفال'],
    fallbackUrl: 'https://www.youtube-nocookie.com/embed/live_stream?channel=UCXZ9W0jgxGmy2kphRrqRCFA',
    isYoutubeFallback: false,
  },
  {
    id: 'iptv_quran_makkah',
    name: 'قناة القرآن الكريم (مكة المكرمة) — Quran TV',
    category: 'quran',
    language: 'ar',
    musicFree: true,
    matchTerms: ['saudi quran', 'quran tv', 'makkah', 'القران الكريم', 'السعودية للقرآن'],
  },
  {
    id: 'iptv_sunnah_madinah',
    name: 'قناة السنة النبوية (المدينة المنورة) — Sunnah TV',
    category: 'sunnah',
    language: 'ar',
    musicFree: true,
    matchTerms: ['saudi sunnah', 'sunnah tv', 'madinah', 'السنة النبوية'],
  },
  {
    id: 'iptv_iqraa',
    name: 'قناة اقرأ الفضائية — Iqraa TV',
    category: 'islamic_family',
    language: 'ar',
    musicFree: true,
    matchTerms: ['iqraa', 'اقرأ'],
  },
  {
    id: 'iptv_resala',
    name: 'قناة الرسالة — Al Resala TV',
    category: 'islamic_family',
    language: 'ar',
    musicFree: true,
    matchTerms: ['resala', 'الرسالة'],
  },
  {
    id: 'iptv_alrahma',
    name: 'قناة الرحمة — Al Rahma TV',
    category: 'islamic_family',
    language: 'ar',
    musicFree: true,
    matchTerms: ['al rahma', 'rahma tv', 'الرحمة'],
  },
];

function parseM3uPlaylist(text = '') {
  const lines = String(text).split(/\r?\n/);
  const items = [];
  let current = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const name = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : '';
      const logoMatch = line.match(/tvg-logo="([^"]+)"/);
      const groupMatch = line.match(/group-title="([^"]+)"/);
      current = {
        name,
        logo: logoMatch?.[1] || '',
        group: groupMatch?.[1] || '',
      };
    } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
      if (current && current.name) {
        items.push({ ...current, url: line });
      }
      current = null;
    }
  }
  return items;
}

app.get('/api/kids-tv/channels', async (_req, res) => {
  if (kidsTvCache.channels && Date.now() - kidsTvCache.fetchedAt < KIDS_TV_CACHE_TTL_MS) {
    res.set('Cache-Control', 'public, max-age=600');
    return res.json({ channels: kidsTvCache.channels, source: 'iptv-org' });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    const [arRes, kidsRes] = await Promise.all([
      fetch('https://iptv-org.github.io/iptv/languages/ara.m3u', { signal: controller.signal }),
      fetch('https://iptv-org.github.io/iptv/categories/religious.m3u', { signal: controller.signal }),
    ]);
    clearTimeout(timeout);

    const arText = arRes.ok ? await arRes.text() : '';
    const relText = kidsRes.ok ? await kidsRes.text() : '';
    const allM3u = [...parseM3uPlaylist(arText), ...parseM3uPlaylist(relText)];

    const resolved = [];
    const seenUrls = new Set();

    // 1. Match our verified curated Islamic & Kids channels first
    for (const cur of CURATED_IPTV_KIDS_CHANNELS) {
      const match = allM3u.find((m) => {
        const lower = normalizeArabic(`${m.name} ${m.group}`);
        return (
          cur.matchTerms.some((t) => lower.includes(normalizeArabic(t))) &&
          isStrictlySunniContent(m.name, m.group) &&
          !seenUrls.has(m.url)
        );
      });
      if (match) {
        seenUrls.add(match.url);
        resolved.push({
          id: cur.id,
          name: cur.name,
          category: cur.category,
          language: cur.language,
          musicFree: cur.musicFree,
          logo: match.logo || '/images/app-icon.jpg',
          url: match.url,
          isLive: true,
        });
      }
    }

    // 2. Also include additional strictly verified Sunni Quran/Islamic channels from iptv-org
    // Block all Christian/Coptic/non-Sunni channels (e.g. Koogi TV, Aghapy, CTV, SAT-7, etc.)
    const BLOCKED_IPTV_RE =
      /koogi|كوجي|coptic|قبطي|مسيحي|كنيسه|كنيسة|christian|church|jesus|christ|bible|gospel|aghapy|اغابي|ctv|sat-?7|mesat|me sat|noursat|نورسات|tele ?lumiere|alkarma|الكرمة|charity ?tv|logos|st\.? ?mark|god ?tv|daystar|ewtn|hope ?channel|3abn|tbn|alfadi|الفادي|farsi|iran|manoto|almanar|mayadeen|karbala|kauthar|ahlulbayt|الولاية|كوثر|فدك|الزهراء|ابا الفضل|الغدير|الأنوار|الانوار|حسين/i;

    for (const m of allM3u) {
      if (resolved.length >= 16) break;
      if (seenUrls.has(m.url)) continue;
      const rawCombined = `${m.name} ${m.group} ${m.url}`;
      if (BLOCKED_IPTV_RE.test(rawCombined)) continue;
      if (!isStrictlySunniContent(m.name, m.group) || !isNotSecularEntertainment(m.name, m.group)) continue;
      const lower = normalizeArabic(`${m.name} ${m.group}`);
      // Require explicit Islamic/Quranic keywords (never match bare "kids"/"اطفال" alone)
      const isIslamicSafe =
        /قران|quran|سنه|sunnah|مجد|majd|اقرا|iqra|الرساله|resala|الرحمه|rahma|مكه|makkah|madinah|مدينه|نداء الاسلام|بديع|اسلام|islam/.test(
          lower
        );
      if (!isIslamicSafe) continue;
      seenUrls.add(m.url);
      resolved.push({
        id: `iptv_${Buffer.from(m.url).toString('base64url').slice(0, 14)}`,
        name: m.name,
        category: /مجد|majd/.test(lower) ? 'islamic_kids' : 'quran',
        language: /[\u0600-\u06FF]/.test(m.name) ? 'ar' : 'en',
        musicFree: true,
        logo: m.logo || '/images/kids-banner.jpg',
        url: m.url,
        isLive: true,
      });
    }

    kidsTvCache = { channels: resolved, fetchedAt: Date.now() };
    res.set('Cache-Control', 'public, max-age=600');
    return res.json({ channels: resolved, source: 'iptv-org' });
  } catch (err) {
    console.error('iptv-org fetch error:', err?.message || err);
    return res.json({ channels: kidsTvCache.channels || [], source: 'iptv-org' });
  }
});

// Dedicated Archive.org safe Islamic kids VOD endpoint
let kidsVodCache = { items: null, fetchedAt: 0 };

app.get('/api/kids-tv/vod', async (req, res) => {
  const force = req.query.force === '1';
  if (!force && kidsVodCache.items && Date.now() - kidsVodCache.fetchedAt < KIDS_TV_CACHE_TTL_MS) {
    res.set('Cache-Control', 'public, max-age=600');
    return res.json({ items: kidsVodCache.items, source: 'archive.org' });
  }

  try {
    const q =
      '(collection:(classic_cartoons OR animationandcartoons) OR title:("cartoon" OR "cartoons" OR "كرتون" OR "قصص الأنبياء" OR "اطفال" OR "أطفال")) AND mediatype:movies';
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier,title,description,downloads&sort[]=downloads+desc&rows=50&page=1&output=json`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!resp.ok) {
      return res.json({ items: kidsVodCache.items || [], source: 'archive.org' });
    }
    const data = await resp.json();
    const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
    const items = [];
    for (const doc of docs) {
      const id = String(doc.identifier || '').trim();
      const title = String(doc.title || '').trim();
      if (!id || !title) continue;
      if (/koogi|كوجي|christian|coptic|church|jesus|bible|shia|iran|karbala/i.test(`${title} ${doc.description || ''}`)) {
        continue;
      }
      items.push({
        id: `archive_${id}`,
        externalId: id,
        title,
        description: String(doc.description || '').slice(0, 180),
        thumbnail: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        platform: 'archive',
        downloads: doc.downloads || 0,
      });
      if (items.length >= 40) break;
    }

    kidsVodCache = { items, fetchedAt: Date.now() };
    res.set('Cache-Control', 'public, max-age=600');
    return res.json({ items, source: 'archive.org' });
  } catch (err) {
    console.error('Archive.org kids VOD error:', err?.message || err);
    return res.json({ items: kidsVodCache.items || [], source: 'archive.org' });
  }
});

// Unrestricted YouTube search endpoint for the PIN-locked Parents tab
app.get('/api/kids-tv/yt-search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  if (!q) {
    return res.json({ items: [], page, hasMore: false });
  }
  const modifiers = ['', 'كامل', 'حلقات', 'جديد', 'افلام', 'مترجم', 'مدبلج', 'hd', 'part', 'series'];
  const mod = modifiers[(page - 1) % modifiers.length];
  const effectiveQ = mod ? `${q} ${mod}` : q;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(effectiveQ)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': YT_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
        },
      }
    );
    clearTimeout(timeout);
    if (!resp.ok) {
      return res.json({ items: [], page, hasMore: false });
    }
    const html = await resp.text();
    const data = extractYtInitialData(html);
    const rawVideos = extractYouTubeVideosFromData(data, 40);
    const items = rawVideos.map((v) => ({
      id: v.videoId,
      externalId: v.videoId,
      title: v.title,
      channelTitle: v.channelName || 'YouTube',
      thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg`,
      duration: v.duration || '',
      platform: 'youtube',
    }));
    res.set('Cache-Control', 'public, max-age=300');
    return res.json({ items, page, hasMore: items.length > 0 && page < modifiers.length });
  } catch (err) {
    console.error('Parents YouTube search error:', err?.message || err);
    return res.json({ items: [], page, hasMore: false });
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

import React from 'react';
import { X, Sparkles, Tv, Mic, ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';

export function LaroudiHub({ lang = 'ar', activeSection, onSelectApp, onClose }) {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  const apps = [
    {
      id: 'home',
      title: isAr ? 'لارودي إسلاميك' : 'Laroudi Islamic',
      subtitle: isAr ? 'المنصة الإسلامية الشاملة' : 'Full Islamic Streaming',
      desc: isAr
        ? 'تلاوات القرآن الكريم، قنوات المشايخ الرسمية، دروس الفقه والسيرة، وصوتيات بدون إعلانات من MP3Quran و Archive.org.'
        : 'Quran recitations, official scholar channels, fiqh & seerah lectures, and ad-free audio from MP3Quran & Archive.org.',
      badge: isAr ? 'متاح الآن' : 'Available',
      icon: Sparkles,
      accent: 'gold',
      active: activeSection !== 'kids_tv',
      disabled: false,
    },
    {
      id: 'kids_tv',
      title: isAr ? 'لارودي كيدز تي في' : 'Laroudi Kids TV',
      subtitle: isAr ? 'قنوات الأطفال الإسلامية وحماية المشاهد' : 'Islamic Kids TV & Scene Guard',
      desc: isAr
        ? 'بث مباشر لقنوات الأطفال الإسلامية عبر iptv-org مع مشغل كرتون مسجل آمن (تخطي تلقائي أو شاشة سوداء بعداد) وزر كتم الموسيقى.'
        : 'Live Islamic kids channels via iptv-org plus a safe recorded VOD player with auto-skip or black-screen countdown shield and music mute.',
      badge: isAr ? 'جديد' : 'New',
      icon: Tv,
      accent: 'emerald',
      active: activeSection === 'kids_tv',
      disabled: false,
    },
    {
      id: 'hifz',
      title: isAr ? 'لارودي تحفيظ' : 'Laroudi Hifz',
      subtitle: isAr ? 'التسميع الصوتي التفاعلي' : 'Interactive Voice Recitation',
      desc: isAr
        ? 'صفحة بيضاء تظهر فيها كل كلمة أو آية بمجرد نطقها بشكل صحيح بالصوت — لمراجعة وحفظ القرآن الكريم.'
        : 'A blank mushaf page that reveals each word or verse live as you recite it correctly by voice.',
      badge: isAr ? 'قريباً' : 'Coming Soon',
      icon: Mic,
      accent: 'muted',
      active: false,
      disabled: true,
    },
  ];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'بوابة لارودي' : 'Laroudi Hub'}
      onClick={onClose}
    >
      <div className="modal-card laroudi-hub-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="laroudi-hub-eyebrow">
              <ShieldCheck size={15} />
              <span>{isAr ? 'منظومة أهل السنة والجماعة' : 'Ahl al-Sunnah Ecosystem'}</span>
            </div>
            <h2 className="modal-title" style={{ marginTop: 4 }}>
              {isAr ? 'بوابة لارودي' : 'Laroudi Hub'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-icon-only"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X size={18} />
          </button>
        </div>

        <p className="laroudi-hub-lead">
          {isAr
            ? 'اختر القسم المناسب لك ولأسرتك. كل الأقسام مصممة بمحتوى موثوق وآمن بدون إعلانات مزعجة.'
            : 'Choose the right experience for you and your family. All sections are curated for safe, family-friendly content.'}
        </p>

        <div className="laroudi-hub-grid">
          {apps.map((app) => {
            const Icon = app.icon;
            return (
              <button
                key={app.id}
                type="button"
                className={`laroudi-hub-card accent-${app.accent} ${app.active ? 'is-active' : ''}`}
                disabled={app.disabled}
                onClick={() => {
                  if (app.disabled) return;
                  onSelectApp(app.id);
                  onClose();
                }}
              >
                <div className="laroudi-hub-card-top">
                  <div className="laroudi-hub-icon">
                    <Icon size={22} />
                  </div>
                  <span className={`laroudi-hub-badge badge-${app.accent}`}>{app.badge}</span>
                </div>
                <div className="laroudi-hub-card-body">
                  <h3>{app.title}</h3>
                  <span className="laroudi-hub-subtitle">{app.subtitle}</span>
                  <p>{app.desc}</p>
                </div>
                {!app.disabled && (
                  <div className="laroudi-hub-card-footer">
                    <span>{app.active ? (isAr ? 'مفتوح حالياً' : 'Currently Open') : isAr ? 'فتح القسم' : 'Open App'}</span>
                    <ArrowIcon size={16} />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

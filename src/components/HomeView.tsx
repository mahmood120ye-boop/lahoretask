import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  Clock,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  ADMIN_CONTACT_EMAIL,
  ADMIN_CONTACT_PHONE,
  ADMIN_CONTACT_TEL,
  DEFAULT_AVATAR,
  formatPKR,
  getServiceAreasLahore,
  HOME_HERO_BANNER_IMAGE,
  isComingSoonCategory,
  SERVICE_CATEGORIES,
} from '../data/services';
import { matchesCategorySpecialty } from '../services/firestoreService';
import {
  ActiveWorkerOption,
  CategoryId,
  LanguageMode,
  ServiceCategory,
  SubService,
  UserProfile,
} from '../types';
import { ServiceJobRequest } from '../types/jobs';
import { CarWashPackageView } from './CarWashPackageView';
import { HandymanFolderView, PendingHandymanJobDraft } from './HandymanFolderView';
import { PolicySectionId } from './PrivacyPolicyView';
import { PublicPage } from './Navigation';
import { ResilientImage } from './ResilientImage';
import { VerifiedBadge } from './VerifiedBadge';

interface HomeViewProps {
  user: UserProfile | null;
  authReady?: boolean;
  language: LanguageMode;
  activePublicPage: PublicPage;
  activeWorkers: ActiveWorkerOption[];
  selectedCategoryId: CategoryId | null;
  onSelectCategory: (id: CategoryId | null) => void;
  onChangePublicPage: (page: PublicPage) => void;
  onBookService: (
    service: SubService | null,
    category: ServiceCategory | null,
    preferredWorkerName?: string
  ) => void;
  onOpenProviderRegistration: () => void;
  onOpenPartnerLogin?: () => void;
  onOpenPrivacyPolicy: (section?: PolicySectionId) => void;
  onRequireSignIn?: (draft?: PendingHandymanJobDraft) => void;
  restoredHandymanDraft?: PendingHandymanJobDraft | null;
  onClearRestoredHandymanDraft?: () => void;
  onHandymanJobPosted?: (job: ServiceJobRequest) => void;
  onOpenBookings?: () => void;
  freshHandymanFormSignal?: number;
  actionRequiredSlot?: React.ReactNode;
}

interface WorkerDisplayCard {
  id: string;
  name: string;
  photo: string;
  category: ServiceCategory;
  specialtyLabel: string;
  area?: string;
  stars: string;
  verified: boolean;
  preselectWorkerName?: string;
}

export const HomeView: React.FC<HomeViewProps> = ({
  user,
  authReady = true,
  language,
  activePublicPage,
  activeWorkers,
  selectedCategoryId,
  onSelectCategory,
  onChangePublicPage,
  onBookService,
  onOpenProviderRegistration,
  onOpenPartnerLogin,
  onOpenPrivacyPolicy,
  onRequireSignIn,
  restoredHandymanDraft,
  onClearRestoredHandymanDraft,
  onHandymanJobPosted,
  onOpenBookings,
  freshHandymanFormSignal,
  actionRequiredSlot,
}) => {
  const isUr = language === 'ur';
  const activeCategory = SERVICE_CATEGORIES.find((c) => c.id === selectedCategoryId) || null;
  const serviceAreasText = getServiceAreasLahore(language);
  const [comingSoonNoticeCatId, setComingSoonNoticeCatId] = React.useState<CategoryId | null>(null);
  const comingSoonBadgeText = isUr ? 'Jald Aa Raha Hai' : 'Coming Soon';
  const comingSoonMessageText = isUr
    ? 'Ye service jald launch ho rahi hai.'
    : 'This service is launching soon.';

  const showComingSoonNotice = React.useCallback((catId: CategoryId) => {
    setComingSoonNoticeCatId(catId);
  }, []);

  const workerCards: WorkerDisplayCard[] = React.useMemo(() => {
    const cards: WorkerDisplayCard[] = [];

    activeWorkers.forEach((w) => {
      if (!w.active) return;
      const matchedCat =
        SERVICE_CATEGORIES.find((c) => matchesCategorySpecialty(w.specialty, c.id)) ||
        SERVICE_CATEGORIES[0];
      cards.push({
        id: w.uid,
        name: w.name,
        photo: w.photoUrl || DEFAULT_AVATAR,
        category: matchedCat,
        specialtyLabel: isUr ? matchedCat.romanTitle : matchedCat.name,
        area: w.area,
        stars: '4.9',
        verified: w.verified !== false,
        preselectWorkerName: w.name,
      });
    });

    if (cards.length === 0) {
      SERVICE_CATEGORIES.forEach((cat) => {
        cards.push({
          id: `team-${cat.id}`,
          name: isUr ? `LahoreTask ${cat.romanTitle} Team` : `LahoreTask ${cat.name} Team`,
          photo: cat.image,
          category: cat,
          specialtyLabel: isUr ? cat.romanTitle : cat.name,
          stars: '4.9',
          verified: true,
        });
      });
    }

    return cards;
  }, [activeWorkers, isUr]);

  // UI-only Coming Soon guard for City Courier and Wedding Dress & Jewellery Rental
  if (activeCategory && isComingSoonCategory(activeCategory.id)) {
    const categoryTitle = isUr ? activeCategory.romanTitle : activeCategory.name;
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-12">
        <button
          type="button"
          onClick={() => onSelectCategory(null)}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] mb-5 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
        </button>

        <section className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/35 p-6 sm:p-8 text-center space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/45 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#F4E4B0]">
            <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>{comingSoonBadgeText}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {categoryTitle}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-md mx-auto leading-relaxed">
            {comingSoonMessageText}
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Dedicated fixed-package booking flow for Mobile Car Wash ONLY
  if (activeCategory && activeCategory.id === 'carwash') {
    return (
      <CarWashPackageView
        category={activeCategory}
        language={language}
        currentUser={user}
        authReady={authReady}
        onRequireLogin={(draft) => onRequireSignIn?.(draft)}
        restoredDraft={restoredHandymanDraft}
        onClearRestoredDraft={onClearRestoredHandymanDraft}
        onBackToHome={() => onSelectCategory(null)}
        onJobPosted={onHandymanJobPosted}
        onOpenBookings={onOpenBookings}
      />
    );
  }

  // 1. Unified Chat + Offer + Auto-Confirm flow for Handyman, Solar, Rentals, Car Wash
  // ONLY Courier uses dynamic weight/distance rate + nearest verified rider auto-assign
  if (activeCategory && activeCategory.id !== 'courier') {
    return (
      <HandymanFolderView
        category={activeCategory}
        language={language}
        currentUser={user}
        authReady={authReady}
        onRequireLogin={(draft) => onRequireSignIn?.(draft)}
        restoredDraft={restoredHandymanDraft}
        onClearRestoredDraft={onClearRestoredHandymanDraft}
        onBackToHome={() => onSelectCategory(null)}
        onBookService={(service, cat) => onBookService(service, cat)}
        onJobPosted={onHandymanJobPosted}
        onOpenBookings={onOpenBookings}
        freshFormSignal={freshHandymanFormSignal}
      />
    );
  }

  if (activeCategory) {
    const categoryTitle = isUr ? activeCategory.romanTitle : activeCategory.name;
    const categoryTagline = isUr ? activeCategory.romanTagline : activeCategory.tagline;
    const categoryDescription = isUr ? activeCategory.romanDescription : activeCategory.description;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8">
        <button
          type="button"
          onClick={() => onSelectCategory(null)}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] mb-4 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
        </button>

        <section className="relative rounded-2xl overflow-hidden bg-[#0B0D13] text-white mb-6 grid grid-cols-1 lg:grid-cols-12 items-stretch border border-[#D4AF37]/30">
          <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1.5">
                {activeCategory.index}. {categoryTagline}
              </p>
              <h1 className="font-display text-2xl sm:text-4xl font-bold text-white [text-wrap:balance]">
                {categoryTitle}
              </h1>
              <p className="mt-2.5 text-sm sm:text-base text-slate-200 max-w-xl leading-relaxed">
                {categoryDescription}
              </p>
            </div>
            <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-200">
              <span>
                {isUr ? 'Weight + Distance Dynamic Rate' : 'Dynamic Weight & Distance Rate'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[#F4E4B0] font-semibold">
                {isUr
                  ? `${formatPKR(activeCategory.startingPrice)} Se Shuru`
                  : `From ${formatPKR(activeCategory.startingPrice)}`}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isUr ? 'Nearest Rider Fori Auto-Assign' : 'Nearest Verified Rider Auto-Assign'}
              </span>
            </div>
          </div>
          <div className="lg:col-span-5 relative min-h-[160px] lg:min-h-[220px]">
            <ResilientImage
              src={activeCategory.image}
              alt={categoryTitle}
              fallbackTitle={categoryTitle}
              className="w-full h-full object-cover"
            />
          </div>
        </section>

        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
            {isUr ? 'Parcel Ya Van Chunein' : 'Choose Parcel Type & Calculate Rate'}
          </h2>
          <span className="text-xs sm:text-sm text-[#D4AF37] tabular-nums">
            {isUr ? 'Wazan aur Fasla se Auto Rate · Bina Chat' : 'Fixed Rate by Weight & Distance · Instant Rider'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeCategory.subServices.map((service) => {
            const serviceTitle = isUr ? service.romanName : service.name;
            const serviceDescription = isUr ? service.romanDescription : service.description;
            const serviceDuration = isUr ? service.romanDuration || service.duration : service.duration;
            const serviceUnit = isUr ? service.romanPriceUnit ?? service.priceUnit : service.priceUnit;
            const serviceHighlights = isUr
              ? service.romanHighlights || service.highlights
              : service.highlights;

            return (
              <article
                key={service.id}
                className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 hover:border-[#D4AF37]/60 p-5 flex flex-col justify-between transition-all"
              >
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-bold text-white leading-snug">
                        {serviceTitle}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-xl font-bold text-[#F4E4B0] tabular-nums">
                        {formatPKR(service.price, serviceUnit)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                    <Clock className="w-4 h-4 text-[#D4AF37]" />
                    <span>{serviceDuration}</span>
                    <span aria-hidden="true">·</span>
                    <span>{isUr ? 'Tay Shuda Qeemat' : 'Fixed Price'}</span>
                  </div>

                  <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                    {serviceDescription}
                  </p>

                  <ul className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
                    {serviceHighlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-2 text-xs sm:text-sm text-slate-200"
                      >
                        <Check className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-400">
                    {user
                      ? isUr
                        ? 'Lahore mein tez booking'
                        : 'Fast Lahore booking'
                      : isUr
                      ? 'Booking ke liye login karein'
                      : 'Login required to confirm'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onBookService(service, activeCategory)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-all whitespace-nowrap shrink-0"
                  >
                    <span>{isUr ? 'Abhi Book Karo' : 'Book Now'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. Separate Workers Page
  if (activePublicPage === 'workers') {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 space-y-6">
        <div>
          <button
            type="button"
            onClick={() => onChangePublicPage('home')}
            className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
          </button>
        </div>

        <div>
          <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1">
            {isUr ? 'Verified Partners' : 'Verified Partners'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {isUr ? 'Hamare Verified Partners' : 'Verified Partners Ready Today'}
          </h1>
          <p className="mt-1 text-sm text-slate-300">{serviceAreasText}</p>
        </div>

        {comingSoonNoticeCatId && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[#131620] border border-[#D4AF37]/45 px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#F4E4B0]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span className="font-semibold">{comingSoonMessageText}</span>
            </div>
            <button
              type="button"
              onClick={() => setComingSoonNoticeCatId(null)}
              className="text-xs font-bold text-slate-300 hover:text-white cursor-pointer shrink-0"
            >
              {isUr ? 'Theek Hai' : 'OK'}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {workerCards.map((worker) => {
            const isWorkerComingSoon = isComingSoonCategory(worker.category.id);
            return (
              <article
                key={worker.id}
                className={`bg-[#0B0D13] rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isWorkerComingSoon
                    ? 'border-white/15 opacity-90'
                    : 'border-[#D4AF37]/30 hover:border-[#D4AF37]'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center gap-3.5">
                    <ResilientImage
                      src={worker.photo}
                      alt={worker.name}
                      className="w-14 h-14 rounded-xl object-cover border-2 border-[#D4AF37] shrink-0"
                    />
                    <div className="min-w-0">
                      <h2 className="font-display text-lg font-bold text-white truncate">
                        {worker.name}
                      </h2>
                      <p className="text-xs text-[#D4AF37] font-semibold truncate">
                        {worker.specialtyLabel}
                      </p>
                      {worker.area && (
                        <p className="text-[11px] text-slate-300 truncate mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#D4AF37] shrink-0" />
                          <span>{worker.area}</span>
                        </p>
                      )}
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#F4E4B0] tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                          <span>{worker.stars}</span>
                        </span>
                        {worker.verified && <VerifiedBadge language={language} />}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#131620] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-300">
                      {isWorkerComingSoon
                        ? comingSoonBadgeText
                        : worker.category.id !== 'courier'
                        ? isUr
                          ? 'Chat & Offer Rate'
                          : 'Chat & Offer Rate'
                        : isUr
                        ? 'Wazan + Fasla Rate'
                        : 'Weight & Distance Rate'}
                    </span>
                    {!isWorkerComingSoon && (
                      <span className="text-base font-bold text-[#F4E4B0] tabular-nums">
                        {isUr
                          ? `${formatPKR(worker.category.startingPrice)} Se Shuru`
                          : `From ${formatPKR(worker.category.startingPrice)}`}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  aria-disabled={isWorkerComingSoon || undefined}
                  onClick={() => {
                    if (isWorkerComingSoon) {
                      showComingSoonNotice(worker.category.id);
                      return;
                    }
                    if (worker.category.id !== 'courier') {
                      onChangePublicPage('home');
                      onSelectCategory(worker.category.id);
                      return;
                    }
                    onBookService(
                      worker.category.subServices[0],
                      worker.category,
                      worker.preselectWorkerName
                    );
                  }}
                  className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all ${
                    isWorkerComingSoon
                      ? 'bg-[#1A1F2E] border border-[#D4AF37]/35 text-[#F4E4B0]/90 cursor-pointer'
                      : 'bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] cursor-pointer'
                  }`}
                >
                  <span>
                    {isWorkerComingSoon
                      ? comingSoonBadgeText
                      : worker.category.id !== 'courier'
                      ? isUr
                        ? 'Chat & Rate Lagwayein'
                        : 'Get Rate in Chat'
                      : isUr
                      ? 'Abhi Courier Book Karo'
                      : 'Book Courier Now'}
                  </span>
                  {isWorkerComingSoon ? (
                    <Clock className="w-4 h-4 text-[#D4AF37]" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                </button>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  // 3. Separate About Page (NO commission percentages or fake numbers shown to customer)
  if (activePublicPage === 'about') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 space-y-6">
        <button
          type="button"
          onClick={() => onChangePublicPage('home')}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
        </button>

        <section
          id="about-section"
          className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-6 sm:p-8 space-y-6"
        >
          <div>
            <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1.5">
              {isUr ? 'LahoreTask Ka Taaruf' : 'About LahoreTask'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
              {isUr
                ? 'Lahore ke har ghar ke liye asaan aur mehfooz khidmat.'
                : 'Simple, safe home and city services across Lahore.'}
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              {isUr
                ? 'LahoreTask aapko CNIC tasdeeq shuda partner deta hai Solar Safai, Shadi Jora aur Jewellery Kiraya, Ghar Pe Gari Dhulai aur Shehar Courier ke liye. Qeemat pehle tay hoti hai aur kaam waqt par mukammal hota hai.'
                : 'LahoreTask sends CNIC-verified partners to your door for Solar Service, Wedding Dress & Jewellery Rental, Mobile Car Wash, and City Courier. Prices are fixed upfront and jobs finish on time.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#131620] border border-white/10 p-5">
              <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center mb-3">
                <MapPin className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <h2 className="font-display text-lg font-bold text-white">
                {isUr ? 'Khidmat Ke Ilakay' : 'Service Area'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">{serviceAreasText}</p>
            </div>

            <div className="rounded-xl bg-[#131620] border border-white/10 p-5">
              <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center mb-3">
                <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <h2 className="font-display text-lg font-bold text-white">
                {isUr ? 'CNIC Verified Team' : 'CNIC Checked Team'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                {isUr
                  ? 'Sirf Admin ke verified aur approved partner hi aapke ghar aate hain.'
                  : 'Only Admin-approved partners with verified CNIC photos visit your home.'}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-[#D4AF37]" />
                <span>
                  {isUr ? 'LahoreTask Team Mein Shamil Hon' : 'Join LahoreTask Partner Team'}
                </span>
              </h2>
              <p className="mt-1 text-sm text-slate-300">
                {isUr
                  ? 'Handyman, Solar, Wedding Rental, Car Wash ya Courier ka kaam karte hain? Apne CNIC ke sath apply karein.'
                  : 'Offer Handyman, Solar Service, Mobile Car Wash, Wedding Rental, or City Courier in Lahore? Apply with your CNIC.'}
              </p>
            </div>
            <div className={`grid ${!user && onOpenPartnerLogin ? 'grid-cols-2' : 'grid-cols-1'} gap-3 w-full sm:w-auto shrink-0`}>
              <button
                type="button"
                onClick={onOpenProviderRegistration}
                className="min-h-[48px] px-4 sm:px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>{isUr ? 'Partner Banein' : 'Join as Partner'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              {!user && onOpenPartnerLogin && (
                <button
                  type="button"
                  onClick={onOpenPartnerLogin}
                  className="min-h-[48px] px-4 sm:px-5 py-3 rounded-xl bg-[#1A1F2E] hover:bg-[#232A3E] active:scale-[0.98] border border-[#D4AF37]/60 text-[#F4E4B0] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>{isUr ? 'Partner Login' : 'Partner Login'}</span>
                </button>
              )}
            </div>
          </div>

          <a
            href={`mailto:${ADMIN_CONTACT_EMAIL}`}
            className="rounded-xl bg-[#131620] hover:bg-[#191D29] border border-white/15 hover:border-[#D4AF37] p-4 transition-colors flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <Mail className="w-3.5 h-3.5" />
                <span>{isUr ? 'Madad Email' : 'Support Email'}</span>
              </span>
              <p className="mt-1 text-base font-bold text-white truncate">{ADMIN_CONTACT_EMAIL}</p>
            </div>
            <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0" />
          </a>

          <button
            type="button"
            onClick={() => onOpenPrivacyPolicy('privacy')}
            className="w-full text-left rounded-xl bg-[#131620] hover:bg-[#191D29] border border-white/15 hover:border-[#D4AF37] p-4 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isUr ? 'Qanooni aur Data Hifazat' : 'Legal & Data Safety'}</span>
              </span>
              <p className="mt-1 text-base font-bold text-white truncate">
                {isUr ? 'Raazdari Policy' : 'Privacy Policy'}
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0" />
          </button>
        </section>
      </div>
    );
  }

  // 4. Separate Contact Page (Real Admin Number 0325-9883600 ONLY here)
  if (activePublicPage === 'contact') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 space-y-6">
        <button
          type="button"
          onClick={() => onChangePublicPage('home')}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
        </button>

        <section
          id="contact-section"
          className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 text-white p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/15">
            <div>
              <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1.5">
                {isUr ? 'LahoreTask Se Rabta' : 'Contact LahoreTask'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                {isUr
                  ? 'Madad chahiye? Seedha call ya email karein.'
                  : 'Need help? Call or email our Lahore team.'}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => onBookService(null, null)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <span>{isUr ? 'Abhi Book Karo' : 'Book Now'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <a
              href={ADMIN_CONTACT_TEL}
              className="rounded-xl bg-[#131620] hover:bg-[#191D29] border border-[#D4AF37]/45 p-5 transition-colors block"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <Phone className="w-4 h-4" />
                <span>{isUr ? 'Admin Rabta Number' : 'Admin Helpline'}</span>
              </div>
              <p className="mt-2 text-xl font-bold text-white tabular-nums">
                {ADMIN_CONTACT_PHONE}
              </p>
              <p className="mt-1 text-xs text-slate-300">
                {isUr ? 'Call karne ke liye dabain' : 'Tap to call'}
              </p>
            </a>

            <a
              href={`mailto:${ADMIN_CONTACT_EMAIL}`}
              className="rounded-xl bg-[#131620] hover:bg-[#191D29] border border-white/15 hover:border-[#D4AF37] p-5 transition-colors block"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <Mail className="w-4 h-4" />
                <span>{isUr ? 'Admin Email' : 'Admin Email'}</span>
              </div>
              <p className="mt-2 text-lg font-bold text-white truncate">{ADMIN_CONTACT_EMAIL}</p>
              <p className="mt-1 text-xs text-slate-300">
                {isUr ? 'Email bhejne ke liye dabain' : 'Tap to send email'}
              </p>
            </a>

            <div className="rounded-xl bg-[#131620] border border-white/15 p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <MapPin className="w-4 h-4" />
                <span>{isUr ? 'Khidmat Ke Ilakay' : 'Service Areas'}</span>
              </div>
              <p className="mt-2 text-sm font-bold text-white leading-snug">{serviceAreasText}</p>
            </div>

            <div className="rounded-xl bg-[#131620] border border-white/15 p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <Clock className="w-4 h-4" />
                <span>{isUr ? 'Auqat-e-Kar' : 'Timings'}</span>
              </div>
              <p className="mt-2 text-base font-bold text-white">
                {isUr ? 'Subah 8:00 – Raat 10:00' : '8:00 AM – 10:00 PM'}
              </p>
              <p className="mt-1 text-xs text-slate-300">
                {isUr ? 'Hafte ke 7 din khula hai' : 'Open 7 days a week'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenPrivacyPolicy('privacy')}
            className="w-full text-left rounded-xl bg-[#131620] hover:bg-[#191D29] border border-white/15 hover:border-[#D4AF37] p-4 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isUr ? 'Qanooni aur Data Hifazat' : 'Legal & Data Safety'}</span>
              </span>
              <p className="mt-1 text-base font-bold text-white truncate">
                {isUr ? 'Raazdari Policy' : 'Privacy Policy'}
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0" />
          </button>
        </section>
      </div>
    );
  }

  // 5. SHORT MOBILE-APP HOME PAGE (No long scroll: 1. Banner, 2. 4 Services ONLY, 3. Normal Join Worker Button, 4. Trust Badges)
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-9 space-y-6 sm:space-y-8">
      {actionRequiredSlot}
      {/* 1. TOP: Priority Booking Banner + Book Now */}
      <section className="rounded-2xl p-[1px] bg-gradient-to-r from-[#D4AF37]/70 via-[#F4E4B0]/45 to-[#D4AF37]/20 shadow-[0_16px_44px_rgba(212,175,55,0.14),0_20px_48px_rgba(0,0,0,0.6)]">
        <div className="relative rounded-[15px] bg-gradient-to-r from-[#0F1422] via-[#121728] to-[#0B0D13] overflow-hidden flex flex-col sm:flex-row sm:items-stretch">
          <div
            className="pointer-events-none absolute -top-16 -left-12 w-56 h-56 rounded-full bg-[#D4AF37]/10 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative flex-1 px-5 py-5 sm:px-8 sm:py-7 flex flex-col justify-center items-start gap-4 sm:gap-5">
            <div className="relative flex items-center gap-3.5 sm:gap-4">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#F4E4B0] via-[#D4AF37] to-[#B68F25] text-[#09090B] flex items-center justify-center shrink-0 shadow-[0_4px_16px_rgba(212,175,55,0.3)]">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-[#F4E4B0] leading-tight">
                  {isUr ? 'Fori Booking — Aaj Hi Banda' : 'Priority Booking — Same-Day Service'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-200 mt-1 leading-relaxed">
                  {isUr
                    ? 'Poore Lahore mein aaj hi tasdeeq shuda partner ghar bulayein.'
                    : 'Same-day verified partner across Lahore at fair, transparent rates.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onBookService(null, null)}
              className="relative min-h-[46px] px-6 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-[0_6px_20px_rgba(212,175,55,0.28)] whitespace-nowrap shrink-0"
            >
              <span>{isUr ? 'Abhi Book Karo' : 'Book Now'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="relative order-first sm:order-last w-full aspect-[16/9] sm:aspect-auto sm:w-[48%] md:w-[50%] lg:w-[50%] sm:min-h-[240px] lg:min-h-[270px] shrink-0 overflow-hidden bg-[#0B0D13]">
            <ResilientImage
              src={HOME_HERO_BANNER_IMAGE}
              alt={
                isUr
                  ? 'LahoreTask technician ghar mein AC aur tools ke sath'
                  : 'LahoreTask technician repairing AC with professional tools at a Lahore home'
              }
              fallbackTitle="LahoreTask"
              className="w-full h-full object-cover object-top sm:object-[72%_20%]"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0F1422] via-transparent to-transparent sm:bg-gradient-to-r sm:from-[#121728] sm:via-[#121728]/20 sm:to-transparent"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D13]/30 via-transparent to-transparent"
              aria-hidden="true"
            />
          </div>
        </div>
      </section>

      {/* 2. THEN: Our 5 Services — Responsive 5-Card Grid */}
      <section id="service-categories-section" aria-label={isUr ? 'Hamari 5 Khidmat' : 'Our 5 Services'}>
        <div className="flex items-baseline justify-between mb-4 sm:mb-5">
          <h2 className="font-display text-xl sm:text-2xl lg:text-[26px] font-extrabold tracking-tight text-white [text-wrap:balance]">
            {isUr ? 'Hamari 5 Khidmat' : 'Our 5 Services'}
          </h2>
          <span className="text-xs sm:text-sm text-[#D4AF37] font-semibold tracking-wide">
            {isUr ? 'Kisi bhi service par tap karein' : 'Tap any service'}
          </span>
        </div>

        {comingSoonNoticeCatId && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 rounded-xl bg-[#131620] border border-[#D4AF37]/45 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-[#F4E4B0] shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span className="font-semibold">
                {(() => {
                  const cat = SERVICE_CATEGORIES.find((c) => c.id === comingSoonNoticeCatId);
                  const catName = cat ? (isUr ? cat.romanTitle : cat.name) : '';
                  return catName ? `${catName} — ${comingSoonMessageText}` : comingSoonMessageText;
                })()}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setComingSoonNoticeCatId(null)}
              className="text-xs font-bold text-slate-300 hover:text-white cursor-pointer shrink-0"
            >
              {isUr ? 'Theek Hai' : 'OK'}
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 lg:flex lg:flex-wrap lg:justify-center gap-3.5 sm:gap-5">
          {SERVICE_CATEGORIES.map((category, idx) => {
            const title = isUr ? category.romanTitle : category.name;
            const subtitle = isUr ? category.romanTagline : category.tagline;
            const isFifthCard = idx === SERVICE_CATEGORIES.length - 1;
            const isHandymanCard = category.id === 'handyman';
            const isComingSoon = isComingSoonCategory(category.id);
            const showInlineNote = isComingSoon && comingSoonNoticeCatId === category.id;
            return (
              <button
                key={category.id}
                type="button"
                aria-disabled={isComingSoon || undefined}
                onClick={() => {
                  if (isComingSoon) {
                    showComingSoonNotice(category.id);
                    return;
                  }
                  setComingSoonNoticeCatId(null);
                  onSelectCategory(category.id);
                }}
                className={`group text-left bg-[#0B0D13] rounded-2xl border overflow-hidden flex flex-col justify-between transition-all shadow-[0_10px_28px_rgba(0,0,0,0.4)] cursor-pointer w-full lg:w-[calc((100%-2.5rem)/3)] ${
                  isComingSoon
                    ? 'border-[#D4AF37]/20 hover:border-[#D4AF37]/40 opacity-90'
                    : 'border-[#D4AF37]/25 hover:border-[#D4AF37]/75 hover:shadow-[0_14px_32px_rgba(212,175,55,0.14)] active:scale-[0.99]'
                } ${isFifthCard ? 'col-span-2 lg:col-span-1' : ''}`}
              >
                <div className="w-full">
                  <div
                    className={`relative w-full overflow-hidden bg-[#131620] ${
                      isFifthCard ? 'aspect-[16/9] sm:aspect-[16/10]' : 'aspect-[16/10]'
                    }`}
                  >
                    <ResilientImage
                      src={category.image}
                      alt={title}
                      fallbackTitle={title}
                      className={`w-full h-full object-cover transition-transform duration-300 ${
                        isComingSoon ? 'grayscale-[35%] opacity-70' : 'group-hover:scale-[1.03]'
                      } ${isHandymanCard ? 'object-top' : ''}`}
                    />
                    <div
                      className="absolute inset-0 bg-gradient-to-t from-[#0B0D13] via-[#0B0D13]/45 to-transparent"
                      aria-hidden="true"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 left-2.5 rounded-lg bg-[#09090B]/85 border border-[#D4AF37]/45 px-2 py-0.5 text-[11px] font-extrabold text-[#F4E4B0] tabular-nums tracking-wider backdrop-blur-sm"
                    >
                      {category.index}
                    </span>
                    {isComingSoon && (
                      <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-lg bg-[#09090B]/90 border border-[#D4AF37]/70 px-2.5 py-1 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide text-[#F4E4B0] backdrop-blur-sm shadow-md">
                        <Clock className="w-3 h-3 text-[#D4AF37] shrink-0" />
                        <span>{comingSoonBadgeText}</span>
                      </span>
                    )}
                  </div>

                  <div className="px-4 pt-4 pb-3.5 sm:px-5 sm:pt-5 sm:pb-4">
                    <h3
                      className={`font-display text-sm sm:text-lg font-bold leading-tight transition-colors ${
                        isComingSoon
                          ? 'text-slate-100'
                          : 'text-white group-hover:text-[#F4E4B0]'
                      }`}
                    >
                      {title}
                    </h3>
                    <p className="text-[11px] sm:text-xs text-slate-300 mt-1 truncate">
                      {showInlineNote ? comingSoonMessageText : subtitle}
                    </p>
                  </div>
                </div>

                <div className="w-full px-4 sm:px-5 py-3.5 border-t border-white/10 flex items-center justify-between gap-1 text-xs sm:text-sm">
                  {isComingSoon ? (
                    <>
                      <span className="text-[#F4E4B0]/90 font-bold">
                        {comingSoonBadgeText}
                      </span>
                      <Clock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    </>
                  ) : (
                    <>
                      <span className="text-[#F4E4B0] font-bold tabular-nums">
                        {isUr
                          ? `${formatPKR(category.startingPrice)} Se Shuru`
                          : `From ${formatPKR(category.startingPrice)}`}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. THEN: Join as Partner + compact Partner Login link */}
      <section
        aria-label={isUr ? 'Partner Banein' : 'Join as Partner'}
        className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 px-4 py-3.5 sm:px-6 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
      >
        <div className="flex items-center gap-2.5">
          <Briefcase className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <p className="text-xs sm:text-sm font-medium text-slate-200">
            {isUr
              ? 'LahoreTask ke sath kaam karna chahte hain?'
              : 'Want to work with LahoreTask in Lahore?'}
          </p>
        </div>

        <div className={`grid ${!user && onOpenPartnerLogin ? 'grid-cols-2' : 'grid-cols-1'} gap-3 w-full sm:w-auto shrink-0`}>
          <button
            type="button"
            onClick={onOpenProviderRegistration}
            className="min-h-[48px] px-4 sm:px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
          >
            <span>{isUr ? 'Partner Banein' : 'Join as Partner'}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
          {!user && onOpenPartnerLogin && (
            <button
              type="button"
              onClick={onOpenPartnerLogin}
              className="min-h-[48px] px-4 sm:px-5 py-3 rounded-xl bg-[#131620] hover:bg-[#1E2333] active:scale-[0.98] border border-[#D4AF37]/60 text-[#F4E4B0] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
            >
              <span>{isUr ? 'Partner Login' : 'Partner Login'}</span>
            </button>
          )}
        </div>
      </section>

      {/* 4. THEN: Trust Badges */}
      <section aria-label={isUr ? 'Bharose Ki Zamanat' : 'Trust Guarantees'} className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5 shadow-[0_0_24px_rgba(212,175,55,0.12),0_6px_18px_rgba(0,0,0,0.35)] hover:shadow-[0_0_28px_rgba(212,175,55,0.2)] transition-shadow">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-emerald-950/80 border border-emerald-500/40 flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(16,185,129,0.16)]">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'Verified Partners' : 'Verified Partners'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'CNIC verified partners' : 'CNIC checked partners'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5 shadow-[0_0_24px_rgba(212,175,55,0.12),0_6px_18px_rgba(0,0,0,0.35)] hover:shadow-[0_0_28px_rgba(212,175,55,0.2)] transition-shadow">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(212,175,55,0.18)]">
            <Award className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-[10px] min-[400px]:text-[11px] sm:text-sm font-bold text-white leading-tight break-words">
              {isUr ? 'Tay Shuda Qeemat' : 'Fair & Transparent Rates'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'Koi chhupi fees nahi' : 'Clear upfront rates'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5 shadow-[0_0_24px_rgba(212,175,55,0.12),0_6px_18px_rgba(0,0,0,0.35)] hover:shadow-[0_0_28px_rgba(212,175,55,0.2)] transition-shadow">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(212,175,55,0.18)]">
            <Lock className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'Paisa Mehfooz' : 'Money Safe'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'Asaan aur mehfooz adayegi' : 'JazzCash & EasyPaisa'}
            </p>
          </div>
        </div>
      </section>

      {/* Quick navigation strip to separate Workers, About, and Contact pages */}
      <div className="pt-1 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>{serviceAreasText}</span>
        </span>
        <div className="flex items-center gap-4 font-semibold text-[#F4E4B0]">
          <button
            type="button"
            onClick={() => onChangePublicPage('workers')}
            className="hover:text-white underline underline-offset-4 cursor-pointer"
          >
            {isUr ? 'Partner' : 'Partners'}
          </button>
          <button
            type="button"
            onClick={() => onChangePublicPage('about')}
            className="hover:text-white underline underline-offset-4 cursor-pointer"
          >
            {isUr ? 'Taaruf' : 'About'}
          </button>
          <button
            type="button"
            onClick={() => onChangePublicPage('contact')}
            className="hover:text-white underline underline-offset-4 cursor-pointer"
          >
            {isUr ? 'Rabta' : 'Contact'}
          </button>
          <button
            type="button"
            onClick={() => onOpenPrivacyPolicy('privacy')}
            className="hover:text-white underline underline-offset-4 cursor-pointer"
          >
            {isUr ? 'Raazdari Policy' : 'Privacy Policy'}
          </button>
          <button
            type="button"
            onClick={() => onOpenPrivacyPolicy('terms')}
            className="hover:text-white underline underline-offset-4 cursor-pointer"
          >
            Terms
          </button>
          <button
            type="button"
            onClick={() => onOpenPrivacyPolicy('refund')}
            className="hover:text-white underline underline-offset-4 cursor-pointer"
          >
            Refund
          </button>
        </div>
      </div>
    </div>
  );
};

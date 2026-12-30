import React from 'react';
import {
  ArrowLeft,
  Briefcase,
  CalendarCheck,
  Home,
  LogOut,
  User,
} from 'lucide-react';
import { AppTab, LanguageMode, UserProfile } from '../types';
import { BrandLogo } from './BrandLogo';

export type PublicSectionTarget =
  | 'top'
  | 'service-categories-section'
  | 'workers-section'
  | 'about-section'
  | 'contact-section';

export type PublicPage = 'home' | 'workers' | 'about' | 'contact';

interface NavigationProps {
  activeTab: AppTab;
  activePublicPage?: PublicPage;
  language: LanguageMode;
  onChangeLanguage: (lang: LanguageMode) => void;
  onSelectTab: (tab: AppTab) => void;
  onNavigateSection: (section: PublicSectionTarget) => void;
  onOpenSignIn: (targetTabAfterLogin?: AppTab) => void;
  selectedCategoryTitle: string | null;
  onClearCategory: () => void;
  onQuickBook: () => void;
  onSignOut?: () => Promise<void>;
  user: UserProfile | null;
  upcomingCount: number;
  actionRequiredCount?: number;
  newOffersCount?: number;
  workerActionCount?: number;
  isPartner?: boolean;
  onOpenPartnerJobs?: () => void;
}

export const TopBar: React.FC<NavigationProps> = ({
  activeTab,
  activePublicPage = 'home',
  language,
  onChangeLanguage,
  onSelectTab,
  onNavigateSection,
  onOpenSignIn,
  selectedCategoryTitle,
  onClearCategory,
  onQuickBook,
  onSignOut,
  user,
  upcomingCount,
  actionRequiredCount = 0,
  newOffersCount = 0,
  workerActionCount = 0,
  isPartner = false,
  onOpenPartnerJobs,
}) => {
  const isUr = language === 'ur';

  const navBtnClass = (isActive: boolean) =>
    `min-h-[36px] sm:min-h-[38px] px-[3px] min-[400px]:px-1 sm:px-2.5 lg:px-3 py-1.5 rounded-md sm:rounded-lg text-[9.5px] min-[400px]:text-[10.5px] sm:text-[13.5px] lg:text-[14.5px] tracking-[-0.02em] sm:tracking-normal font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
      isActive
        ? 'text-[#F4E4B0] border-[#D4AF37] bg-[#D4AF37]/10'
        : 'text-slate-200 border-transparent hover:text-[#F4E4B0] hover:bg-white/5'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-[#06070A]/96 backdrop-blur-md border-b border-[#D4AF37]/80 shadow-[0_2px_20px_rgba(212,175,55,0.12)]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-10">
        {/* Line 1: Clean Brand Lockup Header (Logo left, Title + Tagline middle, Sign Out / Action right) */}
        <div className="min-h-[68px] sm:min-h-[76px] py-2 sm:py-2.5 flex items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-1.5 shrink-0">
            {activeTab === 'home' && selectedCategoryTitle && (
              <button
                type="button"
                onClick={onClearCategory}
                aria-label={isUr ? 'Khidmat par wapis jayein' : 'Back to services'}
                className="min-h-[40px] min-w-[32px] -ml-1 flex items-center justify-center text-[#D4AF37] hover:text-[#F4E4B0] cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigateSection('top')}
              aria-label={isUr ? 'LahoreTask Ghar' : 'LahoreTask Home'}
              className="flex items-center cursor-pointer rounded-full focus:outline-none"
            >
              <BrandLogo
                size="sm"
                className="sm:w-10 sm:h-10 shadow-[0_0_24px_rgba(212,175,55,0.22)] rounded-full"
              />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigateSection('top')}
            className="flex-1 min-w-0 text-left cursor-pointer group focus:outline-none"
          >
            <span className="block font-display text-[15px] min-[400px]:text-base sm:text-xl leading-tight font-extrabold tracking-wide text-[#D4AF37] group-hover:text-[#F4E4B0] transition-colors whitespace-nowrap">
              LahoreTask
            </span>
            <span className="block text-[9.5px] min-[400px]:text-[10.5px] sm:text-xs leading-snug font-medium tracking-[0.01em] sm:tracking-wide text-[#F4E4B0]/85 group-hover:text-[#F4E4B0] transition-colors whitespace-nowrap truncate mt-0.5">
              {isUr ? 'LahoreTask Bulao, Pareshani Bhagao!' : 'Call LahoreTask, Stress Gone!'}
            </span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onQuickBook}
              className="hidden sm:inline-flex min-h-[38px] sm:min-h-[40px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-extrabold text-[#09090B] bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] rounded-xl transition-all items-center whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_24px_rgba(212,175,55,0.3)]"
            >
              <span>{isUr ? 'Abhi Book Karo' : 'Book Now'}</span>
            </button>

            {!user && (
              <button
                type="button"
                onClick={() => onOpenSignIn()}
                className="min-h-[38px] sm:min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-[#D4AF37] sm:bg-[#131620] hover:bg-[#E5C76B] sm:hover:bg-[#1A1F2E] border border-[#D4AF37] text-[#09090B] sm:text-[#F4E4B0] text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-[0_0_20px_rgba(212,175,55,0.22)] transition-colors"
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span>{isUr ? 'Login' : 'Login'}</span>
              </button>
            )}

            {user && onSignOut && (
              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <button
                  type="button"
                  data-testid="topbar-user-name"
                  title={user.fullName || user.email || (isUr ? 'Khata' : 'Account')}
                  aria-label={user.fullName || (isUr ? 'Khata' : 'Account')}
                  onClick={() => onSelectTab('profile')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] sm:min-w-0 sm:px-3 py-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/35 hover:border-[#D4AF37]/65 text-[11px] sm:text-xs font-bold text-[#F4E4B0] sm:max-w-[220px] cursor-pointer transition-colors"
                >
                  <User className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#D4AF37] shrink-0" />
                  <span className="hidden sm:inline whitespace-nowrap truncate">
                    {user.fullName || (isUr ? 'Khata' : 'Account')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  aria-label={isUr ? 'Logout Karein' : 'Sign Out'}
                  className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{isUr ? 'Logout Karein' : 'Sign Out'}</span>
                  <span className="hidden sm:inline">{isUr ? 'Logout Karein' : 'Sign Out'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Line 2: All 8 Controls in ONE Single Horizontal Line (Fit Fully on Mobile, Scroll Backup) */}
        <nav
          aria-label="Primary"
          className="border-t border-[#D4AF37]/20 -mx-2 px-2 sm:mx-0 sm:px-0 py-1.5 sm:py-2 flex items-center justify-between sm:justify-start flex-nowrap gap-[2px] sm:gap-1.5 lg:gap-3 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            onClick={() => onNavigateSection('service-categories-section')}
            className={navBtnClass(activeTab === 'home' && activePublicPage === 'home')}
          >
            {isUr ? 'Khidmat' : 'Services'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('workers-section')}
            className={navBtnClass(activeTab === 'home' && activePublicPage === 'workers')}
          >
            {isUr ? 'Partner' : 'Partners'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('about-section')}
            className={navBtnClass(activeTab === 'home' && activePublicPage === 'about')}
          >
            {isUr ? 'Taaruf' : 'About'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('contact-section')}
            className={navBtnClass(activeTab === 'home' && activePublicPage === 'contact')}
          >
            {isUr ? 'Rabta' : 'Contact'}
          </button>
          {user && isPartner && onOpenPartnerJobs && (
            <button
              type="button"
              onClick={() => onOpenPartnerJobs()}
              className="hidden md:inline-flex min-h-[38px] px-2.5 lg:px-3 py-1.5 rounded-lg text-[13.5px] lg:text-[14.5px] font-bold items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border border-[#D4AF37]/45 bg-[#D4AF37]/10 text-[#F4E4B0] hover:bg-[#D4AF37]/20 hover:text-white transition-colors"
            >
              <Briefcase className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>{isUr ? 'Kaam' : 'Jobs'}</span>
              {workerActionCount > 0 && (
                <span
                  data-testid="topbar-worker-jobs-badge"
                  className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-emerald-500 text-[#06130E] text-[10px] font-extrabold leading-none inline-flex items-center justify-center tabular-nums shadow-sm"
                >
                  {workerActionCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => (user ? onSelectTab('bookings') : onOpenSignIn('bookings'))}
            className={`${navBtnClass(Boolean(user) && activeTab === 'bookings')} inline-flex items-center gap-1`}
          >
            <span>{isUr ? 'Booking' : 'Bookings'}</span>
            {user && newOffersCount > 0 ? (
              <span
                data-testid="topbar-bookings-new-offers-badge"
                aria-label={
                  isUr
                    ? `${newOffersCount} nayi offer`
                    : `${newOffersCount} new ${newOffersCount === 1 ? 'offer' : 'offers'}`
                }
                className="h-[18px] px-1.5 rounded-full bg-emerald-600 text-white text-[9px] sm:text-[10px] font-extrabold leading-none inline-flex items-center justify-center gap-0.5 tabular-nums shadow-sm whitespace-nowrap"
              >
                <span>{newOffersCount}</span>
                <span className="hidden sm:inline">
                  {isUr ? 'Nayi Offer' : newOffersCount === 1 ? 'New Offer' : 'New Offers'}
                </span>
              </span>
            ) : user && actionRequiredCount > 0 ? (
              <span
                data-testid="topbar-bookings-action-badge"
                aria-label={
                  isUr
                    ? `${actionRequiredCount} ahem karwai baqi`
                    : `${actionRequiredCount} pending actions`
                }
                className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-red-600 text-white text-[9px] sm:text-[10px] font-extrabold leading-none inline-flex items-center justify-center tabular-nums shadow-sm"
              >
                {actionRequiredCount}
              </span>
            ) : (
              user && upcomingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#D4AF37] text-[#09090B] text-[9px] sm:text-[10px] font-extrabold leading-none tabular-nums">
                  {upcomingCount}
                </span>
              )
            )}
          </button>
          <button
            type="button"
            onClick={() => (user ? onSelectTab('profile') : onOpenSignIn())}
            className={navBtnClass(Boolean(user) && activeTab === 'profile')}
          >
            {isUr ? 'Khata' : 'Profile'}
          </button>

          <span
            className="hidden sm:block h-5 w-px bg-[#D4AF37]/30 mx-1 shrink-0 md:ml-auto"
            aria-hidden="true"
          />

          <button
            type="button"
            onClick={() => onChangeLanguage('en')}
            className={`min-h-[32px] sm:min-h-[36px] px-1.5 min-[400px]:px-2 sm:px-3 py-1 sm:py-1.5 rounded-md sm:rounded-lg text-[9.5px] min-[400px]:text-[10.5px] sm:text-[13px] lg:text-[14px] tracking-[-0.02em] sm:tracking-normal font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
              language === 'en'
                ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                : 'bg-[#12141C] border-[#D4AF37]/35 text-slate-200 hover:text-white hover:border-[#D4AF37]'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => onChangeLanguage('ur')}
            className={`min-h-[32px] sm:min-h-[36px] px-1.5 min-[400px]:px-2 sm:px-3 py-1 sm:py-1.5 rounded-md sm:rounded-lg text-[9.5px] min-[400px]:text-[10.5px] sm:text-[13px] lg:text-[14px] tracking-[-0.02em] sm:tracking-normal font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
              language === 'ur'
                ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                : 'bg-[#12141C] border-[#D4AF37]/35 text-slate-200 hover:text-white hover:border-[#D4AF37]'
            }`}
          >
            Urdu
          </button>
        </nav>
      </div>
    </header>
  );
};

interface BottomTabBarProps {
  activeTab: AppTab;
  activePublicPage?: PublicPage;
  language?: LanguageMode;
  user: UserProfile | null;
  isLoginView?: boolean;
  isPartner?: boolean;
  isPartnerJobsActive?: boolean;
  onOpenPartnerJobs?: () => void;
  onSelectTab: (tab: AppTab) => void;
  onNavigateSection: (section: PublicSectionTarget) => void;
  onOpenSignIn: (targetTabAfterLogin?: AppTab) => void;
  onClearCategory: () => void;
  onExitLogin?: () => void;
  upcomingCount: number;
  actionRequiredCount?: number;
  newOffersCount?: number;
  workerActionCount?: number;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeTab,
  activePublicPage: _activePublicPage = 'home',
  language = 'en',
  user,
  isLoginView = false,
  isPartner = false,
  isPartnerJobsActive = false,
  onOpenPartnerJobs,
  onSelectTab,
  onNavigateSection: _onNavigateSection,
  onOpenSignIn,
  onClearCategory,
  onExitLogin,
  upcomingCount,
  actionRequiredCount = 0,
  newOffersCount = 0,
  workerActionCount = 0,
}) => {
  const isUr = language === 'ur';
  const showPartnerJobs = Boolean((isPartner || isPartnerJobsActive) && (onOpenPartnerJobs || isPartnerJobsActive));
  const isHomeActive = !user
    ? !isLoginView && !isPartnerJobsActive
    : !isPartnerJobsActive && activeTab === 'home';
  const isJobsActive = isPartnerJobsActive;
  const isBookingsActive = Boolean(user) && !isPartnerJobsActive && activeTab === 'bookings';
  const isProfileActive = !user
    ? isLoginView && !isPartnerJobsActive
    : !isPartnerJobsActive && activeTab === 'profile';

  const handleHomeClick = () => {
    if (!user) {
      onExitLogin?.();
    }
    onClearCategory();
    onSelectTab('home');
  };

  const handleJobsClick = () => {
    if (onOpenPartnerJobs) {
      onOpenPartnerJobs();
      return;
    }
    if (!user) {
      onOpenSignIn();
      return;
    }
    onSelectTab('bookings');
  };

  const handleBookingsClick = () => {
    if (!user) {
      onOpenSignIn('bookings');
      return;
    }
    onSelectTab('bookings');
  };

  const handleProfileClick = () => {
    if (!user) {
      onOpenSignIn();
      return;
    }
    onSelectTab('profile');
  };

  return (
    <nav
      aria-label="Bottom Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B0D13]/95 backdrop-blur-md border-t border-[#D4AF37]/25 pb-safe"
    >
      <div className={`grid ${showPartnerJobs ? 'grid-cols-4' : 'grid-cols-3'} h-16 items-center`}>
        <button
          type="button"
          onClick={handleHomeClick}
          className={`min-h-[48px] flex flex-col items-center justify-center cursor-pointer transition-colors ${
            isHomeActive ? 'text-[#D4AF37]' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Home className={`w-5 h-5 ${isHomeActive ? 'stroke-[2.25]' : ''}`} />
          <span className="text-[10.5px] mt-0.5 tracking-tight font-bold">
            {isUr ? 'Ghar' : 'Home'}
          </span>
        </button>

        {showPartnerJobs && (
          <button
            type="button"
            onClick={handleJobsClick}
            data-testid="bottomnav-worker-jobs-tab"
            className={`min-h-[48px] relative flex flex-col items-center justify-center cursor-pointer transition-colors ${
              isJobsActive ? 'text-[#D4AF37]' : 'text-slate-300 hover:text-white'
            }`}
          >
            <div className="relative">
              <Briefcase className={`w-5 h-5 ${isJobsActive ? 'stroke-[2.25]' : ''}`} />
              {user && workerActionCount > 0 && (
                <span
                  data-testid="bottomnav-worker-jobs-badge"
                  aria-label={
                    isUr
                      ? `${workerActionCount} confirm kaam`
                      : `${workerActionCount} jobs needing action`
                  }
                  className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-emerald-500 text-[#06130E] text-[9px] font-extrabold leading-none flex items-center justify-center tabular-nums shadow"
                >
                  {workerActionCount}
                </span>
              )}
            </div>
            <span className="text-[10.5px] mt-0.5 tracking-tight font-bold">
              {isUr ? 'Kaam' : 'Jobs'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={handleBookingsClick}
          className={`min-h-[48px] relative flex flex-col items-center justify-center cursor-pointer transition-colors ${
            isBookingsActive ? 'text-[#D4AF37]' : 'text-slate-300 hover:text-white'
          }`}
        >
          <div className="relative">
            <CalendarCheck
              className={`w-5 h-5 ${isBookingsActive ? 'stroke-[2.25]' : ''}`}
            />
            {user && newOffersCount > 0 ? (
              <span
                data-testid="bottomnav-bookings-new-offers-badge"
                aria-label={
                  isUr
                    ? `${newOffersCount} nayi offer`
                    : `${newOffersCount} new ${newOffersCount === 1 ? 'offer' : 'offers'}`
                }
                className="absolute -top-2 left-3 px-1.5 h-[16px] rounded-full bg-emerald-600 text-white text-[8.5px] font-extrabold flex items-center justify-center tabular-nums shadow-sm whitespace-nowrap"
              >
                {newOffersCount} {isUr ? 'Nayi Offer' : 'New Offer'}
              </span>
            ) : user && actionRequiredCount > 0 ? (
              <span
                data-testid="bottomnav-bookings-action-badge"
                aria-label={
                  isUr
                    ? `${actionRequiredCount} ahem karwai baqi`
                    : `${actionRequiredCount} pending actions`
                }
                className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10.5px] font-extrabold flex items-center justify-center tabular-nums shadow-sm"
              >
                {actionRequiredCount}
              </span>
            ) : (
              user && upcomingCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D4AF37] text-[#09090B] text-[10.5px] font-bold flex items-center justify-center tabular-nums">
                  {upcomingCount}
                </span>
              )
            )}
          </div>
          <span className="text-[10.5px] mt-0.5 tracking-tight font-bold">
            {isUr ? 'Booking' : 'Bookings'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleProfileClick}
          className={`min-h-[48px] flex flex-col items-center justify-center cursor-pointer transition-colors ${
            isProfileActive ? 'text-[#D4AF37]' : 'text-slate-300 hover:text-white'
          }`}
        >
          <User className={`w-5 h-5 ${isProfileActive ? 'stroke-[2.25]' : ''}`} />
          <span className="text-[10.5px] mt-0.5 tracking-tight font-bold">
            {isUr ? 'Khata' : 'Profile'}
          </span>
        </button>
      </div>
    </nav>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  Clock,
  Crown,
  Gem,
  Lock,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  buildOfficialWhatsappSupportUrl,
  DEFAULT_RENTAL_PLATFORM_CONFIG,
  subscribeCustomerKyc,
  subscribeCustomerRentalOrders,
  subscribeRentalItemsCatalogue,
  subscribeRentalPlatformConfig,
} from '../../services/rentalService';
import { LanguageMode, UserProfile } from '../../types';
import {
  CustomerKyc,
  JEWELLERY_MANDATORY_LABEL,
  RENTAL_DURATION_HOURS,
  RENTAL_INITIAL_INVENTORY_LIMIT,
  RENTAL_SUBCATEGORY_PRICING,
  RentalItem,
  RentalOrder,
  RentalOrderType,
  RentalPlatformConfig,
  RentalSubCategory,
} from '../../types/rental';
import { ResilientImage } from '../ResilientImage';
import { CustomerKycModal } from './CustomerKycModal';
import { CustomerRentalOrdersModal } from './CustomerRentalOrdersModal';
import { RentalCheckoutModal } from './RentalCheckoutModal';
import { RentalDigitalAgreementModal } from './RentalDigitalAgreementModal';
import { RentalItemDetailModal } from './RentalItemDetailModal';
import { RentalWatermarkedPhoto } from './RentalWatermarkedMedia';

interface RentalFolderViewProps {
  user: UserProfile | null;
  language: LanguageMode;
  onBackToHome: () => void;
  onRequireSignIn: () => void;
}

const SUB_CATEGORIES: RentalSubCategory[] = [
  'bridal_dress',
  'groom_dress',
  'bridal_jewellery',
];

interface SampleRentalShowcaseItem {
  id: string;
  index: string;
  subCategory: RentalSubCategory;
  image: string;
  titleEn: string;
  titleUr: string;
  categoryLabelEn: string;
  categoryLabelUr: string;
  subtitleEn: string;
  subtitleUr: string;
  specsEn: string;
  specsUr: string;
}

const SAMPLE_RENTAL_SHOWCASE_ITEMS: SampleRentalShowcaseItem[] = [
  {
    id: 'sample-bridal-dress',
    index: '01',
    subCategory: 'bridal_dress',
    image: '/src/assets/images/sample_bridal_dress_1797537056175.jpg',
    titleEn: 'Bridal Dress',
    titleUr: 'Dulhan Bridal Dress',
    categoryLabelEn: 'Bridal Collection',
    categoryLabelUr: 'Bridal Collection',
    subtitleEn: 'Crimson & antique gold zardozi hand-embellished bridal lehenga.',
    subtitleUr: 'Surkh aur sunehri zardozi kaari wala shahi dulhan lehenga.',
    specsEn: '6 Angles + 360° Video · Verified Couture',
    specsUr: '6 Tasaveer + 360° Video · Tasdeeq Shuda',
  },
  {
    id: 'sample-groom-sherwani',
    index: '02',
    subCategory: 'groom_dress',
    image: '/src/assets/images/sample_groom_sherwani_1797537055992.jpg',
    titleEn: 'Groom Sherwani',
    titleUr: 'Dulha Groom Sherwani',
    categoryLabelEn: 'Groom Collection',
    categoryLabelUr: 'Groom Collection',
    subtitleEn: 'Black & gold jamawar embroidered sherwani with matching silk shawl.',
    subtitleUr: 'Kaali aur sunehri karhai wali jamawar sherwani aur silk shawl.',
    specsEn: '6 Angles + 360° Video · Tailored Fit',
    specsUr: '6 Tasaveer + 360° Video · Tailored Fit',
  },
  {
    id: 'sample-bridal-jewellery',
    index: '03',
    subCategory: 'bridal_jewellery',
    image: '/src/assets/images/sample_bridal_jewellery_1797537056001.jpg',
    titleEn: 'Bridal Jewellery Set',
    titleUr: 'Bridal Jewellery Set',
    categoryLabelEn: '1 Carat Gold Plated Look',
    categoryLabelUr: '1 Carat Gold Plated Look Design',
    subtitleEn: 'Kundan & polki choker set with matching jhumkas and maang tikka.',
    subtitleUr: 'Kundan aur polki choker set jhumkon aur maang tikka ke sath.',
    specsEn: '6 Angles + 360° Video · Gold Plated Look',
    specsUr: '6 Tasaveer + 360° Video · Gold Plated Look',
  },
];

export const RentalFolderView: React.FC<RentalFolderViewProps> = ({
  user,
  language,
  onBackToHome,
  onRequireSignIn,
}) => {
  const isUr = language === 'ur';

  const [activeSubCat, setActiveSubCat] =
    useState<RentalSubCategory>('bridal_dress');
  const [items, setItems] = useState<RentalItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [platformConfig, setPlatformConfig] = useState<RentalPlatformConfig>(
    DEFAULT_RENTAL_PLATFORM_CONFIG
  );
  const [customerKyc, setCustomerKyc] = useState<CustomerKyc | null>(null);
  const [orders, setOrders] = useState<RentalOrder[]>([]);

  const [isKycModalOpen, setIsKycModalOpen] = useState(false);
  const [isOrdersModalOpen, setIsOrdersModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<RentalItem | null>(null);
  const [checkoutDraft, setCheckoutDraft] = useState<{
    item: RentalItem;
    orderType: RentalOrderType;
    jewelleryChecked: boolean;
  } | null>(null);
  const [agreementOrder, setAgreementOrder] = useState<RentalOrder | null>(
    null
  );

  useEffect(() => {
    setItemsLoading(true);
    const unsubItems = subscribeRentalItemsCatalogue(
      (list) => {
        setItems(list);
        setItemsLoading(false);
      },
      () => setItemsLoading(false)
    );
    const unsubCfg = subscribeRentalPlatformConfig(setPlatformConfig);
    return () => {
      unsubItems();
      unsubCfg();
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) {
      setCustomerKyc(null);
      setOrders([]);
      return;
    }
    const unsubKyc = subscribeCustomerKyc(user.id, setCustomerKyc);
    const unsubOrders = subscribeCustomerRentalOrders(user.id, setOrders);
    return () => {
      unsubKyc();
      unsubOrders();
    };
  }, [user?.id]);

  const inventoryLimit =
    platformConfig.maxItemsPerSubCategory || RENTAL_INITIAL_INVENTORY_LIMIT;

  const visibleItems = useMemo(() => {
    return items
      .filter((it) => it.subCategory === activeSubCat)
      .slice(0, inventoryLimit);
  }, [items, activeSubCat, inventoryLimit]);

  const pricingSpec = RENTAL_SUBCATEGORY_PRICING[activeSubCat];
  const isKycVerified = customerKyc?.kycStatus === 'verified';

  const getSubCategoryLabel = (sub: RentalSubCategory) => {
    if (sub === 'bridal_dress') return 'Bridal Dresses - Rent & Sale';
    if (sub === 'groom_dress') return 'Groom Dresses - Rent & Sale';
    return 'Bridal Jewellery - 1 Carat Gold Plated Look (New Design)';
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToHome}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => (user ? setIsKycModalOpen(true) : onRequireSignIn())}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              isKycVerified
                ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-300'
                : 'bg-[#131620] border-[#D4AF37]/45 text-[#F4E4B0]'
            }`}
          >
            {isKycVerified ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <Lock className="w-4 h-4 text-[#D4AF37]" />
            )}
            <span>
              {!user
                ? isUr
                  ? 'Sign In & KYC'
                  : 'Sign In & Verify KYC'
                : isKycVerified
                ? isUr
                  ? 'KYC Tasdeeq Shuda'
                  : 'KYC Verified'
                : customerKyc?.kycStatus === 'pending_verification'
                ? isUr
                  ? 'KYC Review Mein Hai'
                  : 'KYC Pending Review'
                : isUr
                ? 'KYC Mukammal Karein'
                : 'Complete KYC'}
            </span>
          </button>

          {user && (
            <button
              type="button"
              onClick={() => setIsOrdersModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardList className="w-4 h-4" />
              <span>
                {isUr
                  ? `Mere Orders (${orders.length})`
                  : `My Orders (${orders.length})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Folder Hero Header */}
      <section className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/35 p-5 sm:p-7 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1">
              {isUr
                ? '02. In-App Escrow aur KYC Mehfooz'
                : '02. In-App Escrow & KYC Protected'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {isUr
                ? 'Shadi Jora aur Jewellery Kiraya'
                : 'Wedding Dress & Jewellery Rental'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
              {isUr
                ? '3 Din (72 ghante) kiraya ya khareedari, 6 watermark tasaveer + 360° video, aur 100% app escrow hifazat.'
                : 'Rent for 3 days (exact 72 hours) or buy outright. Every listing verified with 6 watermarked photos, 360° video & in-app escrow.'}
            </p>
          </div>

          <a
            href={buildOfficialWhatsappSupportUrl()}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4" />
            <span>
              {isUr
                ? 'Official WhatsApp Madad (9 AM – 9 PM)'
                : 'Official WhatsApp Support (9 AM – 9 PM)'}
            </span>
          </a>
        </div>

        {/* ONLY 3 Sub-Category Tabs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          {SUB_CATEGORIES.map((sub) => {
            const spec = RENTAL_SUBCATEGORY_PRICING[sub];
            const active = activeSubCat === sub;
            return (
              <button
                key={sub}
                type="button"
                onClick={() => setActiveSubCat(sub)}
                className={`p-4 rounded-xl border text-left cursor-pointer transition-all ${
                  active
                    ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37] shadow-[0_8px_24px_rgba(212,175,55,0.25)]'
                    : 'bg-[#131620] text-white border-white/15 hover:border-[#D4AF37]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide inline-flex items-center gap-1.5">
                    {sub === 'bridal_dress' ? (
                      <Crown className="w-4 h-4" />
                    ) : sub === 'groom_dress' ? (
                      <Sparkles className="w-4 h-4" />
                    ) : (
                      <Gem className="w-4 h-4" />
                    )}
                    <span>{getSubCategoryLabel(sub)}</span>
                  </span>
                </div>
                <p
                  className={`mt-2 text-xs font-bold tabular-nums ${
                    active ? 'text-[#09090B]' : 'text-[#F4E4B0]'
                  }`}
                >
                  {formatPKR(spec.rentPrice)} {isUr ? 'Kiraya' : 'Rent'} +{' '}
                  {formatPKR(spec.depositAmount)} {isUr ? 'Deposit' : 'Deposit'} ={' '}
                  {formatPKR(spec.totalUpfront)}
                </p>
                <p
                  className={`mt-0.5 text-[11px] tabular-nums ${
                    active ? 'text-[#09090B]/80' : 'text-slate-400'
                  }`}
                >
                  {isUr ? 'Sale Qeemat' : 'Sale Price'}:{' '}
                  {formatPKR(spec.salePrice)} · Late Fee:{' '}
                  {formatPKR(spec.lateFeePerDay)}/day
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Sub-Category Transparent Breakdown Bar */}
      <section className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
        <div className="space-y-0.5">
          <p className="font-bold text-white">{getSubCategoryLabel(activeSubCat)}</p>
          <p className="text-xs text-slate-300 tabular-nums">
            {isUr
              ? `${RENTAL_DURATION_HOURS} Ghante Kiraya: ${formatPKR(
                  pricingSpec.rentPrice
                )} + Wapisi Deposit: ${formatPKR(
                  pricingSpec.depositAmount
                )} = Kul Upfront: ${formatPKR(pricingSpec.totalUpfront)}`
              : `${RENTAL_DURATION_HOURS}h Rent: ${formatPKR(
                  pricingSpec.rentPrice
                )} + Refundable Deposit: ${formatPKR(
                  pricingSpec.depositAmount
                )} = Total Upfront: ${formatPKR(pricingSpec.totalUpfront)}`}
          </p>
          {activeSubCat === 'bridal_jewellery' && (
            <p className="text-xs font-extrabold text-[#F4E4B0]">
              {JEWELLERY_MANDATORY_LABEL}
            </p>
          )}
        </div>
        <span className="text-xs font-semibold text-slate-400 tabular-nums">
          {isUr
            ? `Dikhaaye ja rahe items: ${visibleItems.length} / ${inventoryLimit}`
            : `Showing ${visibleItems.length} / ${inventoryLimit} items`}
        </span>
      </section>

      {/* Live Approved Catalogue Grid */}
      {itemsLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/20 p-5 animate-pulse space-y-3"
            >
              <div className="aspect-[4/3] bg-[#131620] rounded-xl" />
              <div className="h-4 w-44 bg-[#1A1F2E] rounded" />
              <div className="h-3 w-32 bg-[#131620] rounded" />
            </div>
          ))}
        </div>
      ) : visibleItems.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleItems.map((item) => {
            const itemTitle = isUr ? item.titleRoman : item.titleEn;
            const rentedOut = item.status === 'currently_rented';
            return (
              <article
                key={item.itemId}
                className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 hover:border-[#D4AF37]/70 overflow-hidden flex flex-col justify-between transition-all"
              >
                <div>
                  <div className="relative aspect-[16/10] w-full">
                    <RentalWatermarkedPhoto
                      src={item.photos.front}
                      alt={itemTitle}
                      badgeText={rentedOut ? (isUr ? 'Rent Par Hai' : 'Currently Rented') : '6 Photos + Video'}
                      onClick={() => setSelectedItem(item)}
                    />
                  </div>
                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-white leading-snug">
                        {itemTitle}
                      </h3>
                      <span className="text-sm font-extrabold text-[#F4E4B0] tabular-nums shrink-0">
                        {formatPKR(item.totalUpfront)}
                      </span>
                    </div>

                    {item.subCategory === 'bridal_jewellery' && (
                      <p className="text-[11px] font-extrabold text-[#F4E4B0] bg-[#D4AF37]/10 border border-[#D4AF37]/35 rounded-md px-2 py-1 inline-block">
                        {JEWELLERY_MANDATORY_LABEL}
                      </p>
                    )}

                    <p className="text-xs text-slate-300 tabular-nums">
                      {formatPKR(item.rentPrice)} {isUr ? 'Kiraya (3 Din)' : 'Rent (3d)'} +{' '}
                      {formatPKR(item.depositAmount)} {isUr ? 'Deposit' : 'Deposit'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>Size: {item.size}</span>
                      <span>·</span>
                      <span>{item.color}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#D4AF37]" />
                        {item.deliveryEstimate}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                    {isUr ? 'Sale' : 'Sale'}: {formatPKR(item.salePrice)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>
                      {isUr ? '6 Photos aur Video Dekhein' : 'View Details & Video'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Sample Listing Cards Showcase (No Rent Price or Deposit Shown) */}
      <section aria-label={isUr ? 'Sample Collection Preview' : 'Sample Collection Showcase'} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#F4E4B0]">
              {isUr
                ? 'Sample Collection — Jald Aa Raha Hai'
                : 'Sample Collection — Coming Soon'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isUr
                ? 'Verified Shop Partners ki asli listings manzoori ke baad yahan shamil hongi.'
                : 'Preview of our 3 luxury wedding collections while verified partner listings onboard.'}
            </p>
          </div>
          {!isKycVerified && (
            <button
              type="button"
              onClick={() => (user ? setIsKycModalOpen(true) : onRequireSignIn())}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#131620] hover:bg-[#1B2030] border border-[#D4AF37]/45 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <UserCheck className="w-4 h-4 text-[#D4AF37]" />
              <span>
                {isUr
                  ? 'Customer KYC Mukammal Karein'
                  : 'Complete Customer KYC'}
              </span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {SAMPLE_RENTAL_SHOWCASE_ITEMS.map((sample) => {
            const sampleTitle = isUr ? sample.titleUr : sample.titleEn;
            const sampleCategory = isUr ? sample.categoryLabelUr : sample.categoryLabelEn;
            const sampleSubtitle = isUr ? sample.subtitleUr : sample.subtitleEn;
            const sampleSpecs = isUr ? sample.specsUr : sample.specsEn;
            const isSelectedCategory = activeSubCat === sample.subCategory;

            return (
              <article
                key={sample.id}
                className={`rounded-2xl bg-[#0B0D13] border overflow-hidden flex flex-col justify-between transition-all ${
                  isSelectedCategory
                    ? 'border-[#D4AF37] shadow-[0_12px_32px_rgba(212,175,55,0.16)]'
                    : 'border-[#D4AF37]/30 hover:border-[#D4AF37]/75'
                }`}
              >
                <div>
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#131620]">
                    <ResilientImage
                      src={sample.image}
                      alt={`${sampleTitle} — SAMPLE - Coming Soon`}
                      fallbackTitle={sampleTitle}
                      className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D13] via-black/35 to-black/15"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                      <span className="px-3.5 py-1.5 rounded-lg bg-black/80 border border-[#D4AF37]/75 text-xs sm:text-sm font-extrabold tracking-wide text-[#F4E4B0] shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-xs text-center">
                        SAMPLE - Coming Soon
                      </span>
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 space-y-2">
                    <p className="text-xs font-semibold text-[#D4AF37]">
                      {sample.index}. {sampleCategory}
                    </p>
                    <h3 className="font-display text-lg font-bold text-white leading-snug">
                      {sampleTitle}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {sampleSubtitle}
                    </p>
                    <p className="text-[11px] text-slate-400 pt-1">
                      {sampleSpecs}
                    </p>
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3.5 border-t border-white/10 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#F4E4B0]">
                    {isUr ? 'Sample Preview' : 'Sample Preview'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubCat(sample.subCategory);
                    }}
                    className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      isSelectedCategory
                        ? 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B]'
                        : 'bg-[#131620] hover:bg-[#1B2030] border border-[#D4AF37]/50 text-[#F4E4B0]'
                    }`}
                  >
                    <span>
                      {isSelectedCategory
                        ? isUr
                          ? 'Muntakhab Category'
                          : 'Selected Category'
                        : isUr
                        ? 'Category Dekhein'
                        : 'View Category'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Existing Bottom Trust Badges Style */}
      <section
        aria-label={isUr ? 'Bharose Ki Zamanat' : 'Trust Guarantees'}
        className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-2"
      >
        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-950/80 border border-emerald-500/40 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'Tasdeeq Shuda Partner' : 'Verified Partners'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'CNIC & Video tasdeeq shuda' : 'CNIC & Video verified'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-[10px] min-[400px]:text-[11px] sm:text-sm font-bold text-white leading-tight break-words">
              {isUr ? 'Tay Shuda Qeemat' : 'Fair & Transparent Rates'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'Rent aur Deposit saaf likha' : 'Clear Rent & Deposit'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'Paisa Mehfooz' : 'Money Safe'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'In-App Escrow Hifazat' : 'In-App Escrow Protection'}
            </p>
          </div>
        </div>
      </section>

      {selectedItem && (
        <RentalItemDetailModal
          item={selectedItem}
          user={user}
          customerKyc={customerKyc}
          language={language}
          onClose={() => setSelectedItem(null)}
          onRequireSignIn={() => {
            setSelectedItem(null);
            onRequireSignIn();
          }}
          onOpenKycModal={() => {
            setIsKycModalOpen(true);
          }}
          onProceedToCheckout={(item, orderType, jewelleryChecked) => {
            setSelectedItem(null);
            setCheckoutDraft({ item, orderType, jewelleryChecked });
          }}
        />
      )}

      {user && isKycModalOpen && (
        <CustomerKycModal
          isOpen={isKycModalOpen}
          user={user}
          existingKyc={customerKyc}
          language={language}
          onClose={() => setIsKycModalOpen(false)}
        />
      )}

      {user && checkoutDraft && (
        <RentalCheckoutModal
          isOpen={Boolean(checkoutDraft)}
          item={checkoutDraft.item}
          user={user}
          customerKyc={customerKyc}
          initialOrderType={checkoutDraft.orderType}
          initialJewelleryChecked={checkoutDraft.jewelleryChecked}
          language={language}
          onClose={() => setCheckoutDraft(null)}
          onOpenKycModal={() => setIsKycModalOpen(true)}
          onOrderCreated={(newOrder) => {
            setCheckoutDraft(null);
            setAgreementOrder(newOrder);
          }}
        />
      )}

      {user && (
        <CustomerRentalOrdersModal
          isOpen={isOrdersModalOpen}
          orders={orders}
          language={language}
          onClose={() => setIsOrdersModalOpen(false)}
          onViewAgreement={(order) => setAgreementOrder(order)}
        />
      )}

      <RentalDigitalAgreementModal
        order={agreementOrder}
        language={language}
        onClose={() => setAgreementOrder(null)}
      />
    </div>
  );
};

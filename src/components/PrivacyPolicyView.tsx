import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  FileText,
  Globe,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

export type PolicySectionId = 'all' | 'terms' | 'refund' | 'rental' | 'privacy';

export function getPolicySectionFromLocation(
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '/',
  hash: string = typeof window !== 'undefined' ? window.location.hash : ''
): PolicySectionId | null {
  const cleanPath = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const cleanHash = hash.toLowerCase().replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '');

  const matchValue = (val: string): PolicySectionId | null => {
    if (val === 'privacy' || val === 'privacy-policy') return 'privacy';
    if (val === 'terms' || val === 'terms-of-service' || val === 'tos') return 'terms';
    if (val === 'refund' || val === 'refund-policy' || val === 'payment') return 'refund';
    if (val === 'rental' || val === 'rental-policy' || val === 'deposit') return 'rental';
    if (val === 'policy' || val === 'policies') return 'all';
    return null;
  };

  return matchValue(cleanHash) ?? matchValue(cleanPath.replace(/^\//, ''));
}

export function getPolicyPathForSection(section: PolicySectionId): string {
  if (section === 'terms') return '/terms';
  if (section === 'refund') return '/refund';
  if (section === 'rental') return '/refund#rental';
  if (section === 'all') return '/privacy';
  return '/privacy';
}

interface PrivacyPolicyViewProps {
  onBack: () => void;
  language?: LanguageMode;
  initialSection?: PolicySectionId;
  onSelectSection?: (section: PolicySectionId) => void;
  onChangeLanguage?: (lang: LanguageMode) => void;
}

const SECTION_ELEMENT_IDS: Record<Exclude<PolicySectionId, 'all'>, string> = {
  terms: 'policy-section-terms',
  refund: 'policy-section-refund',
  rental: 'policy-section-rental',
  privacy: 'policy-section-privacy',
};

const BulletList: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="space-y-2 text-sm sm:text-[15px] text-slate-200 leading-relaxed">
    {items.map((item, idx) => (
      <li key={idx} className="flex items-start gap-2.5">
        <span className="text-[#D4AF37] font-bold shrink-0 mt-0.5">-</span>
        <span>{item}</span>
      </li>
    ))}
  </ul>
);

const NumberedBlock: React.FC<{
  items: Array<{ title: string; points: string[] }>;
}> = ({ items }) => (
  <ol className="space-y-3 text-sm sm:text-[15px] text-slate-200 leading-relaxed">
    {items.map((item, idx) => (
      <li key={idx} className="space-y-1">
        <p className="font-semibold text-white">
          <span className="text-[#D4AF37] mr-1.5 tabular-nums">{idx + 1}.</span>
          {item.title}
        </p>
        <div className="pl-5">
          <BulletList items={item.points} />
        </div>
      </li>
    ))}
  </ol>
);

export const PrivacyPolicyView: React.FC<PrivacyPolicyViewProps> = ({
  onBack,
  language = getStoredLanguage(),
  initialSection = 'all',
  onSelectSection,
  onChangeLanguage,
}) => {
  const isUr = language === 'ur';
  const [activeTab, setActiveTab] = useState<PolicySectionId>(initialSection);

  useEffect(() => {
    setActiveTab(initialSection);
    if (initialSection !== 'all') {
      const targetId = SECTION_ELEMENT_IDS[initialSection];
      const timer = window.setTimeout(() => {
        document.getElementById(targetId)?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [initialSection]);

  const handleTabClick = (section: PolicySectionId) => {
    setActiveTab(section);
    onSelectSection?.(section);
    if (section === 'all') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const targetId = SECTION_ELEMENT_IDS[section];
    document.getElementById(targetId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const tabs: Array<{ id: PolicySectionId; label: string }> = isUr
    ? [
        { id: 'all', label: 'Tamam Policies' },
        { id: 'terms', label: 'Terms of Service' },
        { id: 'refund', label: 'Payment & Refund' },
        { id: 'rental', label: 'Rental & Deposit' },
        { id: 'privacy', label: 'Privacy Policy' },
      ]
    : [
        { id: 'all', label: 'All Policies' },
        { id: 'terms', label: 'Terms of Service' },
        { id: 'refund', label: 'Payment & Refund' },
        { id: 'rental', label: 'Rental & Security Deposit' },
        { id: 'privacy', label: 'Privacy' },
      ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/35 bg-[#0B0D13] hover:border-[#D4AF37] text-sm font-semibold text-[#F4E4B0] hover:text-white cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
          <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
        </button>

        {onChangeLanguage && (
          <div
            className="inline-flex items-center rounded-xl border border-[#D4AF37]/35 bg-[#0B0D13] p-1"
            role="group"
            aria-label={isUr ? 'Zuban chunein' : 'Select language'}
          >
            <button
              type="button"
              onClick={() => onChangeLanguage('en')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                !isUr
                  ? 'bg-[#D4AF37] text-[#09090B]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onChangeLanguage('ur')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                isUr
                  ? 'bg-[#D4AF37] text-[#09090B]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Roman Urdu
            </button>
          </div>
        )}
      </div>

      {/* Quick section navigation */}
      <nav
        aria-label={isUr ? 'Policy ke hissay' : 'Policy sections'}
        className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabClick(tab.id)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37]'
                  : 'bg-[#0B0D13] text-[#F4E4B0] border-[#D4AF37]/30 hover:border-[#D4AF37]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <article className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 text-white p-5 sm:p-8 space-y-7 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
        {/* Header */}
        <header className="pb-5 border-b border-[#D4AF37]/25 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/45 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-3xl font-bold text-[#F4E4B0] leading-tight">
                LAHORETASK — TERMS OF SERVICE, PAYMENT, REFUND, RENTAL &amp; PRIVACY POLICY
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-300">
                {isUr ? '(Roman Urdu Version)' : '(English — Master Version)'}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm text-slate-200">
            <p className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                Website:{' '}
                <a
                  href="https://lahoretask.com"
                  className="font-semibold text-[#F4E4B0] hover:underline"
                >
                  https://lahoretask.com
                </a>
              </span>
            </p>
            <p className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                {isUr ? 'Jagah: Lahore, Pakistan' : 'Location: Lahore, Pakistan'}
              </span>
            </p>
            <p className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                Official Email:{' '}
                <a
                  href="mailto:lahoretask@gmail.com"
                  className="font-semibold text-[#F4E4B0] hover:underline"
                >
                  lahoretask@gmail.com
                </a>
              </span>
            </p>
            <p className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                Official Support WhatsApp / Phone:{' '}
                <a
                  href="tel:03259883600"
                  className="font-semibold text-[#F4E4B0] hover:underline tabular-nums"
                >
                  0325-9883600
                </a>
              </span>
            </p>
            <p className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Support Hours: 9 AM – 9 PM PKT</span>
            </p>
            <p className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Last Updated: 30 December 2026</span>
            </p>
          </div>

          {isUr && (
            <p className="rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/35 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#F4E4B0]">
              Kisi bhi farq ki surat mein English version ka nafaaz hoga.
            </p>
          )}
        </header>

        {!isUr ? (
          /* ===================== ENGLISH MASTER VERSION (VERBATIM) ===================== */
          <div className="space-y-7">
            <section id="policy-section-terms" className="scroll-mt-24 space-y-3">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                1. ABOUT LAHORETASK &amp; USER ROLES
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                LahoreTask is an online marketplace connecting Customers with independent Partners (workers/service providers) and Sellers (rental/sale listings) in Lahore, Pakistan.
              </p>
              <BulletList
                items={[
                  'Customer: Books services, rents items, or buys listed products.',
                  'Partner / Worker: Provides services such as Handyman, Solar, Mobile Car Wash, Courier, etc.',
                  'Seller / Partner: Lists bridal/groom dresses, gold-plated jewellery, or rental/sale items.',
                  'Admin: Verifies payments, approves partners/sellers, and resolves disputes.',
                  'Partners and Sellers are independent individuals/businesses, not employees of LahoreTask.',
                ]}
              />
            </section>

            <section
              id="policy-section-refund"
              className="scroll-mt-24 space-y-6 pt-5 border-t border-white/10"
            >
              <div className="space-y-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  2. COMMISSION &amp; PAYMENT STRUCTURE (FLAT 20% EVERYWHERE)
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  A single flat platform commission of 20% applies to ALL transactions on LahoreTask:
                </p>
                <BulletList
                  items={[
                    'Home Services (Handyman, Solar, Car Wash, Courier, etc.): 20%',
                    'Rentals (Wedding Dresses, Jewellery, Equipment): 20%',
                    'Sale items (Gold-Plated Jewellery, etc.): 20%',
                  ]}
                />
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  There are no separate commission rates for different categories.
                </p>
                <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-1">
                  Payment Flow:
                </h3>
                <BulletList
                  items={[
                    'Customer pays 20% advance of the total agreed/fixed price to the Company via JazzCash or EasyPaisa and submits the Transaction ID (TID).',
                    'Booking/Order status becomes "Payment Verification Pending" until Admin verifies the payment. Verification usually takes 15–30 minutes during support hours (9 AM – 9 PM PKT).',
                    'Booking/Order is CONFIRMED only after Admin verifies the 20% advance.',
                    'Remaining 80% is paid directly to the Partner/Seller in cash: for services after work completion, for sales at item handover with OTP verification, and for rentals at the time of item pickup.',
                    'LahoreTask does NOT hold the full amount and does NOT disburse the 80% share for services.',
                  ]}
                />
              </div>

              <div className="space-y-3 pt-5 border-t border-white/10">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  3. REFUND, CANCELLATION &amp; AUTO-CONFIRM POLICY
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  The following clear rules apply to all Services, Rentals, and Sales:
                </p>
                <NumberedBlock
                  items={[
                    {
                      title:
                        'Partner/Seller does not arrive, fails to provide the service, or item is not delivered/received:',
                      points: ['100% of the 20% advance is refunded to the Customer.'],
                    },
                    {
                      title: 'Customer cancels 2 hours or more before the scheduled date/time:',
                      points: ['100% of the 20% advance is refunded.'],
                    },
                    {
                      title:
                        'Customer cancels less than 2 hours before the scheduled date/time, or refuses service/item after Partner/Seller arrives:',
                      points: ['The 20% advance is NOT refunded.'],
                    },
                    {
                      title: 'Work completed / item delivered:',
                      points: [
                        'Customer inspects the work/item and taps "Confirm & Release" or raises a dispute within 24 hours after the After Work Photo / Complete OTP is submitted.',
                        'If the Customer does not confirm or raise a dispute within those 24 hours, the booking/order is automatically confirmed.',
                        'Once confirmed (or auto-confirmed), the 20% advance is non-refundable.',
                      ],
                    },
                    {
                      title: 'Fake / invalid Transaction ID:',
                      points: [
                        'Booking will not be confirmed. Repeated abuse may result in account suspension.',
                      ],
                    },
                    {
                      title: 'Approved refunds:',
                      points: [
                        'Refunds are sent back to the same JazzCash/EasyPaisa number/wallet used for the advance within a reasonable processing time.',
                      ],
                    },
                  ]}
                />
              </div>
            </section>

            <section
              id="policy-section-rental"
              className="scroll-mt-24 space-y-6 pt-5 border-t border-white/10"
            >
              <div className="space-y-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  3A. RENTAL TERMS &amp; SECURITY DEPOSIT POLICY (WEDDING DRESSES &amp; JEWELLERY RENTAL)
                </h2>
                <BulletList
                  items={[
                    'Rentals are subject to item availability and are confirmed only after Admin verifies the 20% advance.',
                    'For rentals, a refundable security deposit may be charged in addition to rent, as shown on the listing.',
                    'The security deposit is paid to LahoreTask and held by the Company until the item is returned and inspected.',
                    'Late return, damage, or missing items may be deducted from the deposit as per listing terms.',
                    'The deposit (less valid deductions) will be refunded within 3 working days after return confirmation.',
                    'The Customer must return the item in the same condition as received. Before/After photos, handover videos, and OTP records may be used as evidence in case of a dispute.',
                    'If an item is not returned within the agreed return period, late fees may apply as stated in the listing.',
                    'If a dispute is raised regarding damage or missing items, Admin will review the evidence and decide; in disputed cases, the 3-working-day refund timeline may be extended until the dispute is resolved.',
                  ]}
                />
              </div>

              <div className="space-y-3 pt-5 border-t border-white/10">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  4. GOLD-PLATED JEWELLERY DISCLAIMER &amp; SELLER RULES
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  Bridal jewellery listed on LahoreTask is 1-carat gold-plated (artificial) jewellery, not real gold. Product descriptions will clearly state material and condition. LahoreTask is not responsible if a customer assumes otherwise where the listing clearly states gold-plated.
                </p>
                <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-1">
                  Seller Rules:
                </h3>
                <BulletList
                  items={[
                    'Every jewellery listing MUST clearly state "Gold Plated" in the title and description.',
                    'Listing real gold as gold-plated or vice versa is strictly prohibited.',
                    'Any listing claiming real gold when it is gold-plated will be removed immediately, and the Seller account may be suspended.',
                  ]}
                />
              </div>

              <div className="space-y-3 pt-5 border-t border-white/10">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  5. VERIFICATION, OTP, PHOTOS &amp; DIRECT DEAL RULES
                </h2>
                <BulletList
                  items={[
                    "Partners must upload a Before Work Photo and enter the Customer's Start OTP before starting work.",
                    'Before marking a job complete, Partners must upload an After Work Photo and enter the Complete OTP.',
                    'Customer must check the After Work Photo and work before sharing the Complete OTP and paying the remaining 80% cash.',
                    'Customers and Partners must communicate inside the Platform chat. Sharing phone numbers, WhatsApp, links, or full addresses before advance payment verification is blocked by system rules.',
                    'Attempting direct deals outside LahoreTask, or bypassing the platform, may result in account suspension and forfeiture of advance/payout.',
                  ]}
                />
              </div>
            </section>

            <section
              id="policy-section-privacy"
              className="scroll-mt-24 space-y-3 pt-5 border-t border-white/10"
            >
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                6. PRIVACY POLICY &amp; DATA PROTECTION
              </h2>
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-1">
                Information We Collect:
              </h3>
              <BulletList
                items={[
                  'Account: Name, email, Google profile photo, mobile number.',
                  'Customer: Booking details, service/category, notes, photos, area, full address, preferred date/time, ratings/reviews.',
                  'Partner/Seller: Name, mobile number, CNIC number, CNIC front/back photos, live selfie, skills/services, area, optional JazzCash/EasyPaisa number, work photos.',
                  'Payment: Method (JazzCash/EasyPaisa), Transaction ID (TID), sender mobile number (optional), timestamps. We never store card numbers or wallet PINs.',
                  'Communications: In-app chat messages for booked jobs.',
                  'Technical: Notification tokens and basic security logs.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                How We Use Data:
              </h3>
              <BulletList
                items={[
                  'To operate accounts, verify partners/sellers, manage bookings/offers/OTP/photos/chat, and verify payments manually.',
                  'To show Partners only the area during bidding; full address and phone number are unlocked only after Admin verifies the 20% advance.',
                  'To prevent fraud, direct deals, abuse, and to resolve disputes.',
                  'To send transactional notifications (new offer, payment verified, job updates).',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Sharing:
              </h3>
              <BulletList
                items={[
                  'Between Customer and Partner/Seller as required for the job after advance verification.',
                  'With service providers: Google Firebase (Auth, Firestore, Storage, Messaging), Cloudflare (hosting/CDN), WhatsApp (only when user taps WhatsApp support/contact).',
                  'With authorities when required by law.',
                  'We do NOT sell personal data.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Data Retention &amp; Deletion:
              </h3>
              <BulletList
                items={[
                  'We retain data while accounts are active and as required for disputes/fraud/legal compliance.',
                  'Users may request account/data deletion by contacting Support WhatsApp 0325-9883600 or lahoretask@gmail.com. Completed booking/payment records may be retained for a limited period where legally required.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Security:
              </h3>
              <BulletList
                items={[
                  'We use reasonable technical measures including Firebase security rules, role-based access, and manual partner CNIC verification. No system is 100% secure.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Children:
              </h3>
              <BulletList
                items={[
                  'LahoreTask is strictly for users aged 18 years and older.',
                ]}
              />
            </section>

            <section className="space-y-3 pt-5 border-t border-white/10">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                7. PARTNER &amp; SELLER TERMS
              </h2>
              <BulletList
                items={[
                  'Provide true CNIC, live selfie, and active mobile number; Admin verifies via WhatsApp/call before approval.',
                  'Select only skills/services for which you have the required tools and ability (e.g., foam machine for Car Wash).',
                  'Follow Before/After Photo and Start/Complete OTP rules strictly.',
                  'Do not ask for full payment upfront; collect the remaining 80% cash only after completion/handover as per policy.',
                  'Any damage, fake photos, repeated cancellations, or disputes may lead to suspension or permanent removal.',
                  'Partners can add additional skills via "Doosre Kaam > Ye Skill Add Karo" option.',
                ]}
              />
            </section>

            <section className="space-y-3 pt-5 border-t border-white/10">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                8. GENERAL TERMS &amp; PROHIBITED CONDUCT
              </h2>
              <BulletList
                items={[
                  'No abuse, harassment, fake documents, multiple accounts, spam, or illegal activity.',
                  'Services marked "Coming Soon" (e.g., City Courier, Wedding Rental) are not yet bookable and are shown for information only.',
                  'LahoreTask is a marketplace; Partners/Sellers are responsible for work quality, tools, safety, and item authenticity.',
                  'These Terms are governed by the laws of Pakistan, with jurisdiction in Lahore.',
                  'We may update these policies; the "Last Updated" date will change. Continued use means acceptance.',
                ]}
              />
            </section>

            <section className="space-y-3 pt-5 border-t border-white/10">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                9. CONTACT US
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                For support, disputes, refunds, or privacy requests:
              </p>
              <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-4 space-y-2 text-sm sm:text-[15px] text-slate-200">
                <p>
                  Email:{' '}
                  <a
                    href="mailto:lahoretask@gmail.com"
                    className="font-semibold text-[#F4E4B0] hover:underline"
                  >
                    lahoretask@gmail.com
                  </a>
                </p>
                <p>
                  WhatsApp / Phone:{' '}
                  <a
                    href="https://wa.me/923259883600"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#F4E4B0] hover:underline tabular-nums"
                  >
                    0325-9883600
                  </a>
                </p>
                <p>
                  Website:{' '}
                  <a
                    href="https://lahoretask.com"
                    className="font-semibold text-[#F4E4B0] hover:underline"
                  >
                    https://lahoretask.com
                  </a>
                </p>
                <p>Location: Lahore, Pakistan</p>
              </div>
            </section>
          </div>
        ) : (
          /* ===================== ROMAN URDU VERSION (VERBATIM) ===================== */
          <div className="space-y-7">
            <section id="policy-section-terms" className="scroll-mt-24 space-y-3">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                1. LAHORETASK AUR USERS KE ROLES
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                LahoreTask ek online marketplace hai jo Lahore, Pakistan mein Customers ko azaad Partners (workers/service providers) aur Sellers (rental/sale listings) se jodta hai.
              </p>
              <BulletList
                items={[
                  'Customer: Services book karta hai, items rent karta hai, ya listed products khareedta hai.',
                  'Partner / Worker: Handyman, Solar, Mobile Car Wash, Courier, waghera services deta hai.',
                  'Seller / Partner: Bridal/groom dresses, gold-plated jewellery, ya rental/sale items list karta hai.',
                  'Admin: Payments verify karta hai, partners/sellers approve karta hai, aur disputes resolve karta hai.',
                  'Partners aur Sellers azaad log/kaarbaar hain, LahoreTask ke employees nahi.',
                ]}
              />
            </section>

            <section
              id="policy-section-refund"
              className="scroll-mt-24 space-y-6 pt-5 border-t border-white/10"
            >
              <div className="space-y-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  2. COMMISSION AUR PAYMENT SYSTEM (HAR JAGAH FLAT 20%)
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  LahoreTask par har transaction par ek hi flat 20% commission lagta hai:
                </p>
                <BulletList
                  items={[
                    'Home Services (Handyman, Solar, Car Wash, Courier, etc.): 20%',
                    'Rentals (Wedding Dresses, Jewellery, Equipment): 20%',
                    'Sale items (Gold-Plated Jewellery, etc.): 20%',
                  ]}
                />
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  Alag alag categories ke liye alag commission rates nahi hain.
                </p>
                <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-1">
                  Payment Flow:
                </h3>
                <BulletList
                  items={[
                    'Customer total agreed/fixed price ka 20% advance Company ko JazzCash ya EasyPaisa par deta hai aur Transaction ID (TID) submit karta hai.',
                    'Booking/Order status "Payment Verification Pending" ho jata hai jab tak Admin payment verify na kare. Verification aam tor par 15–30 minute leti hai support hours (9 AM – 9 PM PKT) mein.',
                    'Booking/Order sirf tab CONFIRMED hota hai jab Admin 20% advance verify kar de.',
                    'Baqi 80% Partner/Seller ko direct cash mein diya jata hai: services mein kaam ke baad, sales mein item handover + OTP verification par, aur rentals mein item pickup ke waqt.',
                    'LahoreTask poora amount hold nahi karta aur services ke 80% share ko disburse nahi karta.',
                  ]}
                />
              </div>

              <div className="space-y-3 pt-5 border-t border-white/10">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  3. REFUND, CANCELLATION AUR AUTO-CONFIRM POLICY
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  Ye saaf rules tamam Services, Rentals, aur Sales par lagu hote hain:
                </p>
                <NumberedBlock
                  items={[
                    {
                      title:
                        'Partner/Seller na aaye, service provide na kar sake, ya item na diya/receive hua:',
                      points: ['Customer ko 20% advance ka 100% refund.'],
                    },
                    {
                      title:
                        'Customer muqarrar date/time se 2 ghantay ya zyada pehle cancel kare:',
                      points: ['20% advance ka 100% refund.'],
                    },
                    {
                      title:
                        'Customer muqarrar date/time se 2 ghantay se kam pehle cancel kare, ya Partner/Seller pohanchne ke baad service/item se inkar kare:',
                      points: ['20% advance refund NAHI hoga.'],
                    },
                    {
                      title: 'Kaam mukammal / item deliver hone par:',
                      points: [
                        'Customer After Work Photo / Complete OTP submit hone ke 24 ghantay ke andar kaam/item check kare aur "Confirm & Release" dabaye ya dispute raise kare.',
                        'Agar Customer 24 ghantay mein confirm ya dispute na kare, to booking/order khud (automatically) confirm ho jayega.',
                        'Confirm (ya auto-confirm) hone ke baad 20% advance non-refundable hai.',
                      ],
                    },
                    {
                      title: 'Fake / ghalat Transaction ID:',
                      points: [
                        'Booking confirm nahi hogi. Bar bar abuse par account suspend ho sakta hai.',
                      ],
                    },
                    {
                      title: 'Approved refunds:',
                      points: [
                        'Refund usi JazzCash/EasyPaisa number/wallet par wapas bheja jayega jo advance ke liye use hua tha, munasib processing time mein.',
                      ],
                    },
                  ]}
                />
              </div>
            </section>

            <section
              id="policy-section-rental"
              className="scroll-mt-24 space-y-6 pt-5 border-t border-white/10"
            >
              <div className="space-y-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  3A. RENTAL TERMS AUR SECURITY DEPOSIT POLICY (WEDDING DRESSES &amp; JEWELLERY RENTAL)
                </h2>
                <BulletList
                  items={[
                    'Rentals item ki availability par depend karte hain aur sirf tab confirm hote hain jab Admin 20% advance verify kar de.',
                    'Rentals par rent ke ilawa refundable security deposit bhi liya ja sakta hai, jaisa listing mein likha hota hai.',
                    'Security deposit LahoreTask ko diya jata hai aur item wapas hone aur inspection tak Company ke paas mehfooz rehta hai.',
                    'Late return, kharabi, ya missing items par listing ki shartein ke mutabiq deposit se kata jata hai.',
                    'Valid deductions nikal kar deposit return confirmation ke baad 3 working days mein refund kar diya jayega.',
                    'Customer item ko waise hi wapas kare jaisa receive kiya tha. Dispute ki surat mein Before/After photos, handover videos, aur OTP records saboot ke tor par use ho sakte hain.',
                    'Agar item muqarrar return period mein wapas na ho, to listing mein likhi late fees lag sakti hain.',
                    'Damage ya missing items par dispute uthne par Admin saboot dekh kar faisla karega; disputed cases mein 3-working-day refund timeline dispute resolve hone tak barh sakti hai.',
                  ]}
                />
              </div>

              <div className="space-y-3 pt-5 border-t border-white/10">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  4. GOLD-PLATED JEWELLERY DISCLAIMER AUR SELLER RULES
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                  LahoreTask par listed bridal jewellery 1-carat gold-plated (artificial) hai, asli sona nahi. Product descriptions mein material aur condition saaf likhi jayegi. Agar listing mein saaf "gold-plated" likha ho aur customer kisi aur guman mein ho, to LahoreTask zimmedar nahi hoga.
                </p>
                <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-1">
                  Seller Rules:
                </h3>
                <BulletList
                  items={[
                    'Har jewellery listing mein title aur description mein "Gold Plated" saaf likhna LAZMI hai.',
                    'Asli sone ko gold-plated likhna ya iska ulta karna sakhti se mana hai.',
                    'Jo listing gold-plated hone ke bawajood asli sona ka dawa kare, wo foran hata di jayegi aur Seller account suspend ho sakta hai.',
                  ]}
                />
              </div>

              <div className="space-y-3 pt-5 border-t border-white/10">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                  5. VERIFICATION, OTP, PHOTOS AUR DIRECT DEAL RULES
                </h2>
                <BulletList
                  items={[
                    'Partner ko kaam shuru karne se pehle Before Work Photo upload karni hogi aur Customer ka Start OTP enter karna hoga.',
                    'Kaam mukammal mark karne se pehle Partner ko After Work Photo upload karni hogi aur Complete OTP enter karna hoga.',
                    'Customer ko After Work Photo aur kaam check karne ke baad hi Complete OTP share karna chahiye aur baqi 80% cash dena chahiye.',
                    'Customers aur Partners ko Platform chat ke andar baat karni chahiye. Advance payment verification se pehle phone numbers, WhatsApp, links, ya poora address share karna system rules se blocked hai.',
                    'LahoreTask ke bahar direct deal ya platform bypass karne ki koshish par account suspend aur advance/payout zabt ho sakta hai.',
                  ]}
                />
              </div>
            </section>

            <section
              id="policy-section-privacy"
              className="scroll-mt-24 space-y-3 pt-5 border-t border-white/10"
            >
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                6. PRIVACY POLICY AUR DATA PROTECTION
              </h2>
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-1">
                Hum kya collect karte hain:
              </h3>
              <BulletList
                items={[
                  'Account: Naam, email, Google profile photo, mobile number.',
                  'Customer: Booking details, service/category, notes, photos, area, full address, preferred date/time, ratings/reviews.',
                  'Partner/Seller: Naam, mobile number, CNIC number, CNIC front/back photos, live selfie, skills/services, area, optional JazzCash/EasyPaisa number, work photos.',
                  'Payment: Method (JazzCash/EasyPaisa), Transaction ID (TID), sender mobile number (optional), timestamps. Hum card numbers ya wallet PINs kabhi store nahi karte.',
                  'Communications: Booked jobs ke liye in-app chat messages.',
                  'Technical: Notification tokens aur basic security logs.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Data kaise use hota hai:
              </h3>
              <BulletList
                items={[
                  'Accounts chalane, partners/sellers verify karne, bookings/offers/OTP/photos/chat manage karne, aur payments manually verify karne ke liye.',
                  'Bidding ke dauran Partner ko sirf area dikhane ke liye; full address aur phone number sirf tab unlock hote hain jab Admin 20% advance verify kar de.',
                  'Fraud, direct deals, abuse rokne aur disputes resolve karne ke liye.',
                  'Transactional notifications bhejne ke liye (new offer, payment verified, job updates).',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Sharing:
              </h3>
              <BulletList
                items={[
                  'Advance verification ke baad job ke liye Customer aur Partner/Seller ke darmiyan zaroori maloomat.',
                  'Service providers: Google Firebase (Auth, Firestore, Storage, Messaging), Cloudflare (hosting/CDN), WhatsApp (sirf tab jab user WhatsApp support/contact dabaye).',
                  'Qanoon ke taqaze par authorities ke saath.',
                  'Hum personal data farokht NAHI karte.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Data Retention aur Deletion:
              </h3>
              <BulletList
                items={[
                  'Data account active rehne tak aur disputes/fraud/legal compliance ke liye zaroori arse tak rakha jata hai.',
                  'Users Support WhatsApp 0325-9883600 ya lahoretask@gmail.com par rabta kar ke account/data delete request kar sakte hain. Completed booking/payment records qanooni zaroorat ke mutabiq kuch arsa tak rakhe ja sakte hain.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Security:
              </h3>
              <BulletList
                items={[
                  'Hum reasonable technical measures use karte hain: Firebase security rules, role-based access, aur manual partner CNIC verification. Koi system 100% secure nahi hota.',
                ]}
              />
              <h3 className="text-sm sm:text-base font-bold text-[#F4E4B0] pt-2">
                Children:
              </h3>
              <BulletList
                items={[
                  'LahoreTask sirf 18 saal ya us se zyada umar ke users ke liye hai.',
                ]}
              />
            </section>

            <section className="space-y-3 pt-5 border-t border-white/10">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                7. PARTNER AUR SELLER TERMS
              </h2>
              <BulletList
                items={[
                  'Sacha CNIC, live selfie, aur active mobile number dein; approval se pehle Admin WhatsApp/call par verify karega.',
                  'Sirf wohi skills/services select karein jin ke tools aur hunar aap ke paas hain (e.g., Car Wash ke liye foam machine).',
                  'Before/After Photo aur Start/Complete OTP rules sakhti se follow karein.',
                  'Poori payment pehle se na mangein; baqi 80% cash sirf kaam mukammal/handover ke baad policy ke mutabiq lein.',
                  'Kisi nuqsan, fake photos, bar bar cancellation, ya disputes par suspension ya permanent removal ho sakti hai.',
                  'Partners mazeed skills "Doosre Kaam > Ye Skill Add Karo" option se add kar sakte hain.',
                ]}
              />
            </section>

            <section className="space-y-3 pt-5 border-t border-white/10">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                8. GENERAL TERMS AUR PROHIBITED CONDUCT
              </h2>
              <BulletList
                items={[
                  'Abuse, harassment, fake documents, multiple accounts, spam, ya koi ghair qanooni sargarmi mana hai.',
                  '"Coming Soon" mark services (e.g., City Courier, Wedding Rental) abhi book nahi ho saktin aur sirf maloomat ke liye dikhayi jati hain.',
                  'LahoreTask ek marketplace hai; Partners/Sellers kaam ki quality, tools, safety, aur item ki asliyat ke zimmedar hain.',
                  'Ye Terms Pakistan ke qanoon ke tehat hain; jurisdiction Lahore ki courts ka hoga.',
                  'Hum policies update kar sakte hain; "Last Updated" date badal jayegi. Musalsal use ka matlab acceptance hai.',
                ]}
              />
            </section>

            <section className="space-y-3 pt-5 border-t border-white/10">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
                9. RABTA
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed">
                Support, disputes, refunds, ya privacy requests ke liye:
              </p>
              <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-4 space-y-2 text-sm sm:text-[15px] text-slate-200">
                <p>
                  Email:{' '}
                  <a
                    href="mailto:lahoretask@gmail.com"
                    className="font-semibold text-[#F4E4B0] hover:underline"
                  >
                    lahoretask@gmail.com
                  </a>
                </p>
                <p>
                  WhatsApp / Phone:{' '}
                  <a
                    href="https://wa.me/923259883600"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#F4E4B0] hover:underline tabular-nums"
                  >
                    0325-9883600
                  </a>
                </p>
                <p>
                  Website:{' '}
                  <a
                    href="https://lahoretask.com"
                    className="font-semibold text-[#F4E4B0] hover:underline"
                  >
                    https://lahoretask.com
                  </a>
                </p>
                <p>Jagah: Lahore, Pakistan</p>
              </div>
            </section>
          </div>
        )}
      </article>
    </div>
  );
};

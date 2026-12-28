import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ClipboardCheck,
  Crown,
  Loader2,
  LogOut,
  PlusCircle,
  UserCheck,
  Wallet,
} from 'lucide-react';
import {
  subscribeMyRentalPartner,
  subscribePartnerRentalItems,
  subscribePartnerRentalOrders,
} from '../../services/rentalPartnerService';
import { LanguageMode, UserProfile } from '../../types';
import { RentalItem, RentalOrder, RentalPartner } from '../../types/rental';
import { BrandLogo } from '../BrandLogo';
import { PartnerEarningsPanel } from './PartnerEarningsPanel';
import { PartnerItemUploadPanel } from './PartnerItemUploadPanel';
import { PartnerOrdersInspectionPanel } from './PartnerOrdersInspectionPanel';
import { PartnerRegistrationPanel } from './PartnerRegistrationPanel';
import { RentalDigitalAgreementModal } from './RentalDigitalAgreementModal';

interface RentalPartnerPortalProps {
  currentUser: UserProfile;
  language: LanguageMode;
  onExitToCustomerApp: () => void;
  onSwitchToFieldJobs?: () => void;
  onSignOut: () => Promise<void>;
}

type PartnerTab = 'orders' | 'upload' | 'earnings' | 'registration';

export const RentalPartnerPortal: React.FC<RentalPartnerPortalProps> = ({
  currentUser,
  language,
  onExitToCustomerApp,
  onSwitchToFieldJobs,
  onSignOut,
}) => {
  const isUr = language === 'ur';

  const [partner, setPartner] = useState<RentalPartner | null>(null);
  const [partnerLoading, setPartnerLoading] = useState(true);
  const [items, setItems] = useState<RentalItem[]>([]);
  const [orders, setOrders] = useState<RentalOrder[]>([]);
  const [activeTab, setActiveTab] = useState<PartnerTab>('registration');
  const [agreementOrder, setAgreementOrder] = useState<RentalOrder | null>(
    null
  );

  useEffect(() => {
    setPartnerLoading(true);
    const unsubPartner = subscribeMyRentalPartner(
      currentUser.id,
      (rec) => {
        setPartner(rec);
        setPartnerLoading(false);
        if (rec?.verificationStatus === 'verified') {
          setActiveTab((prev) =>
            prev === 'registration' ? 'orders' : prev
          );
        }
      },
      () => setPartnerLoading(false)
    );

    const unsubItems = subscribePartnerRentalItems(currentUser.id, setItems);
    const unsubOrders = subscribePartnerRentalOrders(currentUser.id, setOrders);

    return () => {
      unsubPartner();
      unsubItems();
      unsubOrders();
    };
  }, [currentUser.id]);

  const pendingActionCount = useMemo(
    () =>
      orders.filter((o) =>
        [
          'escrow_locked',
          'dispatched',
          'ready_for_pickup',
          'return_submitted_6h_inspect',
        ].includes(o.orderStatus)
      ).length,
    [orders]
  );

  return (
    <div className="min-h-screen bg-[#06070A] text-white flex flex-col">
      <header className="sticky top-0 z-30 bg-[#0B0D13]/95 backdrop-blur-md border-b border-[#D4AF37]/25">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onExitToCustomerApp}
            className="shrink-0 flex items-center cursor-pointer"
            aria-label={isUr ? 'Home par jayein' : 'Back to home'}
          >
            <BrandLogo size="sm" />
          </button>

          <div className="flex-1 min-w-0 flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#D4AF37] shrink-0 hidden sm:block" />
            <span className="font-display text-sm sm:text-lg font-bold text-white truncate">
              {isUr
                ? 'Shadi Jora Partner Portal'
                : 'Wedding Rental Partner Portal'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onSwitchToFieldJobs && (
              <button
                type="button"
                onClick={onSwitchToFieldJobs}
                className="hidden sm:inline-flex min-h-[38px] px-3 py-1.5 rounded-xl border border-white/15 hover:border-[#D4AF37]/45 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {isUr ? 'Field Jobs' : 'Field Jobs'}
              </button>
            )}
            <button
              type="button"
              onClick={onExitToCustomerApp}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D4AF37]/30 hover:bg-white/5 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Home' : 'Home'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isUr ? 'Logout Karein' : 'Sign Out'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 py-6 space-y-6">
        {/* 4 Portal Navigation Tabs */}
        <nav
          aria-label={isUr ? 'Partner Portal Tabs' : 'Partner Portal Navigation'}
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          {[
            {
              id: 'orders' as const,
              icon: ClipboardCheck,
              label: isUr
                ? `Orders & Inspection (${pendingActionCount})`
                : `Orders & 6h Inspection (${pendingActionCount})`,
            },
            {
              id: 'upload' as const,
              icon: PlusCircle,
              label: isUr
                ? `Upload Item (${items.length})`
                : `Upload Item (${items.length})`,
            },
            {
              id: 'earnings' as const,
              icon: Wallet,
              label: isUr
                ? 'Kamai (85% Rent / 90% Sale)'
                : 'Earnings (85% / 90%)',
            },
            {
              id: 'registration' as const,
              icon: UserCheck,
              label: isUr
                ? 'Registration & Terms'
                : 'Registration & Terms',
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[46px] px-3.5 py-2.5 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all ${
                  active
                    ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37] shadow-[0_8px_20px_rgba(212,175,55,0.22)]'
                    : 'bg-[#0B0D13] text-slate-200 border-[#D4AF37]/25 hover:border-[#D4AF37]/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {partnerLoading ? (
          <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-10 flex items-center justify-center gap-2.5 text-sm text-[#F4E4B0]">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>
              {isUr
                ? 'Partner Portal khul raha hai...'
                : 'Loading Wedding Rental Partner Portal...'}
            </span>
          </div>
        ) : activeTab === 'orders' ? (
          <PartnerOrdersInspectionPanel
            partner={partner}
            orders={orders}
            items={items}
            language={language}
            onViewAgreement={setAgreementOrder}
          />
        ) : activeTab === 'upload' ? (
          <PartnerItemUploadPanel
            partner={partner}
            items={items}
            language={language}
          />
        ) : activeTab === 'earnings' ? (
          <PartnerEarningsPanel
            partner={partner}
            orders={orders}
            language={language}
          />
        ) : (
          <PartnerRegistrationPanel
            user={currentUser}
            partner={partner}
            language={language}
            onRegistered={() => undefined}
          />
        )}
      </main>

      <RentalDigitalAgreementModal
        order={agreementOrder}
        language={language}
        onClose={() => setAgreementOrder(null)}
      />
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  FileCheck2,
  FileText,
  Gavel,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Video,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  adminApplyOverdueLateFees,
  adminConvertOrderToSoldNoReturn,
  adminForceSettleAutoApprove6h,
  adminResolveRentalDispute,
  adminSetCustomerKycVerification,
  adminSetRentalItemApproval,
  adminSetRentalPartnerVerification,
  adminSimulate6hElapsedForTest,
  adminSimulate72hOverdueForTest,
  adminUpdateCommissionRatesWithAudit,
  adminUpdateInventoryCaps,
  calculateOverdueLateFee,
  runAutomatedRentalEscrowSweep,
  subscribeAllCustomerKycAdmin,
  subscribeAllRentalItemsAdmin,
  subscribeAllRentalOrdersAdmin,
  subscribeAllRentalPartnersAdmin,
  subscribeCommissionAuditLogsAdmin,
  subscribeEscrowLedgerAdmin,
} from '../../services/rentalAdminService';
import {
  DEFAULT_RENTAL_PLATFORM_CONFIG,
  subscribeRentalPlatformConfig,
} from '../../services/rentalService';
import { LanguageMode, UserProfile } from '../../types';
import { formatPkDateTime } from '../../utils/i18n';
import {
  CustomerKyc,
  RENTAL_INITIAL_INVENTORY_LIMIT,
  RENTAL_LAUNCH_BOOKINGS_PER_PARTNER_CAP,
  RENTAL_SUBCATEGORY_PRICING,
  RentalCommissionAuditLog,
  RentalEscrowLedgerEntry,
  RentalItem,
  RentalOrder,
  RentalOrderStatus,
  RentalPartner,
  RentalPlatformConfig,
  RentalSubCategory,
} from '../../types/rental';
import { RentalDigitalAgreementModal } from './RentalDigitalAgreementModal';
import { RentalWatermarkedPhoto } from './RentalWatermarkedMedia';

interface AdminRentalModulePanelProps {
  adminUser: UserProfile;
  language: LanguageMode;
}

type RentalAdminSubTab =
  | 'orders'
  | 'partner_kyc'
  | 'customer_kyc'
  | 'items'
  | 'ledger'
  | 'config';

const ITEM_REJECT_PRESETS_EN = [
  'Face visible in photo or 360° video (policy requires no face)',
  'Shop board, hoarding, or branding visible in background',
  'Phone number, WhatsApp, or social handle visible in media/text',
  'Less than 6 clear angles or 15-30s video blurry',
];

const ITEM_REJECT_PRESETS_UR = [
  'Tasveer ya 360° video mein chehra nazar aa raha hai (No Face rule)',
  'Peeche dukaan ka board ya naam nazar aa raha hai (No Shop Board)',
  'Phone number, WhatsApp ya social link tasveer/text mein mojood hai',
  '6 mukammal angles ya 15-30s video saaf nahi hai',
];

const KYC_REJECT_PRESETS_EN = [
  'CNIC Front or Back is blurry or cropped',
  'Live selfie does not match CNIC photo',
  'CNIC number does not match uploaded card',
  'Incomplete payout or shop verification info',
];

const KYC_REJECT_PRESETS_UR = [
  'CNIC ki tasveer dhundli ya kati hui hai',
  'Live selfie CNIC ki tasveer se match nahi ho rahi',
  'CNIC number aur card ki tasveer match nahi hai',
  'Payout ya dukaan ki maloomat adhoori hain',
];

function formatCountdownMs(ms: number): string {
  if (ms <= 0) return '00h 00m 00s';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(
    2,
    '0'
  )}m ${String(s).padStart(2, '0')}s`;
}

function formatSubCategoryTitle(sub: RentalSubCategory): string {
  return RENTAL_SUBCATEGORY_PRICING[sub]?.titleEn || sub;
}

function getOrderStatusBadgeClass(status: RentalOrderStatus): string {
  if (status === 'completed_returned') {
    return 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300';
  }
  if (status === 'sold_no_return') {
    return 'bg-purple-950/70 border-purple-500/40 text-purple-200';
  }
  if (status === 'disputed' || status === 'overdue') {
    return 'bg-red-950/70 border-red-500/45 text-red-300';
  }
  if (status === 'cancelled') {
    return 'bg-slate-800 border-slate-600 text-slate-300';
  }
  if (status === 'return_submitted_6h_inspect') {
    return 'bg-amber-950/70 border-amber-500/45 text-amber-300';
  }
  return 'bg-[#D4AF37]/15 border-[#D4AF37]/45 text-[#F4E4B0]';
}

export const AdminRentalModulePanel: React.FC<AdminRentalModulePanelProps> = ({
  adminUser,
  language,
}) => {
  const isUr = language === 'ur';

  const [subTab, setSubTab] = useState<RentalAdminSubTab>('orders');
  const [orders, setOrders] = useState<RentalOrder[]>([]);
  const [partners, setPartners] = useState<RentalPartner[]>([]);
  const [customerKycs, setCustomerKycs] = useState<CustomerKyc[]>([]);
  const [items, setItems] = useState<RentalItem[]>([]);
  const [ledger, setLedger] = useState<RentalEscrowLedgerEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<RentalCommissionAuditLog[]>([]);
  const [config, setConfig] = useState<RentalPlatformConfig>(
    DEFAULT_RENTAL_PLATFORM_CONFIG
  );

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [orderFilter, setOrderFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('all');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Reject reason drafts
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({});

  // Dispute resolution drafts
  const [damageDrafts, setDamageDrafts] = useState<Record<string, string>>({});
  const [resolutionNotesDrafts, setResolutionNotesDrafts] = useState<
    Record<string, string>
  >({});
  const [receiptFiles, setReceiptFiles] = useState<Record<string, File | null>>({});

  // Modals
  const [agreementOrder, setAgreementOrder] = useState<RentalOrder | null>(
    null
  );
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    label: string;
  } | null>(null);

  // Commission override state
  const [launchPct, setLaunchPct] = useState('20');
  const [standardPct, setStandardPct] = useState('30');
  const [salePct, setSalePct] = useState('15');
  const [cancelFeeInput, setCancelFeeInput] = useState('500');
  const [auditReason, setAuditReason] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Inventory caps state
  const [capBridal, setCapBridal] = useState('15');
  const [capGroom, setCapGroom] = useState('15');
  const [capJewellery, setCapJewellery] = useState('15');
  const [savingCaps, setSavingCaps] = useState(false);

  const initialSweepRanRef = useRef(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsubs = [
      subscribeAllRentalOrdersAdmin(setOrders, (err) => setErrorMsg(err.message)),
      subscribeAllRentalPartnersAdmin(setPartners, (err) =>
        setErrorMsg(err.message)
      ),
      subscribeAllCustomerKycAdmin(setCustomerKycs, (err) =>
        setErrorMsg(err.message)
      ),
      subscribeAllRentalItemsAdmin(setItems, (err) => setErrorMsg(err.message)),
      subscribeEscrowLedgerAdmin(setLedger, (err) => setErrorMsg(err.message)),
      subscribeCommissionAuditLogsAdmin(setAuditLogs, (err) =>
        setErrorMsg(err.message)
      ),
      subscribeRentalPlatformConfig((cfg) => {
        setConfig(cfg);
        setLaunchPct(String(Math.round((cfg.launchRentCommissionRate ?? 0.2) * 100)));
        setStandardPct(
          String(Math.round((cfg.standardRentCommissionRate ?? 0.2) * 100))
        );
        setSalePct(String(Math.round((cfg.saleCommissionRate ?? 0.2) * 100)));
        setCancelFeeInput(String(cfg.cancellationFeePkr ?? 500));
        const fallback =
          cfg.maxItemsPerSubCategory || RENTAL_INITIAL_INVENTORY_LIMIT;
        setCapBridal(
          String(cfg.subCategoryItemCaps?.bridal_dress ?? fallback)
        );
        setCapGroom(String(cfg.subCategoryItemCaps?.groom_dress ?? fallback));
        setCapJewellery(
          String(cfg.subCategoryItemCaps?.bridal_jewellery ?? fallback)
        );
      }),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  // Automatically sweep elapsed 72h overdue and 6h inspection auto-approvals once loaded
  useEffect(() => {
    if (initialSweepRanRef.current || orders.length === 0) return;
    initialSweepRanRef.current = true;
    void runAutomatedRentalEscrowSweep(orders, partners, adminUser.id).then(
      (res) => {
        if (res.updatedOverdueCount > 0 || res.autoApproved6hCount > 0) {
          setFeedback(
            isUr
              ? `Auto-Engine: ${res.updatedOverdueCount} overdue late fee updates aur ${res.autoApproved6hCount} 6h auto-approvals complete ho gaye.`
              : `Auto-Engine synced: ${res.updatedOverdueCount} overdue late-fee updates and ${res.autoApproved6hCount} 6h timeout auto-approvals.`
          );
        }
      }
    );
  }, [orders, partners, adminUser.id, isUr]);

  const kpis = useMemo(() => {
    const escrowHeldPkr = orders
      .filter((o) => o.escrowStatus === 'held_in_escrow')
      .reduce((sum, o) => sum + (o.totalPaidInApp || 0), 0);
    const settledOrders = orders.filter(
      (o) =>
        o.escrowStatus === 'settled_returned' ||
        o.escrowStatus === 'settled_sold'
    );
    const settledPkr = settledOrders.reduce(
      (sum, o) => sum + (o.totalPaidInApp || 0),
      0
    );
    const disputedCount = orders.filter((o) => o.orderStatus === 'disputed').length;
    const totalCommissionEarned = orders.reduce(
      (sum, o) => sum + (o.platformCommissionAmount || 0),
      0
    );
    const pendingPartners = partners.filter(
      (p) => p.verificationStatus === 'pending'
    ).length;
    const pendingCustomers = customerKycs.filter(
      (c) => c.kycStatus === 'pending_verification'
    ).length;
    const pendingItems = items.filter(
      (i) => i.status === 'pending_admin_review'
    ).length;

    return {
      totalOrders: orders.length,
      escrowHeldPkr,
      settledCount: settledOrders.length,
      settledPkr,
      disputedCount,
      totalCommissionEarned,
      pendingApprovals: pendingPartners + pendingCustomers + pendingItems,
      pendingPartners,
      pendingCustomers,
      pendingItems,
    };
  }, [orders, partners, customerKycs, items]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderFilter === 'escrow_locked' && o.orderStatus !== 'escrow_locked')
        return false;
      if (
        orderFilter === 'active_72h' &&
        o.orderStatus !== 'active_rental_72h' &&
        o.orderStatus !== 'overdue'
      )
        return false;
      if (
        orderFilter === 'inspect_6h' &&
        o.orderStatus !== 'return_submitted_6h_inspect'
      )
        return false;
      if (orderFilter === 'disputed' && o.orderStatus !== 'disputed')
        return false;
      if (
        orderFilter === 'settled' &&
        o.escrowStatus !== 'settled_returned' &&
        o.escrowStatus !== 'settled_sold'
      )
        return false;
      if (orderFilter === 'cancelled' && o.orderStatus !== 'cancelled')
        return false;

      if (!q) return true;
      return (
        o.referenceCode.toLowerCase().includes(q) ||
        o.orderId.toLowerCase().includes(q) ||
        o.subCategory.toLowerCase().includes(q) ||
        o.partnerUid.toLowerCase().includes(q) ||
        o.customerUid.toLowerCase().includes(q) ||
        (o.transactionId || '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderFilter, searchTerm]);

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledger.filter((entry) => {
      if (ledgerTypeFilter !== 'all' && entry.entryType !== ledgerTypeFilter)
        return false;
      if (!q) return true;
      return (
        entry.referenceCode.toLowerCase().includes(q) ||
        entry.orderId.toLowerCase().includes(q) ||
        entry.note.toLowerCase().includes(q) ||
        entry.ledgerId.toLowerCase().includes(q)
      );
    });
  }, [ledger, ledgerSearch, ledgerTypeFilter]);

  const itemCountsBySub = useMemo(() => {
    const counts: Record<RentalSubCategory, number> = {
      bridal_dress: 0,
      groom_dress: 0,
      bridal_jewellery: 0,
    };
    items.forEach((it) => {
      if (it.status === 'active' || it.status === 'currently_rented') {
        counts[it.subCategory] = (counts[it.subCategory] || 0) + 1;
      }
    });
    return counts;
  }, [items]);

  const handleManualSweep = async () => {
    setErrorMsg('');
    setFeedback('');
    setSweeping(true);
    try {
      const res = await runAutomatedRentalEscrowSweep(
        orders,
        partners,
        adminUser.id
      );
      setFeedback(
        isUr
          ? `Sweep Mukammal: ${res.updatedOverdueCount} overdue late fee updates aur ${res.autoApproved6hCount} 6h auto-approvals apply ho gaye.`
          : `Auto-Sweep Complete: ${res.updatedOverdueCount} overdue late-fee updates, ${res.autoApproved6hCount} 6h timeout auto-approvals settled.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto sweep failed.');
    } finally {
      setSweeping(false);
    }
  };

  const handleSaveCommissionOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    setSavingConfig(true);
    try {
      await adminUpdateCommissionRatesWithAudit(
        config,
        {
          launchRentCommissionRate: Number(launchPct) / 100,
          standardRentCommissionRate: Number(standardPct) / 100,
          saleCommissionRate: Number(salePct) / 100,
          cancellationFeePkr: Number(cancelFeeInput),
          reason: auditReason,
        },
        adminUser
      );
      setAuditReason('');
      setFeedback(
        isUr
          ? 'Commission rates aur Audit Log kamyabi se mehfooz ho gaye.'
          : 'Commission override saved and logged in immutable Audit Trail.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save commission override.'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveInventoryCaps = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    setSavingCaps(true);
    try {
      await adminUpdateInventoryCaps(config, {
        bridal_dress: Number(capBridal),
        groom_dress: Number(capGroom),
        bridal_jewellery: Number(capJewellery),
      });
      setFeedback(
        isUr
          ? 'Teeno sub-categories ki inventory limit update ho gayi.'
          : 'Inventory display caps updated per sub-category.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update inventory caps.'
      );
    } finally {
      setSavingCaps(false);
    }
  };

  return (
    <section
      className="space-y-6"
      aria-label={
        isUr
          ? 'Wedding Dress & Jewellery Rental Admin Console'
          : 'Wedding Dress & Jewellery Rental Admin Console'
      }
    >
      {/* Header + Auto-Timer Sweep CTA */}
      <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5 text-[#D4AF37]" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              {isUr
                ? 'Wedding Dress & Jewellery Rental — Admin aur Escrow Control'
                : 'Wedding Dress & Jewellery Rental — Admin & Escrow Engine'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              {isUr
                ? 'Escrow Ledger, KYC & 6-Photo/Video Tasdeeq, 72h Late Fee, 6h Auto-Approval, Disputes aur Commission Audit.'
                : 'Manage Escrow Ledger, Partner/Customer KYC, 6-Photo/Video compliance, 72h Late Fees, 6h Auto-Approvals, Disputes & Commission Audit.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={sweeping}
          onClick={() => void handleManualSweep()}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#06070A] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          {sweeping ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          <span>
            {isUr
              ? '72h Late Fee aur 6h Auto-Approve Chalayein'
              : 'Sync 72h Late Fees & 6h Auto-Approvals'}
          </span>
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/45 text-xs font-semibold text-red-200 flex items-center justify-between gap-3"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/45 text-xs font-semibold text-emerald-200 flex items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{feedback}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 6-Column Rental KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 divide-y md:divide-y-0 md:divide-x divide-[#D4AF37]/15 overflow-hidden">
        <div className="p-4">
          <span className="text-xs font-medium text-slate-400">
            {isUr ? 'Kul Rental Orders' : 'All Rental Orders'}
          </span>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">
            {kpis.totalOrders}
          </p>
        </div>
        <div className="p-4 bg-[#D4AF37]/10">
          <span className="text-xs font-medium text-[#F4E4B0]">
            {isUr ? 'Escrow Mein Mehfooz' : 'Escrow Held'}
          </span>
          <p className="mt-1 text-xl font-bold text-[#D4AF37] tabular-nums">
            {formatPKR(kpis.escrowHeldPkr)}
          </p>
        </div>
        <div className="p-4 bg-emerald-950/30">
          <span className="text-xs font-medium text-emerald-300">
            {isUr ? 'Settled Orders' : 'Settled'}
          </span>
          <p className="mt-1 text-xl font-bold text-emerald-400 tabular-nums">
            {kpis.settledCount} · {formatPKR(kpis.settledPkr)}
          </p>
        </div>
        <div className="p-4 bg-red-950/25">
          <span className="text-xs font-medium text-red-300">
            {isUr ? 'Disputed Orders' : 'Disputed'}
          </span>
          <p className="mt-1 text-2xl font-bold text-red-400 tabular-nums">
            {kpis.disputedCount}
          </p>
        </div>
        <div className="p-4 bg-[#131620]">
          <span className="text-xs font-medium text-[#E5C76B]">
            {isUr ? 'Total Commission Earned' : 'Total Commission Earned'}
          </span>
          <p className="mt-1 text-xl font-bold text-[#D4AF37] tabular-nums">
            {formatPKR(kpis.totalCommissionEarned)}
          </p>
        </div>
        <div className="p-4">
          <span className="text-xs font-medium text-slate-400">
            {isUr ? 'Manzoori Baqi' : 'Pending Approvals'}
          </span>
          <p className="mt-1 text-2xl font-bold text-amber-300 tabular-nums">
            {kpis.pendingApprovals}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-[#0B0D13] border border-[#D4AF37]/25 rounded-2xl">
        {[
          {
            id: 'orders' as const,
            icon: FileCheck2,
            label: isUr
              ? `Orders aur Disputes (${orders.length})`
              : `Orders & Disputes (${orders.length})`,
          },
          {
            id: 'partner_kyc' as const,
            icon: ShieldCheck,
            label: isUr
              ? `Partner KYC (${partners.length}${
                  kpis.pendingPartners ? ` · ${kpis.pendingPartners} Baqi` : ''
                })`
              : `Partner KYC (${partners.length}${
                  kpis.pendingPartners ? ` · ${kpis.pendingPartners} Pending` : ''
                })`,
          },
          {
            id: 'customer_kyc' as const,
            icon: UserCheck,
            label: isUr
              ? `Customer KYC (${customerKycs.length}${
                  kpis.pendingCustomers ? ` · ${kpis.pendingCustomers} Baqi` : ''
                })`
              : `Customer KYC (${customerKycs.length}${
                  kpis.pendingCustomers ? ` · ${kpis.pendingCustomers} Pending` : ''
                })`,
          },
          {
            id: 'items' as const,
            icon: ImageIcon,
            label: isUr
              ? `Item Approvals (${items.length}${
                  kpis.pendingItems ? ` · ${kpis.pendingItems} Baqi` : ''
                })`
              : `Item Approvals (${items.length}${
                  kpis.pendingItems ? ` · ${kpis.pendingItems} Pending` : ''
                })`,
          },
          {
            id: 'ledger' as const,
            icon: BookOpen,
            label: isUr
              ? `Escrow Ledger (${ledger.length})`
              : `Escrow Ledger (${ledger.length})`,
          },
          {
            id: 'config' as const,
            icon: Settings2,
            label: isUr
              ? 'Commission & Inventory Caps'
              : 'Commission & Inventory Caps',
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#131620] text-slate-300 hover:text-[#F4E4B0]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORDERS & DISPUTES */}
      {subTab === 'orders' && (
        <div className="space-y-4">
          <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={
                  isUr
                    ? 'LTR Reference, Order ID, TXN ID ya UID talash karein...'
                    : 'Search LTR Reference, Order ID, TXN ID, Partner/Customer UID...'
                }
                className="w-full min-h-[40px] pl-10 pr-3 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: isUr ? 'Sab' : 'All' },
                { id: 'escrow_locked', label: 'Escrow Locked' },
                { id: 'active_72h', label: 'Active 72h / Overdue' },
                { id: 'inspect_6h', label: '6h Inspection' },
                { id: 'disputed', label: 'Disputed' },
                { id: 'settled', label: 'Settled' },
                { id: 'cancelled', label: 'Cancelled' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    orderFilter === f.id
                      ? 'bg-[#D4AF37] text-[#06070A]'
                      : 'bg-[#131620] text-slate-300 border border-white/10 hover:border-[#D4AF37]/40'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center text-sm text-slate-400">
              {isUr
                ? 'Is filter ke mutabiq koi rental order nahi mila.'
                : 'No rental orders match the selected filter.'}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const partner =
                  partners.find((p) => p.partnerUid === order.partnerUid) || null;
                const returnRemainingMs = order.returnDeadlineAt
                  ? new Date(order.returnDeadlineAt).getTime() - nowTick
                  : null;
                const inspectRemainingMs = order.inspectionDeadlineAt
                  ? new Date(order.inspectionDeadlineAt).getTime() - nowTick
                  : null;
                const liveLate = calculateOverdueLateFee(order, nowTick);

                const effectiveLateFee =
                  order.lateFeeDeducted ?? liveLate.lateFeeDeducted;
                const remainingDeposit = Math.max(
                  0,
                  order.depositAmount - effectiveLateFee
                );
                const draftDmg = Number(
                  damageDrafts[order.orderId] ?? (order.damageClaimAmount || 0)
                );
                const approvedDamagePreview = Math.min(
                  remainingDeposit,
                  Math.max(0, Number.isFinite(draftDmg) ? Math.round(draftDmg) : 0)
                );
                const commissionBase =
                  order.orderType === 'sale'
                    ? order.salePrice
                    : order.rentAmount;
                const commPreview = Math.round(
                  commissionBase * (order.commissionRate || 0.2)
                );
                const customerRefundPreview = Math.max(
                  0,
                  order.depositAmount - effectiveLateFee - approvedDamagePreview
                );
                const partnerPayoutPreview = Math.max(
                  0,
                  commissionBase -
                    commPreview +
                    order.deliveryFee +
                    effectiveLateFee +
                    approvedDamagePreview
                );

                const hasReceiptForOrder = Boolean(
                  order.damageRepairReceiptUrl || receiptFiles[order.orderId]
                );
                const hasProofForOrder =
                  (order.damageProofUrls?.length ?? 0) >= 1;
                const damageBlockedReason =
                  approvedDamagePreview > 0 &&
                  (!hasReceiptForOrder || !hasProofForOrder);

                return (
                  <article
                    key={order.orderId}
                    className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 space-y-4"
                  >
                    {/* Header Row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-[#D4AF37]">
                            {order.referenceCode}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${getOrderStatusBadgeClass(
                              order.orderStatus
                            )}`}
                          >
                            {order.orderStatus}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#131620] border border-white/10 text-[11px] font-semibold text-slate-200">
                            {order.escrowStatus}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/30 text-[11px] font-bold text-[#F4E4B0]">
                            {Math.round(order.commissionRate * 100)}% Comm
                            {order.isLaunchOfferApplied
                              ? ` (Launch #${order.launchBookingNumber || 1}/10)`
                              : ''}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-white mt-1.5">
                          {formatSubCategoryTitle(order.subCategory)} ·{' '}
                          <span className="text-slate-300">
                            {order.orderType.toUpperCase()} ·{' '}
                            {order.fulfillmentMethod}
                          </span>
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5 font-mono">
                          Order: {order.orderId} · Payment: {order.paymentMethod}{' '}
                          (TXN: {order.transactionId || 'N/A'})
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setAgreementOrder(order)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>
                          {isUr ? 'Digital Muahida Dekhein' : 'Digital Agreement'}
                        </span>
                      </button>
                    </div>

                    {/* Financial Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 bg-[#131620] rounded-xl border border-white/10 p-3.5 text-xs tabular-nums">
                      <div>
                        <span className="block text-slate-400">
                          {order.orderType === 'sale' ? 'Sale Price' : 'Rent (3d)'}
                        </span>
                        <span className="font-bold text-white">
                          {formatPKR(
                            order.orderType === 'sale'
                              ? order.salePrice
                              : order.rentAmount
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-400">
                          Deposit (0% Comm)
                        </span>
                        <span className="font-bold text-white">
                          {formatPKR(order.depositAmount)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-400">
                          Delivery (100% Partner)
                        </span>
                        <span className="font-bold text-white">
                          {formatPKR(order.deliveryFee)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-400">Total Paid</span>
                        <span className="font-bold text-[#D4AF37]">
                          {formatPKR(order.totalPaidInApp)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-400">
                          Partner Payout
                        </span>
                        <span className="font-bold text-emerald-400">
                          {order.partnerPayoutAmount !== undefined
                            ? formatPKR(order.partnerPayoutAmount)
                            : formatPKR(partnerPayoutPreview)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-400">
                          Customer Refund
                        </span>
                        <span className="font-bold text-sky-300">
                          {order.customerRefundAmount !== undefined
                            ? formatPKR(order.customerRefundAmount)
                            : order.orderStatus === 'cancelled'
                            ? formatPKR(order.cancellationRefundAmount || 0)
                            : formatPKR(customerRefundPreview)}
                        </span>
                      </div>
                    </div>

                    {/* Timers & Late Fee Bar */}
                    {(order.orderStatus === 'active_rental_72h' ||
                      order.orderStatus === 'overdue' ||
                      order.orderStatus === 'return_submitted_6h_inspect') && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {returnRemainingMs !== null && (
                          <div
                            className={`rounded-xl border p-3 text-xs ${
                              returnRemainingMs <= 0
                                ? 'bg-red-950/45 border-red-500/45 text-red-200'
                                : 'bg-[#131620] border-[#D4AF37]/30 text-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold inline-flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                                72h Return Timer
                              </span>
                              <span className="font-mono font-bold tabular-nums">
                                {returnRemainingMs > 0
                                  ? formatCountdownMs(returnRemainingMs)
                                  : `OVERDUE (${liveLate.lateDaysCount}d · Auto Late Fee ${formatPKR(
                                      liveLate.lateFeeDeducted
                                    )})`}
                              </span>
                            </div>
                            {returnRemainingMs > 0 && (
                              <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-400">
                                  QA Test Override:
                                </span>
                                <button
                                  type="button"
                                  disabled={busyId === order.orderId}
                                  onClick={async () => {
                                    setErrorMsg('');
                                    setBusyId(order.orderId);
                                    try {
                                      await adminSimulate72hOverdueForTest(order);
                                      setFeedback(
                                        `Simulated +25h overdue on ${order.referenceCode}. You can now click Apply Overdue Late Fee or Convert to sold_no_return.`
                                      );
                                    } catch (err) {
                                      setErrorMsg(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to shift 72h deadline.'
                                      );
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/40 text-[11px] font-bold text-[#F4E4B0] cursor-pointer disabled:opacity-60"
                                >
                                  Fast-Forward Past 72h (+25h)
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {inspectRemainingMs !== null &&
                          order.orderStatus === 'return_submitted_6h_inspect' && (
                            <div
                              className={`rounded-xl border p-3 text-xs ${
                                inspectRemainingMs <= 0
                                  ? 'bg-emerald-950/45 border-emerald-500/45 text-emerald-200'
                                  : 'bg-amber-950/45 border-amber-500/45 text-amber-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold inline-flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-amber-300" />
                                  6h Inspection Timer
                                </span>
                                <span className="font-mono font-bold tabular-nums">
                                  {inspectRemainingMs > 0
                                    ? formatCountdownMs(inspectRemainingMs)
                                    : 'ELAPSED — Ready for Auto-Approve'}
                                </span>
                              </div>
                              {inspectRemainingMs > 0 && (
                                <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-amber-200/80">
                                    QA Test Override:
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyId === order.orderId}
                                    onClick={async () => {
                                      setErrorMsg('');
                                      setBusyId(order.orderId);
                                      try {
                                        await adminSimulate6hElapsedForTest(order);
                                        setFeedback(
                                          `Simulated 6h elapsed on ${order.referenceCode}. Click Trigger 6h Auto-Approve & Refund Customer below.`
                                        );
                                      } catch (err) {
                                        setErrorMsg(
                                          err instanceof Error
                                            ? err.message
                                            : 'Failed to shift 6h deadline.'
                                        );
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-[11px] font-bold text-emerald-200 cursor-pointer disabled:opacity-60"
                                  >
                                    Fast-Forward Past 6h
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                      </div>
                    )}

                    {/* Cancellation summary */}
                    {order.orderStatus === 'cancelled' && (
                      <div className="rounded-xl bg-slate-900/70 border border-slate-700 p-3 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Pre-Delivery Cancellation Fee Retained:{' '}
                          <strong className="text-[#D4AF37]">
                            {formatPKR(order.cancellationFee || 500)}
                          </strong>
                        </span>
                        <span>
                          Customer Refunded:{' '}
                          <strong className="text-emerald-400">
                            {formatPKR(order.cancellationRefundAmount || 0)}
                          </strong>
                        </span>
                      </div>
                    )}

                    {/* Active 72h / Overdue Action Bar */}
                    {(order.orderStatus === 'active_rental_72h' ||
                      order.orderStatus === 'overdue') &&
                      liveLate.isOverdue && (
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <button
                            type="button"
                            disabled={busyId === order.orderId}
                            onClick={async () => {
                              setErrorMsg('');
                              setBusyId(order.orderId);
                              try {
                                await adminApplyOverdueLateFees(order);
                                setFeedback(
                                  `Applied ${liveLate.lateDaysCount}d Late Fee (${formatPKR(
                                    liveLate.lateFeeDeducted
                                  )}) to ${order.referenceCode}.`
                                );
                              } catch (err) {
                                setErrorMsg(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to apply late fee.'
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                          >
                            Apply Overdue Late Fee ({formatPKR(liveLate.lateFeeDeducted)})
                          </button>

                          <button
                            type="button"
                            disabled={busyId === order.orderId}
                            onClick={async () => {
                              setErrorMsg('');
                              setBusyId(order.orderId);
                              try {
                                await adminConvertOrderToSoldNoReturn(
                                  order,
                                  partner,
                                  adminUser.id,
                                  'Non-return past 72h return deadline converted to sold_no_return by Admin.'
                                );
                                setFeedback(
                                  `${order.referenceCode} converted to sold_no_return with 20% Sale Commission (80% Partner Payout).`
                                );
                              } catch (err) {
                                setErrorMsg(
                                  err instanceof Error
                                    ? err.message
                                    : 'Sale conversion failed.'
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                          >
                            Convert to sold_no_return (No Refund · 20% Sale Fee)
                          </button>
                        </div>
                      )}

                    {/* 6h Timeout Auto-Approve Button */}
                    {order.orderStatus === 'return_submitted_6h_inspect' &&
                      order.inspectionStatus === 'pending_6h' &&
                      inspectRemainingMs !== null &&
                      inspectRemainingMs <= 0 && (
                        <button
                          type="button"
                          disabled={busyId === order.orderId}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(order.orderId);
                            try {
                              await adminForceSettleAutoApprove6h(
                                order,
                                partner,
                                adminUser.id
                              );
                              setFeedback(
                                `6h Auto-Approval settled ${order.referenceCode} & triggered customer refund.`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : '6h auto-approval failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            Trigger 6h Auto-Approve & Refund Customer ({formatPKR(customerRefundPreview)})
                          </span>
                        </button>
                      )}

                    {/* Video Comparison & Dispute Resolution Panel */}
                    {(order.orderStatus === 'disputed' ||
                      order.orderStatus === 'return_submitted_6h_inspect' ||
                      order.inspectionStatus === 'admin_resolved') && (
                      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#F4E4B0] inline-flex items-center gap-1.5">
                            <Gavel className="w-4 h-4 text-[#D4AF37]" />
                            <span>
                              {isUr
                                ? 'Dispatch vs Return Video Muqabla aur Dispute Faisla'
                                : 'Partner Dispatch vs Customer Return Video Comparison & Dispute Resolution'}
                            </span>
                          </h3>
                          {order.damageClaimAmount !== undefined && (
                            <span className="text-xs font-bold text-red-300">
                              Partner Claim: {formatPKR(order.damageClaimAmount)}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="rounded-xl bg-[#0B0D13] border border-white/10 p-3 space-y-2">
                            <p className="text-[11px] font-bold text-[#D4AF37] uppercase">
                              Partner Handover / Dispatch Packing Video
                            </p>
                            {order.dispatchPackingVideoUrl ||
                            order.pickupConditionVideoUrl ? (
                              <video
                                src={
                                  order.dispatchPackingVideoUrl ||
                                  order.pickupConditionVideoUrl
                                }
                                controls
                                className="w-full max-h-52 rounded-lg bg-black"
                              />
                            ) : (
                              <p className="text-xs text-slate-500 py-6 text-center">
                                No dispatch/pickup video attached yet.
                              </p>
                            )}
                          </div>

                          <div className="rounded-xl bg-[#0B0D13] border border-white/10 p-3 space-y-2">
                            <p className="text-[11px] font-bold text-sky-300 uppercase">
                              Customer Return Handover Video
                            </p>
                            {order.returnHandoverVideoUrl ? (
                              <video
                                src={order.returnHandoverVideoUrl}
                                controls
                                className="w-full max-h-52 rounded-lg bg-black"
                              />
                            ) : (
                              <p className="text-xs text-slate-500 py-6 text-center">
                                No customer return video uploaded yet.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Damage Proof & Repair Receipt */}
                        {(hasProofForOrder || order.damageRepairReceiptUrl) && (
                          <div className="space-y-2 pt-2 border-t border-white/10">
                            <p className="text-xs font-bold text-slate-200">
                              Damage Proof Media & Repair Receipt
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {order.damageProofUrls?.map((url, idx) => (
                                <a
                                  key={url}
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-3 py-1.5 rounded-lg bg-[#0B0D13] border border-[#D4AF37]/30 text-xs text-[#F4E4B0] hover:border-[#D4AF37]"
                                >
                                  Damage Proof #{idx + 1}
                                </a>
                              ))}
                              {order.damageRepairReceiptUrl && (
                                <a
                                  href={order.damageRepairReceiptUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/45 text-xs font-bold text-emerald-300"
                                >
                                  View Verified Repair Receipt
                                </a>
                              )}
                            </div>
                          </div>
                        )}

                        {order.orderStatus === 'disputed' && (
                          <div className="space-y-3 pt-2 border-t border-white/10">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Approved Damage Deduction (PKR)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={remainingDeposit}
                                  value={
                                    damageDrafts[order.orderId] ??
                                    String(order.damageClaimAmount || 0)
                                  }
                                  onChange={(e) =>
                                    setDamageDrafts((prev) => ({
                                      ...prev,
                                      [order.orderId]: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 text-xs text-white tabular-nums"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Repair Receipt (Required if Damage &gt; 0)
                                </label>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) =>
                                    setReceiptFiles((prev) => ({
                                      ...prev,
                                      [order.orderId]: e.target.files?.[0] || null,
                                    }))
                                  }
                                  className="w-full text-xs text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#D4AF37]/20 file:text-[#F4E4B0] file:font-bold"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Admin Final Decision Notes *
                                </label>
                                <input
                                  type="text"
                                  value={resolutionNotesDrafts[order.orderId] || ''}
                                  onChange={(e) =>
                                    setResolutionNotesDrafts((prev) => ({
                                      ...prev,
                                      [order.orderId]: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g., Repair receipt verified; partial deduction applied."
                                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 text-xs text-white"
                                />
                              </div>
                            </div>

                            {damageBlockedReason && (
                              <p className="text-xs font-bold text-red-300 flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>
                                  Rule Enforcement: Damage deduction CANNOT be approved without both Proof Media and a Repair Receipt. Set Damage = 0 to refund full remaining deposit.
                                </span>
                              </p>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <p className="text-xs text-slate-300 tabular-nums">
                                Settlement Preview: Partner{' '}
                                <strong className="text-emerald-400">
                                  {formatPKR(partnerPayoutPreview)}
                                </strong>{' '}
                                · Platform Comm{' '}
                                <strong className="text-[#D4AF37]">
                                  {formatPKR(commPreview)}
                                </strong>{' '}
                                · Customer Refund{' '}
                                <strong className="text-sky-300">
                                  {formatPKR(customerRefundPreview)}
                                </strong>
                              </p>

                              <button
                                type="button"
                                disabled={
                                  busyId === order.orderId || damageBlockedReason
                                }
                                onClick={async () => {
                                  setErrorMsg('');
                                  setBusyId(order.orderId);
                                  try {
                                    await adminResolveRentalDispute(
                                      order,
                                      partner,
                                      {
                                        approvedDamageAmount:
                                          approvedDamagePreview,
                                        adminResolutionNotes:
                                          resolutionNotesDrafts[order.orderId] ||
                                          '',
                                        repairReceiptFile:
                                          receiptFiles[order.orderId] || null,
                                        adminUid: adminUser.id,
                                        lang: language,
                                      }
                                    );
                                    setFeedback(
                                      `Dispute finalized for ${order.referenceCode} & Escrow Ledger entries recorded.`
                                    );
                                  } catch (err) {
                                    setErrorMsg(
                                      err instanceof Error
                                        ? err.message
                                        : 'Dispute resolution failed.'
                                    );
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-50 text-[#06070A] text-xs font-extrabold cursor-pointer"
                              >
                                {busyId === order.orderId ? (
                                  <Loader2 className="w-4 h-4 animate-spin inline mr-1" />
                                ) : null}
                                Finalize Admin Decision & Settle Escrow
                              </button>
                            </div>
                          </div>
                        )}

                        {order.adminResolutionNotes && (
                          <p className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/35 rounded-lg p-2.5">
                            <strong>Admin Resolution:</strong>{' '}
                            {order.adminResolutionNotes}
                          </p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PARTNER KYC */}
      {subTab === 'partner_kyc' && (
        <div className="space-y-4">
          {partners.length === 0 ? (
            <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center text-sm text-slate-400">
              No rental partners registered yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {partners.map((p) => {
                const key = `partner_${p.partnerUid}`;
                const reasonVal = rejectDrafts[key] ?? p.rejectReason ?? '';
                return (
                  <article
                    key={p.partnerUid}
                    className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#D4AF37]">
                            {p.internalPartnerCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              p.verificationStatus === 'verified'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                : p.verificationStatus === 'rejected'
                                ? 'bg-red-950 text-red-300 border border-red-500/40'
                                : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                            }`}
                          >
                            {p.verificationStatus}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-white mt-1">
                          {p.ownerName}
                        </h3>
                        <p className="text-xs text-slate-400">
                          CNIC: {p.cnicNumber}{' '}
                          {p.ntnNumber ? `· NTN: ${p.ntnNumber}` : ''} · Payout:{' '}
                          {p.payoutAccount}
                        </p>
                        <p className="text-xs text-[#F4E4B0] mt-0.5">
                          Payout: 80% Rent (20% Fee) · 80% Sale (20% Fee) · 0% on Deposit
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { url: p.cnicFrontUrl, label: 'CNIC Front' },
                        { url: p.cnicBackUrl, label: 'CNIC Back' },
                        { url: p.selfieUrl, label: 'Owner Selfie' },
                      ].map((docImg) => (
                        <button
                          key={docImg.label}
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              url: docImg.url,
                              label: `${p.ownerName} · ${docImg.label}`,
                            })
                          }
                          className="rounded-xl overflow-hidden border border-white/10 bg-[#131620] hover:border-[#D4AF37] cursor-pointer text-left"
                        >
                          <img
                            src={docImg.url}
                            alt={docImg.label}
                            className="w-full h-24 object-cover"
                          />
                          <span className="block px-2 py-1 text-[10px] font-semibold text-slate-300">
                            {docImg.label}
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <input
                        type="text"
                        value={reasonVal}
                        onChange={(e) =>
                          setRejectDrafts((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                        placeholder="Rejection reason (mandatory if rejecting)"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/25 text-xs text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {(isUr ? KYC_REJECT_PRESETS_UR : KYC_REJECT_PRESETS_EN).map(
                          (preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setRejectDrafts((prev) => ({
                                  ...prev,
                                  [key]: preset,
                                }))
                              }
                              className="px-2 py-0.5 rounded bg-[#131620] border border-white/10 text-[10px] text-slate-300 hover:border-[#D4AF37]/50 cursor-pointer"
                            >
                              {preset}
                            </button>
                          )
                        )}
                      </div>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyId === p.partnerUid}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(p.partnerUid);
                            try {
                              await adminSetRentalPartnerVerification(
                                p,
                                'verified'
                              );
                              setFeedback(`${p.ownerName} verified!`);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Approve failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Approve Partner</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === p.partnerUid}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(p.partnerUid);
                            try {
                              await adminSetRentalPartnerVerification(
                                p,
                                'rejected',
                                reasonVal
                              );
                              setFeedback(
                                `${p.ownerName} rejected with reason.`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Reject failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-red-600/90 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject with Reason</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CUSTOMER KYC */}
      {subTab === 'customer_kyc' && (
        <div className="space-y-4">
          {customerKycs.length === 0 ? (
            <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center text-sm text-slate-400">
              No customer KYC submissions yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {customerKycs.map((kyc) => {
                const key = `cust_${kyc.userId}`;
                const reasonVal = rejectDrafts[key] ?? kyc.rejectReason ?? '';
                return (
                  <article
                    key={kyc.userId}
                    className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            kyc.kycStatus === 'verified'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                              : kyc.kycStatus === 'rejected'
                              ? 'bg-red-950 text-red-300 border border-red-500/40'
                              : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {kyc.kycStatus}
                        </span>
                        <h3 className="text-base font-bold text-white mt-1.5">
                          {kyc.fullName}
                        </h3>
                        <p className="text-xs text-slate-400">
                          CNIC: {kyc.cnicNumber}{' '}
                          {kyc.phone ? `· Phone: ${kyc.phone}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { url: kyc.cnicFrontUrl, label: 'CNIC Front' },
                        { url: kyc.cnicBackUrl, label: 'CNIC Back' },
                        { url: kyc.liveSelfieUrl, label: 'Live Photo' },
                      ].map((docImg) => (
                        <button
                          key={docImg.label}
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              url: docImg.url,
                              label: `${kyc.fullName} · ${docImg.label}`,
                            })
                          }
                          className="rounded-xl overflow-hidden border border-white/10 bg-[#131620] hover:border-[#D4AF37] cursor-pointer text-left"
                        >
                          <img
                            src={docImg.url}
                            alt={docImg.label}
                            className="w-full h-24 object-cover"
                          />
                          <span className="block px-2 py-1 text-[10px] font-semibold text-slate-300">
                            {docImg.label}
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <input
                        type="text"
                        value={reasonVal}
                        onChange={(e) =>
                          setRejectDrafts((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                        placeholder="Rejection reason (mandatory if rejecting)"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/25 text-xs text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {(isUr ? KYC_REJECT_PRESETS_UR : KYC_REJECT_PRESETS_EN).map(
                          (preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setRejectDrafts((prev) => ({
                                  ...prev,
                                  [key]: preset,
                                }))
                              }
                              className="px-2 py-0.5 rounded bg-[#131620] border border-white/10 text-[10px] text-slate-300 hover:border-[#D4AF37]/50 cursor-pointer"
                            >
                              {preset}
                            </button>
                          )
                        )}
                      </div>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyId === kyc.userId}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(kyc.userId);
                            try {
                              await adminSetCustomerKycVerification(
                                kyc,
                                'verified',
                                adminUser.id
                              );
                              setFeedback(
                                `Customer KYC verified for ${kyc.fullName}.`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Approve failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Approve KYC</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === kyc.userId}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(kyc.userId);
                            try {
                              await adminSetCustomerKycVerification(
                                kyc,
                                'rejected',
                                adminUser.id,
                                reasonVal
                              );
                              setFeedback(
                                `Customer KYC rejected for ${kyc.fullName}.`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Reject failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-red-600/90 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject with Reason</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ITEM APPROVALS */}
      {subTab === 'items' && (
        <div className="space-y-4">
          {items.length === 0 ? (
            <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center text-sm text-slate-400">
              No rental items uploaded yet.
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((item) => {
                const key = `item_${item.itemId}`;
                const reasonVal = rejectDrafts[key] ?? item.rejectReason ?? '';
                const photoList = [
                  { url: item.photos.front, label: '1. Front' },
                  { url: item.photos.back, label: '2. Back' },
                  { url: item.photos.closeUp, label: '3. Close-Up' },
                  { url: item.photos.flareGher, label: '4. Flare/Gher' },
                  { url: item.photos.wearSample, label: '5. Wear Sample' },
                  { url: item.photos.defectOrTag, label: '6. Tag/Defect' },
                ];

                return (
                  <article
                    key={item.itemId}
                    className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded text-[11px] font-bold ${
                              item.status === 'active'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                : item.status === 'pending_admin_review'
                                ? 'bg-amber-950 text-amber-300 border border-amber-500/40'
                                : 'bg-slate-800 text-slate-300 border border-white/10'
                            }`}
                          >
                            {item.status}
                          </span>
                          <span className="text-xs font-semibold text-[#F4E4B0]">
                            {formatSubCategoryTitle(item.subCategory)}
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            {item.itemId}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-white mt-1">
                          {item.titleEn} / {item.titleRoman}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Size: {item.size} · Color: {item.color} · Delivery:{' '}
                          {formatPKR(item.deliveryFee)} ({item.deliveryEstimate})
                          {' · '}Video: {item.videoDurationSec}s
                        </p>
                      </div>
                    </div>

                    {/* 6 Photos + 1 Video Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                      <div className="lg:col-span-8 grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {photoList.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() =>
                              setLightboxImage({
                                url: p.url,
                                label: `${item.titleEn} · ${p.label}`,
                              })
                            }
                            className="rounded-xl overflow-hidden border border-white/10 bg-[#131620] hover:border-[#D4AF37] cursor-pointer text-left"
                          >
                            <RentalWatermarkedPhoto
                              src={p.url}
                              alt={p.label}
                              className="w-full h-24"
                            />
                            <span className="block px-1.5 py-1 text-[10px] font-semibold text-slate-300 truncate">
                              {p.label}
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="lg:col-span-4 rounded-xl bg-[#131620] border border-white/10 p-2.5 flex flex-col justify-between">
                        <span className="text-[11px] font-bold text-[#D4AF37] inline-flex items-center gap-1 mb-1">
                          <Video className="w-3.5 h-3.5" />
                          360° Video ({item.videoDurationSec}s)
                        </span>
                        <video
                          src={item.videoUrl}
                          controls
                          className="w-full h-36 rounded-lg bg-black"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#131620] border border-amber-500/30 p-3 text-xs text-amber-200 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        Compliance Checklist: Confirm NO human face, NO shop board, and NO phone/WhatsApp number visible across all 6 photos &amp; video.
                      </span>
                    </div>

                    <div className="space-y-2">
                      <input
                        type="text"
                        value={reasonVal}
                        onChange={(e) =>
                          setRejectDrafts((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                        placeholder="Rejection reason (e.g., Face / Shop Board / Phone Number visible)"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/25 text-xs text-white"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {(isUr
                          ? ITEM_REJECT_PRESETS_UR
                          : ITEM_REJECT_PRESETS_EN
                        ).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setRejectDrafts((prev) => ({
                                ...prev,
                                [key]: preset,
                              }))
                            }
                            className="px-2 py-0.5 rounded bg-[#131620] border border-white/10 text-[10px] text-slate-300 hover:border-[#D4AF37]/50 cursor-pointer"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyId === item.itemId}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(item.itemId);
                            try {
                              await adminSetRentalItemApproval(item, true);
                              setFeedback(
                                `${item.titleEn} approved and published live!`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Approve failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Verify 6 Photos + Video &amp; Publish</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.itemId}
                          onClick={async () => {
                            setErrorMsg('');
                            setBusyId(item.itemId);
                            try {
                              await adminSetRentalItemApproval(
                                item,
                                false,
                                reasonVal
                              );
                              setFeedback(
                                `${item.titleEn} rejected for compliance.`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'Reject failed.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600/90 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject Item with Reason</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: ESCROW LEDGER */}
      {subTab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Filter ledger by Order ID, LTR Ref, Note..."
                className="w-full min-h-[40px] pl-10 pr-3 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs text-white"
              />
            </div>
            <select
              value={ledgerTypeFilter}
              onChange={(e) => setLedgerTypeFilter(e.target.value)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs text-white"
            >
              <option value="all">All Ledger Types</option>
              <option value="escrow_hold">Escrow Hold</option>
              <option value="platform_commission">Platform Commission</option>
              <option value="partner_payout">Partner Payout</option>
              <option value="late_fee_deduction">Late Fee Deduction</option>
              <option value="damage_deduction">Damage Deduction</option>
              <option value="customer_deposit_refund">Customer Deposit Refund</option>
              <option value="cancellation_fee_retained">Cancellation Fee Retained</option>
              <option value="customer_cancellation_refund">Customer Cancellation Refund</option>
              <option value="sale_conversion_payout">Sale Conversion Payout</option>
            </select>
          </div>

          {filteredLedger.length === 0 ? (
            <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center text-sm text-slate-400">
              No escrow ledger entries recorded yet.
            </div>
          ) : (
            <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#131620] border-b border-[#D4AF37]/20 text-slate-300 font-bold">
                      <th className="py-3 px-4">Order Ref</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Direction</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">Actor</th>
                      <th className="py-3 px-4">Note</th>
                      <th className="py-3 px-4">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {filteredLedger.map((entry) => (
                      <tr key={entry.ledgerId} className="hover:bg-[#131620]/60">
                        <td className="py-3 px-4 font-mono font-bold text-[#F4E4B0]">
                          {entry.referenceCode}
                        </td>
                        <td className="py-3 px-4 font-semibold text-white">
                          {entry.entryType}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                              entry.direction === 'credit'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/35'
                                : 'bg-amber-950 text-amber-300 border border-amber-500/35'
                            }`}
                          >
                            {entry.direction}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-white tabular-nums">
                          {formatPKR(entry.amountPkr)}
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          {entry.actorRole}
                        </td>
                        <td className="py-3 px-4 text-slate-300 max-w-xs">
                          {entry.note}
                        </td>
                        <td className="py-3 px-4 text-slate-400 tabular-nums whitespace-nowrap">
                          {formatPkDateTime(entry.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: COMMISSION OVERRIDE (WITH AUDIT LOG) & INVENTORY CAPS */}
      {subTab === 'config' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Admin-Only Commission Override */}
            <form
              onSubmit={(e) => void handleSaveCommissionOverride(e)}
              className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-white">
                  Commission Override (Admin Only · Logged)
                </h3>
              </div>
              <p className="text-xs text-slate-400">
                0% commission on Refundable Deposit and 100% Delivery Fee to Partner are enforced by system rules. Every override writes an immutable audit log entry.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Wedding Rent Fee (Default 20%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    step="0.5"
                    value={launchPct}
                    onChange={(e) => setLaunchPct(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Wedding Rent Flat Fee (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    step="0.5"
                    value={standardPct}
                    onChange={(e) => setStandardPct(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Sale Commission (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    step="0.5"
                    value={salePct}
                    onChange={(e) => setSalePct(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Pre-Delivery Cancellation Fee (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={cancelFeeInput}
                    onChange={(e) => setCancelFeeInput(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Mandatory Audit Reason *
                </label>
                <input
                  type="text"
                  required
                  value={auditReason}
                  onChange={(e) => setAuditReason(e.target.value)}
                  placeholder="e.g., Eid wedding season partner promotion"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#06070A] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingConfig ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Wallet className="w-4 h-4" />
                )}
                <span>Save Commission Override &amp; Write Audit Log</span>
              </button>
            </form>

            {/* Inventory Cap Control Per Sub-Category */}
            <form
              onSubmit={(e) => void handleSaveInventoryCaps(e)}
              className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#D4AF37]" />
                <h3 className="font-display text-base font-bold text-white">
                  Inventory Cap Control (Per Sub-Category)
                </h3>
              </div>
              <p className="text-xs text-slate-400">
                Default cap is 12–15 items per sub-category to prevent catalogue clutter. Increase limits per sub-category as Lahore inventory scales.
              </p>

              <div className="space-y-3">
                {[
                  {
                    sub: 'bridal_dress' as const,
                    label: 'Bridal Dresses - Rent & Sale',
                    value: capBridal,
                    setValue: setCapBridal,
                  },
                  {
                    sub: 'groom_dress' as const,
                    label: 'Groom Dresses - Rent & Sale',
                    value: capGroom,
                    setValue: setCapGroom,
                  },
                  {
                    sub: 'bridal_jewellery' as const,
                    label: 'Bridal Jewellery - 1 Carat Gold Plated Look',
                    value: capJewellery,
                    setValue: setCapJewellery,
                  },
                ].map((row) => (
                  <div
                    key={row.sub}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#131620] border border-white/10 p-3"
                  >
                    <div>
                      <p className="text-xs font-bold text-white">{row.label}</p>
                      <p className="text-[11px] text-slate-400">
                        Live Items: {itemCountsBySub[row.sub]} / {row.value}
                      </p>
                    </div>
                    <input
                      type="number"
                      min={12}
                      max={500}
                      value={row.value}
                      onChange={(e) => row.setValue(e.target.value)}
                      className="w-24 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D13] border border-[#D4AF37]/35 text-xs font-bold text-white text-right tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={savingCaps}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#06070A] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingCaps ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Award className="w-4 h-4" />
                )}
                <span>Update Sub-Category Inventory Caps</span>
              </button>
            </form>
          </div>

          {/* Commission Override Audit Log Table */}
          <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-white inline-flex items-center gap-2">
              <History className="w-4 h-4 text-[#D4AF37]" />
              <span>Commission Override Audit Log ({auditLogs.length})</span>
            </h3>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-400">
                No commission overrides logged yet. Default rates active: 20% Wedding Rent (80% Payout) / 20% Wedding Sale (80% Payout) / 0% on Refundable Deposit / Rs. 500 Cancellation Fee.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#131620] border-b border-white/10 text-slate-300 font-bold">
                      <th className="py-2.5 px-3">Timestamp</th>
                      <th className="py-2.5 px-3">Admin ID</th>
                      <th className="py-2.5 px-3">Old Values</th>
                      <th className="py-2.5 px-3">New Values</th>
                      <th className="py-2.5 px-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {auditLogs.map((log) => (
                      <tr key={log.logId}>
                        <td className="py-2.5 px-3 text-slate-400 tabular-nums whitespace-nowrap">
                          {formatPkDateTime(log.createdAt)}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-bold text-white">{log.adminEmail}</p>
                          <p className="font-mono text-[10px] text-slate-400">
                            {log.adminUid}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300 tabular-nums">
                          {Math.round(log.oldLaunchRentCommissionRate * 100)}% /{' '}
                          {Math.round(log.oldStandardRentCommissionRate * 100)}% /{' '}
                          {Math.round(log.oldSaleCommissionRate * 100)}% · Rs.{' '}
                          {log.oldCancellationFeePkr}
                        </td>
                        <td className="py-2.5 px-3 text-[#D4AF37] font-bold tabular-nums">
                          {Math.round(log.newLaunchRentCommissionRate * 100)}% /{' '}
                          {Math.round(log.newStandardRentCommissionRate * 100)}% /{' '}
                          {Math.round(log.newSaleCommissionRate * 100)}% · Rs.{' '}
                          {log.newCancellationFeePkr}
                        </td>
                        <td className="py-2.5 px-3 text-slate-200">{log.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Digital Agreement Viewer */}
      <RentalDigitalAgreementModal
        order={agreementOrder}
        language={language}
        onClose={() => setAgreementOrder(null)}
      />

      {/* Lightbox Modal for KYC & Item Media Inspection */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl flex items-center justify-between mb-3">
            <span className="text-sm font-bold text-[#F4E4B0]">
              {lightboxImage.label}
            </span>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.label}
            className="max-h-[80vh] max-w-full rounded-xl border border-[#D4AF37]/40 object-contain"
          />
        </div>
      )}
    </section>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  HardHat,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Star,
  Trash2,
  Wallet,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  BookingRecord,
  WorkerProfile,
  WorkerVerificationStatus,
} from '../../types';
import { ServiceJobEscrowDetails, ServiceJobRequest } from '../../types/jobs';
import { fetchEscrowDetails } from '../../services/jobsService';
import {
  formatPreferredDateDisplay,
  formatPreferredTimeDisplay,
  PK_TIME_ZONE,
} from '../../utils/i18n';
import {
  isFixedBookingMarkedExpired,
  isServiceJobMarkedExpired,
} from '../../utils/handymanAutoDetect';
import {
  ACTIVE_CANONICAL_SKILLS,
  CANONICAL_SKILL_LABELS,
  CanonicalSkill,
  parseSkills,
  serializeSkills,
  SPECIALTY_MAX_LENGTH,
} from '../../utils/skills';

export type BookingMobileFilter =
  | 'All'
  | 'Pending'
  | 'Payment Waiting'
  | 'Confirmed'
  | 'Completed'
  | 'Cancelled';

export type WorkerMobileFilter = 'All' | 'Pending' | 'Verified' | 'Rejected';

export type UnifiedAdminItem =
  | {
      kind: 'fixed';
      id: string;
      createdAt: string;
      booking: BookingRecord;
      refCode: string;
      title: string;
      area: string;
      dateLabel: string;
      timeLabel: string;
      amount: number;
      customerName: string;
      customerPhone: string;
      address: string;
      description: string;
      photos: string[];
      serviceHint: string;
      assignedWorker: string;
      assignedWorkerUid: string;
      assignedWorkerPhone: string;
      filterBucket: Exclude<BookingMobileFilter, 'All'>;
      statusLabel: string;
      statusBadgeClass: string;
      isPaymentWaiting: boolean;
      paymentMethodLabel: string;
      txnId: string;
      paymentSubmittedAt: string;
    }
  | {
      kind: 'bidding';
      id: string;
      createdAt: string;
      job: ServiceJobRequest;
      refCode: string;
      title: string;
      area: string;
      dateLabel: string;
      timeLabel: string;
      amount: number;
      customerName: string;
      customerPhone: string;
      address: string;
      description: string;
      photos: string[];
      serviceHint: string;
      assignedWorker: string;
      assignedWorkerUid: string;
      assignedWorkerPhone: string;
      filterBucket: Exclude<BookingMobileFilter, 'All'>;
      statusLabel: string;
      statusBadgeClass: string;
      isPaymentWaiting: boolean;
      paymentMethodLabel: string;
      txnId: string;
      paymentSubmittedAt: string;
    };

export function formatAdminAmount(amount: number): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return formatPKR(safe);
}

export function isSameLocalDay(iso?: string): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function formatTimeAgoLabel(iso?: string, isUr = false): string {
  if (!iso) return isUr ? 'Waqt mojood nahi' : 'Just submitted';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return isUr ? 'Waqt mojood nahi' : 'Just submitted';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return isUr ? 'Abhi abhi' : 'Just now';
  if (diffMin < 60) return isUr ? `${diffMin} min pehle` : `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isUr ? `${diffHr} ghante pehle` : `${diffHr}h ago`;
  return d.toLocaleString('en-PK', {
    timeZone: PK_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalizePkDigits(phone?: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0092')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `92${digits.slice(1)}`;
  else if (digits.startsWith('3') && digits.length === 10) digits = `92${digits}`;
  return digits.length >= 10 ? digits : null;
}

function buildTelHref(phone?: string): string | null {
  const digits = normalizePkDigits(phone);
  return digits ? `tel:+${digits}` : null;
}

function buildWaHref(phone?: string, message?: string): string | null {
  const digits = normalizePkDigits(phone);
  if (!digits) return null;
  const base = `https://wa.me/${digits}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

function resolveWorkerStatusLocal(worker: WorkerProfile): WorkerVerificationStatus {
  if (
    worker.status === 'Pending Verification' ||
    worker.status === 'Verified & Active' ||
    worker.status === 'Rejected / Blocked'
  ) {
    return worker.status;
  }
  return worker.active ? 'Verified & Active' : 'Pending Verification';
}

export function isFixedBookingPaymentWaiting(b: BookingRecord): boolean {
  if (b.status === 'Cancelled' || b.paymentStatus === 'Paid') return false;
  if ((b.adminNotes || '').toLowerCase().startsWith('payment rejected')) return false;
  return (
    b.paymentStatus === 'Awaiting Wallet PIN' ||
    (Boolean((b.transactionId || '').trim()) && b.paymentStatus !== 'Cash on Arrival')
  );
}

export function isBiddingJobPaymentWaiting(j: ServiceJobRequest): boolean {
  if ((j.status || '').toLowerCase() === 'cancelled') return false;
  return j.escrowStatus === 'awaiting_verification';
}

export function buildUnifiedAdminItems(
  bookings: BookingRecord[],
  biddingJobs: ServiceJobRequest[],
  isUr: boolean,
  nowMs: number = Date.now()
): UnifiedAdminItem[] {
  const fixed: UnifiedAdminItem[] = bookings.map((b) => {
    const waiting = isFixedBookingPaymentWaiting(b);
    const isExpired = isFixedBookingMarkedExpired(b, nowMs);
    let filterBucket: Exclude<BookingMobileFilter, 'All'> = 'Pending';
    let statusLabel = isUr ? 'Intizar' : 'Pending';
    let statusBadgeClass = 'bg-amber-500/20 text-amber-200 border-amber-400/50';

    if (isExpired) {
      filterBucket = 'Cancelled';
      statusLabel = isUr ? 'Waqt Guzar Gaya (Expired)' : 'Expired / Time Passed';
      statusBadgeClass = 'bg-red-500/15 text-red-200 border-red-400/50';
    } else if (b.status === 'Cancelled') {
      filterBucket = 'Cancelled';
      statusLabel = isUr ? 'Mansookh' : 'Cancelled';
      statusBadgeClass = 'bg-slate-700/60 text-slate-300 border-slate-500/50';
    } else if (b.status === 'Completed') {
      filterBucket = 'Completed';
      statusLabel = isUr ? 'Mukammal' : 'Completed';
      statusBadgeClass = 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50';
    } else if (waiting) {
      filterBucket = 'Payment Waiting';
      statusLabel = isUr ? 'Payment Tasdeeq' : 'Payment Waiting';
      statusBadgeClass = 'bg-red-500/20 text-red-200 border-red-400/55';
    } else if (b.paymentStatus === 'Paid' || Boolean(b.assignedWorker)) {
      filterBucket = 'Confirmed';
      statusLabel = isUr ? 'Confirmed' : 'Confirmed';
      statusBadgeClass = 'bg-sky-500/20 text-sky-200 border-sky-400/50';
    }

    const advance = Number(b.advanceAmount ?? Math.round((Number(b.price) || 0) * 0.2)) || 0;
    const areaFromAddr = (b.address || '').split(',').slice(-2).join(', ').trim() || b.address || 'Lahore';

    return {
      kind: 'fixed',
      id: b.id,
      createdAt: b.createdAt || '',
      booking: b,
      refCode: b.referenceCode || b.id.slice(0, 8),
      title: b.serviceName || b.categoryName || 'Booking',
      area: areaFromAddr,
      dateLabel: b.date || '',
      timeLabel: b.timeSlot || '',
      amount: Number(b.price) || 0,
      customerName: b.customerName || 'Customer',
      customerPhone: b.customerPhone || '',
      address: b.address || '',
      description: b.notes || '',
      photos: [],
      serviceHint: `${b.categoryName || ''} ${b.categoryId || ''} ${b.serviceName || ''}`.trim(),
      assignedWorker: b.workerName || b.assignedWorker || '',
      assignedWorkerUid: b.workerId || b.assignedWorkerUid || '',
      assignedWorkerPhone: b.workerPhone || b.assignedWorkerPhone || '',
      filterBucket,
      statusLabel,
      statusBadgeClass,
      isPaymentWaiting: waiting,
      paymentMethodLabel:
        b.paymentMethod === 'Direct Transfer to Admin JazzCash/EasyPaisa'
          ? 'JazzCash / EasyPaisa'
          : b.paymentMethod || 'JazzCash / EasyPaisa',
      txnId: b.transactionId || '',
      paymentSubmittedAt: b.createdAt || '',
    };
  });

  const bidding: UnifiedAdminItem[] = biddingJobs.map((j) => {
    const waiting = isBiddingJobPaymentWaiting(j);
    const isExpired = isServiceJobMarkedExpired(j, nowMs);
    const norm = (j.status || '').trim().toLowerCase();
    let filterBucket: Exclude<BookingMobileFilter, 'All'> = 'Pending';
    let statusLabel = isUr ? 'Rates Intizar' : 'Pending';
    let statusBadgeClass = 'bg-amber-500/20 text-amber-200 border-amber-400/50';

    if (isExpired) {
      filterBucket = 'Cancelled';
      statusLabel = isUr ? 'Waqt Guzar Gaya (Expired)' : 'Expired / Time Passed';
      statusBadgeClass = 'bg-red-500/15 text-red-200 border-red-400/50';
    } else if (norm === 'cancelled') {
      filterBucket = 'Cancelled';
      statusLabel = isUr ? 'Mansookh' : 'Cancelled';
      statusBadgeClass = 'bg-slate-700/60 text-slate-300 border-slate-500/50';
    } else if (
      norm === 'completed' ||
      norm === 'completed_awaiting_release' ||
      norm === 'released' ||
      j.escrowStatus === 'released'
    ) {
      filterBucket = 'Completed';
      statusLabel = isUr ? 'Mukammal' : 'Completed';
      statusBadgeClass = 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50';
    } else if (waiting) {
      filterBucket = 'Payment Waiting';
      statusLabel = isUr ? 'Payment Tasdeeq' : 'Payment Waiting';
      statusBadgeClass = 'bg-red-500/20 text-red-200 border-red-400/55';
    } else if (
      norm === 'confirmed' ||
      norm === 'escrow_confirmed' ||
      norm === 'in_progress' ||
      j.escrowStatus === 'held_in_escrow'
    ) {
      filterBucket = 'Confirmed';
      statusLabel =
        norm === 'in_progress'
          ? isUr
            ? 'Kaam Jari'
            : 'In Progress'
          : isUr
          ? 'Confirmed'
          : 'Confirmed';
      statusBadgeClass = 'bg-sky-500/20 text-sky-200 border-sky-400/50';
    }

    const amount = Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0;
    const assigned = j.workerName || j.acceptedPartnerName || j.partnerName || '';

    return {
      kind: 'bidding',
      id: `bidding-${j.jobId}`,
      createdAt: j.createdAt || j.updatedAt || '',
      job: j,
      refCode: j.referenceCode || j.jobId.slice(0, 8),
      title: j.issueTitle || j.subCategoryTitle || 'Service Request',
      area: j.lahoreArea || 'Lahore',
      dateLabel: formatPreferredDateDisplay(j.preferredDate || '', isUr ? 'ur' : 'en'),
      timeLabel: formatPreferredTimeDisplay(j.preferredTime || '', isUr ? 'ur' : 'en'),
      amount,
      customerName: j.customerName || j.customerFullName || j.customerFirstName || 'Customer',
      customerPhone: j.customerPhone || j.phone || '',
      address: j.fullAddress || j.address || '',
      description: j.issueDescription || '',
      photos: Array.isArray(j.photos) ? j.photos.filter(Boolean) : [],
      serviceHint: `${j.categoryId || ''} ${j.subCategoryTitle || ''} ${j.subCategoryId || ''} ${j.issueTitle || ''}`.trim(),
      assignedWorker: assigned,
      assignedWorkerUid: j.workerId || j.acceptedPartnerUid || j.partnerId || '',
      assignedWorkerPhone: j.workerPhone || j.acceptedPartnerPhone || '',
      filterBucket,
      statusLabel,
      statusBadgeClass,
      isPaymentWaiting: waiting,
      paymentMethodLabel: j.paymentMethod || 'JazzCash / EasyPaisa',
      txnId: j.escrowTransactionId || '',
      paymentSubmittedAt: j.escrowPaidAt || j.updatedAt || j.createdAt || '',
    };
  });

  return [...fixed, ...bidding].sort((a, b) => {
    const tsA = Date.parse(a.createdAt) || 0;
    const tsB = Date.parse(b.createdAt) || 0;
    return tsB - tsA;
  });
}

/* ---------------- Sticky Section Back Bar ---------------- */
export const AdminStickyBackBar: React.FC<{
  title: string;
  onBack: () => void;
  isUr?: boolean;
  rightSlot?: React.ReactNode;
}> = ({ title, onBack, isUr = false, rightSlot }) => (
  <div className="sticky top-16 z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-3 bg-[#06070A]/95 backdrop-blur-md border-b border-[#D4AF37]/20 flex items-center justify-between gap-3">
    <button
      type="button"
      onClick={onBack}
      className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#131620] hover:bg-[#1E2333] border-2 border-[#D4AF37]/40 text-white text-base font-bold inline-flex items-center gap-2 cursor-pointer shrink-0 active:scale-[0.98] transition-all"
    >
      <ArrowLeft className="w-5 h-5 text-[#D4AF37]" />
      <span>{isUr ? 'Wapas' : 'Back'}</span>
    </button>
    <h1 className="flex-1 min-w-0 text-right sm:text-center font-display text-lg sm:text-xl font-bold text-white truncate">
      {title}
    </h1>
    {rightSlot ? <div className="shrink-0">{rightSlot}</div> : <div className="hidden sm:block w-[92px]" />}
  </div>
);

/* ---------------- 1. ADMIN HOME (ONLY 4 BIG BUTTON CARDS) ---------------- */
export const AdminHomeView: React.FC<{
  totalBookingsCount: number;
  paymentsToVerifyCount: number;
  pendingWorkersCount: number;
  todayEarningsRs: number;
  isUr: boolean;
  onOpenSection: (section: 'bookings' | 'payments' | 'workers' | 'earnings') => void;
}> = ({
  totalBookingsCount,
  paymentsToVerifyCount,
  pendingWorkersCount,
  todayEarningsRs,
  isUr,
  onOpenSection,
}) => {
  return (
    <div className="max-w-xl mx-auto py-4 sm:py-8">
      <div className="grid grid-cols-1 gap-4">
        {/* Card 1: Bookings */}
        <button
          type="button"
          onClick={() => onOpenSection('bookings')}
          className="w-full min-h-[112px] p-5 sm:p-6 rounded-3xl bg-[#111520] hover:bg-[#171C2B] border-2 border-[#D4AF37]/35 hover:border-[#D4AF37] shadow-lg flex items-center justify-between gap-4 text-left cursor-pointer active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <ClipboardList className="w-8 h-8 text-[#D4AF37]" />
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-2xl font-display font-bold text-white">
                {isUr ? 'Bookings' : 'Bookings'}
              </p>
              <p className="text-sm text-slate-400 mt-0.5">
                {isUr ? 'Tamam orders aur jobs dekhein' : 'View all orders & jobs'}
              </p>
            </div>
          </div>
          <span className="min-w-[54px] h-[54px] px-3 rounded-2xl bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-[#F4E4B0] text-2xl font-extrabold tabular-nums flex items-center justify-center shrink-0">
            {totalBookingsCount}
          </span>
        </button>

        {/* Card 2: Payments to Verify (RED badge) */}
        <button
          type="button"
          onClick={() => onOpenSection('payments')}
          className={`w-full min-h-[112px] p-5 sm:p-6 rounded-3xl border-2 shadow-lg flex items-center justify-between gap-4 text-left cursor-pointer active:scale-[0.99] transition-all ${
            paymentsToVerifyCount > 0
              ? 'bg-red-950/35 hover:bg-red-950/50 border-red-500/70'
              : 'bg-[#111520] hover:bg-[#171C2B] border-[#D4AF37]/35 hover:border-[#D4AF37]'
          }`}
        >
          <div className="flex items-center gap-4 min-w-0">
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 border ${
                paymentsToVerifyCount > 0
                  ? 'bg-red-500/20 border-red-400/50'
                  : 'bg-emerald-500/15 border-emerald-400/40'
              }`}
            >
              <Wallet
                className={`w-8 h-8 ${
                  paymentsToVerifyCount > 0 ? 'text-red-400' : 'text-emerald-400'
                }`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-2xl font-display font-bold text-white">
                {isUr ? 'Payments Tasdeeq' : 'Payments to Verify'}
              </p>
              <p className="text-sm text-slate-400 mt-0.5">
                {isUr ? 'JazzCash / EasyPaisa TXN check' : 'Check JazzCash / EasyPaisa TXN'}
              </p>
            </div>
          </div>
          <span
            className={`min-w-[54px] h-[54px] px-3 rounded-2xl text-2xl font-extrabold tabular-nums flex items-center justify-center shrink-0 ${
              paymentsToVerifyCount > 0
                ? 'bg-red-600 text-white shadow-lg shadow-red-950/50'
                : 'bg-slate-800 text-slate-300 border border-slate-600'
            }`}
          >
            {paymentsToVerifyCount}
          </span>
        </button>

        {/* Card 3: Workers */}
        <button
          type="button"
          onClick={() => onOpenSection('workers')}
          className="w-full min-h-[112px] p-5 sm:p-6 rounded-3xl bg-[#111520] hover:bg-[#171C2B] border-2 border-[#D4AF37]/35 hover:border-[#D4AF37] shadow-lg flex items-center justify-between gap-4 text-left cursor-pointer active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shrink-0">
              <HardHat className="w-8 h-8 text-sky-400" />
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-2xl font-display font-bold text-white">
                {isUr ? 'Workers / Partners' : 'Workers'}
              </p>
              <p className="text-sm text-slate-400 mt-0.5">
                {isUr ? 'Unverified tasdeeq baqi' : 'Pending approval count'}
              </p>
            </div>
          </div>
          <span
            className={`min-w-[54px] h-[54px] px-3 rounded-2xl text-2xl font-extrabold tabular-nums flex items-center justify-center shrink-0 ${
              pendingWorkersCount > 0
                ? 'bg-amber-500 text-[#06070A]'
                : 'bg-slate-800 text-slate-300 border border-slate-600'
            }`}
          >
            {pendingWorkersCount}
          </span>
        </button>

        {/* Card 4: Earnings */}
        <button
          type="button"
          onClick={() => onOpenSection('earnings')}
          className="w-full min-h-[112px] p-5 sm:p-6 rounded-3xl bg-[#111520] hover:bg-[#171C2B] border-2 border-[#D4AF37]/35 hover:border-[#D4AF37] shadow-lg flex items-center justify-between gap-4 text-left cursor-pointer active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <BarChart3 className="w-8 h-8 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-2xl font-display font-bold text-white">
                {isUr ? 'Kamai (Earnings)' : 'Earnings'}
              </p>
              <p className="text-sm text-slate-400 mt-0.5">
                {isUr ? 'Aaj ki kul raqam' : 'Today total'}
              </p>
            </div>
          </div>
          <span className="px-3.5 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-lg sm:text-xl font-extrabold tabular-nums shrink-0">
            {formatAdminAmount(todayEarningsRs)}
          </span>
        </button>
      </div>
    </div>
  );
};

function isPlaceholderWorkerName(name?: string): boolean {
  const clean = (name || '').trim().toLowerCase();
  return !clean || clean === 'service partner' || clean === 'verified test partner' || clean === 'partner';
}

function getWorkerSpecialtyMatchScore(worker: WorkerProfile, item: UnifiedAdminItem): number {
  const spec = (worker.specialty || '').trim().toLowerCase();
  const hint = `${item.serviceHint} ${item.title}`.toLowerCase();
  if (!spec || !hint) return 0;
  if (hint.includes(spec)) return 2;
  const specTokens = spec.split(/[\s,/&_-]+/).filter((t) => t.length >= 2);
  const keywordGroups: string[][] = [
    ['solar', 'panel', 'inverter'],
    ['car', 'wash', 'detail', 'vehicle'],
    ['courier', 'delivery', 'parcel', 'rider', 'pickup'],
    ['rental', 'rent', 'wedding', 'shadi', 'dress'],
    ['handyman', 'plumb', 'pipe', 'leak', 'tap', 'electric', 'wire', 'fan', 'ac', 'geyser', 'carpenter', 'paint', 'repair', 'switch', 'socket', 'motor', 'pump', 'appliance'],
  ];
  for (const t of specTokens) {
    if (hint.includes(t)) return 2;
  }
  for (const group of keywordGroups) {
    const workerInGroup = group.some((kw) => spec.includes(kw));
    const itemInGroup = group.some((kw) => hint.includes(kw));
    if (workerInGroup && itemInGroup) return 1;
  }
  return 0;
}

function getWorkerAreaMatchScore(worker: WorkerProfile, itemArea: string): number {
  const wArea = (worker.area || '').trim().toLowerCase();
  const iArea = (itemArea || '').trim().toLowerCase();
  if (!wArea || !iArea) return 0;
  if (wArea === 'all lahore' || wArea.includes('all lahore')) return 1;
  if (iArea.includes(wArea) || wArea.includes(iArea)) return 2;
  const wTokens = wArea.split(/[\s,/&-]+/).filter((t) => t.length >= 3);
  if (wTokens.some((t) => iArea.includes(t))) return 2;
  return 0;
}

interface WorkerComputedStats {
  totalJobs: number;
  avgRating: string | null;
  ratingCount: number;
}

function computeWorkerStatsMap(
  bookings: BookingRecord[],
  biddingJobs: ServiceJobRequest[]
): Record<string, WorkerComputedStats> {
  const map: Record<string, { jobs: number; ratingSum: number; ratingCount: number }> = {};
  const addEntry = (uid: string | undefined, rating: number | undefined) => {
    if (!uid) return;
    if (!map[uid]) map[uid] = { jobs: 0, ratingSum: 0, ratingCount: 0 };
    map[uid].jobs += 1;
    if (typeof rating === 'number' && rating > 0) {
      map[uid].ratingSum += rating;
      map[uid].ratingCount += 1;
    }
  };
  for (const b of bookings) {
    if (b.status === 'Cancelled') continue;
    addEntry(b.assignedWorkerUid, b.customerRating);
  }
  for (const j of biddingJobs) {
    if ((j.status || '').toLowerCase() === 'cancelled') continue;
    addEntry(j.acceptedPartnerUid, j.customerRating);
  }
  const out: Record<string, WorkerComputedStats> = {};
  for (const [uid, v] of Object.entries(map)) {
    out[uid] = {
      totalJobs: v.jobs,
      avgRating: v.ratingCount > 0 ? (v.ratingSum / v.ratingCount).toFixed(1) : null,
      ratingCount: v.ratingCount,
    };
  }
  return out;
}

/* ---------------- ASSIGN WORKER FULL-SCREEN PICKER ---------------- */
const AdminAssignWorkerPicker: React.FC<{
  item: UnifiedAdminItem;
  verifiedWorkers: WorkerProfile[];
  workerStats: Record<string, WorkerComputedStats>;
  isUr: boolean;
  assigningWorkerUid: string | null;
  assignError: string;
  onClose: () => void;
  onGoToWorkers: () => void;
  onPickWorker: (worker: WorkerProfile) => Promise<void>;
}> = ({
  item,
  verifiedWorkers,
  workerStats,
  isUr,
  assigningWorkerUid,
  assignError,
  onClose,
  onGoToWorkers,
  onPickWorker,
}) => {
  const [query, setQuery] = useState('');

  const rankedWorkers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = verifiedWorkers
      .filter((w) => {
        if (!q) return true;
        return (
          (w.name || '').toLowerCase().includes(q) ||
          (w.phone || '').toLowerCase().includes(q) ||
          (w.area || '').toLowerCase().includes(q) ||
          (w.specialty || '').toLowerCase().includes(q)
        );
      })
      .map((w) => {
        const serviceScore = getWorkerSpecialtyMatchScore(w, item);
        const areaScore = getWorkerAreaMatchScore(w, item.area);
        return {
          worker: w,
          serviceScore,
          areaScore,
        };
      });

    return list.sort((a, b) => {
      // 1. Matching service workers first
      if (b.serviceScore !== a.serviceScore) return b.serviceScore - a.serviceScore;
      // 2. Then same area workers
      if (b.areaScore !== a.areaScore) return b.areaScore - a.areaScore;
      // 3. Online workers first
      if (Boolean(b.worker.active) !== Boolean(a.worker.active)) {
        return b.worker.active ? 1 : -1;
      }
      return (a.worker.name || '').localeCompare(b.worker.name || '');
    });
  }, [verifiedWorkers, query, item]);

  return (
    <div
      className="fixed inset-0 z-[65] bg-[#06070A] overflow-y-auto overflow-x-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={isUr ? 'Worker Chunein' : 'Assign Worker'}
    >
      {/* Sticky Top Header */}
      <div className="sticky top-0 z-10 bg-[#0B0E16]/95 backdrop-blur-md border-b border-[#D4AF37]/30 px-4 py-3">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[52px] px-4 rounded-2xl bg-[#161B29] hover:bg-[#1F273B] border-2 border-[#D4AF37]/45 text-white text-base font-bold inline-flex items-center gap-2 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5 text-[#D4AF37]" />
            <span>{isUr ? 'Wapas' : 'Back'}</span>
          </button>
          <div className="min-w-0 flex-1 text-right">
            <p className="font-mono text-xs font-extrabold text-[#F4E4B0] truncate">
              {item.refCode}
            </p>
            <p className="text-sm sm:text-base font-bold text-white truncate">
              {isUr ? 'Worker Chunein' : 'Assign Worker'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[52px] min-h-[52px] rounded-2xl bg-[#161B29] border border-slate-700 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-4 pb-10 space-y-4">
        {/* Booking brief */}
        <div className="p-3.5 rounded-2xl bg-[#111520] border border-[#D4AF37]/30 space-y-1">
          <p className="text-base font-bold text-white break-words">{item.title}</p>
          <p className="text-xs sm:text-sm text-slate-300 flex items-center gap-1.5 min-w-0">
            <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span className="truncate">{item.area || 'Lahore'}</span>
          </p>
        </div>

        {/* Search box */}
        <div className="relative">
          <Search className="w-5 h-5 text-[#D4AF37] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isUr
                ? 'Worker naam, phone ya area likhein...'
                : 'Search worker name, phone, area...'
            }
            className="w-full min-h-[52px] pl-12 pr-4 rounded-2xl bg-[#111520] border-2 border-[#D4AF37]/35 focus:border-[#D4AF37] text-base text-white placeholder:text-slate-400 outline-none"
          />
        </div>

        {assignError && (
          <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-500/60 text-red-200 text-sm font-semibold">
            {assignError}
          </div>
        )}

        {/* Empty state: no verified workers in app */}
        {verifiedWorkers.length === 0 ? (
          <div className="p-6 sm:p-8 rounded-3xl bg-[#111520] border-2 border-amber-500/45 text-center space-y-4">
            <HardHat className="w-12 h-12 text-amber-400 mx-auto" />
            <p className="text-lg font-bold text-white">
              {isUr ? 'Koi verified worker mojood nahi' : 'No verified worker available'}
            </p>
            <button
              type="button"
              onClick={onGoToWorkers}
              className="w-full min-h-[52px] px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <HardHat className="w-5 h-5" />
              <span>{isUr ? 'Workers Section Kholein' : 'Go to Workers'}</span>
            </button>
          </div>
        ) : rankedWorkers.length === 0 ? (
          <div className="p-6 rounded-3xl bg-[#111520] border border-slate-700 text-center space-y-3">
            <p className="text-base font-semibold text-slate-200">
              {isUr ? 'Is search se koi worker nahi mila.' : 'No matching verified worker found.'}
            </p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="w-full min-h-[52px] rounded-2xl bg-[#1B2234] text-[#F4E4B0] text-base font-bold cursor-pointer"
            >
              {isUr ? 'Search Saaf Karein' : 'Clear Search'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {rankedWorkers.map(({ worker: w, serviceScore, areaScore }) => {
              const stats = workerStats[w.uid] || {
                totalJobs: 0,
                avgRating: null,
                ratingCount: 0,
              };
              const isOnline = w.active === true;
              const isBusy = assigningWorkerUid === w.uid;
              const isCurrentlyAssigned = item.assignedWorkerUid === w.uid && !isPlaceholderWorkerName(item.assignedWorker);

              return (
                <article
                  key={w.uid}
                  className={`p-4 rounded-3xl border-2 space-y-3 ${
                    isCurrentlyAssigned
                      ? 'bg-[#13201B] border-emerald-500/65'
                      : serviceScore > 0
                      ? 'bg-[#131826] border-[#D4AF37]/55'
                      : 'bg-[#0F131D] border-slate-700/75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <h3 className="text-lg font-extrabold text-white break-words">
                        {w.name}
                      </h3>
                      <p className="text-sm text-[#F4E4B0] font-semibold mt-0.5 break-words">
                        {w.specialty || (isUr ? 'General Service' : 'General Service')}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap ${
                        isOnline
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-slate-800 border-slate-600 text-slate-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isOnline ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                      />
                      <span>{isOnline ? 'Online' : 'Offline'}</span>
                    </span>
                  </div>

                  {/* Match badges */}
                  {(serviceScore > 0 || areaScore >= 2) && (
                    <div className="flex flex-wrap gap-1.5">
                      {serviceScore > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/45 text-[#F4E4B0] text-xs font-bold">
                          {isUr ? 'Same Service' : 'Matching Service'}
                        </span>
                      )}
                      {areaScore >= 2 && (
                        <span className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/45 text-sky-200 text-xs font-bold">
                          {isUr ? 'Same Area' : 'Same Area'}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Details grid */}
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-[#0A0D14] border border-slate-800 text-xs sm:text-sm">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-400">{isUr ? 'Ilaqa' : 'Area'}</p>
                      <p className="font-bold text-white truncate">{w.area || 'Lahore'}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-400">{isUr ? 'Phone' : 'Phone'}</p>
                      <p className="font-bold text-white tabular-nums truncate">
                        {w.phone || (isUr ? 'Nahi hai' : 'Not provided')}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">{isUr ? 'Rating' : 'Rating'}</p>
                      <p className="font-bold text-[#F4E4B0] inline-flex items-center gap-1 tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                        <span>
                          {stats.avgRating
                            ? `${stats.avgRating} (${stats.ratingCount})`
                            : isUr
                            ? 'Naya'
                            : 'New'}
                        </span>
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">{isUr ? 'Kul Jobs' : 'Total Jobs'}</p>
                      <p className="font-bold text-white tabular-nums">{stats.totalJobs}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(assigningWorkerUid)}
                    onClick={() => void onPickWorker(w)}
                    className="w-full min-h-[52px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    {isBusy ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5" />
                    )}
                    <span>
                      {isCurrentlyAssigned
                        ? isUr
                          ? 'Assigned (Dobara Assign)'
                          : 'Assigned (Assign Again)'
                        : isUr
                        ? 'Ye Worker Assign Karein'
                        : 'Assign This Worker'}
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------------- 2. BOOKINGS SECTION ---------------- */
export const AdminBookingsMobileView: React.FC<{
  items: UnifiedAdminItem[];
  rawBookings: BookingRecord[];
  rawBiddingJobs: ServiceJobRequest[];
  workers: WorkerProfile[];
  isUr: boolean;
  updatingId: string | null;
  actionError: string;
  onBack: () => void;
  onGoToWorkers: () => void;
  onOpenLightbox: (url: string, caption: string) => void;
  onAssignWorker: (
    booking: BookingRecord,
    worker: WorkerProfile,
    alsoMarkPaid?: boolean
  ) => Promise<void>;
  onAssignBiddingWorker: (
    job: ServiceJobRequest,
    worker: WorkerProfile
  ) => Promise<void>;
  onMarkCompleted: (booking: BookingRecord) => Promise<void>;
  onRequestDeleteFixed: (booking: BookingRecord) => void;
  onDeleteBiddingJob: (jobId: string) => Promise<void>;
  onJumpToPayments: () => void;
}> = ({
  items,
  rawBookings,
  rawBiddingJobs,
  workers,
  isUr,
  updatingId,
  actionError,
  onBack,
  onGoToWorkers,
  onOpenLightbox,
  onAssignWorker,
  onAssignBiddingWorker,
  onMarkCompleted,
  onRequestDeleteFixed,
  onDeleteBiddingJob,
  onJumpToPayments,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BookingMobileFilter>('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const [pickerItemId, setPickerItemId] = useState<string | null>(null);
  const [assigningWorkerUid, setAssigningWorkerUid] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string>('');
  const [assignSuccessMsg, setAssignSuccessMsg] = useState<string>('');
  const [assignedOverride, setAssignedOverride] = useState<
    Record<string, { uid: string; name: string; phone: string }>
  >({});
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [escrowMap, setEscrowMap] = useState<Record<string, ServiceJobEscrowDetails | null>>({});
  const [loadingEscrowId, setLoadingEscrowId] = useState<string | null>(null);

  const verifiedWorkers = useMemo(
    () => workers.filter((w) => resolveWorkerStatusLocal(w) === 'Verified & Active'),
    [workers]
  );

  const workerByUid = useMemo(() => {
    const map = new Map<string, WorkerProfile>();
    for (const w of workers) map.set(w.uid, w);
    return map;
  }, [workers]);

  const workerStats = useMemo(
    () => computeWorkerStatsMap(rawBookings, rawBiddingJobs),
    [rawBookings, rawBiddingJobs]
  );

  const pickerItem = useMemo(
    () => (pickerItemId ? items.find((i) => i.id === pickerItemId) || null : null),
    [items, pickerItemId]
  );

  // Fetch private address/phone for expanded bidding job
  useEffect(() => {
    if (!openId) return;
    const item = items.find((i) => i.id === openId);
    if (!item || item.kind !== 'bidding') return;
    const jobId = item.job.jobId;
    if (escrowMap[jobId] !== undefined) return;
    let active = true;
    setLoadingEscrowId(jobId);
    void fetchEscrowDetails(jobId)
      .then((details) => {
        if (!active) return;
        setEscrowMap((prev) => ({ ...prev, [jobId]: details }));
      })
      .finally(() => {
        if (active) setLoadingEscrowId((cur) => (cur === jobId ? null : cur));
      });
    return () => {
      active = false;
    };
  }, [openId, items, escrowMap]);

  const filterOptions: BookingMobileFilter[] = [
    'All',
    'Pending',
    'Payment Waiting',
    'Confirmed',
    'Completed',
    'Cancelled',
  ];

  const filterCounts = useMemo(() => {
    const counts: Record<BookingMobileFilter, number> = {
      All: items.length,
      Pending: 0,
      'Payment Waiting': 0,
      Confirmed: 0,
      Completed: 0,
      Cancelled: 0,
    };
    for (const item of items) {
      counts[item.filterBucket] += 1;
    }
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'All' && item.filterBucket !== filter) return false;
      if (!q) return true;
      const privateDetails = item.kind === 'bidding' ? escrowMap[item.job.jobId] : null;
      return (
        item.refCode.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.customerPhone.toLowerCase().includes(q) ||
        (privateDetails?.customerPhone || '').toLowerCase().includes(q) ||
        item.area.toLowerCase().includes(q) ||
        item.address.toLowerCase().includes(q) ||
        (privateDetails?.fullAddress || '').toLowerCase().includes(q) ||
        item.assignedWorker.toLowerCase().includes(q)
      );
    });
  }, [items, filter, search, escrowMap]);

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-8">
      <AdminStickyBackBar
        title={isUr ? `Bookings (${items.length})` : `Bookings (${items.length})`}
        onBack={onBack}
        isUr={isUr}
      />

      {/* Big search box */}
      <div className="relative">
        <Search className="w-5 h-5 text-[#D4AF37] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            isUr
              ? 'LTJ number, naam, phone, area likhein...'
              : 'Search LTJ number, name, phone, area...'
          }
          className="w-full min-h-[54px] pl-12 pr-4 rounded-2xl bg-[#111520] border-2 border-[#D4AF37]/30 focus:border-[#D4AF37] text-base text-white placeholder:text-slate-400 outline-none"
        />
      </div>

      {/* Filter buttons in a row */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {filterOptions.map((opt) => {
          const active = filter === opt;
          const isPayWaiting = opt === 'Payment Waiting';
          return (
            <button
              key={opt}
              type="button"
              onClick={() => setFilter(opt)}
              className={`min-h-[44px] px-4 py-2 rounded-2xl text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer border-2 transition-all inline-flex items-center gap-1.5 ${
                active
                  ? isPayWaiting
                    ? 'bg-red-600 border-red-400 text-white'
                    : 'bg-[#D4AF37] border-[#F4E4B0] text-[#06070A]'
                  : 'bg-[#111520] border-slate-700/80 text-slate-200 hover:border-[#D4AF37]/50'
              }`}
            >
              <span>{opt}</span>
              <span
                className={`px-1.5 py-0.5 rounded-lg text-xs tabular-nums ${
                  active
                    ? isPayWaiting
                      ? 'bg-white/20 text-white'
                      : 'bg-black/20 text-[#06070A]'
                    : isPayWaiting && filterCounts[opt] > 0
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {filterCounts[opt]}
              </span>
            </button>
          );
        })}
      </div>

      {assignSuccessMsg && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-emerald-950/75 border-2 border-emerald-400/70 text-emerald-100 text-base font-extrabold flex items-center justify-between gap-3 shadow-lg"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="break-words">{assignSuccessMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setAssignSuccessMsg('')}
            aria-label="Dismiss"
            className="min-w-[36px] min-h-[36px] rounded-xl bg-emerald-900/60 text-emerald-200 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-500/60 text-red-200 text-sm font-semibold">
          {actionError}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="p-8 rounded-3xl bg-[#111520] border border-[#D4AF37]/20 text-center text-slate-300">
          {isUr ? 'Koi booking nahi mili.' : 'No bookings found.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const isOpen = openId === item.id;
            const privateDetails = item.kind === 'bidding' ? escrowMap[item.job.jobId] : null;
            const resolvedPhone = item.customerPhone || privateDetails?.customerPhone || '';
            const resolvedAddress = item.address || privateDetails?.fullAddress || privateDetails?.address || item.area;
            const telHref = buildTelHref(resolvedPhone);
            const waMsg = `Assalam-o-Alaikum ${item.customerName}, LahoreTask Admin se baat ho rahi hai aap ki booking ${item.refCode} (${item.title}) ke silsile mein.`;
            const waHref = buildWaHref(resolvedPhone, waMsg);

            const override = assignedOverride[item.id];
            const effectiveWorkerUid = override?.uid || item.assignedWorkerUid || '';
            const matchedWorker = effectiveWorkerUid ? workerByUid.get(effectiveWorkerUid) : undefined;
            const effectiveWorkerName =
              override?.name || matchedWorker?.name || item.assignedWorker || '';
            const effectiveWorkerPhone =
              override?.phone || item.assignedWorkerPhone || matchedWorker?.phone || '';
            const hasRealAssignedWorker =
              Boolean(effectiveWorkerName) &&
              (!isPlaceholderWorkerName(effectiveWorkerName) || Boolean(matchedWorker));
            const workerTelHref = buildTelHref(effectiveWorkerPhone);
            const workerWaMsg = `Assalam-o-Alaikum ${effectiveWorkerName}, LahoreTask se aap ko naya kaam assign hua hai: ${item.refCode} (${item.title}) - Area: ${item.area}. Barah-e-karam apni Partner App check karein.`;
            const workerWaHref = buildWaHref(effectiveWorkerPhone, workerWaMsg);

            return (
              <article
                key={item.id}
                className={`rounded-3xl border-2 overflow-hidden transition-colors ${
                  isOpen
                    ? 'bg-[#131826] border-[#D4AF37]/70'
                    : 'bg-[#0E111A] border-slate-700/70'
                }`}
              >
                {/* Closed card summary */}
                <div className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block font-mono text-sm font-extrabold text-[#F4E4B0] tabular-nums">
                        {item.refCode}
                      </span>
                      <h3 className="text-base sm:text-lg font-bold text-white leading-snug mt-0.5 break-words">
                        {item.title}
                      </h3>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-xl border text-xs font-extrabold whitespace-nowrap ${item.statusBadgeClass}`}
                    >
                      {item.statusLabel}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-300">
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <span className="truncate">{item.area || 'Lahore'}</span>
                    </span>
                    <span className="text-base font-extrabold text-[#F4E4B0] tabular-nums shrink-0">
                      {item.amount > 0 ? formatAdminAmount(item.amount) : isUr ? 'Rate Baqi' : 'Rate Pending'}
                    </span>
                  </div>

                  {(item.dateLabel || item.timeLabel) && (
                    <p className="text-xs sm:text-sm text-slate-400">
                      {item.dateLabel}
                      {item.dateLabel && item.timeLabel ? ' • ' : ''}
                      {item.timeLabel}
                    </p>
                  )}

                  {/* Big toggle button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (isOpen) {
                        setOpenId(null);
                        setConfirmDeleteJobId(null);
                      } else {
                        setOpenId(item.id);
                        setConfirmDeleteJobId(null);
                      }
                    }}
                    className={`w-full min-h-[48px] mt-1 rounded-2xl text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      isOpen
                        ? 'bg-[#D4AF37] text-[#06070A]'
                        : 'bg-[#1B2234] hover:bg-[#252E45] text-white border border-[#D4AF37]/35'
                    }`}
                  >
                    <span>
                      {isOpen
                        ? isUr
                          ? 'Band Karein'
                          : 'Close'
                        : isUr
                        ? 'Tafseel Dekhein'
                        : 'View Details'}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </button>
                </div>

                {/* Expanded booking details */}
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 space-y-4 border-t border-slate-700/70">
                    <div className="p-3.5 rounded-2xl bg-[#0B0E16] border border-slate-700/60 space-y-2.5 text-sm">
                      <div>
                        <p className="text-xs text-slate-400">{isUr ? 'Gahak' : 'Customer'}</p>
                        <p className="text-base font-bold text-white">{item.customerName}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-400">{isUr ? 'Phone' : 'Phone'}</p>
                        <p className="text-base font-semibold text-white tabular-nums">
                          {resolvedPhone ||
                            (loadingEscrowId === (item.kind === 'bidding' ? item.job.jobId : '')
                              ? isUr
                                ? 'Load ho raha hai...'
                                : 'Loading...'
                              : isUr
                              ? 'Mojood nahi'
                              : 'Not provided')}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-400">{isUr ? 'Pata (Address)' : 'Address'}</p>
                        <p className="text-sm font-medium text-slate-100 break-words">
                          {resolvedAddress || (isUr ? 'Mojood nahi' : 'Not provided')}
                        </p>
                      </div>
                      {item.description && (
                        <div>
                          <p className="text-xs text-slate-400">{isUr ? 'Tafseel' : 'Description'}</p>
                          <p className="text-sm text-slate-200 whitespace-pre-wrap break-words">
                            {item.description}
                          </p>
                        </div>
                      )}
                      <div>
                        <p className="text-xs text-slate-400">
                          {isUr ? 'Assigned Worker' : 'Assigned Worker'}
                        </p>
                        <p className="text-sm sm:text-base font-bold text-[#F4E4B0] break-words">
                          {hasRealAssignedWorker
                            ? `Assigned Worker: ${effectiveWorkerName}${
                                effectiveWorkerPhone ? ` - ${effectiveWorkerPhone}` : ''
                              }`
                            : isUr
                            ? 'Abhi koi worker assign nahi hua'
                            : 'Not assigned yet'}
                        </p>
                      </div>
                    </div>

                    {/* Photos (tap to enlarge) */}
                    {item.photos.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-slate-300">
                          {isUr ? `Tasveerein (${item.photos.length})` : `Photos (${item.photos.length})`}
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          {item.photos.map((photo, idx) => (
                            <button
                              key={`${item.id}-ph-${idx}`}
                              type="button"
                              onClick={() => onOpenLightbox(photo, `${item.refCode} · Photo ${idx + 1}`)}
                              className="relative aspect-square rounded-2xl overflow-hidden border border-[#D4AF37]/35 bg-black cursor-pointer group"
                            >
                              <img
                                src={photo}
                                alt={`${item.refCode} photo ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center">
                                <ZoomIn className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Payment waiting helper banner */}
                    {item.isPaymentWaiting && (
                      <button
                        type="button"
                        onClick={onJumpToPayments}
                        className="w-full min-h-[48px] px-4 rounded-2xl bg-red-600/20 border-2 border-red-500/60 text-red-200 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Wallet className="w-5 h-5 text-red-400" />
                        <span>
                          {isUr
                            ? 'Payment tasdeeq baqi hai — Payments kholein'
                            : 'Payment waiting — Verify in Payments'}
                        </span>
                      </button>
                    )}

                    {/* FULL-WIDTH STACKED BIG ACTION BUTTONS */}
                    <div className="space-y-2.5">
                      {/* 1. Call Customer */}
                      {telHref ? (
                        <a
                          href={telHref}
                          className="w-full min-h-[54px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all"
                        >
                          <Phone className="w-5 h-5" />
                          <span>{isUr ? 'Gahak ko Call Karein' : 'Call Customer'}</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="w-full min-h-[54px] px-4 rounded-2xl bg-slate-800 text-slate-400 text-base font-bold inline-flex items-center justify-center gap-2.5 opacity-60 cursor-not-allowed"
                        >
                          <Phone className="w-5 h-5" />
                          <span>{isUr ? 'Phone Number Nahi' : 'Call Customer (No Phone)'}</span>
                        </button>
                      )}

                      {/* 2. WhatsApp Customer */}
                      {waHref ? (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full min-h-[54px] px-4 rounded-2xl bg-[#1F9D55] hover:bg-[#23B060] text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all"
                        >
                          <MessageCircle className="w-5 h-5" />
                          <span>{isUr ? 'WhatsApp Customer' : 'WhatsApp Customer'}</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="w-full min-h-[54px] px-4 rounded-2xl bg-slate-800 text-slate-400 text-base font-bold inline-flex items-center justify-center gap-2.5 opacity-60 cursor-not-allowed"
                        >
                          <MessageCircle className="w-5 h-5" />
                          <span>{isUr ? 'WhatsApp Number Nahi' : 'WhatsApp Customer (No Phone)'}</span>
                        </button>
                      )}

                      {/* 3. Assign Worker (works for ALL fixed & service job bookings) */}
                      {!hasRealAssignedWorker ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAssignError('');
                            setPickerItemId(item.id);
                          }}
                          className="w-full min-h-[52px] px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-all"
                        >
                          <HardHat className="w-5 h-5" />
                          <span>{isUr ? 'Worker Lagayein' : 'Assign Worker'}</span>
                        </button>
                      ) : (
                        <div className="p-3.5 rounded-2xl bg-[#101A17] border-2 border-emerald-500/45 space-y-2.5">
                          <p className="text-sm sm:text-base font-extrabold text-emerald-200 break-words">
                            Assigned Worker: {effectiveWorkerName}
                            {effectiveWorkerPhone ? ` - ${effectiveWorkerPhone}` : ''}
                          </p>
                          {workerTelHref ? (
                            <a
                              href={workerTelHref}
                              className="w-full min-h-[52px] px-4 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all"
                            >
                              <Phone className="w-5 h-5" />
                              <span>{isUr ? 'Worker ko Call Karein' : 'Call Worker'}</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="w-full min-h-[52px] px-4 rounded-2xl bg-slate-800 text-slate-400 text-base font-bold inline-flex items-center justify-center gap-2.5 opacity-60 cursor-not-allowed"
                            >
                              <Phone className="w-5 h-5" />
                              <span>{isUr ? 'Phone Number Nahi' : 'Call Worker (No Phone)'}</span>
                            </button>
                          )}
                          {workerWaHref ? (
                            <a
                              href={workerWaHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full min-h-[52px] px-4 rounded-2xl bg-[#1F9D55] hover:bg-[#23B060] text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all"
                            >
                              <MessageCircle className="w-5 h-5" />
                              <span>{isUr ? 'WhatsApp Worker' : 'WhatsApp Worker'}</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="w-full min-h-[52px] px-4 rounded-2xl bg-slate-800 text-slate-400 text-base font-bold inline-flex items-center justify-center gap-2.5 opacity-60 cursor-not-allowed"
                            >
                              <MessageCircle className="w-5 h-5" />
                              <span>{isUr ? 'WhatsApp Number Nahi' : 'WhatsApp Worker (No Phone)'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setAssignError('');
                              setPickerItemId(item.id);
                            }}
                            className="w-full min-h-[52px] px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-all"
                          >
                            <RefreshCw className="w-5 h-5" />
                            <span>{isUr ? 'Worker Tabdeel Karein' : 'Change Worker'}</span>
                          </button>
                        </div>
                      )}

                      {item.kind === 'fixed' &&
                        item.booking.status === 'Upcoming' &&
                        item.booking.paymentStatus === 'Paid' && (
                          <button
                            type="button"
                            disabled={updatingId === item.booking.id}
                            onClick={() => void onMarkCompleted(item.booking)}
                            className="w-full min-h-[52px] px-4 rounded-2xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {updatingId === item.booking.id ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-5 h-5" />
                            )}
                            <span>{isUr ? 'Kaam Mukammal Karein' : 'Mark Completed'}</span>
                          </button>
                        )}

                      {/* 4. Delete Booking */}
                      {item.kind === 'fixed' ? (
                        <button
                          type="button"
                          onClick={() => onRequestDeleteFixed(item.booking)}
                          className="w-full min-h-[54px] px-4 rounded-2xl bg-red-600 hover:bg-red-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-all"
                        >
                          <Trash2 className="w-5 h-5" />
                          <span>{isUr ? 'Booking Delete Karein' : 'Delete Booking'}</span>
                        </button>
                      ) : confirmDeleteJobId === item.job.jobId ? (
                        <div className="p-3.5 rounded-2xl bg-red-950/50 border-2 border-red-500/70 space-y-2.5">
                          <p className="text-sm font-bold text-red-200 text-center">
                            {isUr
                              ? `Pakka ${item.refCode} delete karein?`
                              : `Permanently delete ${item.refCode}?`}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteJobId(null)}
                              className="min-h-[48px] rounded-xl bg-slate-800 text-white text-sm font-bold cursor-pointer"
                            >
                              {isUr ? 'Nahi' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingJobId === item.job.jobId}
                              onClick={async () => {
                                setDeletingJobId(item.job.jobId);
                                try {
                                  await onDeleteBiddingJob(item.job.jobId);
                                  setConfirmDeleteJobId(null);
                                  setOpenId(null);
                                } finally {
                                  setDeletingJobId(null);
                                }
                              }}
                              className="min-h-[48px] rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              {deletingJobId === item.job.jobId ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                              <span>{isUr ? 'Haan Delete' : 'Yes, Delete'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteJobId(item.job.jobId)}
                          className="w-full min-h-[54px] px-4 rounded-2xl bg-red-600 hover:bg-red-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-all"
                        >
                          <Trash2 className="w-5 h-5" />
                          <span>{isUr ? 'Booking Delete Karein' : 'Delete Booking'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {pickerItem && (
        <AdminAssignWorkerPicker
          item={pickerItem}
          verifiedWorkers={verifiedWorkers}
          workerStats={workerStats}
          isUr={isUr}
          assigningWorkerUid={assigningWorkerUid}
          assignError={assignError}
          onClose={() => {
            if (!assigningWorkerUid) setPickerItemId(null);
          }}
          onGoToWorkers={() => {
            setPickerItemId(null);
            onGoToWorkers();
          }}
          onPickWorker={async (worker) => {
            setAssignError('');
            setAssigningWorkerUid(worker.uid);
            try {
              if (pickerItem.kind === 'fixed') {
                const needsPaid = pickerItem.booking.paymentStatus !== 'Paid';
                await onAssignWorker(pickerItem.booking, worker, needsPaid);
              } else {
                await onAssignBiddingWorker(pickerItem.job, worker);
              }
              setAssignedOverride((prev) => ({
                ...prev,
                [pickerItem.id]: {
                  uid: worker.uid,
                  name: worker.name,
                  phone: worker.phone || '',
                },
              }));
              setAssignSuccessMsg(
                `Worker Assigned: ${worker.name} for ${pickerItem.refCode}`
              );
              setOpenId(pickerItem.id);
              setPickerItemId(null);
            } catch (err) {
              setAssignError(
                err instanceof Error
                  ? err.message
                  : isUr
                  ? 'Worker assign nahi ho saka.'
                  : 'Unable to assign worker. Please try again.'
              );
            } finally {
              setAssigningWorkerUid(null);
            }
          }}
        />
      )}
    </div>
  );
};

/* ---------------- 3. PAYMENTS SECTION ---------------- */
export const AdminPaymentsMobileView: React.FC<{
  bookings: BookingRecord[];
  biddingJobs: ServiceJobRequest[];
  isUr: boolean;
  onBack: () => void;
  onVerifyFixedPayment: (booking: BookingRecord) => Promise<void>;
  onRejectFixedPayment: (booking: BookingRecord) => Promise<void>;
  onVerifyBiddingPayment: (job: ServiceJobRequest) => Promise<void>;
  onRejectBiddingPayment: (job: ServiceJobRequest, reason?: string) => Promise<void>;
}> = ({
  bookings,
  biddingJobs,
  isUr,
  onBack,
  onVerifyFixedPayment,
  onRejectFixedPayment,
  onVerifyBiddingPayment,
  onRejectBiddingPayment,
}) => {
  const [showHistory, setShowHistory] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [rejectReasonById, setRejectReasonById] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const fetchedEscrowIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const jobsToLoad = biddingJobs.filter(
      (j) =>
        (isBiddingJobPaymentWaiting(j) ||
          j.escrowStatus === 'held_in_escrow' ||
          j.escrowStatus === 'released') &&
        !fetchedEscrowIdsRef.current.has(j.jobId)
    );
    if (jobsToLoad.length === 0) return;
    jobsToLoad.forEach((j) => {
      fetchedEscrowIdsRef.current.add(j.jobId);
      void fetchEscrowDetails(j.jobId).then((details) => {
        if (!cancelled && details) {
          setEscrowDetailsByJob((prev) =>
            prev[j.jobId] ? prev : { ...prev, [j.jobId]: details }
          );
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [biddingJobs]);

  type PaymentCardItem = {
    id: string;
    kind: 'fixed' | 'bidding';
    customerName: string;
    customerPhone: string;
    partnerName: string;
    refCode: string;
    amount: number;
    method: string;
    txnId: string;
    submittedAt: string;
    booking?: BookingRecord;
    job?: ServiceJobRequest;
  };

  const pendingPayments = useMemo<PaymentCardItem[]>(() => {
    const fixedList: PaymentCardItem[] = bookings
      .filter(isFixedBookingPaymentWaiting)
      .map((b) => ({
        id: `fixed-${b.id}`,
        kind: 'fixed',
        customerName: b.customerName || 'Customer',
        customerPhone: (b.customerPhone || '').trim(),
        partnerName: (b.assignedWorker || b.workerName || '').trim(),
        refCode: b.referenceCode || b.id.slice(0, 8),
        amount: Number(b.advanceAmount ?? Math.round((Number(b.price) || 0) * 0.2)) || Number(b.price) || 0,
        method:
          b.paymentMethod === 'Direct Transfer to Admin JazzCash/EasyPaisa'
            ? 'JazzCash / EasyPaisa'
            : b.paymentMethod || 'JazzCash / EasyPaisa',
        txnId: (b.transactionId || '').trim(),
        submittedAt: b.createdAt || '',
        booking: b,
      }));

    const biddingList: PaymentCardItem[] = biddingJobs
      .filter(isBiddingJobPaymentWaiting)
      .map((j) => {
        const agreed = Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0;
        const adv = Number(j.escrowAdvanceAmount || Math.round(agreed * 0.2)) || agreed;
        const escrowPhone = (
          escrowDetailsByJob[j.jobId]?.customerPhone ||
          j.customerPhone ||
          j.phone ||
          ''
        ).trim();
        return {
          id: `bidding-${j.jobId}`,
          kind: 'bidding',
          customerName: j.customerName || j.customerFullName || j.customerFirstName || 'Customer',
          customerPhone: escrowPhone,
          partnerName: (j.acceptedPartnerName || j.workerName || j.partnerName || '').trim(),
          refCode: j.referenceCode || j.jobId.slice(0, 8),
          amount: adv,
          method: j.paymentMethod || 'JazzCash / EasyPaisa',
          txnId: (j.escrowTransactionId || '').trim(),
          submittedAt: j.escrowPaidAt || j.updatedAt || j.createdAt || '',
          job: j,
        };
      });

    return [...fixedList, ...biddingList].sort((a, b) => (Date.parse(b.submittedAt) || 0) - (Date.parse(a.submittedAt) || 0));
  }, [bookings, biddingJobs, escrowDetailsByJob]);

  const verifiedHistory = useMemo<PaymentCardItem[]>(() => {
    const fixedPaid: PaymentCardItem[] = bookings
      .filter((b) => b.paymentStatus === 'Paid')
      .map((b) => ({
        id: `paid-fixed-${b.id}`,
        kind: 'fixed',
        customerName: b.customerName || 'Customer',
        customerPhone: (b.customerPhone || '').trim(),
        partnerName: (b.assignedWorker || b.workerName || '').trim(),
        refCode: b.referenceCode || b.id.slice(0, 8),
        amount:
          b.status === 'Completed'
            ? Number(b.price) || 0
            : Number(b.advanceAmount ?? Math.round((Number(b.price) || 0) * 0.2)) || Number(b.price) || 0,
        method:
          b.paymentMethod === 'Direct Transfer to Admin JazzCash/EasyPaisa'
            ? 'JazzCash / EasyPaisa'
            : b.paymentMethod || 'JazzCash / EasyPaisa',
        txnId: (b.transactionId || '').trim(),
        submittedAt: b.workerUpdatedAt || b.createdAt || '',
        booking: b,
      }));

    const biddingPaid: PaymentCardItem[] = biddingJobs
      .filter((j) => j.escrowStatus === 'held_in_escrow' || j.escrowStatus === 'released')
      .map((j) => {
        const agreed = Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0;
        const escrowPhone = (
          escrowDetailsByJob[j.jobId]?.customerPhone ||
          j.customerPhone ||
          j.phone ||
          ''
        ).trim();
        return {
          id: `paid-bidding-${j.jobId}`,
          kind: 'bidding',
          customerName: j.customerName || j.customerFullName || j.customerFirstName || 'Customer',
          customerPhone: escrowPhone,
          partnerName: (j.acceptedPartnerName || j.workerName || j.partnerName || '').trim(),
          refCode: j.referenceCode || j.jobId.slice(0, 8),
          amount:
            j.escrowStatus === 'released'
              ? agreed
              : Number(j.escrowAdvanceAmount || Math.round(agreed * 0.2)) || agreed,
          method: j.paymentMethod || 'JazzCash / EasyPaisa',
          txnId: (j.escrowTransactionId || '').trim(),
          submittedAt: j.releasedAt || j.escrowPaidAt || j.updatedAt || j.createdAt || '',
          job: j,
        };
      });

    return [...fixedPaid, ...biddingPaid].sort(
      (a, b) => (Date.parse(b.submittedAt) || 0) - (Date.parse(a.submittedAt) || 0)
    );
  }, [bookings, biddingJobs, escrowDetailsByJob]);

  const handleCopyTxn = async (item: PaymentCardItem) => {
    if (!item.txnId) return;
    try {
      await navigator.clipboard.writeText(item.txnId);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 2000);
    } catch {
      setErrorMsg(isUr ? 'TXN ID copy nahi ho saka.' : 'Could not copy TXN ID.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-8">
      <AdminStickyBackBar
        title={
          isUr
            ? `Payments (${pendingPayments.length})`
            : `Payments to Verify (${pendingPayments.length})`
        }
        onBack={onBack}
        isUr={isUr}
      />

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-500/60 text-red-200 text-sm font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Pending verification list FIRST */}
      {pendingPayments.length === 0 ? (
        <div className="p-8 rounded-3xl bg-[#111520] border-2 border-emerald-500/35 text-center space-y-2">
          <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
          <p className="text-lg font-bold text-white">
            {isUr ? 'Sab payments tasdeeq ho chuki hain!' : 'All caught up! No payments waiting.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pendingPayments.map((item) => {
            const isBusy = busyId === item.id;
            const submittedMs = Date.parse(item.submittedAt);
            const ageMs = Number.isFinite(submittedMs) ? nowMs - submittedMs : 0;
            const isOverdue30m = ageMs > 30 * 60 * 1000;
            return (
              <article
                key={item.id}
                className={`p-4 sm:p-5 rounded-3xl shadow-lg space-y-4 border-2 ${
                  isOverdue30m
                    ? 'bg-red-950/35 border-red-500'
                    : 'bg-[#121622] border-amber-400/55'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base sm:text-lg font-bold text-white truncate">
                        <span className="text-xs font-semibold text-slate-400 mr-1.5">
                          {isUr ? 'Customer:' : 'Customer:'}
                        </span>
                        {item.customerName}
                      </p>
                      {isOverdue30m && (
                        <span className="px-2 py-0.5 rounded-full bg-red-600/90 text-white text-[10px] font-extrabold uppercase tracking-wide shrink-0">
                          {isUr ? '30+ min se baqi' : 'Overdue (30m+)'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-sky-300 font-semibold tabular-nums">
                      {isUr ? 'Phone:' : 'Phone:'}{' '}
                      {item.customerPhone ? (
                        <a href={`tel:${item.customerPhone}`} className="hover:underline">
                          {item.customerPhone}
                        </a>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </p>
                    <p className="text-xs sm:text-sm text-emerald-300 font-semibold truncate">
                      <span className="text-slate-400 font-medium">
                        {isUr ? 'Partner:' : 'Partner:'}{' '}
                      </span>
                      {item.partnerName || (isUr ? 'Assign nahi hua' : 'Not assigned')}
                    </p>
                    <p className="font-mono text-sm font-extrabold text-[#F4E4B0] tabular-nums pt-0.5">
                      {item.refCode}
                    </p>
                  </div>
                  <p className="text-2xl sm:text-3xl font-extrabold text-emerald-400 tabular-nums shrink-0">
                    {formatAdminAmount(item.amount)}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#0A0D14] border border-slate-700/70 space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">{isUr ? 'Zariya' : 'Method'}</span>
                    <span className="font-bold text-white">{item.method}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">TXN ID</span>
                    <span className="font-mono text-base font-extrabold text-[#F4E4B0] break-all text-right">
                      {item.txnId || (isUr ? 'Nahi diya gaya' : 'Not entered')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">{isUr ? 'Waqt' : 'Submitted'}</span>
                    <span className="font-semibold text-slate-200">
                      {formatTimeAgoLabel(item.submittedAt, isUr)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={!item.txnId}
                    onClick={() => void handleCopyTxn(item)}
                    className="w-full min-h-[50px] px-4 rounded-2xl bg-[#1C2233] hover:bg-[#252D42] disabled:opacity-50 border border-[#D4AF37]/40 text-white text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="w-5 h-5 text-emerald-400" />
                        <span className="text-emerald-300">{isUr ? 'Copy Ho Gaya!' : 'Copied TXN ID!'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-5 h-5 text-[#D4AF37]" />
                        <span>{isUr ? 'TXN ID Copy Karein' : 'Copy TXN ID'}</span>
                      </>
                    )}
                  </button>

                  {/* BIGGEST GREEN BUTTON */}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      setErrorMsg('');
                      setBusyId(item.id);
                      try {
                        if (item.kind === 'fixed' && item.booking) {
                          await onVerifyFixedPayment(item.booking);
                        } else if (item.kind === 'bidding' && item.job) {
                          await onVerifyBiddingPayment(item.job);
                        }
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : isUr ? 'Tasdeeq na ho saki.' : 'Verification failed.'
                        );
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="w-full min-h-[62px] px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-lg font-extrabold inline-flex items-center justify-center gap-2.5 shadow-lg shadow-emerald-950/60 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    {isBusy ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-6 h-6" />
                    )}
                    <span>{isUr ? 'Tasdeeq aur Confirm Karein' : 'Verify & Confirm'}</span>
                  </button>

                  {item.kind === 'bidding' && (
                    <div className="space-y-1">
                      <label
                        htmlFor={`reject-reason-${item.id}`}
                        className="block text-xs font-semibold text-slate-300"
                      >
                        {isUr ? 'Rejection wajah (ikhtiyari)' : 'Rejection reason (optional)'}
                      </label>
                      <input
                        id={`reject-reason-${item.id}`}
                        type="text"
                        maxLength={180}
                        value={rejectReasonById[item.id] || ''}
                        onChange={(e) =>
                          setRejectReasonById((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder={
                          isUr
                            ? 'Maslan: TID ghalat hai / payment nahi mili'
                            : 'e.g. Wrong TID / payment not received'
                        }
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#0A0D14] border border-red-500/40 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-red-400"
                      />
                    </div>
                  )}

                  {/* RED REJECT BUTTON */}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      setErrorMsg('');
                      setBusyId(item.id);
                      try {
                        if (item.kind === 'fixed' && item.booking) {
                          await onRejectFixedPayment(item.booking);
                        } else if (item.kind === 'bidding' && item.job) {
                          const reason = (rejectReasonById[item.id] || '').trim();
                          await onRejectBiddingPayment(item.job, reason || undefined);
                          setRejectReasonById((prev) => {
                            const next = { ...prev };
                            delete next[item.id];
                            return next;
                          });
                        }
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : isUr ? 'Reject na ho saka.' : 'Reject failed.'
                        );
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="w-full min-h-[54px] px-4 rounded-2xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <XCircle className="w-5 h-5" />
                    <span>{isUr ? 'Payment Reject Karein' : 'Reject Payment'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Toggle verified history */}
      <button
        type="button"
        onClick={() => setShowHistory((prev) => !prev)}
        className="w-full min-h-[54px] px-4 rounded-2xl bg-[#111520] hover:bg-[#192030] border-2 border-[#D4AF37]/35 text-[#F4E4B0] text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
      >
        <span>
          {showHistory
            ? isUr
              ? `Tasdeeq Shuda History Chhupayein (${verifiedHistory.length})`
              : `Hide Verified History (${verifiedHistory.length})`
            : isUr
            ? `Tasdeeq Shuda History Dekhein (${verifiedHistory.length})`
            : `Show Verified History (${verifiedHistory.length})`}
        </span>
        {showHistory ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
      </button>

      {showHistory && (
        <div className="space-y-2.5">
          {verifiedHistory.length === 0 ? (
            <p className="text-center text-sm text-slate-400 py-4">
              {isUr ? 'Abhi koi tasdeeq shuda payment nahi.' : 'No verified payments yet.'}
            </p>
          ) : (
            verifiedHistory.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl bg-[#0D1018] border border-emerald-500/30 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-base font-bold text-white truncate">
                    <span className="text-xs font-semibold text-slate-400 mr-1.5">
                      {isUr ? 'Customer:' : 'Customer:'}
                    </span>
                    {item.customerName}
                  </p>
                  <p className="text-xs text-sky-300 font-semibold tabular-nums truncate">
                    {isUr ? 'Phone:' : 'Phone:'}{' '}
                    {item.customerPhone ? (
                      <a href={`tel:${item.customerPhone}`} className="hover:underline">
                        {item.customerPhone}
                      </a>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </p>
                  <p className="text-xs text-emerald-300 font-semibold truncate">
                    <span className="text-slate-400 font-medium">
                      {isUr ? 'Partner:' : 'Partner:'}{' '}
                    </span>
                    {item.partnerName || (isUr ? 'Assign nahi hua' : 'Not assigned')}
                  </p>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    {item.refCode} · {item.method}
                    {item.txnId ? ` · TXN: ${item.txnId}` : ''}
                  </p>
                  <p className="text-xs text-emerald-400 mt-0.5">
                    {formatTimeAgoLabel(item.submittedAt, isUr)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-lg font-extrabold text-emerald-400 tabular-nums">
                    {formatAdminAmount(item.amount)}
                  </p>
                  <span className="inline-block text-[11px] font-bold text-emerald-200 bg-emerald-500/20 px-2 py-0.5 rounded-lg">
                    {isUr ? 'Confirmed' : 'Verified'}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

/* ---------------- 4. WORKERS SECTION ---------------- */
export const AdminWorkersMobileView: React.FC<{
  workers: WorkerProfile[];
  isUr: boolean;
  togglingWorkerUid: string | null;
  removingWorkerUid: string | null;
  workerNoteDrafts: Record<string, string>;
  savingWorkerNoteUid: string | null;
  savedWorkerNoteUid: string | null;
  savingWorkerSkillsUid?: string | null;
  savedWorkerSkillsUid?: string | null;
  workerError: string;
  workerSuccessNotice: string;
  onBack: () => void;
  onOpenAddWorker: () => void;
  onOpenCnicViewer: (worker: WorkerProfile, doc: 'front' | 'back' | 'selfie') => void;
  onRequestWorkerStatus: (worker: WorkerProfile, status: WorkerVerificationStatus) => void;
  onChangeWorkerNote: (uid: string, text: string) => void;
  onSaveWorkerNote: (worker: WorkerProfile) => Promise<void>;
  onSaveWorkerSkills?: (worker: WorkerProfile, nextSpecialty: string) => Promise<void>;
  onRemoveWorker: (worker: WorkerProfile) => Promise<void>;
}> = ({
  workers,
  isUr,
  togglingWorkerUid,
  removingWorkerUid,
  workerNoteDrafts,
  savingWorkerNoteUid,
  savedWorkerNoteUid,
  savingWorkerSkillsUid = null,
  savedWorkerSkillsUid = null,
  workerError,
  workerSuccessNotice,
  onBack,
  onOpenAddWorker,
  onOpenCnicViewer,
  onRequestWorkerStatus,
  onChangeWorkerNote,
  onSaveWorkerNote,
  onSaveWorkerSkills,
  onRemoveWorker,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<WorkerMobileFilter>('All');
  const [openUid, setOpenUid] = useState<string | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [workerSkillDrafts, setWorkerSkillDrafts] = useState<Record<string, CanonicalSkill[]>>({});

  const counts = useMemo(() => {
    const res: Record<WorkerMobileFilter, number> = {
      All: workers.length,
      Pending: 0,
      Verified: 0,
      Rejected: 0,
    };
    for (const w of workers) {
      const st = resolveWorkerStatusLocal(w);
      if (st === 'Pending Verification') res.Pending += 1;
      else if (st === 'Verified & Active') res.Verified += 1;
      else res.Rejected += 1;
    }
    return res;
  }, [workers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = workers.filter((w) => {
      const st = resolveWorkerStatusLocal(w);
      if (filter === 'Pending' && st !== 'Pending Verification') return false;
      if (filter === 'Verified' && st !== 'Verified & Active') return false;
      if (filter === 'Rejected' && st !== 'Rejected / Blocked') return false;
      if (!q) return true;
      return (
        (w.name || '').toLowerCase().includes(q) ||
        (w.phone || '').toLowerCase().includes(q) ||
        (w.area || '').toLowerCase().includes(q) ||
        (w.specialty || '').toLowerCase().includes(q)
      );
    });
    // Sort Pending first so unverified workers are immediately visible
    return list.sort((a, b) => {
      const rank = (w: WorkerProfile) => {
        const st = resolveWorkerStatusLocal(w);
        if (st === 'Pending Verification') return 0;
        if (st === 'Verified & Active') return 1;
        return 2;
      };
      return rank(a) - rank(b);
    });
  }, [workers, filter, search]);

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-8">
      <AdminStickyBackBar
        title={isUr ? `Workers (${workers.length})` : `Workers (${workers.length})`}
        onBack={onBack}
        isUr={isUr}
      />

      {/* Big Add Worker button */}
      <button
        type="button"
        onClick={onOpenAddWorker}
        className="w-full min-h-[54px] px-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
      >
        <Plus className="w-5 h-5" />
        <span>{isUr ? 'Naya Worker Shamil Karein' : 'Add New Worker'}</span>
      </button>

      {/* Search box */}
      <div className="relative">
        <Search className="w-5 h-5 text-[#D4AF37] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            isUr ? 'Naam, phone, area ya kaam likhein...' : 'Search worker name, phone, area...'
          }
          className="w-full min-h-[54px] pl-12 pr-4 rounded-2xl bg-[#111520] border-2 border-[#D4AF37]/30 focus:border-[#D4AF37] text-base text-white placeholder:text-slate-400 outline-none"
        />
      </div>

      {/* Filter buttons */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(['All', 'Pending', 'Verified', 'Rejected'] as WorkerMobileFilter[]).map((opt) => {
          const active = filter === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => setFilter(opt)}
              className={`min-h-[44px] px-4 py-2 rounded-2xl text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer border-2 inline-flex items-center gap-1.5 ${
                active
                  ? opt === 'Pending'
                    ? 'bg-amber-500 border-amber-300 text-[#06070A]'
                    : 'bg-[#D4AF37] border-[#F4E4B0] text-[#06070A]'
                  : 'bg-[#111520] border-slate-700/80 text-slate-200 hover:border-[#D4AF37]/50'
              }`}
            >
              <span>{opt}</span>
              <span
                className={`px-1.5 py-0.5 rounded-lg text-xs tabular-nums ${
                  active
                    ? 'bg-black/20 text-[#06070A]'
                    : opt === 'Pending' && counts.Pending > 0
                    ? 'bg-amber-500 text-[#06070A]'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {counts[opt]}
              </span>
            </button>
          );
        })}
      </div>

      {workerError && (
        <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-500/60 text-red-200 text-sm font-semibold">
          {workerError}
        </div>
      )}
      {workerSuccessNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-500/60 text-emerald-200 text-sm font-semibold">
          {workerSuccessNotice}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="p-8 rounded-3xl bg-[#111520] border border-[#D4AF37]/20 text-center text-slate-300">
          {isUr ? 'Koi worker nahi mila.' : 'No workers found.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((w) => {
            const st = resolveWorkerStatusLocal(w);
            const isOpen = openUid === w.uid;
            const telHref = buildTelHref(w.phone);
            const waHref = buildWaHref(
              w.phone,
              `Assalam-o-Alaikum ${w.name}, LahoreTask Admin se baat ho rahi hai.`
            );
            const statusClass =
              st === 'Verified & Active'
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                : st === 'Rejected / Blocked'
                ? 'bg-red-500/20 text-red-200 border-red-400/50'
                : 'bg-amber-500/20 text-amber-200 border-amber-400/50';
            const statusLabel =
              st === 'Verified & Active'
                ? isUr
                  ? 'Verified'
                  : 'Verified'
                : st === 'Rejected / Blocked'
                ? isUr
                  ? 'Rejected'
                  : 'Rejected'
                : isUr
                ? 'Pending'
                : 'Pending';

            const noteValue =
              workerNoteDrafts[w.uid] !== undefined ? workerNoteDrafts[w.uid] : w.adminNotes || '';

            return (
              <article
                key={w.uid}
                className={`rounded-3xl border-2 overflow-hidden ${
                  isOpen
                    ? 'bg-[#131826] border-[#D4AF37]/70'
                    : 'bg-[#0E111A] border-slate-700/70'
                }`}
              >
                <div className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base sm:text-lg font-bold text-white truncate">
                        {w.name}
                      </h3>
                      <p className="text-sm text-slate-300 mt-0.5">
                        {w.specialty || (isUr ? 'General Partner' : 'Partner')}
                        {w.area ? ` • ${w.area}` : ''}
                      </p>
                      {w.phone && (
                        <p className="text-sm font-semibold text-[#F4E4B0] tabular-nums mt-0.5">
                          {w.phone}
                        </p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-xl border text-xs font-extrabold whitespace-nowrap ${statusClass}`}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  {w.selfieSource === 'gallery' && st === 'Pending Verification' && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-950/60 border border-amber-500/45 text-[11px] font-bold text-amber-300">
                      <span>Photo Verification Pending</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRemoveUid(null);
                      setOpenUid(isOpen ? null : w.uid);
                    }}
                    className={`w-full min-h-[48px] rounded-2xl text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                      isOpen
                        ? 'bg-[#D4AF37] text-[#06070A]'
                        : 'bg-[#1B2234] hover:bg-[#252E45] text-white border border-[#D4AF37]/35'
                    }`}
                  >
                    <span>
                      {isOpen
                        ? isUr
                          ? 'Band Karein'
                          : 'Close'
                        : isUr
                        ? 'Tafseel Dekhein'
                        : 'View Details'}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </button>
                </div>

                {isOpen && (
                  <div className="px-4 pb-4 pt-2 space-y-4 border-t border-slate-700/70">
                    {/* Info & docs */}
                    <div className="p-3.5 rounded-2xl bg-[#0B0E16] border border-slate-700/60 space-y-2 text-sm">
                      {w.cnicNumber && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">CNIC</span>
                          <span className="font-mono font-bold text-white">{w.cnicNumber}</span>
                        </div>
                      )}
                      {w.payoutWallet && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">{isUr ? 'Wallet' : 'Payout Wallet'}</span>
                          <span className="font-semibold text-white">{w.payoutWallet}</span>
                        </div>
                      )}
                      {w.rejectReason && (
                        <p className="text-xs text-red-300 bg-red-950/40 border border-red-500/35 rounded-xl p-2.5">
                          {isUr ? 'Wajah: ' : 'Reason: '}
                          {w.rejectReason}
                        </p>
                      )}
                    </div>

                    {/* CNIC & Selfie photo viewer buttons */}
                    {w.selfieSource === 'gallery' && st === 'Pending Verification' && (
                      <p className="text-xs font-bold text-amber-300 bg-amber-950/45 border border-amber-500/40 rounded-xl px-3 py-2">
                        {isUr
                          ? 'Photo Verification Pending — Selfie gallery se upload hui hai.'
                          : 'Photo Verification Pending — Selfie was uploaded from gallery.'}
                      </p>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'front', label: isUr ? 'CNIC Front' : 'CNIC Front', url: w.cnicFrontUrl },
                          { id: 'back', label: isUr ? 'CNIC Back' : 'CNIC Back', url: w.cnicBackUrl },
                          {
                            id: 'selfie',
                            label: w.selfieSource === 'gallery' ? 'Selfie (Gallery)' : 'Selfie',
                            url: w.selfieUrl,
                          },
                        ] as const
                      ).map((docItem) => (
                        <button
                          key={docItem.id}
                          type="button"
                          onClick={() => onOpenCnicViewer(w, docItem.id)}
                          className={`min-h-[50px] px-2 rounded-2xl border text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer ${
                            docItem.url
                              ? 'bg-[#1B2234] border-[#D4AF37]/45 text-white'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          <ZoomIn className="w-4 h-4 text-[#D4AF37]" />
                          <span>{docItem.label}</span>
                        </button>
                      ))}
                    </div>

                    {/* Multi-skill editor */}
                    {onSaveWorkerSkills && (
                      <div className="p-3.5 rounded-2xl bg-[#0B0E16] border border-[#D4AF37]/30 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#F4E4B0]">
                            {isUr ? 'Partner Skills' : 'Partner Skills'}
                          </span>
                          <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                            {serializeSkills(workerSkillDrafts[w.uid] ?? parseSkills(w.specialty)).length}/{SPECIALTY_MAX_LENGTH}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ACTIVE_CANONICAL_SKILLS.map((skill) => {
                            const draft = workerSkillDrafts[w.uid] ?? parseSkills(w.specialty);
                            const checked = draft.includes(skill);
                            const meta = CANONICAL_SKILL_LABELS[skill];
                            return (
                              <label
                                key={skill}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                                  checked
                                    ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                                    : 'bg-[#131620] border-slate-700 text-slate-200 hover:border-[#D4AF37]/60'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? draft.filter((s) => s !== skill)
                                      : [...draft, skill];
                                    setWorkerSkillDrafts((prev) => ({ ...prev, [w.uid]: next }));
                                  }}
                                  className="w-3.5 h-3.5 accent-[#09090B] cursor-pointer"
                                />
                                <span>{isUr ? meta.ur : meta.en}</span>
                              </label>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          disabled={
                            savingWorkerSkillsUid === w.uid ||
                            !serializeSkills(workerSkillDrafts[w.uid] ?? parseSkills(w.specialty))
                          }
                          onClick={() => {
                            const nextSpec = serializeSkills(
                              workerSkillDrafts[w.uid] ?? parseSkills(w.specialty)
                            );
                            if (!nextSpec) return;
                            void onSaveWorkerSkills(w, nextSpec);
                          }}
                          className="w-full min-h-[42px] rounded-2xl bg-[#1C2233] hover:bg-[#262E45] disabled:opacity-55 border border-[#D4AF37]/35 text-[#F4E4B0] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {savingWorkerSkillsUid === w.uid ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : savedWorkerSkillsUid === w.uid ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Save className="w-4 h-4" />
                          )}
                          <span>
                            {savedWorkerSkillsUid === w.uid
                              ? isUr
                                ? 'Skills Save Ho Gayin'
                                : 'Skills Saved'
                              : isUr
                              ? 'Skills Save Karein'
                              : 'Save Skills'}
                          </span>
                        </button>
                      </div>
                    )}

                    {/* Admin notes */}
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        value={noteValue}
                        onChange={(e) => onChangeWorkerNote(w.uid, e.target.value)}
                        placeholder={isUr ? 'Admin notes likhein...' : 'Admin notes...'}
                        className="w-full p-3 rounded-2xl bg-[#0B0E16] border border-slate-700 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="button"
                        disabled={savingWorkerNoteUid === w.uid}
                        onClick={() => void onSaveWorkerNote(w)}
                        className="w-full min-h-[46px] rounded-2xl bg-[#1C2233] hover:bg-[#262E45] border border-[#D4AF37]/35 text-[#F4E4B0] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {savingWorkerNoteUid === w.uid ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : savedWorkerNoteUid === w.uid ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>
                          {savedWorkerNoteUid === w.uid
                            ? isUr
                              ? 'Note Save Ho Gaya'
                              : 'Notes Saved'
                            : isUr
                            ? 'Notes Save Karein'
                            : 'Save Notes'}
                        </span>
                      </button>
                    </div>

                    {/* Full-width stacked actions */}
                    <div className="space-y-2.5">
                      {telHref && (
                        <a
                          href={telHref}
                          className="w-full min-h-[52px] rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2"
                        >
                          <Phone className="w-5 h-5" />
                          <span>{isUr ? 'Worker ko Call Karein' : 'Call Worker'}</span>
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full min-h-[52px] rounded-2xl bg-[#1F9D55] hover:bg-[#23B060] text-white text-base font-extrabold inline-flex items-center justify-center gap-2"
                        >
                          <MessageCircle className="w-5 h-5" />
                          <span>{isUr ? 'WhatsApp Worker' : 'WhatsApp Worker'}</span>
                        </a>
                      )}

                      {st !== 'Verified & Active' && (
                        <button
                          type="button"
                          disabled={togglingWorkerUid === w.uid}
                          onClick={() => onRequestWorkerStatus(w, 'Verified & Active')}
                          className="w-full min-h-[58px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-lg font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <CheckCircle2 className="w-6 h-6" />
                          <span>{isUr ? 'Approve aur Verify Karein' : 'Approve & Verify'}</span>
                        </button>
                      )}

                      {st !== 'Rejected / Blocked' && (
                        <button
                          type="button"
                          disabled={togglingWorkerUid === w.uid}
                          onClick={() => onRequestWorkerStatus(w, 'Rejected / Blocked')}
                          className="w-full min-h-[52px] rounded-2xl bg-amber-600 hover:bg-amber-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <XCircle className="w-5 h-5" />
                          <span>{isUr ? 'Reject / Block Karein' : 'Reject / Block'}</span>
                        </button>
                      )}

                      {confirmRemoveUid === w.uid ? (
                        <div className="p-3.5 rounded-2xl bg-red-950/50 border-2 border-red-500/70 space-y-2.5">
                          <p className="text-sm font-bold text-red-200 text-center">
                            {isUr ? `${w.name} ko remove karein?` : `Remove ${w.name}?`}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveUid(null)}
                              className="min-h-[48px] rounded-xl bg-slate-800 text-white text-sm font-bold cursor-pointer"
                            >
                              {isUr ? 'Nahi' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={removingWorkerUid === w.uid}
                              onClick={async () => {
                                await onRemoveWorker(w);
                                setConfirmRemoveUid(null);
                                setOpenUid(null);
                              }}
                              className="min-h-[48px] rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              {removingWorkerUid === w.uid ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                              <span>{isUr ? 'Haan Remove' : 'Yes, Remove'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveUid(w.uid)}
                          className="w-full min-h-[52px] rounded-2xl bg-red-600 hover:bg-red-500 text-white text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-5 h-5" />
                          <span>{isUr ? 'Worker Remove Karein' : 'Remove Worker'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ---------------- 5. EARNINGS SECTION ---------------- */
export const AdminEarningsMobileView: React.FC<{
  bookings: BookingRecord[];
  biddingJobs: ServiceJobRequest[];
  todayEarningsRs: number;
  isUr: boolean;
  onBack: () => void;
}> = ({ bookings, biddingJobs, todayEarningsRs, isUr, onBack }) => {
  const summary = useMemo(() => {
    const completedFixed = bookings.filter((b) => b.status === 'Completed');
    const completedBidding = biddingJobs.filter((j) => {
      const norm = (j.status || '').toLowerCase();
      return (
        norm === 'completed' ||
        norm === 'completed_awaiting_release' ||
        norm === 'released' ||
        j.escrowStatus === 'released'
      );
    });

    const grossFixed = completedFixed.reduce((s, b) => s + (Number(b.price) || 0), 0);
    const grossBidding = completedBidding.reduce(
      (s, j) => s + (Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0),
      0
    );
    const grossTotal = grossFixed + grossBidding;
    const commissionTotal = Math.round(grossTotal * 0.2);
    const payoutTotal = Math.max(0, grossTotal - commissionTotal);

    const escrowHeld = biddingJobs
      .filter((j) => j.escrowStatus === 'held_in_escrow')
      .reduce((s, j) => {
        const agreed = Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0;
        return s + (Number(j.escrowAdvanceAmount || Math.round(agreed * 0.2)) || 0);
      }, 0);

    const recent = [
      ...completedFixed.map((b) => ({
        id: `ef-${b.id}`,
        refCode: b.referenceCode || b.id.slice(0, 8),
        title: b.serviceName,
        customer: b.customerName || 'Customer',
        amount: Number(b.price) || 0,
        date: b.workerUpdatedAt || b.createdAt || '',
      })),
      ...completedBidding.map((j) => ({
        id: `eb-${j.jobId}`,
        refCode: j.referenceCode || j.jobId.slice(0, 8),
        title: j.issueTitle || j.subCategoryTitle,
        customer: j.customerName || j.customerFirstName || 'Customer',
        amount: Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0,
        date: j.releasedAt || j.updatedAt || j.createdAt || '',
      })),
    ].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));

    return {
      grossTotal,
      commissionTotal,
      payoutTotal,
      completedCount: completedFixed.length + completedBidding.length,
      escrowHeld,
      recent,
    };
  }, [bookings, biddingJobs]);

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-8">
      <AdminStickyBackBar
        title={isUr ? 'Kamai (Earnings)' : 'Earnings'}
        onBack={onBack}
        isUr={isUr}
      />

      {/* Today total hero card */}
      <div className="p-6 rounded-3xl bg-gradient-to-br from-[#16201D] to-[#0E131D] border-2 border-emerald-500/45 text-center space-y-1">
        <p className="text-sm font-bold text-emerald-300 uppercase tracking-wide">
          {isUr ? 'Aaj Ki Kul Kamai' : "Today's Total"}
        </p>
        <p className="text-4xl font-extrabold text-white tabular-nums">
          {formatAdminAmount(todayEarningsRs)}
        </p>
      </div>

      {/* 2x2 summary cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-[#111520] border border-[#D4AF37]/30">
          <p className="text-xs text-slate-400">{isUr ? 'Kul Revenue' : 'Total Revenue'}</p>
          <p className="text-xl font-extrabold text-white tabular-nums mt-1">
            {formatAdminAmount(summary.grossTotal)}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[#111520] border border-[#D4AF37]/30">
          <p className="text-xs text-slate-400">{isUr ? 'Platform Hissa (20%)' : 'Platform Fee (20%)'}</p>
          <p className="text-xl font-extrabold text-[#F4E4B0] tabular-nums mt-1">
            {formatAdminAmount(summary.commissionTotal)}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[#111520] border border-[#D4AF37]/30">
          <p className="text-xs text-slate-400">{isUr ? 'Partner Payout (80%)' : 'Partner Payout (80%)'}</p>
          <p className="text-xl font-extrabold text-sky-300 tabular-nums mt-1">
            {formatAdminAmount(summary.payoutTotal)}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[#111520] border border-[#D4AF37]/30">
          <p className="text-xs text-slate-400">{isUr ? 'Mukammal Orders' : 'Completed Jobs'}</p>
          <p className="text-xl font-extrabold text-emerald-300 tabular-nums mt-1">
            {summary.completedCount}
          </p>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-[#111520] border border-sky-500/35 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-white">
            {isUr ? 'Escrow Mein Mehfooz Raqam' : 'Advance Held in Escrow'}
          </p>
          <p className="text-xs text-slate-400">
            {isUr ? 'Chalu jobs ka 20% advance' : '20% advance on active jobs'}
          </p>
        </div>
        <p className="text-xl font-extrabold text-sky-300 tabular-nums shrink-0">
          {formatAdminAmount(summary.escrowHeld)}
        </p>
      </div>

      {/* Recent completed jobs */}
      <div className="space-y-2.5">
        <h2 className="text-base font-bold text-white px-1">
          {isUr ? 'Haaliya Mukammal Orders' : 'Recent Completed Orders'}
        </h2>
        {summary.recent.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#111520] border border-slate-700/60 text-center text-sm text-slate-400">
            {isUr ? 'Abhi koi mukammal order nahi.' : 'No completed orders yet.'}
          </div>
        ) : (
          summary.recent.slice(0, 25).map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-2xl bg-[#0D1018] border border-slate-700/60 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-mono text-xs font-bold text-[#F4E4B0]">{r.refCode}</p>
                <p className="text-sm font-bold text-white truncate">{r.title}</p>
                <p className="text-xs text-slate-400 truncate">
                  {r.customer} · {formatTimeAgoLabel(r.date, isUr)}
                </p>
              </div>
              <p className="text-lg font-extrabold text-emerald-400 tabular-nums shrink-0">
                {formatAdminAmount(r.amount)}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

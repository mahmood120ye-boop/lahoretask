import React from 'react';
import {
  BellRing,
  Calendar,
  CheckCircle2,
  CreditCard,
  Eye,
  MapPin,
  Phone,
  UserCheck,
} from 'lucide-react';
import { formatPKR, SERVICE_CATEGORIES } from '../data/services';
import { BookingRecord, LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

interface NewOrderAlertModalProps {
  unseenOrders: BookingRecord[];
  isAlarmRinging: boolean;
  onOpenOrder: (order: BookingRecord) => void;
  onOrderSeen: (orderId: string) => void;
  language?: LanguageMode;
}

function getLocalizedOrderLabels(order: BookingRecord, isUr: boolean) {
  for (const cat of SERVICE_CATEGORIES) {
    const matchedSub = cat.subServices.find(
      (s) =>
        s.id === order.serviceId ||
        s.name === order.serviceName ||
        s.romanName === order.serviceName
    );
    if (matchedSub) {
      return {
        categoryName: isUr ? cat.romanTitle : cat.name,
        serviceName: isUr ? matchedSub.romanName : matchedSub.name,
      };
    }
  }
  return {
    categoryName: order.categoryName,
    serviceName: order.serviceName,
  };
}

function formatPaymentMethod(method: string, isUr: boolean): string {
  if (!isUr) return method;
  if (method === 'Direct Transfer to Admin JazzCash/EasyPaisa') {
    return 'Admin JazzCash/EasyPaisa par Raqam';
  }
  if (method === 'Cash on Arrival') return 'Aamad Par Naqad';
  return method;
}

function formatPaymentStatus(status: string, isUr: boolean): string {
  if (!isUr) return status;
  if (status === 'Paid') return 'Ada Shuda';
  if (status === 'Awaiting Wallet PIN') return 'Wallet PIN Ka Intizar';
  if (status === 'Cash on Arrival') return 'Aamad Par Naqad';
  if (status === 'Pending') return 'Baqi';
  return status;
}

export const NewOrderAlertModal: React.FC<NewOrderAlertModalProps> = ({
  unseenOrders,
  isAlarmRinging,
  onOpenOrder,
  onOrderSeen,
  language = getStoredLanguage(),
}) => {
  if (unseenOrders.length === 0) return null;
  const isUr = language === 'ur';
  const currentOrder = unseenOrders[0];
  const localized = getLocalizedOrderLabels(currentOrder, isUr);

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="global-new-order-popup-title"
    >
      <div className="w-full max-w-lg bg-[#0B0D13] rounded-2xl border-2 border-[#D4AF37] shadow-[0_0_60px_rgba(212,175,55,0.38)] overflow-hidden">
        <div className="bg-gradient-to-r from-[#1A1508] via-[#261E0A] to-[#1A1508] border-b border-[#D4AF37]/40 px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#D4AF37] text-[#06070A] flex items-center justify-center shrink-0 animate-bounce">
              <BellRing className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-widest text-[#E5C76B]">
                {isAlarmRinging
                  ? isUr
                    ? 'Alarm Baj Raha Hai · Ting Ting'
                    : 'Ringing Alarm · Ting Ting'
                  : isUr
                  ? 'Naya Order Paigham'
                  : 'Incoming Booking Alert'}
              </p>
              <h2
                id="global-new-order-popup-title"
                className="font-display text-xl sm:text-2xl font-extrabold text-white"
              >
                {isUr ? 'NAYA ORDER AAYA HAI' : 'NEW ORDER RECEIVED'}
              </h2>
            </div>
          </div>
          {unseenOrders.length > 1 && (
            <span className="px-2.5 py-1 rounded-lg bg-[#D4AF37] text-[#06070A] text-xs font-extrabold tabular-nums">
              {isUr ? `+${unseenOrders.length} Naye` : `+${unseenOrders.length} New`}
            </span>
          )}
        </div>

        <div className="p-6 space-y-4">
          <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-md bg-[#D4AF37]/20 border border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] tabular-nums">
                {currentOrder.referenceCode}
              </span>
              <span className="text-lg font-extrabold text-[#E5C76B] tabular-nums">
                {formatPKR(currentOrder.price)}
              </span>
            </div>

            <p className="text-base font-bold text-white">
              {localized.serviceName}
              {localized.categoryName ? (
                <span className="text-xs font-normal text-slate-400 ml-2">
                  ({localized.categoryName})
                </span>
              ) : null}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-slate-200">
              <div className="flex items-center gap-2">
                <UserCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span className="truncate font-semibold">
                  {currentOrder.customerName ||
                    (isUr ? 'LahoreTask Gahak' : 'LahoreTask Customer')}
                </span>
              </div>
              {currentOrder.customerPhone && (
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span className="tabular-nums">{currentOrder.customerPhone}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span>
                  {currentOrder.date} · {currentOrder.timeSlot}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <CreditCard className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span className="truncate">
                  {formatPaymentMethod(currentOrder.paymentMethod, isUr)} (
                  {formatPaymentStatus(currentOrder.paymentStatus, isUr)})
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2 pt-1 text-xs text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
              <span>{currentOrder.address}</span>
            </div>

            {(currentOrder.advanceAmount !== undefined || currentOrder.transactionId) && (
              <div className="pt-2 border-t border-[#D4AF37]/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                {currentOrder.advanceAmount !== undefined && (
                  <span className="text-emerald-300 font-semibold">
                    {isUr ? 'Escrow Advance (20%)' : 'Escrow Advance (20%)'}: {formatPKR(currentOrder.advanceAmount)}
                  </span>
                )}
                {currentOrder.transactionId && (
                  <span className="text-[#E5C76B] font-mono">
                    TXN: {currentOrder.transactionId}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenOrder(currentOrder)}
              className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <Eye className="w-5 h-5" />
              <span>{isUr ? 'Order Ki Tafseel Kholein' : 'Open Order Details'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOrderSeen(currentOrder.id)}
              className="min-h-[48px] px-4 py-3 rounded-xl border border-[#D4AF37]/40 bg-[#131620] hover:bg-[#1B2030] text-[#E5C76B] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isUr ? 'Order Dekh Liya' : 'Order Seen'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

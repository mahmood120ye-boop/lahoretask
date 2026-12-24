import React from 'react';
import { ArrowLeft, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

interface PrivacyPolicyViewProps {
  onBack: () => void;
  language?: LanguageMode;
}

export const PrivacyPolicyView: React.FC<PrivacyPolicyViewProps> = ({
  onBack,
  language = getStoredLanguage(),
}) => {
  const isUr = language === 'ur';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/35 bg-[#0B0D13] hover:border-[#D4AF37] text-sm font-semibold text-[#F4E4B0] hover:text-white cursor-pointer transition-colors"
      >
        <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
        <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
      </button>

      <article className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 text-white p-6 sm:p-8 space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
        <header className="pb-5 border-b border-[#D4AF37]/20 flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/45 flex items-center justify-center shrink-0 mt-0.5">
            <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4E4B0]">
              {isUr ? 'LahoreTask Raazdari Policy aur Qawaneen' : 'Privacy Policy for LahoreTask'}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {isUr ? 'Aakhri Tabdeeli: December 2026' : 'Last updated: December 2026'}
            </p>
          </div>
        </header>

        <section className="space-y-2.5">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '1. Hum Kya Maloomat Jama Karte Hain:' : '1. Information We Collect:'}
          </h2>
          <ul className="space-y-2 text-sm sm:text-base text-slate-200 leading-relaxed pl-1">
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Gahakon ke liye: Booking ke liye Naam, Phone Number, aur Kaam ka Pata.'
                  : 'For Customers: Name, Phone Number, and Service Address for bookings.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Partners ke liye: Shanakht aur hifazat ke liye Naam, Phone Number, Maharat, aur CNIC ki tasveerein.'
                  : 'For Service Partners: Name, Phone Number, Specialty, and CNIC images for identity verification and security.'}
              </span>
            </li>
          </ul>
        </section>

        <section className="space-y-2.5 pt-2 border-t border-white/10">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '2. Hum Aapki Maloomat Kaise Istimal Karte Hain:' : '2. How We Use Your Data:'}
          </h2>
          <ul className="space-y-2 text-sm sm:text-base text-slate-200 leading-relaxed pl-1">
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Gahakon ko partners se milanay ke liye.'
                  : 'To connect customers with service partners.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Partners ki shanakht ki tasdeeq ke liye.'
                  : 'To verify the identity of partners.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Mehfooz login ke liye OTP bhejnay ke liye.'
                  : 'To send OTP for secure login.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Hum aapki zaati maloomat kisi ko farokht ya taqseem nahi karte.'
                  : 'We DO NOT sell or trade your personal information.'}
              </span>
            </li>
          </ul>
        </section>

        <section className="space-y-2 pt-2 border-t border-white/10">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '3. Data ki Hifazat aur Mehfooz Jagah:' : '3. Data Storage & Security:'}
          </h2>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
            {isUr
              ? 'Aapka data Google Firebase par mehfooz rakha jata hai. CNIC ki tasveerein sirf Admin tasdeeq ke liye dekh sakta hai.'
              : 'Your data is securely stored on Google Firebase. CNIC images are only accessible to the Admin for verification purposes.'}
          </p>
        </section>

        <section className="space-y-2.5 pt-2 border-t border-white/10">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '4. Adayegi aur Advance:' : '4. Payments:'}
          </h2>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
            {isUr
              ? 'Booking pakki karne ke liye 20% online Escrow Advance (ya Bidding jobs mein 100% Escrow) lazmi hai. Refundable Deposit par 0% commission hai aur 100% customer ko wapis milta hai.'
              : 'Booking confirmation requires 20% online Escrow Advance (or full escrow lock on Bidding jobs). Refundable deposits carry 0% commission and return 100% to the customer.'}
          </p>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
            {isUr
              ? 'Adayegi ke Tareeqay: Mehfooz Online Adayegi, JazzCash, EasyPaisa, Bank Transfer ya Naqad. Hum aapke bank ya card ki maloomat mehfooz nahi rakhte.'
              : 'Payment Methods: Secure Online Payment Gateway, JazzCash, EasyPaisa, Bank Transfer or Cash. We do not store your bank or card details.'}
          </p>
        </section>

        <section className="space-y-2.5 pt-2 border-t border-white/10">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '5. Hum Se Rabta Karein:' : '5. Contact Us:'}
          </h2>
          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-4 space-y-2 text-sm sm:text-base text-slate-200">
            <p className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                Email:{' '}
                <a
                  href="mailto:Lahoretask@gmail.com"
                  className="font-semibold text-[#F4E4B0] hover:underline"
                >
                  Lahoretask@gmail.com
                </a>
              </span>
            </p>
            <p className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                Phone:{' '}
                <a
                  href="tel:03259883600"
                  className="font-semibold text-[#F4E4B0] hover:underline tabular-nums"
                >
                  0325-9883600
                </a>
              </span>
            </p>
            <p className="flex items-center gap-2.5">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>{isUr ? 'Jagah: Lahore, Pakistan.' : 'Location: Lahore, Pakistan.'}</span>
            </p>
          </div>
        </section>

        <section className="space-y-2.5 pt-2 border-t border-white/10">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '6. Raqam Wapisi ke Qawaneen:' : '6. Refund Policy:'}
          </h2>
          <ul className="space-y-2 text-sm sm:text-base text-slate-200 leading-relaxed pl-1">
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Agar partner na aaye to 100% raqam wapis hogi.'
                  : '100% refund if the partner does not arrive.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Booking ke waqt se kam az kam 2 ghante pehle mansookh karne par 100% raqam wapis hogi.'
                  : '100% refund if cancelled at least 2 hours before the booking time.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Booking ke waqt se 2 ghante se kam waqt mein mansookh karne par advance wapis nahi hoga.'
                  : 'No advance refund if cancelled less than 2 hours before the booking time.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Kaam mukammal honay ke baad raqam wapis nahi hogi. Agar kaam adhoora ho to Admin aakhri faisla karega.'
                  : 'No refund after the work is completed. If the work is incomplete, the Admin will make the final decision.'}
              </span>
            </li>
          </ul>
        </section>

        <section className="space-y-2.5 pt-2 border-t border-white/10">
          <h2 className="font-display text-lg font-bold text-[#D4AF37]">
            {isUr ? '7. Sharait o Zawabit:' : '7. Terms & Conditions:'}
          </h2>
          <ul className="space-y-2 text-sm sm:text-base text-slate-200 leading-relaxed pl-1">
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'LahoreTask gahakon aur partners ko milata hai.'
                  : 'LahoreTask connects customers with service partners.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Handyman, Solar, Car Wash aur City Courier par 20% Platform Fee (80% Partner Payout). Wedding Dress & Jewellery: Rent par 15% fee (85% payout), Sale par 10% fee (90% payout). Refundable Deposit par 0% fee.'
                  : 'Platform Fee: 20% on Handyman, Solar, Car Wash & City Courier (80% Partner Payout). Wedding Dress & Jewellery: 15% Rent (85% payout), 10% Sale (90% payout). Refundable Deposit: 0% commission.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Tamam adayegiyan sirf LahoreTask App Escrow ke zariye hoti hain — app ke bahar cash ya direct payment mana hai.'
                  : 'All payments stay inside LahoreTask App Escrow — off-app contact or direct outside cash is strictly prohibited.'}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-[#D4AF37] font-bold">-</span>
              <span>
                {isUr
                  ? 'Kaam ke mayar aur mukammal honay ki zimmedari partner ki hai.'
                  : 'The partner is responsible for the quality and completion of the work.'}
              </span>
            </li>
          </ul>
        </section>
      </article>
    </div>
  );
};

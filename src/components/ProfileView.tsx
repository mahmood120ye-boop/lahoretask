import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { auth } from '../firebase';
import { BookingRecord, LanguageMode, UserProfile, WorkerProfile } from '../types';
import {
  getPartnerApplicationUiState,
  isWorkerProfileApproved,
  ServiceJobRequest,
} from '../types/jobs';
import { isJobEscrowConfirmed } from '../services/jobsService';
import {
  isFixedBookingMarkedExpired,
  isServiceJobMarkedExpired,
} from '../utils/handymanAutoDetect';
import { isCompletedServiceJob } from '../utils/workerMatching';
import { getRequiredFieldError, getStoredLanguage } from '../utils/i18n';
import { compressImageFileToBase64Jpeg } from '../utils/imageCompression';
import { PWAInstallButton } from './PWAInstallButton';
import { ResilientImage } from './ResilientImage';
import { VerifiedBadge } from './VerifiedBadge';
import {
  ACTIVE_CANONICAL_SKILLS,
  CANONICAL_SKILL_LABELS,
  CanonicalSkill,
  formatSkillsDisplay,
  parseSkills,
  serializeSkills,
  SPECIALTY_MAX_LENGTH,
} from '../utils/skills';
import { playErrorBeep } from '../utils/sound';

const OWNER_ADMIN_EMAIL = 'lahoretask@gmail.com';

function isValidStrictPkPhone(raw: string): boolean {
  return /^03\d{9}$/.test(raw.replace(/\D/g, ''));
}

function toTitleCaseName(raw: string): string {
  return raw.replace(
    /\S+/g,
    (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  );
}

function stripSampleAddress(rawAddress: string): string {
  const lower = rawAddress.trim().toLowerCase();
  if (lower.includes('house 42') && lower.includes('dha phase 5')) {
    return '';
  }
  return rawAddress;
}

interface ProfileViewProps {
  user: UserProfile;
  bookings: BookingRecord[];
  handymanJobs?: ServiceJobRequest[];
  partnerBookings?: BookingRecord[];
  partnerServiceJobs?: ServiceJobRequest[];
  isPartner?: boolean;
  isCountsLoading?: boolean;
  isAdmin?: boolean;
  language?: LanguageMode;
  workerApplication: WorkerProfile | null;
  focusAddressSignal?: number;
  onOpenAdmin?: () => void;
  onOpenWorkerConsole: () => void;
  onOpenRentalPartnerPortal?: () => void;
  onOpenProviderRegistration: () => void;
  onUpdatePartnerSkills?: (nextSpecialty: string) => Promise<void>;
  onSaveProfile: (updated: UserProfile) => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenPrivacyPolicy?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  bookings,
  handymanJobs = [],
  partnerBookings = [],
  partnerServiceJobs = [],
  isPartner = false,
  isCountsLoading = false,
  isAdmin: _isAdmin = false,
  language = getStoredLanguage(),
  workerApplication,
  focusAddressSignal = 0,
  onOpenAdmin,
  onOpenWorkerConsole,
  onOpenRentalPartnerPortal,
  onOpenProviderRegistration,
  onUpdatePartnerSkills,
  onSaveProfile,
  onSignOut,
  onOpenPrivacyPolicy,
}) => {
  const isUr = language === 'ur';
  const isWorkerProfile = Boolean(isPartner || isWorkerProfileApproved(workerApplication));
  const [skillDraft, setSkillDraft] = useState<CanonicalSkill[]>(() =>
    parseSkills(workerApplication?.specialty)
  );
  const [isSavingSkills, setIsSavingSkills] = useState(false);
  const [skillsMsg, setSkillsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setSkillDraft(parseSkills(workerApplication?.specialty));
  }, [workerApplication?.specialty]);

  const handleToggleProfileSkill = (skill: CanonicalSkill) => {
    setSkillsMsg(null);
    setSkillDraft((prev) => {
      if (prev.includes(skill)) {
        return prev.filter((s) => s !== skill);
      }
      const next = [...prev, skill];
      if (next.join(', ').length > SPECIALTY_MAX_LENGTH) {
        setSkillsMsg({
          type: 'err',
          text: isUr
            ? `Skills ${SPECIALTY_MAX_LENGTH} harf se kam honi chahiye.`
            : `Skills must be ${SPECIALTY_MAX_LENGTH} characters or less.`,
        });
        return prev;
      }
      return next;
    });
  };

  const handleSaveProfileSkills = async () => {
    if (!onUpdatePartnerSkills) return;
    const prevSpecialty = workerApplication?.specialty || '';
    const nextSpecialty = serializeSkills(skillDraft);
    if (!nextSpecialty) {
      setSkillsMsg({
        type: 'err',
        text: isUr ? 'Kam az kam ek skill select karein.' : 'Please select at least one skill.',
      });
      return;
    }
    setIsSavingSkills(true);
    setSkillsMsg(null);
    try {
      await onUpdatePartnerSkills(nextSpecialty);
      setSkillsMsg({
        type: 'ok',
        text: isUr ? 'Skills save ho gayin!' : 'Skills updated!',
      });
    } catch (err: unknown) {
      setSkillDraft(parseSkills(prevSpecialty));
      setSkillsMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : isUr
            ? 'Skills update nahi ho sakin.'
            : 'Could not update skills.',
      });
    } finally {
      setIsSavingSkills(false);
    }
  };
  const strictPhoneError = isUr
    ? 'Sahi 11 hindson ka mobile number likhein'
    : 'Please enter a valid 11-digit mobile number';
  const requiredError = getRequiredFieldError(language);

  const [fullName, setFullName] = useState(() => toTitleCaseName(user.fullName));
  const [phone, setPhone] = useState(user.phone);
  const [address, setAddress] = useState(() => stripSampleAddress(user.address));
  const [preferredContact, setPreferredContact] = useState<UserProfile['preferredContact']>(
    user.preferredContact === 'Email' || user.preferredContact === 'Phone Call'
      ? user.preferredContact
      : 'WhatsApp'
  );
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [isCompressingAvatar, setIsCompressingAvatar] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(user.notificationsEnabled);
  const [isSaving, setIsSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    phone?: string;
    address?: string;
  }>({});
  const [errorMsg, setErrorMsg] = useState('');
  const addressInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFullName(toTitleCaseName(user.fullName));
    setPhone(user.phone);
    setAddress(stripSampleAddress(user.address));
    setAvatarUrl(user.avatarUrl);
    setPreferredContact(
      user.preferredContact === 'Email' || user.preferredContact === 'Phone Call'
        ? user.preferredContact
        : 'WhatsApp'
    );
    setNotificationsEnabled(user.notificationsEnabled);
  }, [user]);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setIsCompressingAvatar(true);
    try {
      const compressed = await compressImageFileToBase64Jpeg(file, {
        maxDimension: 800,
        maxBytes: 100 * 1024,
        initialQuality: 0.72,
      });
      setAvatarUrl(compressed.dataUrl);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Profile tasveer process nahi ho saki.'
          : 'Could not process profile photo.'
      );
      playErrorBeep();
    } finally {
      setIsCompressingAvatar(false);
    }
  };

  useEffect(() => {
    if (!focusAddressSignal) return;
    const timer = window.setTimeout(() => {
      addressInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      addressInputRef.current?.focus();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusAddressSignal]);

  const mapJobStatus = (job: ServiceJobRequest): 'Upcoming' | 'Completed' | 'Cancelled' | 'Expired' => {
    const st = String(job.status || '').trim().toLowerCase();
    if (st === 'released' || st === 'completed_awaiting_release' || st === 'completed') {
      return 'Completed';
    }
    if (isServiceJobMarkedExpired(job)) return 'Expired';
    if (st === 'cancelled') return 'Cancelled';
    return 'Upcoming';
  };
  const dedupedPartnerConfirmedJobs = React.useMemo(() => {
    const byKey = new Map<string, ServiceJobRequest>();
    partnerServiceJobs.forEach((j) => {
      if ((j.status || '').trim().toLowerCase() === 'cancelled') return;
      if (!isJobEscrowConfirmed(j)) return;
      const key = j.referenceCode || j.jobId;
      const prev = byKey.get(key);
      if (!prev || (j.updatedAt || '') > (prev.updatedAt || '')) {
        byKey.set(key, j);
      }
    });
    return Array.from(byKey.values());
  }, [partnerServiceJobs]);

  const partnerActiveCount =
    partnerBookings.filter((b) => b.status === 'Upcoming').length +
    dedupedPartnerConfirmedJobs.filter((j) => !isCompletedServiceJob(j.status)).length;
  const partnerCompletedCount =
    partnerBookings.filter((b) => b.status === 'Completed').length +
    dedupedPartnerConfirmedJobs.filter((j) => isCompletedServiceJob(j.status)).length;

  const upcomingCount = isPartner
    ? partnerActiveCount
    : bookings.filter((b) => b.status === 'Upcoming' && !isFixedBookingMarkedExpired(b)).length +
      handymanJobs.filter((j) => mapJobStatus(j) === 'Upcoming').length;
  const completedCount = isPartner
    ? partnerCompletedCount
    : bookings.filter((b) => b.status === 'Completed').length +
      handymanJobs.filter((j) => mapJobStatus(j) === 'Completed').length;
  const loggedInEmail = (auth.currentUser ? auth.currentUser.email || '' : user.email || '')
    .trim()
    .toLowerCase();
  const isOwnerAdminEmail = loggedInEmail === OWNER_ADMIN_EMAIL;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const formattedName = toTitleCaseName(fullName.trim().replace(/\s+/g, ' '));
    const normalizedPhone = phone.replace(/\D/g, '');
    setFullName(formattedName);

    const nextErrors: { fullName?: string; phone?: string; address?: string } = {};
    if (formattedName.length < 2) {
      nextErrors.fullName = requiredError;
    }
    if (!isValidStrictPkPhone(normalizedPhone)) {
      nextErrors.phone = strictPhoneError;
    }
    if (address.trim().length < 3) {
      nextErrors.address = requiredError;
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      playErrorBeep();
      return;
    }
    setFieldErrors({});
    setPhone(normalizedPhone);

    setIsSaving(true);
    try {
      await onSaveProfile({
        ...user,
        fullName: formattedName || user.fullName,
        email: user.email,
        phone: normalizedPhone,
        address: address.trim(),
        avatarUrl,
        preferredContact,
        notificationsEnabled,
      });
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 3000);
    } catch (err: unknown) {
      console.error('[ProfileView] save profile failed:', err);
      setErrorMsg(
        isUr
          ? 'Profile save nahi hui, dobara koshish karein.'
          : 'Could not save profile. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const formatContactOptionLabel = (method: UserProfile['preferredContact']) => {
    if (!isUr) return method;
    if (method === 'WhatsApp') return 'WhatsApp';
    if (method === 'Phone Call') return 'Phone Call';
    return method;
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-12">
      <div className="mb-8 sm:mb-10">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
          {isUr ? 'Mera Khata' : 'My Profile'}
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-400">
          {isUr
            ? 'Apni zaati maloomat, Lahore ka ghar ka pata aur rabte ka tareeqa sambhalein.'
            : 'Manage your personal details, Lahore home address, and booking preferences.'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Member Summary Card */}
        <aside className="lg:col-span-4 bg-[#0B0D13] text-white rounded-2xl p-7 sm:p-8 border border-[#D4AF37]/30 space-y-7 shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
          {/* Identity Header */}
          <div className="flex items-center gap-4">
            <label className="relative shrink-0 cursor-pointer group" title={isUr ? 'Tasveer Badlein' : 'Change Photo'}>
              <ResilientImage
                src={avatarUrl}
                alt={user.fullName || (isUr ? 'LahoreTask Sarif' : 'LahoreTask User')}
                className="w-16 h-16 rounded-full object-cover border-2 border-[#D4AF37] shrink-0 shadow-[0_0_20px_rgba(212,175,55,0.22)]"
              />
              <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#D4AF37] text-[#09090B] flex items-center justify-center border border-[#0B0D13] shadow">
                {isCompressingAvatar ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Camera className="w-3 h-3" />
                )}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void handleAvatarFileChange(e)}
                className="hidden"
              />
            </label>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-bold text-white truncate">
                {user.fullName || (isUr ? 'Naya Sarif' : 'New Member')}
              </h2>
              <p className="text-xs sm:text-sm font-medium text-[#E5C76B] mt-1">
                {user.authMethod === 'google'
                  ? isUr
                    ? 'Google Khata'
                    : 'Google Account'
                  : isUr
                  ? 'Phone Tasdeeq Shuda'
                  : 'Phone Verified'}{' '}
                · {isUr ? 'Shuruat' : 'Since'}{' '}
                <span className="tabular-nums">{user.memberSince}</span>
              </p>
            </div>
          </div>

          {/* Booking Activity Summary */}
          <div className="pt-6 border-t border-[#D4AF37]/15 grid grid-cols-2 gap-3.5">
            <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/15 p-4">
              <span className="block text-xs font-medium text-slate-400">
                {isPartner
                  ? isUr
                    ? 'Jaari Kaam'
                    : 'Active Jobs'
                  : isUr
                  ? 'Aanay Wali'
                  : 'Upcoming'}
              </span>
              <span className="text-2xl font-bold text-white tabular-nums mt-1 block">
                {isCountsLoading && upcomingCount === 0 && completedCount === 0 ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37] my-1" />
                ) : (
                  upcomingCount
                )}
              </span>
            </div>
            <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/15 p-4">
              <span className="block text-xs font-medium text-slate-400">
                {isUr ? 'Mukammal' : 'Completed'}
              </span>
              <span className="text-2xl font-bold text-[#D4AF37] tabular-nums mt-1 block">
                {isCountsLoading && upcomingCount === 0 && completedCount === 0 ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37] my-1" />
                ) : (
                  completedCount
                )}
              </span>
            </div>
          </div>

          {/* Privacy & Security */}
          <div className="pt-6 border-t border-[#D4AF37]/15 flex items-start gap-3 text-sm text-slate-300">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-1" />
            <div>
              <p className="leading-relaxed text-slate-300">
                {isUr
                  ? 'Save hone ke baad aapka address agli booking par khud bhar jayega.'
                  : 'Once saved, your profile details auto-fill on your next booking.'}
              </p>
              {onOpenPrivacyPolicy && (
                <button
                  type="button"
                  onClick={onOpenPrivacyPolicy}
                  className="mt-2.5 inline-flex items-center text-xs font-bold text-[#D4AF37] hover:text-[#F4E4B0] underline underline-offset-4 cursor-pointer transition-colors"
                >
                  {isUr ? 'Raazdari Policy' : 'Privacy Policy'}
                </button>
              )}
            </div>
          </div>

          {/* Join as Partner / Partner Status */}
          <div className="pt-6 border-t border-[#D4AF37]/15 space-y-3.5">
            {(() => {
              const partnerAppState = getPartnerApplicationUiState(workerApplication);

              if (partnerAppState === 'not_applied' || !workerApplication) {
                return (
                  <div className="space-y-3">
                    <p className="text-sm font-bold text-[#E5C76B]">
                      {isUr ? 'Partner Ke Tor Par Kaam Shuru Karein' : 'Join as Partner'}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                      {isUr
                        ? 'Lahore mein Solar Safai, Shadi Jora aur Jewellery Kiraya, Ghar Pe Gari Dhulai, ya Shehar Courier ka kaam karein.'
                        : 'Offer Solar Service, Wedding Dress & Jewellery Rental, Mobile Car Wash, or City Courier in Lahore with verified bookings.'}
                    </p>
                    <button
                      type="button"
                      onClick={onOpenProviderRegistration}
                      className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-[0_6px_20px_rgba(212,175,55,0.22)]"
                    >
                      <Briefcase className="w-4 h-4" />
                      <span>{isUr ? 'Partner Banein' : 'Join as Partner'}</span>
                    </button>
                  </div>
                );
              }

              if (partnerAppState === 'rejected') {
                return (
                  <div className="rounded-xl bg-red-950/50 border border-red-500/45 p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-bold text-red-300">
                      <ShieldCheck className="w-4 h-4 text-red-400 shrink-0" />
                      <span>{isUr ? 'Application Mustarad Ho Gayi' : 'Application Rejected'}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-red-200 leading-relaxed">
                      <span className="font-bold">
                        {isUr ? 'Wajah: ' : 'Reason: '}
                      </span>
                      {workerApplication.rejectReason ||
                        (isUr
                          ? 'Aap ki CNIC ya Selfie tasveer saaf nahi hai. Meharbani kar ke saaf maloomat aur tasveeron ke sath dobara apply karein.'
                          : 'Your CNIC or Selfie photo is not clear. Please apply again with clear details and photos.')}
                    </p>
                    <p className="text-xs text-slate-300">
                      {workerApplication.name} ·{' '}
                      {workerApplication.specialty || (isUr ? 'Partner' : 'Partner')}
                    </p>
                    <button
                      type="button"
                      onClick={onOpenProviderRegistration}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm font-bold cursor-pointer transition-colors"
                    >
                      {isUr ? 'Dobara Apply Karein' : 'Apply Again'}
                    </button>
                  </div>
                );
              }

              if (partnerAppState === 'pending') {
                return (
                  <div className="rounded-xl bg-amber-950/35 border border-amber-500/40 p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                      <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        {isUr
                          ? 'Application Pending - Admin check kar raha hai'
                          : 'Application Pending — Under Admin Review'}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#0B0D13]/60 border border-amber-500/25 p-3 space-y-1">
                      <p className="text-xs sm:text-sm font-bold text-amber-200">
                        {isUr ? 'Application Mil Gayi Hai' : 'Application Received'}
                      </p>
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                        {isUr
                          ? 'Aap ki partner application admin ke paas hai. Hum aap ki maloomat aur CNIC check karke manzoori denge. Approve hote hi aap ko khabar mil jayegi. Is mein aam tor par 24 ghante tak lag sakte hain.'
                          : 'Your partner application is under review. Our admin team will verify your details and CNIC. You will be notified once approved. This usually takes up to 24 hours.'}
                      </p>
                    </div>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      {workerApplication.name} ·{' '}
                      {workerApplication.specialty || (isUr ? 'Partner' : 'Partner')}
                      {workerApplication.phone ? ` · ${workerApplication.phone}` : ''}
                    </p>
                  </div>
                );
              }

              return (
                <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/40 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      {isUr ? 'Tasdeeq Shuda aur Faal Partner' : 'Verified & Active Partner'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-slate-200">
                    <span className="font-semibold text-white">{workerApplication.name}</span>
                    {(workerApplication.verified ?? workerApplication.active) && (
                      <VerifiedBadge language={language} />
                    )}
                    <span>
                      · {formatSkillsDisplay(workerApplication.specialty, isUr) || (isUr ? 'Partner' : 'Partner')}
                    </span>
                  </div>
                  {onUpdatePartnerSkills && (
                    <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/25 p-3 space-y-2.5">
                      <p className="text-xs font-bold text-[#F4E4B0]">
                        {isUr ? 'Meri Skills' : 'My Skills'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {ACTIVE_CANONICAL_SKILLS.map((skill) => {
                          const checked = skillDraft.includes(skill);
                          const meta = CANONICAL_SKILL_LABELS[skill];
                          return (
                            <label
                              key={skill}
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                                  : 'bg-[#131620] border-white/15 text-slate-200 hover:border-[#D4AF37]/60'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleProfileSkill(skill)}
                                className="w-3.5 h-3.5 accent-[#09090B] cursor-pointer"
                              />
                              <span>{isUr ? meta.ur : meta.en}</span>
                            </label>
                          );
                        })}
                      </div>
                      {skillsMsg && (
                        <p
                          className={`text-xs font-semibold ${
                            skillsMsg.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
                          }`}
                        >
                          {skillsMsg.text}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={isSavingSkills}
                        onClick={() => void handleSaveProfileSkills()}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#1A1F2E] hover:bg-[#232A3E] border border-[#D4AF37]/45 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                      >
                        {isSavingSkills ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4AF37]" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-[#D4AF37]" />
                        )}
                        <span>{isUr ? 'Skills Save Karein' : 'Save Skills'}</span>
                      </button>
                    </div>
                  )}
                  {isWorkerProfileApproved(workerApplication) && (
                    <button
                      type="button"
                      onClick={onOpenWorkerConsole}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm font-bold cursor-pointer transition-colors"
                    >
                      {isUr ? 'Partner Dashboard Kholein' : 'Open Partner Dashboard'}
                    </button>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Account Actions */}
          <div className="pt-6 border-t border-[#D4AF37]/15 space-y-3">
            {onOpenRentalPartnerPortal && (
              <button
                type="button"
                onClick={onOpenRentalPartnerPortal}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-[#D4AF37]/45 text-[#F4E4B0] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Crown className="w-4 h-4 text-[#D4AF37]" />
                <span>
                  {isUr
                    ? 'Shadi Rental Partner Portal'
                    : 'Wedding Rental Partner Portal'}
                </span>
              </button>
            )}

            {isOwnerAdminEmail && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-[#D4AF37]/40 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Admin Safha Kholein' : 'Admin Panel'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4AF37]/25 hover:bg-white/5 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4 text-[#D4AF37]" />
              <span>{isUr ? 'Logout Karein' : 'Sign Out'}</span>
            </button>
          </div>
        </aside>

        {/* Right Editable Profile Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-8 bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-6 sm:p-10 space-y-8 shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
        >
          {/* Section 1: Personal Information */}
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                {isUr ? 'Zaati Maloomat' : 'Personal Information'}
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-slate-400">
                {isWorkerProfile
                  ? isUr
                    ? 'Apna rabta number aur ilaqe ki maloomat durust rakhein taake customers aur admin rabta kar sakein.'
                    : 'Keep your contact details and area accurate so customers and admin can reach you for confirmed jobs.'
                  : isUr
                  ? 'Apna rabta number aur pata durust rakhein taake partner waqt par pohnch sake.'
                  : 'Keep your contact details accurate so partners can reach you on time.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <label
                  htmlFor="profile-name"
                  className="flex items-center gap-2 text-sm font-semibold text-white mb-2"
                >
                  <User className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Poora Naam *' : 'Full Name *'}</span>
                </label>
                <input
                  id="profile-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(toTitleCaseName(e.target.value));
                    if (fieldErrors.fullName) {
                      setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                    }
                  }}
                  onBlur={() => {
                    setFullName((prev) =>
                      toTitleCaseName(prev.trim().replace(/\s+/g, ' '))
                    );
                  }}
                  placeholder={isUr ? 'Apna poora naam likhein' : 'Enter your full name'}
                  className={`w-full min-h-[48px] px-4 py-3 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                    fieldErrors.fullName
                      ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                      : 'border-[#D4AF37]/30 focus:border-[#D4AF37]'
                  }`}
                  required
                />
                {fieldErrors.fullName && (
                  <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.fullName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="profile-phone"
                  className="flex items-center gap-2 text-sm font-semibold text-white mb-2"
                >
                  <Phone className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Mobile Number *' : 'Mobile Number *'}</span>
                </label>
                <input
                  id="profile-phone"
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => {
                    let digits = e.target.value.replace(/\D/g, '');
                    if (digits.startsWith('923') && digits.length >= 12) {
                      digits = '0' + digits.slice(2);
                    }
                    setPhone(digits);
                    const badPrefix =
                      (digits.length === 1 && digits !== '0') ||
                      (digits.length >= 2 && !digits.startsWith('03'));
                    if (digits.length > 11 || badPrefix) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        phone: strictPhoneError,
                      }));
                    } else if (isValidStrictPkPhone(digits)) {
                      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                    } else if (fieldErrors.phone && digits.length === 0) {
                      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                    }
                  }}
                  onBlur={() => {
                    if (phone.trim().length > 0 && !isValidStrictPkPhone(phone)) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        phone: strictPhoneError,
                      }));
                      playErrorBeep();
                    }
                  }}
                  placeholder="03XX-XXXXXXX"
                  className={`w-full min-h-[48px] px-4 py-3 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 tabular-nums focus:outline-none transition-colors ${
                    fieldErrors.phone
                      ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                      : 'border-[#D4AF37]/30 focus:border-[#D4AF37]'
                  }`}
                  required
                />
                {fieldErrors.phone && (
                  <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="flex items-center justify-between gap-2 text-sm font-semibold text-white mb-2"
              >
                <span className="inline-flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Email Pata' : 'Email Address'}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
                  <Lock className="w-3 h-3 text-[#D4AF37]" />
                  <span>{isUr ? 'Sirf dekhne ke liye' : 'Read-only'}</span>
                </span>
              </label>
              <input
                id="profile-email"
                type="email"
                value={user.email}
                readOnly
                disabled
                placeholder={
                  isUr ? 'Is khate se koi email jura nahi' : 'No email linked to this account'
                }
                className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-[#D4AF37]/20 bg-[#131620]/60 text-base text-slate-400 placeholder:text-slate-600 cursor-not-allowed opacity-85"
              />
            </div>

            <div>
              <label
                htmlFor="profile-address"
                className="flex items-center gap-2 text-sm font-semibold text-white mb-2"
              >
                <MapPin className="w-4 h-4 text-[#D4AF37]" />
                <span>
                  {isWorkerProfile
                    ? isUr
                      ? 'Lahore Mein Kaam Ka Pata / Ilaqa *'
                      : 'Service Area / Base Address in Lahore *'
                    : isUr
                    ? 'Lahore Mein Ghar Ka Pata *'
                    : 'Home Address in Lahore *'}
                </span>
              </label>
              <input
                ref={addressInputRef}
                id="profile-address"
                type="text"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  if (fieldErrors.address) {
                    setFieldErrors((prev) => ({ ...prev, address: undefined }));
                  }
                }}
                placeholder={
                  isWorkerProfile
                    ? isUr
                      ? 'Apna Lahore ka base address ya ilaqa likhein'
                      : 'Enter your Lahore service area / address'
                    : isUr
                    ? 'Apna Lahore ka address likhein'
                    : 'Enter your Lahore address'
                }
                className={`w-full min-h-[48px] px-4 py-3 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                  fieldErrors.address
                    ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                    : 'border-[#D4AF37]/30 focus:border-[#D4AF37]'
                }`}
                required
              />
              {fieldErrors.address && (
                <p className="mt-1.5 text-xs font-bold text-red-400">{fieldErrors.address}</p>
              )}
            </div>
          </div>

          {/* Section 2: Preferences */}
          <div className="pt-7 border-t border-[#D4AF37]/15 space-y-6">
            <div>
              <span className="block text-sm font-semibold text-white mb-3">
                {isUr ? 'Ittila Ka Pasandeeda Tareeqa' : 'Preferred Update Method'}
              </span>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {(['WhatsApp', 'Email', 'Phone Call'] as UserProfile['preferredContact'][]).map((method) => {
                  const active = preferredContact === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPreferredContact(method)}
                      className={`min-h-[48px] px-2 sm:px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#D4AF37] border-[#D4AF37] text-[#06070A]'
                          : 'bg-[#131620] border-[#D4AF37]/25 text-slate-200 hover:border-[#D4AF37]'
                      }`}
                    >
                      {method === 'WhatsApp' ? (
                        <svg
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          className={`w-4 h-4 shrink-0 ${active ? 'text-[#06070A]' : 'text-[#25D366]'}`}
                          fill="currentColor"
                        >
                          <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.797 14.125c-.25.703-1.438 1.328-2 1.406-.516.078-1.156.109-1.859-.109-.438-.141-.984-.328-1.703-.641-2.984-1.297-4.938-4.313-5.094-4.516-.141-.203-1.219-1.625-1.219-3.094s.766-2.188 1.047-2.484c.266-.297.594-.375.797-.375.203 0 .406.016.578.016.188 0 .438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.031.547-.109.203-.156.328-.313.5-.156.172-.328.391-.469.516-.156.156-.328.328-.141.641.188.313.844 1.391 1.813 2.25 1.25 1.109 2.297 1.453 2.609 1.609.313.156.5.125.688-.078.188-.219.797-.922 1.016-1.234.219-.313.422-.266.719-.156.297.109 1.875.891 2.203 1.047.328.156.547.234.625.375.078.141.078.797-.172 1.5z" />
                        </svg>
                      ) : method === 'Email' ? (
                        <Mail className={`w-4 h-4 shrink-0 ${active ? 'text-[#06070A]' : 'text-[#D4AF37]'}`} />
                      ) : (
                        <Phone className={`w-4 h-4 shrink-0 ${active ? 'text-[#06070A]' : 'text-[#D4AF37]'}`} />
                      )}
                      <span>{formatContactOptionLabel(method)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-5 border-t border-[#D4AF37]/15 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Bell className="w-4 h-4 text-[#D4AF37] mt-1 shrink-0" />
                <div>
                  <p className="text-base font-medium text-white">
                    {isWorkerProfile
                      ? isUr
                        ? 'Naye Kaam Aur Booking Alerts'
                        : 'Job & Booking Alerts'
                      : isUr
                      ? 'Partner Aamad Ki Ittila'
                      : 'Live Arrival Alerts'}
                  </p>
                  <p className="text-sm text-slate-400 mt-0.5">
                    {isWorkerProfile
                      ? isUr
                        ? 'Naye kaam, offer qabool hone aur booking confirm hone par fori ittila payein.'
                        : 'Get instant alerts when new jobs match or bookings are confirmed.'
                      : isUr
                      ? 'Partner ke pohnchnay se pehle fori ittila payein.'
                      : 'Get a quick update before your partner arrives.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notificationsEnabled}
                onClick={() => setNotificationsEnabled((v) => !v)}
                className={`w-12 h-7 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  notificationsEnabled ? 'bg-[#D4AF37]' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${
                    notificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-sm font-semibold text-red-100 bg-red-950/75 border border-red-500/65 rounded-xl px-4 py-3"
            >
              {errorMsg}
            </p>
          )}

          {/* Section 3: Save CTA */}
          <div className="pt-6 border-t border-[#D4AF37]/15 space-y-3">
            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[52px] px-6 py-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#06070A] text-base font-extrabold shadow-[0_8px_28px_rgba(212,175,55,0.28)] hover:shadow-[0_10px_32px_rgba(212,175,55,0.4)] inline-flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-60"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isSaving
                  ? isUr
                    ? 'Save Ho Raha Hai...'
                    : 'Saving...'
                  : isUr
                  ? 'Tabdeeli Save Karo'
                  : 'Save Changes'}
              </span>
            </button>

            {savedFeedback && (
              <div className="flex items-center justify-center gap-1.5 text-sm font-semibold text-emerald-400 pt-1">
                <Check className="w-4 h-4" />
                <span>{isUr ? 'Save Ho Gaya' : 'Saved'}</span>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* App Install Row */}
      <div className="mt-10 pt-8 border-t border-[#D4AF37]/15 flex flex-wrap items-center gap-3">
        <PWAInstallButton language={language} />
        <span className="text-sm text-slate-400">
          {isUr
            ? 'Apne phone mein LahoreTask app lagayein.'
            : 'Install LahoreTask app on your phone.'}
        </span>
      </div>
    </div>
  );
};

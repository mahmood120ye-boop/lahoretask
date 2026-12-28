import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { HANDYMAN_SUB_CATEGORIES } from '../../data/handyman';
import { SERVICE_CATEGORIES } from '../../data/services';
import { extractFirestoreErrorMessage } from '../../firebase';
import {
  ACCEPTED_JOB_IMAGE_TYPES,
  createServiceJobRequest,
  isSupportedJobImageFile,
  prepareJobPhotoForUpload,
} from '../../services/jobsService';
import { LanguageMode, ServiceCategory, UserProfile } from '../../types';
import {
  CUSTOM_BOOKING_AREA_MAX_LENGTH,
  HANDYMAN_ADDRESS_AREA_OPTIONS,
  MAX_JOB_REQUEST_PHOTOS,
  ServiceJobRequest,
  validateCustomBookingArea,
} from '../../types/jobs';
import {
  detectServiceSubCategoryForCategory,
  formatKarachiTime12h,
  getFirstValidModalSlot,
  getKarachiDateOffset,
  isTimeSlotPassedForDate,
  MODAL_TIME_SLOTS,
  validateFullHouseStreetAddress,
} from '../../utils/handymanAutoDetect';
import { PhotoLightboxModal } from '../PhotoLightboxModal';

interface PostJobRequestModalProps {
  isOpen: boolean;
  currentUser: UserProfile | null;
  category?: ServiceCategory;
  defaultSubCategoryId?: string;
  language: LanguageMode;
  onClose: () => void;
  onRequireLogin: () => void;
  onCreated: (job: ServiceJobRequest) => void;
}

function getInitialCustomerName(fullName?: string | null): string {
  const cleaned = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (
    lower === 'customer' ||
    lower === 'user' ||
    lower === 'test user' ||
    lower === 'lahoretask user' ||
    lower === 'lahoretask' ||
    lower === 'guest' ||
    /^[\d+\s()-]+$/.test(cleaned)
  ) {
    return '';
  }
  return cleaned.slice(0, 32);
}

export const PostJobRequestModal: React.FC<PostJobRequestModalProps> = ({
  isOpen,
  currentUser,
  category = SERVICE_CATEGORIES[0],
  defaultSubCategoryId,
  language,
  onClose,
  onRequireLogin,
  onCreated,
}) => {
  const isUr = language === 'ur';
  const subCategoryOptions =
    category.id === 'handyman'
      ? HANDYMAN_SUB_CATEGORIES.map((s) => ({
          id: s.id as string,
          name: s.name,
          romanName: s.romanName,
        }))
      : category.subServices.map((s) => ({
          id: s.id,
          name: s.name,
          romanName: s.romanName,
        }));

  const [subCatId, setSubCatId] = useState(
    defaultSubCategoryId || subCategoryOptions[0]?.id || category.id
  );
  const [customerName, setCustomerName] = useState(() =>
    getInitialCustomerName(currentUser?.fullName)
  );
  const [issueTitle, setIssueTitle] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [houseStreet, setHouseStreet] = useState('');
  const [lahoreArea, setLahoreArea] = useState<string>('');
  const [customArea, setCustomArea] = useState<string>('');
  const [areaSearchQuery, setAreaSearchQuery] = useState<string>('');
  const [preferredDate, setPreferredDate] = useState(() => {
    const todayIso = getKarachiDateOffset(0);
    return getFirstValidModalSlot(todayIso) ? todayIso : getKarachiDateOffset(1);
  });
  const [preferredTime, setPreferredTime] = useState(() => {
    const todayIso = getKarachiDateOffset(0);
    return getFirstValidModalSlot(todayIso) || MODAL_TIME_SLOTS[0];
  });
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [precompressedPhotos, setPrecompressedPhotos] = useState<(string | null)[]>([]);
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [lightboxCaption, setLightboxCaption] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const urls = photoFiles.map((file, idx) => precompressedPhotos[idx] || URL.createObjectURL(file));
    setPhotoPreviews(urls);
    return () => {
      urls.forEach((u) => {
        if (u.startsWith('blob:')) URL.revokeObjectURL(u);
      });
    };
  }, [photoFiles, precompressedPhotos]);

  useEffect(() => {
    if (isOpen) {
      setSubCatId(defaultSubCategoryId || subCategoryOptions[0]?.id || category.id);
      const profileName = getInitialCustomerName(currentUser?.fullName);
      if (profileName) {
        setCustomerName((prev) => (prev.trim() ? prev : profileName));
      }
      setErrorMsg('');
    } else {
      setLightboxUrl(null);
    }
  }, [isOpen, defaultSubCategoryId, category.id, currentUser?.fullName]);

  if (!isOpen) return null;

  const selectedSubCat =
    subCategoryOptions.find((s) => s.id === subCatId) ||
    subCategoryOptions[0] || {
      id: category.id,
      name: category.name,
      romanName: category.romanTitle,
    };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const incoming = Array.from(input.files || []);
    if (incoming.length === 0) {
      input.value = '';
      return;
    }

    const remaining = Math.max(0, MAX_JOB_REQUEST_PHOTOS - photoFiles.length);
    const chosen = incoming.slice(0, remaining);
    if (chosen.length === 0) {
      input.value = '';
      return;
    }

    setErrorMsg('');
    setPreparingPhotos(true);
    try {
      const preparedFiles: File[] = [];
      const invalidNames: string[] = [];
      for (let i = 0; i < chosen.length; i++) {
        const rawFile = chosen[i];
        if (!isSupportedJobImageFile(rawFile)) {
          console.warn('[LahoreTask][PhotoPrepare] Rejected non-image file', {
            name: rawFile.name,
            type: rawFile.type || 'unknown',
            size: rawFile.size,
          });
          invalidNames.push(rawFile.name || `File ${photoFiles.length + i + 1}`);
          continue;
        }
        try {
          const result = await prepareJobPhotoForUpload(rawFile, photoFiles.length + i);
          preparedFiles.push(result.file);
        } catch (err) {
          console.error('[LahoreTask][PhotoPrepare] Unexpected error, falling back to original file', {
            name: rawFile.name,
            type: rawFile.type || 'unknown',
            size: rawFile.size,
            reason: err instanceof Error ? err.message : String(err),
          });
          preparedFiles.push(rawFile);
        }
      }
      if (preparedFiles.length > 0) {
        setPhotoFiles((prev) => [...prev, ...preparedFiles].slice(0, MAX_JOB_REQUEST_PHOTOS));
        setPrecompressedPhotos((prev) =>
          [...prev, ...preparedFiles.map(() => null)].slice(0, MAX_JOB_REQUEST_PHOTOS)
        );
      }
      if (invalidNames.length > 0) {
        setErrorMsg(
          isUr
            ? `Sirf image files (JPG, PNG, WebP, HEIC) lagayein: ${invalidNames.join(', ')}.`
            : `Please select a valid image file (JPG, PNG, WebP, or HEIC): ${invalidNames.join(', ')}.`
        );
      }
    } finally {
      input.value = '';
      setPreparingPhotos(false);
    }
  };

  const handleSubmit = async (e?: React.SyntheticEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    setErrorMsg('');
    if (issueTitle.trim().length < 4) {
      setErrorMsg(
        isUr
          ? 'Kaam ka chhota title likhein (kam az kam 4 harf).'
          : 'Please enter a short issue title (at least 4 characters).'
      );
      return;
    }
    if (issueDescription.trim().length < 10) {
      setErrorMsg(
        isUr
          ? 'Maslay ki tafseel likhein (kam az kam 10 harf).'
          : 'Please describe the issue briefly (at least 10 characters).'
      );
      return;
    }

    const trimmedCustomerName = customerName.trim().replace(/\s+/g, ' ');
    if (trimmedCustomerName.length < 2) {
      setErrorMsg(
        isUr ? 'Meharbani kar ke apna naam likhein.' : 'Please enter your name.'
      );
      return;
    }
    if (trimmedCustomerName.length > 32) {
      setErrorMsg(
        isUr
          ? 'Naam 32 harf ya us se kam hona chahiye.'
          : 'Name must be 32 characters or fewer.'
      );
      return;
    }

    if (submittingRef.current) return;
    const trimmedStreet = houseStreet.trim();
    const isOtherArea = lahoreArea === 'Other';
    let resolvedArea = lahoreArea.trim();
    if (!resolvedArea) {
      setErrorMsg(
        isUr
          ? 'Barah-e-karam apna ilaqa aur poora pata darj karein.'
          : 'Please select your area and enter your complete address.'
      );
      return;
    }
    if (isOtherArea) {
      const check = validateCustomBookingArea(customArea);
      if (!check.valid) {
        setErrorMsg(isUr ? check.errorUr : check.errorEn);
        return;
      }
      resolvedArea = check.value;
    }
    const fullAddrCheck = validateFullHouseStreetAddress(trimmedStreet, resolvedArea, isUr);
    if (!fullAddrCheck.valid) {
      setErrorMsg(
        fullAddrCheck.error ||
          (isUr
            ? 'Barah-e-karam ghar number aur gali samait poora pata darj karein.'
            : 'Please enter your full address including house number and street.')
      );
      return;
    }
    const streetLower = trimmedStreet.toLowerCase();
    const areaLower = resolvedArea.toLowerCase();
    const combinedAddress =
      streetLower === areaLower
        ? resolvedArea
        : streetLower.endsWith(`, ${areaLower}`)
        ? trimmedStreet
        : `${trimmedStreet}, ${resolvedArea}`;
    if (combinedAddress.length > 200) {
      setErrorMsg(
        isUr
          ? `Pata bohat lamba hai (${combinedAddress.length}/200 harf). Barah-e-karam 200 harf ya kam likhein.`
          : `Address is too long (${combinedAddress.length}/200 characters). Please shorten it to 200 characters or fewer.`
      );
      return;
    }

    const nowMs = Date.now();
    if (isTimeSlotPassedForDate(preferredDate, preferredTime, 'booking', nowMs)) {
      const nextSame = getFirstValidModalSlot(preferredDate, nowMs);
      if (nextSame) {
        setPreferredTime(nextSame);
      } else {
        const tmr = getKarachiDateOffset(1, nowMs);
        setPreferredDate(tmr);
        setPreferredTime(getFirstValidModalSlot(tmr, nowMs) || MODAL_TIME_SLOTS[0]);
      }
      setErrorMsg(
        isUr
          ? `Ye waqt guzar chuka hai (${formatKarachiTime12h(nowMs)}), agla time ya kal chunein.`
          : `This time slot has passed (${formatKarachiTime12h(nowMs)}). Please pick a later slot or tomorrow.`
      );
      return;
    }

    const detected = detectServiceSubCategoryForCategory(
      `${issueTitle} ${issueDescription}`,
      category
    );
    const resolvedSubCatId = detected.wasAutoDetected ? detected.id : selectedSubCat.id;
    const resolvedSubCatTitle = detected.wasAutoDetected ? detected.titleEn : selectedSubCat.name;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await createServiceJobRequest({
        customerUid: currentUser.id,
        customerFullName: trimmedCustomerName,
        customerPhone: currentUser.phone,
        categoryId: category.id,
        subCategoryId: resolvedSubCatId,
        subCategoryTitle: resolvedSubCatTitle,
        issueTitle,
        issueDescription,
        lahoreArea: resolvedArea,
        fullAddress: combinedAddress,
        preferredDate,
        preferredTime,
        photoFiles,
        precompressedPhotos,
        localPhotoPreviews: photoPreviews,
        autoDetectedCategory: detected.wasAutoDetected,
      });
      setIssueTitle('');
      setIssueDescription('');
      setHouseStreet('');
      setLahoreArea('');
      setCustomArea('');
      setAreaSearchQuery('');
      setCustomerName(getInitialCustomerName(currentUser?.fullName));
      setPhotoFiles([]);
      setPrecompressedPhotos([]);
      onCreated(created);
      onClose();
    } catch (err) {
      console.error('[PostJobRequestModal] failed to post job:', err);
      const raw = extractFirestoreErrorMessage(err);
      const isInternalError =
        !raw ||
        /firestore|permission|http\s*\d{3}|insufficient|missing|network|failed to fetch|quota|index/i.test(
          raw
        );
      setErrorMsg(
        isInternalError
          ? isUr
            ? 'Job post nahi ho saki. Dobara koshish karein.'
            : 'Unable to post your job right now. Please try again.'
          : raw
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 bg-[#131620] border-b border-[#D4AF37]/25 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              {isUr
                ? `${category.romanTitle} — Chat & Offer Request`
                : `${category.name} — Chat & Offer Request`}
            </h2>
            <p className="text-[11px] text-slate-400">
              {isUr
                ? 'Verified partners chat mein rate bhejenge — phone aur ghar ka poora pata payment verify hone tak hidden rahega.'
                : 'Verified Partners send rate offers in chat. Your phone & full address stay hidden until payment.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-lg bg-[#0B0D13] border border-white/15 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void handleSubmit(e);
          }}
          className="p-5 space-y-4"
        >
          <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/35 px-3.5 py-2.5 flex items-start gap-2 text-xs text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              {isUr
                ? 'Privacy Guarantee: Bidding ke waqt partners ko sirf aap ka Area dikhta hai. Poora pata aur phone number sirf assigned partner ko bid accept aur 20% Escrow payment ke baad khulta hai.'
                : 'Privacy Guarantee: During bidding, partners only see your Area. Your full address and phone number are revealed ONLY to the assigned partner after your bid is accepted and 20% Escrow payment is paid.'}
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1">
              {isUr ? 'Sub-Category *' : 'Service Sub-Category *'}
            </label>
            <select
              value={subCatId}
              onChange={(e) => setSubCatId(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
            >
              {subCategoryOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {isUr ? s.romanName : s.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[#F4E4B0]/90 font-semibold">
              {isUr
                ? 'Final rate partner ke sath in-app chat offer se tay hoga aur 20% advance verify hone par booking confirm hogi'
                : 'Final rate is agreed via in-app chat offer and confirms once 20% advance payment is verified'}
            </p>
          </div>

          <div>
            <label
              htmlFor="modal-customer-name"
              className="block text-xs font-bold text-[#F4E4B0] mb-1"
            >
              {isUr ? 'Aap Ka Naam *' : 'Your name *'}
            </label>
            <input
              id="modal-customer-name"
              type="text"
              value={customerName}
              maxLength={32}
              onChange={(e) => {
                setErrorMsg('');
                setCustomerName(e.target.value);
              }}
              placeholder={isUr ? 'Maslan: Ali Ahmed' : 'e.g. Ali Ahmed'}
              required
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <div className="rounded-xl bg-[#131620]/70 border border-[#D4AF37]/30 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0]">
              <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>{isUr ? 'Poora Pata *' : 'Full Address *'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  {isUr ? 'Ghar / Gali / Nishani *' : 'House / Street / Landmark *'}
                </label>
                <input
                  type="text"
                  value={houseStreet}
                  onChange={(e) => {
                    setErrorMsg('');
                    setHouseStreet(e.target.value);
                  }}
                  placeholder={isUr ? 'Ghar #, Gali, Qareebi nishani' : 'House #, Street, Nearby landmark'}
                  required
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white placeholder:text-slate-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  {isUr ? 'Ilaqa / Society *' : 'Area / Society *'}
                </label>
                <div className="relative mb-1.5">
                  <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={areaSearchQuery}
                    onChange={(e) => setAreaSearchQuery(e.target.value)}
                    placeholder={isUr ? 'Area search karein...' : 'Search area...'}
                    aria-label="Search area"
                    className="w-full min-h-[36px] pl-8 pr-8 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/25 text-xs text-white placeholder:text-slate-500"
                  />
                  {areaSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setAreaSearchQuery('')}
                      aria-label="Clear area search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {(() => {
                  const q = areaSearchQuery.trim().toLowerCase();
                  if (!q) return null;
                  const matches = HANDYMAN_ADDRESS_AREA_OPTIONS.filter(
                    (opt) => opt !== 'Other' && opt.toLowerCase().includes(q)
                  ).slice(0, 5);
                  if (matches.length < 6 && !matches.includes('Other')) {
                    matches.push('Other');
                  }
                  return (
                    <div
                      role="listbox"
                      aria-label="Matching Lahore areas"
                      className="mb-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/45 overflow-hidden shadow-lg"
                    >
                      {matches.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          role="option"
                          aria-selected={lahoreArea === opt}
                          onClick={() => {
                            setErrorMsg('');
                            setLahoreArea(opt);
                            if (opt !== 'Other') {
                              setCustomArea('');
                            }
                            setAreaSearchQuery('');
                          }}
                          className={`w-full px-3 py-2 text-left text-xs font-semibold border-b border-white/10 last:border-b-0 cursor-pointer transition-colors ${
                            lahoreArea === opt
                              ? 'bg-[#D4AF37]/20 text-[#F4E4B0]'
                              : 'text-white hover:bg-[#D4AF37]/15'
                          }`}
                        >
                          {opt === 'Other'
                            ? isUr
                              ? 'Other (apna area khud likhein)'
                              : 'Other (enter your area)'
                            : opt}
                        </button>
                      ))}
                    </div>
                  );
                })()}
                <select
                  value={lahoreArea}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setErrorMsg('');
                    setLahoreArea(nextVal);
                    if (nextVal !== 'Other') {
                      setCustomArea('');
                    }
                  }}
                  required
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
                >
                  <option value="">{isUr ? 'Area / Society Chunein' : 'Select Area / Society'}</option>
                  {HANDYMAN_ADDRESS_AREA_OPTIONS.filter((opt) => {
                    const q = areaSearchQuery.trim().toLowerCase();
                    if (opt === 'Other') return true;
                    if (opt === lahoreArea) return true;
                    if (!q) return true;
                    return opt.toLowerCase().includes(q);
                  }).map((area) => (
                    <option key={area} value={area}>
                      {area}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {lahoreArea === 'Other' && (
              <div>
                <label
                  htmlFor="modal-custom-area"
                  className="block text-[11px] font-bold text-[#F4E4B0] mb-1"
                >
                  {isUr ? 'Apna Area Likhein *' : 'Enter Your Area *'}
                </label>
                <input
                  id="modal-custom-area"
                  type="text"
                  value={customArea}
                  maxLength={CUSTOM_BOOKING_AREA_MAX_LENGTH}
                  onChange={(e) => {
                    setErrorMsg('');
                    setCustomArea(e.target.value);
                  }}
                  placeholder={isUr ? 'Maslan: Mughalpura, Baghbanpura' : 'e.g. Mughalpura, Baghbanpura'}
                  required
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-sm text-white placeholder:text-slate-500"
                />
                {/\d/.test(customArea) ? (
                  <p className="mt-1 text-[11px] font-semibold text-red-300">
                    {isUr
                      ? 'Area ke naam mein numbers ya phone number na likhein.'
                      : 'Please do not enter digits or phone numbers in the area name.'}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">
                    {isUr
                      ? `Sirf area ka naam likhein (max ${CUSTOM_BOOKING_AREA_MAX_LENGTH} harf, number na likhein).`
                      : `Enter area name only (max ${CUSTOM_BOOKING_AREA_MAX_LENGTH} characters, no digits).`}
                  </p>
                )}
              </div>
            )}
            {houseStreet.trim() &&
              (lahoreArea === 'Other' ? customArea.trim() : lahoreArea.trim()) &&
              `${houseStreet.trim()}, ${lahoreArea === 'Other' ? customArea.trim() : lahoreArea.trim()}`.length > 200 && (
                <p className="text-[11px] font-semibold text-red-300">
                  {isUr
                    ? `Pata bohat lamba hai (${`${houseStreet.trim()}, ${lahoreArea === 'Other' ? customArea.trim() : lahoreArea.trim()}`.length}/200 harf). Barah-e-karam 200 harf ya kam likhein.`
                    : `Address is too long (${`${houseStreet.trim()}, ${lahoreArea === 'Other' ? customArea.trim() : lahoreArea.trim()}`.length}/200 characters). Please shorten it to 200 characters or fewer.`}
                </p>
              )}
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1">
              {isUr ? 'Job Title *' : 'Job Title *'}
            </label>
            <input
              type="text"
              value={issueTitle}
              onChange={(e) => setIssueTitle(e.target.value)}
              placeholder={
                category.id === 'solar'
                  ? isUr
                    ? 'Maslan: 12 solar plates ki safai karwani hai'
                    : 'e.g. Clean 12 solar panels on roof'
                  : category.id === 'rentals'
                  ? isUr
                    ? 'Maslan: Bridal lehenga ya sherwani kiraye par chahiye'
                    : 'e.g. Need bridal lehenga or groom sherwani rental'
                  : category.id === 'carwash'
                  ? isUr
                    ? 'Maslan: Honda Civic ki ghar par foam wash aur polish'
                    : 'e.g. Foam wash & interior clean for Honda Civic'
                  : isUr
                  ? 'Maslan: 1.5 Ton AC cooling nahi kar raha'
                  : 'e.g. 1.5 Ton Inverter AC not cooling'
              }
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1">
              {isUr ? 'Maslay Ki Tafseel *' : 'Issue Description *'}
            </label>
            <textarea
              rows={3}
              value={issueDescription}
              onChange={(e) => setIssueDescription(e.target.value)}
              placeholder={
                isUr
                  ? 'Masla saaf likhein (phone number ya address mat likhein)...'
                  : 'Describe the problem clearly (do NOT write phone number or full house address)...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#F4E4B0] mb-1">
                {isUr ? 'Pasandeeda Tareekh *' : 'Preferred Date *'}
              </label>
              <input
                type="date"
                min={getKarachiDateOffset(0)}
                value={preferredDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setPreferredDate(nextDate);
                  if (isTimeSlotPassedForDate(nextDate, preferredTime)) {
                    const nextSlot = getFirstValidModalSlot(nextDate);
                    if (nextSlot) setPreferredTime(nextSlot);
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#F4E4B0] mb-1">
                {isUr ? 'Pasandeeda Waqt *' : 'Preferred Time *'}
              </label>
              <select
                value={preferredTime}
                onChange={(e) => {
                  setErrorMsg('');
                  setPreferredTime(e.target.value);
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
              >
                {MODAL_TIME_SLOTS.map((slot) => {
                  const passed = isTimeSlotPassedForDate(preferredDate, slot, 'booking');
                  return (
                    <option key={slot} value={slot} disabled={passed}>
                      {passed ? `${slot} (${isUr ? 'Guzar chuka' : 'Passed'})` : slot}
                    </option>
                  );
                })}
              </select>
              <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                {isUr
                  ? `Pakistan Waqt: ${formatKarachiTime12h()}`
                  : `Pakistan Time: ${formatKarachiTime12h()}`}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="block text-xs font-bold text-[#F4E4B0]">
                {isUr
                  ? `Photos (Optional — Max ${MAX_JOB_REQUEST_PHOTOS})`
                  : `Photos (Optional — Max ${MAX_JOB_REQUEST_PHOTOS})`}
              </label>
              <span className="text-xs font-bold text-[#D4AF37] tabular-nums">
                {photoFiles.length} / {MAX_JOB_REQUEST_PHOTOS}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {photoPreviews.map((url, idx) => (
                <div
                  key={`${photoFiles[idx]?.name || 'photo'}-${idx}`}
                  className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/45 bg-[#131620] shrink-0 group"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxUrl(url);
                      setLightboxCaption(
                        isUr ? `Photo ${idx + 1} / ${MAX_JOB_REQUEST_PHOTOS}` : `Photo ${idx + 1} of ${MAX_JOB_REQUEST_PHOTOS}`
                      );
                    }}
                    className="w-full h-full block cursor-pointer"
                    aria-label={isUr ? `Photo ${idx + 1} bara dekhein` : `Preview photo ${idx + 1}`}
                  >
                    <img
                      src={url}
                      alt={isUr ? `Upload photo ${idx + 1}` : `Uploaded photo ${idx + 1}`}
                      className="w-full h-full object-cover transition-transform group-hover:scale-105"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhotoFiles((prev) => prev.filter((_, i) => i !== idx));
                      setPrecompressedPhotos((prev) => prev.filter((_, i) => i !== idx));
                    }}
                    aria-label={isUr ? 'Photo hatayein' : 'Remove photo'}
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/85 border border-red-400/70 text-red-300 hover:bg-red-600 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {photoFiles.length < MAX_JOB_REQUEST_PHOTOS && (
                <label className="w-20 h-20 rounded-xl bg-[#131620] border border-dashed border-[#D4AF37]/55 hover:border-[#D4AF37] text-[11px] font-bold text-[#F4E4B0] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors shrink-0">
                  {preparingPhotos ? (
                    <Loader2 className="w-5 h-5 text-[#D4AF37] animate-spin" />
                  ) : (
                    <Camera className="w-5 h-5 text-[#D4AF37]" />
                  )}
                  <span>{preparingPhotos ? (isUr ? 'Wait...' : 'Prep...') : isUr ? 'Photo' : 'Add'}</span>
                  <input
                    type="file"
                    accept={ACCEPTED_JOB_IMAGE_TYPES}
                    multiple
                    disabled={photoFiles.length >= MAX_JOB_REQUEST_PHOTOS || preparingPhotos}
                    onChange={(ev) => void handlePhotoChange(ev)}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
            {photoFiles.length > 0 && (
              <p className="mt-1.5 text-[11px] text-slate-400">
                {isUr
                  ? 'Full screen dekhne ke liye photo par tap karein.'
                  : 'Tap any thumbnail to view full screen.'}
              </p>
            )}
          </div>

          {errorMsg && (
            <div role="alert" className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200 font-semibold">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || preparingPhotos}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {submitting
                ? isUr
                  ? 'Post Ho Raha Hai...'
                  : 'Posting Request...'
                : isUr
                ? 'Safe Job Post Karein aur Bids Hasil Karein'
                : 'Post Job & Receive Verified Bids'}
            </span>
          </button>
        </form>
      </div>

      <PhotoLightboxModal
        imageUrl={lightboxUrl}
        caption={lightboxCaption}
        onClose={() => setLightboxUrl(null)}
      />
    </div>
  );
};

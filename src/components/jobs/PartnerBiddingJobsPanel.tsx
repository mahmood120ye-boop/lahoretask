import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Home,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Phone,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { formatAreaOptionLabel, formatPKR } from '../../data/services';
import { extractFirestoreErrorMessage } from '../../firebase';
import {
  fetchEscrowDetails,
  partnerSendRate,
  partnerUploadAfterWorkPhoto,
  partnerUploadBeforeWorkPhoto,
  partnerVerifyCompleteOtp,
  partnerVerifyStartOtp,
  submitRevisedQuote,
  subscribePartnerAcceptedServiceJobs,
  subscribePartnerBidsForJob,
  subscribePartnerServiceJobs,
} from '../../services/jobsService';
import {
  evaluateTaskAlertForWorker,
  isTaskDueFor5MinReminder,
  triggerFreeWorkerAppAlert,
} from '../../services/taskNotificationService';
import { LanguageMode, WorkerProfile } from '../../types';
import {
  ACTIVE_ASSIGNED_STATUSES,
  isOpenForBidsStatus,
  isRateSentStatus,
  isWorkerProfileApproved,
  SERVICE_JOB_STATUS,
  ServiceJobBid,
  ServiceJobEscrowDetails,
  ServiceJobRequest,
} from '../../types/jobs';
import { computeServiceCommissionSplit } from '../../utils/commission';
import {
  computeHandymanEscrowAdvance,
  doesWorkerSkillMatchJob,
  formatTimeAgo,
  getJobCategoryDisplayName,
} from '../../utils/handymanAutoDetect';
import { PhotoLightboxModal } from '../PhotoLightboxModal';
import { MaskedJobChatModal } from './MaskedJobChatModal';

export type PartnerTabMode = 'new_tasks' | 'my_bids' | 'my_jobs';

interface PartnerBiddingJobsPanelProps {
  partnerUid: string;
  workerProfile: WorkerProfile | null;
  language: LanguageMode;
  activeTab: PartnerTabMode;
  onCountsChange?: (counts: {
    newTasks: number;
    myBids: number;
    acceptedJobs: number;
    alertBanner?: string | null;
  }) => void;
  onOpenMyJobs?: () => void;
  onExitToCustomerApp?: () => void;
  isFirestoreApproved?: boolean;
  onRefreshApproval?: () => Promise<boolean>;
}

export const PartnerBiddingJobsPanel: React.FC<PartnerBiddingJobsPanelProps> = ({
  partnerUid,
  workerProfile,
  language,
  activeTab,
  onCountsChange,
  onOpenMyJobs,
  onExitToCustomerApp,
  isFirestoreApproved = true,
  onRefreshApproval,
}) => {
  const isUr = language === 'ur';
  const isVerified = isWorkerProfileApproved(workerProfile);

  const [allPartnerJobs, setAllPartnerJobs] = useState<ServiceJobRequest[]>([]);
  const [acceptedJobs, setAcceptedJobs] = useState<ServiceJobRequest[]>([]);
  const [myBidsByJob, setMyBidsByJob] = useState<Record<string, ServiceJobBid[]>>({});
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const [chatJob, setChatJob] = useState<ServiceJobRequest | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [toastAlert, setToastAlert] = useState<string | null>(null);

  // Inline rate input state
  const [rateInputByJob, setRateInputByJob] = useState<Record<string, string>>({});

  // OTP + Revised Quote draft state
  const [startOtpByJob, setStartOtpByJob] = useState<Record<string, string>>({});
  const [completeOtpByJob, setCompleteOtpByJob] = useState<Record<string, string>>({});
  const [rqAmountByJob, setRqAmountByJob] = useState<Record<string, string>>({});
  const [rqReasonByJob, setRqReasonByJob] = useState<Record<string, string>>({});

  // Zero-cost alert tracking refs
  const alertedAtByJobRef = useRef<Map<string, number>>(new Map());
  const seenJobIdsRef = useRef<Set<string>>(new Set());
  const remindedJobIdsRef = useRef<Set<string>>(new Set());
  const onCountsChangeRef = useRef(onCountsChange);
  onCountsChangeRef.current = onCountsChange;
  const [, setTimeTick] = useState(0);

  const hasPartnerAlreadyBid = (job: ServiceJobRequest): boolean =>
    job.partnerId === partnerUid ||
    job.acceptedPartnerUid === partnerUid ||
    (myBidsByJob[job.jobId]?.length || 0) > 0;

  const openJobs = useMemo(
    () =>
      allPartnerJobs.filter((j) => {
        if (hasPartnerAlreadyBid(j)) return false;
        if (j.acceptedPartnerUid && j.acceptedPartnerUid !== partnerUid) return false;
        const norm = (j.status || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
        if (
          norm === 'confirmed' ||
          norm === 'cancelled' ||
          norm === 'completed' ||
          norm === 'released' ||
          norm === 'disputed' ||
          norm === 'in progress'
        ) {
          return false;
        }
        // Strictly open jobs always appear regardless of category/service/area.
        if (isOpenForBidsStatus(j.status)) return true;
        // If another partner sent a rate, allow this partner to send a competing rate.
        return isRateSentStatus(j.status) && Boolean(j.partnerId && j.partnerId !== partnerUid);
      }),
    [allPartnerJobs, myBidsByJob, partnerUid]
  );

  const rateSentJobs = useMemo(
    () =>
      allPartnerJobs
        .filter(
          (j) =>
            isRateSentStatus(j.status) &&
            (j.partnerId === partnerUid || (myBidsByJob[j.jobId]?.length || 0) > 0)
        )
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)),
    [allPartnerJobs, myBidsByJob, partnerUid]
  );

  const myAcceptedJobsList = useMemo(() => {
    const byId = new Map<string, ServiceJobRequest>();
    allPartnerJobs
      .filter((j) => {
        const isAssignedToMe =
          j.partnerId === partnerUid || j.acceptedPartnerUid === partnerUid;
        if (!isAssignedToMe) return false;
        const norm = (j.status || '').trim().toLowerCase();
        return (
          norm === 'confirmed' ||
          ACTIVE_ASSIGNED_STATUSES.includes(j.status as (typeof ACTIVE_ASSIGNED_STATUSES)[number])
        );
      })
      .forEach((j) => byId.set(j.jobId, j));
    acceptedJobs.forEach((j) => byId.set(j.jobId, j));
    return Array.from(byId.values()).sort((a, b) =>
      b.updatedAt > a.updatedAt ? 1 : -1
    );
  }, [allPartnerJobs, acceptedJobs, partnerUid]);

  useEffect(() => {
    setErrorMsg('');
    const u1 = isFirestoreApproved
      ? subscribePartnerServiceJobs(
          (jobs) => {
            console.info('[LahoreTask][PartnerPendingFilter]', {
              partnerUid,
              isVerified,
              totalReceived: jobs.length,
              jobs: jobs.map((j) => ({
                jobId: j.jobId,
                referenceCode: j.referenceCode,
                rawStatus: j.rawStatus || j.status,
                isOpenForBids: isOpenForBidsStatus(j.status),
                isRateSent: isRateSentStatus(j.status),
                categoryId: j.categoryId,
                subCategoryId: j.subCategoryId,
                lahoreArea: j.lahoreArea,
                partnerId: j.partnerId || null,
                acceptedPartnerUid: j.acceptedPartnerUid || null,
                databaseId: j.sourceDatabaseId || null,
                collectionPath: j.sourceCollection
                  ? `${j.sourceCollection}/${j.jobId}`
                  : `service_job_requests/${j.jobId}`,
              })),
            });
            setAllPartnerJobs(jobs);
          },
          (err) => {
            console.error('[PartnerBiddingJobsPanel] partner jobs error:', err);
            const readable = extractFirestoreErrorMessage(err) || err?.message || 'Unknown error';
            setErrorMsg(
              isUr
                ? `Kaam load karne mein masla aaya (${readable}). Dobara koshish karein ya Admin se Partner verification check karwayein.`
                : `Unable to load Pending Jobs: ${readable}`
            );
          },
          { partnerUid, isVerified }
        )
      : (() => {
          setAllPartnerJobs([]);
          return () => {};
        })();
    const u2 = subscribePartnerAcceptedServiceJobs(
      partnerUid,
      setAcceptedJobs,
      (err) => {
        console.error('[PartnerBiddingJobsPanel] accepted jobs error:', err);
        const readable = extractFirestoreErrorMessage(err) || err?.message || 'Unknown error';
        setErrorMsg((prev) =>
          prev ||
          (isUr
            ? `Confirmed kaam load karne mein masla aaya (${readable}).`
            : `Unable to load confirmed jobs: ${readable}`)
        );
      }
    );
    return () => {
      u1();
      u2();
    };
  }, [partnerUid, isVerified, isUr, isFirestoreApproved]);

  // Subscribe to this partner's own bids on all fetched + accepted jobs (no collectionGroup index needed)
  useEffect(() => {
    const jobIds = Array.from(
      new Set([
        ...allPartnerJobs
          .filter((j) => isOpenForBidsStatus(j.status) || isRateSentStatus(j.status))
          .map((j) => j.jobId),
        ...acceptedJobs.map((j) => j.jobId),
      ])
    );
    const unsubs = jobIds.map((jobId) =>
      subscribePartnerBidsForJob(jobId, partnerUid, (bids) => {
        setMyBidsByJob((prev) => ({ ...prev, [jobId]: bids }));
      })
    );
    return () => unsubs.forEach((u) => u());
  }, [allPartnerJobs, acceptedJobs, partnerUid]);

  // Mark currently viewed open jobs as seen when partner opens New Tasks tab
  useEffect(() => {
    if (activeTab === 'new_tasks') {
      openJobs.forEach((job) => seenJobIdsRef.current.add(job.jobId));
    }
  }, [activeTab, openJobs]);

  // Zero-cost notification evaluator + 5-min reminder + 15-min far-area escalation
  useEffect(() => {
    if (!isVerified) return;

    const evaluateAlerts = () => {
      const nowMs = Date.now();
      openJobs.forEach((job) => {
        const alreadyAlertedAt = alertedAtByJobRef.current.get(job.jobId);
        if (!alreadyAlertedAt) {
          const decision = evaluateTaskAlertForWorker(
            job,
            workerProfile?.specialty,
            workerProfile?.area,
            nowMs
          );
          if (decision.shouldAlertNow) {
            alertedAtByJobRef.current.set(job.jobId, nowMs);
            const snippet = (job.issueTitle || job.issueDescription || 'Naya kaam').slice(0, 48);
            const areaLabel = formatAreaOptionLabel(job.lahoreArea, language);
            const banner = isUr
              ? decision.isEscalatedFar
                ? `Door area ka kaam 15 min se khaali hai: ${areaLabel}, ${snippet}`
                : `Naya kaam aaya hai, ${areaLabel}, ${snippet}`
              : decision.isEscalatedFar
              ? `Unbid task (15m+): ${areaLabel} — ${snippet}`
              : `New task in ${areaLabel}: ${snippet}`;
            setToastAlert(banner);
            void triggerFreeWorkerAppAlert({ job, isReminder: false, isUr });
          }
        } else if (
          isTaskDueFor5MinReminder(
            job,
            alreadyAlertedAt,
            seenJobIdsRef.current,
            remindedJobIdsRef.current,
            nowMs
          )
        ) {
          remindedJobIdsRef.current.add(job.jobId);
          const snippet = (job.issueTitle || job.issueDescription || 'Kaam').slice(0, 44);
          const areaLabel = formatAreaOptionLabel(job.lahoreArea, language);
          setToastAlert(
            isUr
              ? `Yaad-Dihani (5 min): ${areaLabel}, ${snippet}`
              : `Reminder (5m): ${areaLabel} — ${snippet}`
          );
          void triggerFreeWorkerAppAlert({ job, isReminder: true, isUr });
        }
      });
    };

    evaluateAlerts();
    const timer = window.setInterval(() => {
      setTimeTick((n) => n + 1);
      evaluateAlerts();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [openJobs, isVerified, workerProfile?.specialty, workerProfile?.area, isUr]);

  // Unlock private address & customer phone ONLY for the assigned partner AFTER bid acceptance AND 20% Escrow is paid
  useEffect(() => {
    const unlockedStatuses = [
      'escrow_confirmed',
      'in_progress',
      'completed_awaiting_release',
      'released',
      'disputed',
    ];
    const unlockedEscrowStatuses = ['held_in_escrow', 'released', 'disputed'];
    const unlockedJobs = myAcceptedJobsList.filter(
      (job) =>
        job.acceptedPartnerUid === partnerUid &&
        unlockedStatuses.includes(job.status) &&
        unlockedEscrowStatuses.includes(job.escrowStatus)
    );
    unlockedJobs.forEach((job) => {
      if (!escrowDetailsByJob[job.jobId]) {
        void fetchEscrowDetails(job.jobId).then((details) => {
          if (details) {
            setEscrowDetailsByJob((prev) => ({ ...prev, [job.jobId]: details }));
          }
        });
      }
    });
  }, [myAcceptedJobsList, escrowDetailsByJob, partnerUid]);

  // Sort ALL open/pending tasks newest first so newly posted customer bookings appear at the top
  const sortedOpenJobs = useMemo(() => {
    return [...openJobs].sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  }, [openJobs]);

  const myBidsList = useMemo(() => {
    const jobMap = new Map<string, ServiceJobRequest>();
    allPartnerJobs.forEach((j) => jobMap.set(j.jobId, j));
    acceptedJobs.forEach((j) => jobMap.set(j.jobId, j));

    const flattened: { bid: ServiceJobBid; job?: ServiceJobRequest }[] = [];
    Object.values(myBidsByJob).forEach((bids) => {
      bids.forEach((bid) => {
        flattened.push({ bid, job: jobMap.get(bid.jobId) });
      });
    });
    return flattened.sort((a, b) => (b.bid.createdAt > a.bid.createdAt ? 1 : -1));
  }, [myBidsByJob, allPartnerJobs, acceptedJobs]);

  useEffect(() => {
    onCountsChangeRef.current?.({
      newTasks: sortedOpenJobs.length,
      myBids: rateSentJobs.length + myBidsList.length,
      acceptedJobs: myAcceptedJobsList.length,
      alertBanner: toastAlert,
    });
  }, [
    sortedOpenJobs.length,
    rateSentJobs.length,
    myBidsList.length,
    myAcceptedJobsList.length,
    toastAlert,
  ]);

  const runAction = async (id: string, fn: () => Promise<void>, successText: string) => {
    setErrorMsg('');
    setInfoMsg('');
    setBusyId(id);
    try {
      await fn();
      setInfoMsg(successText);
    } catch (err) {
      console.error('[PartnerBiddingJobsPanel] action error:', err);
      const raw = extractFirestoreErrorMessage(err);
      setErrorMsg(
        raw ||
          (isUr
            ? 'Ye action abhi mukammal nahi ho saka. Dobara koshish karein.'
            : 'Unable to complete this action right now. Please try again.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSendRate = async (job: ServiceJobRequest) => {
    const rawRate = rateInputByJob[job.jobId] ?? (job.partnerRate ? String(job.partnerRate) : '');
    const numericRate = Number(rawRate);
    if (!Number.isFinite(numericRate) || numericRate < 1) {
      setErrorMsg(
        isUr
          ? 'Meharbani kar ke Rs. mein sahi rate likhein.'
          : 'Please enter a valid rate in Rs. before tapping Send Rate.'
      );
      return;
    }

    await runAction(
      job.jobId,
      async () => {
        const updated = await partnerSendRate({
          job,
          partnerUid,
          partnerName: workerProfile?.name || 'Approved Partner',
          rate: numericRate,
        });
        setAllPartnerJobs((prev) =>
          prev.map((item) => (item.jobId === updated.jobId ? updated : item))
        );
      },
      isUr
        ? `${job.referenceCode} par Rs. ${Math.round(numericRate)} rate bhej diya gaya!`
        : `Rate Rs. ${Math.round(numericRate)} sent for ${job.referenceCode}!`
    );
  };

  const renderConfirmedSection = () => (
    <section className="space-y-4 pt-4 border-t border-white/10">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{isUr ? 'Confirmed Jobs' : 'Confirmed Jobs'}</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            {isUr
              ? 'Customer ki taraf se accept aur confirm kiye gaye kaam.'
              : 'Customer-accepted bookings confirmed with your rate.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onExitToCustomerApp && (
            <button
              type="button"
              onClick={onExitToCustomerApp}
              className="inline-flex min-h-[34px] px-3 py-1 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Home' : 'Home'}</span>
            </button>
          )}
          <span className="px-3 py-1 rounded-full bg-emerald-950/75 border border-emerald-500/45 text-xs font-extrabold text-emerald-300 tabular-nums">
            {myAcceptedJobsList.length} Confirmed
          </span>
        </div>
      </div>

      {myAcceptedJobsList.length === 0 ? (
        <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/20 p-6 text-center text-xs sm:text-sm text-slate-400">
          {isUr
            ? 'Abhi koi confirmed job nahi hai. Customer aap ka rate accept karega to yahan dikhega.'
            : 'No confirmed jobs yet. Once a customer accepts your rate, it will appear here.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {myAcceptedJobsList.map((job: ServiceJobRequest) => {
            const categoryLabel = getJobCategoryDisplayName(
              job.subCategoryId,
              job.subCategoryTitle,
              isUr
            );
            const confirmedAmount = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
            const escrow = escrowDetailsByJob[job.jobId];
            const split = computeServiceCommissionSplit(confirmedAmount);
            const adv = computeHandymanEscrowAdvance(confirmedAmount);
            const isBidAcceptedForPartner =
              job.acceptedPartnerUid === partnerUid &&
              [
                'escrow_confirmed',
                'in_progress',
                'completed_awaiting_release',
                'released',
                'disputed',
              ].includes(job.status);
            const isEscrowConfirmed =
              job.escrowStatus === 'held_in_escrow' ||
              job.escrowStatus === 'released' ||
              job.escrowStatus === 'disputed';
            const canViewPrivateContact = isBidAcceptedForPartner && isEscrowConfirmed && Boolean(escrow);

            const customerFirstName = job.customerFirstName || (isUr ? 'Customer' : 'Customer');
            const privatePhone = canViewPrivateContact ? escrow?.customerPhone || '' : '';
            const privateAddress = canViewPrivateContact
              ? escrow?.fullAddress || escrow?.address || ''
              : '';

            return (
              <article
                key={`confirmed-${job.jobId}`}
                className="rounded-2xl bg-[#0B0D13] border border-emerald-500/45 p-5 space-y-3.5 shadow-[0_8px_24px_rgba(16,185,129,0.08)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-300">{categoryLabel}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-[11px] font-extrabold">
                        Confirmed
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white mt-1 leading-snug">
                      {job.issueTitle}
                    </h3>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-base sm:text-lg font-extrabold text-emerald-400 tabular-nums">
                      Rs. {confirmedAmount}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {formatAreaOptionLabel(job.lahoreArea, language)}
                    </span>
                  </div>
                </div>

                {job.issueDescription && (
                  <p className="text-sm text-slate-200 leading-relaxed">{job.issueDescription}</p>
                )}

                {/* Customer Phone & Full Address: ONLY revealed to assigned partner AFTER bid acceptance + 20% Escrow paid */}
                {canViewPrivateContact ? (
                  <div className="rounded-xl bg-[#131620] border border-emerald-500/35 p-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-white">
                        <User className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>
                          {isUr ? 'Customer:' : 'Customer:'}{' '}
                          <span className="text-[#F4E4B0] font-extrabold">{customerFirstName}</span>
                        </span>
                      </div>
                      {privatePhone ? (
                        <a
                          href={`tel:${privatePhone}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 font-extrabold hover:bg-emerald-900 transition-colors tabular-nums"
                          title={isUr ? 'Customer ko call karein' : 'Call customer'}
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>{privatePhone}</span>
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-500 italic">
                          {isUr ? 'Phone number darj nahi' : 'Phone not available'}
                        </span>
                      )}
                    </div>

                    {privateAddress && (
                      <div className="flex items-start gap-1.5 pt-2 border-t border-white/10 text-slate-200">
                        <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <span className="text-slate-400 block text-[11px] font-semibold">
                            {isUr ? 'Mukammal Pata (Full Address):' : 'Full Address:'}
                          </span>
                          <span className="font-semibold text-white break-words">{privateAddress}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-3 text-xs text-slate-300 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <span>
                      {isUr
                        ? `Area: ${formatAreaOptionLabel(job.lahoreArea, language)}. Poora pata aur phone sirf bid accept aur 20% Escrow payment ke baad khulega.`
                        : `Area: ${formatAreaOptionLabel(job.lahoreArea, language)}. Full address and customer phone unlock only after bid acceptance and 20% Escrow payment.`}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
                    {formatAreaOptionLabel(job.lahoreArea, language)}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                    {job.preferredDate} · {job.preferredTime}
                  </span>
                </div>

                {job.photos.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {job.photos.map((url: string, idx: number) => (
                      <button
                        key={`${job.jobId}-conf-p-${idx}`}
                        type="button"
                        onClick={() =>
                          setLightbox({
                            url,
                            caption: `${job.referenceCode} · Photo ${idx + 1} / ${job.photos.length}`,
                          })
                        }
                        className="w-16 h-16 rounded-xl overflow-hidden border border-emerald-500/40 hover:border-emerald-400 shrink-0 cursor-pointer group"
                      >
                        <img
                          src={url}
                          alt={`Confirmed task ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform group-hover:scale-105"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {isEscrowConfirmed && (
                  <div className="pt-2 border-t border-white/10 space-y-2 text-xs">
                    {escrow && (
                      <p className="text-emerald-300 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Address: {escrow.fullAddress}</span>
                      </p>
                    )}
                    <p className="text-slate-400 tabular-nums">
                      Total: {formatPKR(split.grossAmount)} · 80% Payout: {formatPKR(split.partnerPayout)} · 20% Escrow: {formatPKR(adv.advance20Online)}
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <section className="space-y-6">
      {toastAlert && (
        <div className="rounded-xl bg-[#1A1608] border border-[#D4AF37]/60 px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#F4E4B0] font-semibold">
          <span className="inline-flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span className="truncate">{toastAlert}</span>
          </span>
          <button
            type="button"
            onClick={() => setToastAlert(null)}
            className="text-slate-400 hover:text-white cursor-pointer shrink-0"
            aria-label={isUr ? 'Band karein' : 'Dismiss alert'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!isFirestoreApproved && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-950/60 border border-amber-500/45 text-xs sm:text-sm text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-bold text-amber-200">
              {isUr
                ? 'Admin ki manzoori ka intizar hai'
                : 'Waiting for Admin approval in Firestore'}
            </p>
            <p className="text-amber-100/90">
              {isUr
                ? `Aap ka workers/${partnerUid} record "Pending Verification" mein save ho chuka hai. Pending Jobs dekhne ke liye Admin Panel (#admin) se is UID ko Approve / Activate karein.`
                : `Your workers/${partnerUid} record is saved as "Pending Verification". To unlock Pending Jobs, approve/activate this UID in Admin Panel (#admin) as lahoretask@gmail.com.`}
            </p>
          </div>
          {onRefreshApproval && (
            <button
              type="button"
              disabled={checkingApproval}
              onClick={() => {
                setCheckingApproval(true);
                void onRefreshApproval()
                  .then((approved) => {
                    if (approved) {
                      setInfoMsg(
                        isUr
                          ? 'Partner approve ho chuka hai — Pending Jobs load ho rahi hain.'
                          : 'Partner approved — loading Pending Jobs.'
                      );
                    }
                  })
                  .finally(() => setCheckingApproval(false));
              }}
              className="shrink-0 min-h-[38px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#06070A] font-bold text-xs cursor-pointer disabled:opacity-60"
            >
              {checkingApproval
                ? isUr
                  ? 'Check ho raha hai...'
                  : 'Checking...'
                : isUr
                ? 'Status Check Karein'
                : 'Check Approval Status'}
            </button>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-950/75 border border-red-500/65 text-xs sm:text-sm font-semibold text-red-100"
        >
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs sm:text-sm font-semibold text-emerald-200">
          {infoMsg}
        </div>
      )}

      {/* TAB 1: PENDING CUSTOMER BOOKINGS + RATE SENT + CONFIRMED SECTION */}
      {activeTab === 'new_tasks' && (
        <div className="space-y-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  {isUr ? 'Pending Customer Bookings' : 'Pending Customer Bookings'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                  {isUr
                    ? 'Har pending kaam par apna rate (Rs.) likh kar Send Rate par tap karein.'
                    : 'View service, problem, area, date/time, and photos. Enter your rate in Rs. and tap Send Rate.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onExitToCustomerApp && (
                  <button
                    type="button"
                    onClick={onExitToCustomerApp}
                    className="inline-flex min-h-[34px] px-3 py-1 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>{isUr ? 'Home' : 'Home'}</span>
                  </button>
                )}
                <span className="px-3 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/45 text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                  {sortedOpenJobs.length} Pending
                </span>
              </div>
            </div>

            {!isVerified ? (
              <div className="rounded-xl bg-amber-950/40 border border-amber-400/40 p-4 text-xs text-amber-200">
                {isUr
                  ? 'Rate dene se pehle CNIC Verification zaroori hai.'
                  : 'Partner verification is required before sending rates.'}
              </div>
            ) : sortedOpenJobs.length === 0 ? (
              <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-8 text-center text-sm text-slate-400">
                {isUr
                  ? 'Abhi koi pending kaam nahi hai. Naya kaam aate hi foran yahan show hoga.'
                  : 'No pending customer bookings right now. Incoming requests will appear here live.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sortedOpenJobs.map((job) => {
                  const skillMatch = doesWorkerSkillMatchJob(
                    workerProfile?.specialty,
                    job.subCategoryId,
                    job.categoryId
                  );
                  const categoryLabel = getJobCategoryDisplayName(
                    job.subCategoryId,
                    job.subCategoryTitle,
                    isUr
                  );
                  const postedAgo = formatTimeAgo(job.createdAt, isUr);
                  const draftRate = rateInputByJob[job.jobId] ?? '';

                  return (
                    <article
                      key={job.jobId}
                      className={`rounded-2xl bg-[#0B0D13] p-5 flex flex-col justify-between gap-3.5 border ${
                        skillMatch
                          ? 'border-[#D4AF37]/45 shadow-[0_8px_24px_rgba(212,175,55,0.08)]'
                          : 'border-[#D4AF37]/30'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                              <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                              <span className="text-slate-600" aria-hidden="true">·</span>
                              <span className="text-[#D4AF37]">{categoryLabel}</span>
                              <span className="text-slate-600" aria-hidden="true">·</span>
                              <span className="px-2 py-0.5 rounded-full bg-amber-950/70 border border-amber-500/40 text-amber-200 text-[10px] font-extrabold">
                                Pending
                              </span>
                            </div>
                            <h2 className="text-base sm:text-lg font-bold text-white mt-1 leading-snug">
                              {job.issueTitle}
                            </h2>
                          </div>
                          <span className="px-2.5 py-1 rounded-lg bg-[#131620] border border-[#D4AF37]/30 text-[11px] font-bold text-[#F4E4B0] inline-flex items-center gap-1 shrink-0">
                            <MapPin className="w-3 h-3 text-[#D4AF37]" />
                            {formatAreaOptionLabel(job.lahoreArea, language)}
                          </span>
                        </div>

                        <p className="text-sm text-slate-200 leading-relaxed">
                          {job.issueDescription}
                        </p>

                        {job.voiceNoteUrl && (
                          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-2.5 flex items-center gap-2">
                            <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                            <audio controls src={job.voiceNoteUrl} className="w-full h-8" />
                          </div>
                        )}

                        {job.photos.length > 0 && (
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {job.photos.map((url, idx) => (
                              <button
                                key={`${job.jobId}-open-p-${idx}`}
                                type="button"
                                onClick={() =>
                                  setLightbox({
                                    url,
                                    caption: `${formatAreaOptionLabel(job.lahoreArea, language)} · Photo ${idx + 1} / ${job.photos.length}`,
                                  })
                                }
                                className="w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer group"
                                aria-label={`View photo ${idx + 1}`}
                              >
                                <img
                                  src={url}
                                  alt={`Task ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                />
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                          <span className="font-semibold text-[#F4E4B0]">
                            {isUr ? 'Customer:' : 'Customer:'} {job.customerFirstName || 'Customer'}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums font-medium">
                            <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                            {job.preferredDate} · {job.preferredTime}
                          </span>
                          <span className="text-slate-500">· {postedAgo}</span>
                        </div>
                      </div>

                      {/* Inline Rate Input + Send Rate */}
                      <div className="pt-3 border-t border-white/10">
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#E5C76B]">
                              Rs.
                            </span>
                            <input
                              type="number"
                              min={1}
                              placeholder={isUr ? 'Rate likhein' : 'Enter rate'}
                              value={draftRate}
                              onChange={(e) =>
                                setRateInputByJob((prev) => ({
                                  ...prev,
                                  [job.jobId]: e.target.value,
                                }))
                              }
                              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-[#131620] border border-[#D4AF37]/35 text-sm font-semibold text-white focus:outline-none focus:border-[#D4AF37]"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={busyId === job.jobId}
                            onClick={() => void handleSendRate(job)}
                            className="min-h-[44px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
                          >
                            {busyId === job.jobId ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Send className="w-4 h-4 shrink-0" />
                            )}
                            <span>{busyId === job.jobId ? 'Sending...' : 'Send Rate'}</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {rateSentJobs.length > 0 && (
            <section className="space-y-3 pt-4 border-t border-white/10">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-bold text-white">
                  {isUr ? 'Rate Sent — Customer Ka Intezar' : 'Rate Sent — Awaiting Customer'}
                </h2>
                <span className="px-3 py-1 rounded-full bg-[#131620] border border-[#D4AF37]/40 text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                  {rateSentJobs.length} Rate Sent
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {rateSentJobs.map((job) => {
                  const categoryLabel = getJobCategoryDisplayName(
                    job.subCategoryId,
                    job.subCategoryTitle,
                    isUr
                  );
                  return (
                    <article
                      key={`ratesent-${job.jobId}`}
                      className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                            <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                            <span className="text-slate-600">·</span>
                            <span className="text-[#D4AF37]">{categoryLabel}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/50 text-[#F4E4B0] text-[10px] font-extrabold">
                              Rate Sent
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-white mt-1">{job.issueTitle}</h3>
                        </div>
                        <span className="text-base font-extrabold text-[#F4E4B0] tabular-nums shrink-0">
                          Rs. {job.partnerRate || 0}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">{job.issueDescription}</p>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span className="font-semibold text-[#F4E4B0]">
                          Customer: {job.customerFirstName || 'Customer'}
                        </span>
                        <span>·</span>
                        <span>{formatAreaOptionLabel(job.lahoreArea, language)}</span>
                        <span>·</span>
                        <span>{job.preferredDate} · {job.preferredTime}</span>
                      </div>
                      {job.photos.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {job.photos.map((url, idx) => (
                            <button
                              key={`${job.jobId}-rs-p-${idx}`}
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  url,
                                  caption: `${job.referenceCode} · Photo ${idx + 1} / ${job.photos.length}`,
                                })
                              }
                              className="w-14 h-14 rounded-lg overflow-hidden border border-[#D4AF37]/30 shrink-0 cursor-pointer"
                            >
                              <img
                                src={url}
                                alt={`Task ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Separate Confirmed Jobs Section always visible on Partner Jobs page */}
          {renderConfirmedSection()}
        </div>
      )}

      {/* TAB 2: RATE SENT / MY BIDS */}
      {activeTab === 'my_bids' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-bold text-white">
                {isUr ? 'Bheje Gaye Rates' : 'Rate Sent'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                {isUr
                  ? 'Customer ko bheje gaye tamam rates aur unka status dekhein.'
                  : 'Bookings where you sent a rate and are awaiting customer Accept or Reject.'}
              </p>
            </div>
            {onExitToCustomerApp && (
              <button
                type="button"
                onClick={onExitToCustomerApp}
                className="inline-flex min-h-[34px] px-3 py-1 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Home' : 'Home'}</span>
              </button>
            )}
          </div>

          {rateSentJobs.length === 0 && myBidsList.length === 0 ? (
            <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-8 text-center text-sm text-slate-400">
              {isUr
                ? 'Abhi koi Rate Sent booking nahi hai.'
                : 'No bookings with Rate Sent right now.'}
            </div>
          ) : (
            <div className="space-y-3">
              {rateSentJobs.map((job) => (
                <article
                  key={`tab-rs-${job.jobId}`}
                  className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/35 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-[11px] font-bold text-[#D4AF37]">
                      {job.referenceCode} · {formatAreaOptionLabel(job.lahoreArea, language)} ·{' '}
                      {getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr)}
                    </p>
                    <h3 className="text-base font-bold text-white truncate">{job.issueTitle}</h3>
                    <p className="text-xs text-slate-300">
                      {job.preferredDate} · {job.preferredTime}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className="text-base font-extrabold text-[#F4E4B0] tabular-nums">
                      Rs. {job.partnerRate || 0}
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#131620] border border-[#D4AF37]/40 text-[#F4E4B0] text-[11px] font-extrabold">
                      Rate Sent
                    </span>
                  </div>
                </article>
              ))}

              {myBidsList.map(({ bid, job }) => {
                const split = computeServiceCommissionSplit(bid.bidAmount);
                const statusLabel =
                  bid.status === 'accepted'
                    ? isUr
                      ? 'Manzoor Ho Gaya'
                      : 'Accepted'
                    : bid.status === 'rejected'
                    ? isUr
                      ? 'Mustarad'
                      : 'Rejected'
                    : isUr
                    ? 'Intizar Mein'
                    : 'Pending';

                return (
                  <article
                    key={bid.bidId}
                    className={`rounded-2xl bg-[#0B0D13] border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${
                      bid.status === 'accepted'
                        ? 'border-emerald-500/50'
                        : 'border-[#D4AF37]/25'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-[11px] font-bold text-[#D4AF37]">
                        {job ? `${formatAreaOptionLabel(job.lahoreArea, language)} · ${getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr)}` : bid.jobId} ·{' '}
                        {formatTimeAgo(bid.createdAt, isUr)}
                      </p>
                      <h3 className="text-base font-bold text-white truncate">
                        {job?.issueTitle || 'Service Task'}
                      </h3>
                      {bid.note && (
                        <p className="text-xs text-slate-300">&ldquo;{bid.note}&rdquo;</p>
                      )}
                      <p className="text-xs text-emerald-300 font-semibold tabular-nums">
                        {isUr
                          ? `Aap ka rate: ${formatPKR(bid.bidAmount)} · 80% hissa: ${formatPKR(split.partnerPayout)}`
                          : `Bid: ${formatPKR(bid.bidAmount)} · Your 80% payout: ${formatPKR(split.partnerPayout)}`}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <span
                        className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${
                          bid.status === 'accepted'
                            ? 'bg-emerald-950/90 border border-emerald-500/50 text-emerald-300'
                            : bid.status === 'rejected'
                            ? 'bg-red-950/70 border border-red-500/40 text-red-300'
                            : 'bg-[#131620] border border-[#D4AF37]/35 text-[#F4E4B0]'
                        }`}
                      >
                        {statusLabel}
                      </span>
                      {bid.status === 'accepted' && onOpenMyJobs && (
                        <button
                          type="button"
                          onClick={onOpenMyJobs}
                          className="text-xs font-bold text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          {isUr ? 'Confirmed Jobs Kholein →' : 'Open Confirmed Jobs →'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CONFIRMED JOBS / MY JOBS */}
      {activeTab === 'my_jobs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>{isUr ? 'Aap Ke Kaam (My Jobs)' : 'My Assigned & Confirmed Jobs'}</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                {isUr
                  ? 'Gahak ki taraf se manzoor kiye gaye kaam. 20% Escrow ada hone par mukammal pata khulta hai.'
                  : 'Customer-accepted jobs. Full address unlocks once 20% Escrow is verified.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onExitToCustomerApp && (
                <button
                  type="button"
                  onClick={onExitToCustomerApp}
                  className="inline-flex min-h-[34px] px-3 py-1 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{isUr ? 'Home' : 'Home'}</span>
                </button>
              )}
              <span className="px-3 py-1 rounded-full bg-emerald-950/75 border border-emerald-500/45 text-xs font-extrabold text-emerald-300 tabular-nums">
                {myAcceptedJobsList.length} {isUr ? 'Kaam' : 'Jobs'}
              </span>
            </div>
          </div>

          {myAcceptedJobsList.length === 0 ? (
            <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/20 p-8 text-center text-xs sm:text-sm text-slate-400">
              {isUr
                ? 'Abhi koi manzoor shuda kaam nahi hai. Gahak aap ka rate ya bid qubool karega to yahan dikhega.'
                : 'No accepted jobs yet. Once a customer accepts your rate or bid, it will appear here.'}
            </div>
          ) : (
            <div className="space-y-4">
              {myAcceptedJobsList.map((job) => {
                const escrow = escrowDetailsByJob[job.jobId];
                const split = computeServiceCommissionSplit(job.agreedAmount || job.baseBidAmount || job.partnerRate || 0);
                const adv = computeHandymanEscrowAdvance(job.agreedAmount || job.baseBidAmount || job.partnerRate || 0);
                const isEscrowConfirmed =
                  job.escrowStatus === 'held_in_escrow' ||
                  job.escrowStatus === 'released' ||
                  job.escrowStatus === 'disputed';
                const canViewPrivateContact = isEscrowConfirmed && Boolean(escrow);
                const customerFirstName = job.customerFirstName || (isUr ? 'Customer' : 'Customer');
                const privatePhone = canViewPrivateContact ? escrow?.customerPhone || '' : '';
                const privateAddress = canViewPrivateContact
                  ? escrow?.fullAddress || escrow?.address || ''
                  : '';

                const statusBadgeLabel =
                  job.status === SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW
                    ? job.escrowStatus === 'awaiting_verification'
                      ? isUr ? '20% Escrow Verify Ho Raha Hai' : '20% Escrow Pending Admin Verification'
                      : isUr ? '20% Advance Escrow Ka Intezar' : 'Awaiting Customer 20% Escrow Payment'
                    : job.status === SERVICE_JOB_STATUS.ESCROW_CONFIRMED
                    ? isUr ? '20% Escrow Mehfooz · Kaam Shuru Karein' : '20% Escrow Confirmed · Ready to Start'
                    : job.status === SERVICE_JOB_STATUS.IN_PROGRESS
                    ? isUr ? 'Kaam Jaari Hai' : 'In Progress'
                    : job.status === SERVICE_JOB_STATUS.COMPLETED_AWAITING_RELEASE
                    ? isUr ? 'Kaam Mukammal · Release Ka Intezar' : 'Work Completed · Awaiting Customer Release'
                    : job.status === SERVICE_JOB_STATUS.RELEASED
                    ? isUr ? 'Mukammal Aur Paid' : 'Completed & Released'
                    : job.status === SERVICE_JOB_STATUS.DISPUTED
                    ? isUr ? 'Dispute / Admin Review' : 'Disputed · Under Review'
                    : 'Confirmed';

                return (
                  <article
                    key={job.jobId}
                    className="rounded-2xl bg-[#0B0D13] border border-emerald-500/35 p-5 space-y-4 shadow-[0_8px_24px_rgba(16,185,129,0.06)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-bold mb-1">
                          <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-300">
                            {getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr)}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-[11px] font-extrabold">
                            {statusBadgeLabel}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-white">{job.issueTitle}</h3>
                        {job.issueDescription && (
                          <p className="text-xs text-slate-300 mt-1">{job.issueDescription}</p>
                        )}
                        <p className="text-xs text-slate-300 mt-1">
                          {isUr ? 'Customer' : 'Customer'}: <strong>{customerFirstName}</strong>{' '}
                          {!canViewPrivateContact && (
                            <span className="text-slate-500">({isUr ? 'Phone & Pata Escrow ke baad' : 'Phone & full address locked until Escrow is paid'})</span>
                          )}
                        </p>
                        {canViewPrivateContact ? (
                          <div className="rounded-xl bg-[#131620] border border-emerald-500/35 p-3 mt-2 space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-emerald-300 font-bold flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span>{isUr ? '20% Escrow Confirmed · Rabta Khul Gaya' : '20% Escrow Paid · Contact Unlocked'}</span>
                              </span>
                              {privatePhone && (
                                <a
                                  href={`tel:${privatePhone}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 font-extrabold hover:bg-emerald-900 transition-colors tabular-nums"
                                >
                                  <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  <span>{privatePhone}</span>
                                </a>
                              )}
                            </div>
                            {privateAddress && (
                              <p className="text-white font-semibold">
                                <span className="text-slate-400 font-normal">{isUr ? 'Mukammal Pata: ' : 'Full Address: '}</span>
                                {privateAddress}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-amber-300 mt-1.5 inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isUr
                                ? `Gahak ki 20% Escrow (${formatPKR(adv.advance20Online)}) ka intezar — mukammal pata uske baad khulega.`
                                : `Waiting for customer's 20% Escrow (${formatPKR(adv.advance20Online)}) — full address unlocks after payment.`}
                            </span>
                          </p>
                        )}
                      </div>
                      <div className="text-right text-xs tabular-nums shrink-0">
                        <p className="font-bold text-white text-base">
                          {formatPKR(split.grossAmount)}
                        </p>
                        <p className="text-emerald-400 font-extrabold">
                          {isUr ? '80% Hissa' : 'Your 80% Payout'}: {formatPKR(split.partnerPayout)}
                        </p>
                        <p className="text-slate-400 text-[11px]">
                          20% Escrow: {formatPKR(adv.advance20Online)} · 80% {isUr ? 'baad mein' : 'after work'}: {formatPKR(adv.remaining80AfterWork)}
                        </p>
                      </div>
                    </div>

                {job.voiceNoteUrl && (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-2.5 flex items-center gap-2">
                    <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <audio controls src={job.voiceNoteUrl} className="w-full h-8" />
                  </div>
                )}

                {job.photos.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {job.photos.map((url, idx) => (
                      <button
                        key={`${job.jobId}-acc-p-${idx}`}
                        type="button"
                        onClick={() =>
                          setLightbox({
                            url,
                            caption: `${job.referenceCode} · Photo ${idx + 1} / ${job.photos.length}`,
                          })
                        }
                        className="w-16 h-16 rounded-xl overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer group"
                      >
                        <img
                          src={url}
                          alt={`Job ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform group-hover:scale-105"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {isEscrowConfirmed && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setChatJob(job)}
                        className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{isUr ? 'Safe Chat Kholein' : 'Masked Chat'}</span>
                      </button>
                    </div>

                    {/* Start Job OTP */}
                    {!job.startOtpVerifiedAt && (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#131620] p-3">
                        <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                        <input
                          type="text"
                          maxLength={4}
                          placeholder={isUr ? '4-digit Start OTP' : '4-digit Start OTP'}
                          value={startOtpByJob[job.jobId] || ''}
                          onChange={(e) =>
                            setStartOtpByJob((prev) => ({
                              ...prev,
                              [job.jobId]: e.target.value.replace(/\D/g, ''),
                            }))
                          }
                          className="w-36 min-h-[38px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white tracking-widest tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busyId === `${job.jobId}-start`}
                          onClick={() =>
                            void runAction(
                              `${job.jobId}-start`,
                              () => partnerVerifyStartOtp(job.jobId, startOtpByJob[job.jobId] || ''),
                              isUr
                                ? 'Start OTP verify ho gaya! Kaam shuru.'
                                : 'Start Job OTP verified! Job marked In Progress.'
                            )
                          }
                          className="min-h-[38px] px-4 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          {isUr ? 'Kaam Shuru OTP Verify' : 'Verify & Start Job'}
                        </button>
                      </div>
                    )}

                    {/* Before & After Photos */}
                    <div className="space-y-2.5">
                      {(job.beforeWorkPhotoUrl || job.afterWorkPhotoUrl) && (
                        <div className="flex flex-wrap gap-3">
                          {job.beforeWorkPhotoUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  url: job.beforeWorkPhotoUrl || '',
                                  caption: isUr ? 'Kaam Se Pehle Photo' : 'Before Work Photo',
                                })
                              }
                              className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/45 cursor-pointer group"
                            >
                              <img
                                src={job.beforeWorkPhotoUrl}
                                alt="Before work"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[9px] font-bold text-[#F4E4B0] text-center py-0.5">
                                {isUr ? 'Pehle' : 'Before'}
                              </span>
                            </button>
                          )}
                          {job.afterWorkPhotoUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  url: job.afterWorkPhotoUrl || '',
                                  caption: isUr ? 'Kaam Ke Baad Photo' : 'After Work Photo',
                                })
                              }
                              className="relative w-20 h-20 rounded-xl overflow-hidden border border-emerald-500/50 cursor-pointer group"
                            >
                              <img
                                src={job.afterWorkPhotoUrl}
                                alt="After work"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-0 inset-x-0 bg-emerald-950/90 text-[9px] font-bold text-emerald-300 text-center py-0.5">
                                {isUr ? 'Baad' : 'After'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer">
                          <Camera className="w-4 h-4 text-[#D4AF37]" />
                          <span>
                            {isUr
                              ? job.beforeWorkPhotoUrl
                                ? 'Pehle Photo Badlein'
                                : 'Kaam Se Pehle Photo'
                              : job.beforeWorkPhotoUrl
                              ? 'Replace Before Photo'
                              : 'Upload Before Work Photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                void runAction(
                                  `${job.jobId}-before`,
                                  async () => {
                                    await partnerUploadBeforeWorkPhoto(job.jobId, f);
                                  },
                                  isUr ? 'Before photo upload ho gayi.' : 'Before-work photo uploaded.'
                                );
                              }
                            }}
                          />
                        </label>
                        <label className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#131620] border border-emerald-500/45 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer">
                          <Camera className="w-4 h-4" />
                          <span>
                            {isUr
                              ? job.afterWorkPhotoUrl
                                ? 'Baad Photo Badlein'
                                : 'Kaam Ke Baad Photo'
                              : job.afterWorkPhotoUrl
                              ? 'Replace After Photo'
                              : 'Upload After Work Photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                void runAction(
                                  `${job.jobId}-after`,
                                  async () => {
                                    await partnerUploadAfterWorkPhoto(job.jobId, f);
                                  },
                                  isUr
                                    ? 'After photo upload ho gayi! 24 ghante customer check timer shuru.'
                                    : 'After-work photo uploaded! 24-hour customer inspection timer started.'
                                );
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    {/* Complete Job OTP */}
                    {job.startOtpVerifiedAt && !job.completeOtpVerifiedAt && (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#131620] p-3">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <input
                          type="text"
                          maxLength={4}
                          placeholder="4-digit Complete OTP"
                          value={completeOtpByJob[job.jobId] || ''}
                          onChange={(e) =>
                            setCompleteOtpByJob((prev) => ({
                              ...prev,
                              [job.jobId]: e.target.value.replace(/\D/g, ''),
                            }))
                          }
                          className="w-36 min-h-[38px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white tracking-widest tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busyId === `${job.jobId}-complete`}
                          onClick={() =>
                            void runAction(
                              `${job.jobId}-complete`,
                              () =>
                                partnerVerifyCompleteOtp(
                                  job.jobId,
                                  completeOtpByJob[job.jobId] || ''
                                ),
                              isUr ? 'Complete OTP verify ho gaya!' : 'Complete Job OTP verified!'
                            )
                          }
                          className="min-h-[38px] px-4 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          {isUr ? 'Complete OTP Verify' : 'Verify Completion OTP'}
                        </button>
                      </div>
                    )}

                    {/* Revised Quote */}
                    {job.status !== 'released' && job.status !== 'cancelled' && (
                      <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5 space-y-2">
                        <p className="text-[11px] font-bold text-[#F4E4B0]">
                          {isUr
                            ? 'Extra saman / kaam ho to App mein Revised Quote bhejein (outside cash mana hai)'
                            : 'Extra Parts / Work Needed? Submit In-App Revised Quote (Outside Cash Banned)'}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="number"
                            min={100}
                            placeholder="+Extra Rs."
                            value={rqAmountByJob[job.jobId] || ''}
                            onChange={(e) =>
                              setRqAmountByJob((prev) => ({
                                ...prev,
                                [job.jobId]: e.target.value,
                              }))
                            }
                            className="min-h-[36px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white"
                          />
                          <input
                            type="text"
                            placeholder={isUr ? 'Wajah / saman likhein' : 'Reason / parts needed'}
                            value={rqReasonByJob[job.jobId] || ''}
                            onChange={(e) =>
                              setRqReasonByJob((prev) => ({
                                ...prev,
                                [job.jobId]: e.target.value,
                              }))
                            }
                            className="sm:col-span-2 min-h-[36px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busyId === `${job.jobId}-rq`}
                          onClick={() =>
                            void runAction(
                              `${job.jobId}-rq`,
                              () =>
                                submitRevisedQuote({
                                  job,
                                  partnerUid,
                                  additionalAmount: Number(rqAmountByJob[job.jobId] || 0),
                                  reason: rqReasonByJob[job.jobId] || '',
                                }),
                              isUr
                                ? 'Revised Quote customer ko bhej diya gaya.'
                                : 'Revised Quote sent to customer for in-app Escrow approval.'
                            )
                          }
                          className="min-h-[36px] px-3.5 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/45 text-[#F4E4B0] text-xs font-bold cursor-pointer"
                        >
                          {isUr ? 'Revised Quote Bhejein' : 'Send Revised Quote'}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
        </div>
      )}

      {chatJob && (
        <MaskedJobChatModal
          isOpen={Boolean(chatJob)}
          job={chatJob}
          currentUserUid={partnerUid}
          currentUserRole="partner"
          currentUserDisplayName={workerProfile?.name || 'Partner'}
          language={language}
          onClose={() => setChatJob(null)}
        />
      )}

      <PhotoLightboxModal
        imageUrl={lightbox?.url || null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />
    </section>
  );
};

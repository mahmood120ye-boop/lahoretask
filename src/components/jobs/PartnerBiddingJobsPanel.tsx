import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  Home,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Phone,
  Play,
  Send,
  ShieldCheck,
  Square,
  User,
  X,
} from 'lucide-react';
import { formatAreaOptionLabel, formatPKR } from '../../data/services';
import { auth, extractFirestoreErrorMessage } from '../../firebase';
import {
  ensureAssignedPartnerUid,
  fetchEscrowDetails,
  isJobAdvanceAwaitingVerification,
  isJobEscrowConfirmed,
  isJobOfferAcceptedAwaitingPayment,
  JobChatUnreadSummary,
  partnerSendRate,
  partnerUploadAfterWorkPhoto,
  partnerUploadBeforeWorkPhoto,
  sendJobChatOffer,
  submitRevisedQuote,
  subscribeJobChatUnreadSummary,
  subscribePartnerAcceptedServiceJobs,
  subscribePartnerBidsForJob,
  subscribePartnerServiceJobs,
} from '../../services/jobsService';
import { parseCarWashJobSummary } from '../../data/carWashPackages';
import { updatePartnerSpecialtySkills } from '../../services/firestoreService';
import { buildOfficialWhatsappSupportUrl } from '../../services/rentalService';
import {
  evaluateTaskAlertForWorker,
  isTaskDueFor5MinReminder,
  triggerFreeWorkerAppAlert,
  triggerFreeWorkerJobCancelledAlert,
  triggerFreeWorkerPaymentReleasedAlert,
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
  isPendingServiceJobExpired,
  resolveFullAddressDisplay,
} from '../../utils/handymanAutoDetect';
import {
  doesJobMatchWorker,
  isCompletedServiceJob,
  isConfirmedActiveServiceJob,
  isPlaceholderWorkerName,
  isTestPartnerContext,
} from '../../utils/workerMatching';
import { PhotoLightboxModal } from '../PhotoLightboxModal';
import { CompleteJobSheet, CompleteJobSheetDraft } from './CompleteJobSheet';
import { MaskedJobChatModal } from './MaskedJobChatModal';
import { StartJobSheet, StartJobSheetDraft } from './StartJobSheet';
import {
  formatCompletedDateDisplay,
  formatJobDisplayStatusLabel,
  formatPreferredDateDisplay,
  formatPreferredTimeDisplay,
  getEscrowBreakdownLabels,
  getPartnerAwaitingVerificationLabel,
  isScheduledDateBeforeTodayPK,
} from '../../utils/i18n';
import {
  addSkillToSpecialty,
  CANONICAL_SKILL_LABELS,
  jobSkillForCategory,
  partnerHasSkill,
} from '../../utils/skills';
import {
  compareWorkerConfirmedUpcomingJobs,
  parseTimeMs,
} from '../../utils/bookingSorting';
import { FloatingToastBanner, FloatingToastPayload } from '../FloatingToastBanner';
import { hasSeenToastEvent, markToastEventSeen } from '../../utils/oneTimeToast';
import {
  doesServiceJobNeedStartOtp,
  getActiveConfirmedServiceJobs,
} from '../../utils/workerJobsUi';
import { buildWorkerAlerts, WorkerAlertItem } from '../../utils/workerAlerts';

export type PartnerTabMode = 'new_tasks' | 'my_bids' | 'my_jobs' | 'completed';

export interface PartnerPanelCounts {
  newTasks: number;
  myBids: number;
  acceptedJobs: number;
  activeConfirmedCount: number;
  inProgressCount?: number;
  completedConfirmedCount: number;
  confirmedNeedsStartOtpCount?: number;
  activeConfirmedJobs?: ServiceJobRequest[];
  pendingVerificationCount?: number;
  unreadChatCount?: number;
  activeConfirmedPayoutRs: number;
  completedConfirmedPayoutRs: number;
  completedConfirmedFeeRs: number;
  newlyConfirmedCount: number;
  isLoading?: boolean;
  isAcceptedLoading?: boolean;
  alertBanner?: string | null;
  releasedJobs?: ServiceJobRequest[];
  workerAlerts?: WorkerAlertItem[];
}

interface PartnerBiddingJobsPanelProps {
  partnerUid: string;
  workerProfile: WorkerProfile | null;
  language: LanguageMode;
  activeTab: PartnerTabMode;
  statusFilter?: 'Active' | 'Completed';
  activeFixedCount?: number;
  focusConfirmedJob?: { jobId: string; nonce: number } | null;
  openChatRequest?: { jobId: string; nonce: number } | null;
  onCountsChange?: (counts: PartnerPanelCounts) => void;
  onOpenMyJobs?: () => void;
  onOpenNewTasks?: () => void;
  onExitToCustomerApp?: () => void;
  isFirestoreApproved?: boolean;
  onRefreshApproval?: () => Promise<boolean>;
  onWorkerSpecialtyUpdated?: (nextSpecialty: string) => void;
}

export const PartnerBiddingJobsPanel: React.FC<PartnerBiddingJobsPanelProps> = ({
  partnerUid,
  workerProfile,
  language,
  activeTab,
  statusFilter,
  activeFixedCount = 0,
  focusConfirmedJob = null,
  openChatRequest = null,
  onCountsChange,
  onOpenMyJobs,
  onOpenNewTasks,
  onExitToCustomerApp,
  isFirestoreApproved = true,
  onRefreshApproval,
  onWorkerSpecialtyUpdated,
}) => {
  const isUr = language === 'ur';
  const breakdownLabels = getEscrowBreakdownLabels(language);
  const isVerified = isWorkerProfileApproved(workerProfile);

  const [allPartnerJobs, setAllPartnerJobs] = useState<ServiceJobRequest[]>([]);
  const [acceptedJobs, setAcceptedJobs] = useState<ServiceJobRequest[]>([]);
  const [myBidsByJob, setMyBidsByJob] = useState<Record<string, ServiceJobBid[]>>({});
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const [chatJob, setChatJob] = useState<ServiceJobRequest | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);
  const [startSheetJob, setStartSheetJob] = useState<ServiceJobRequest | null>(null);
  const [startDraftByJob, setStartDraftByJob] = useState<
    Record<string, StartJobSheetDraft>
  >({});
  const [completeSheetJob, setCompleteSheetJob] = useState<ServiceJobRequest | null>(null);
  const [completeDraftByJob, setCompleteDraftByJob] = useState<
    Record<string, CompleteJobSheetDraft>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [jobsLoadError, setJobsLoadError] = useState(false);
  const [jobsRetryKey, setJobsRetryKey] = useState(0);
  const [hasLoadedPartnerJobs, setHasLoadedPartnerJobs] = useState(!isFirestoreApproved);
  const [hasLoadedAcceptedJobs, setHasLoadedAcceptedJobs] = useState(false);
  const [localJobOverrides, setLocalJobOverrides] = useState<
    Record<string, Partial<ServiceJobRequest>>
  >({});
  const [jobFeedbackByJob, setJobFeedbackByJob] = useState<
    Record<string, { type: 'error' | 'info'; text: string; action?: 'upload_after_photo' }>
  >({});
  const [otpErrorByJob, setOtpErrorByJob] = useState<
    Record<string, { kind: 'start' | 'complete'; text: string; action?: 'upload_after_photo' }>
  >({});
  const [photoErrorByJob, setPhotoErrorByJob] = useState<Record<string, string>>({});
  const [pendingBeforePreviewByJob, setPendingBeforePreviewByJob] = useState<Record<string, string>>({});
  const [pendingAfterPreviewByJob, setPendingAfterPreviewByJob] = useState<Record<string, string>>({});
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [floatingToast, setFloatingToast] = useState<FloatingToastPayload | null>(null);
  const [highlightedConfirmedJobId, setHighlightedConfirmedJobId] = useState<string | null>(null);
  const [newlyConfirmedCount, setNewlyConfirmedCount] = useState(0);
  const [carWashAcceptErrorByJob, setCarWashAcceptErrorByJob] = useState<Record<string, string>>({});
  const [carWashAcceptingId, setCarWashAcceptingId] = useState<string | null>(null);
  const [newTasksSubTab, setNewTasksSubTab] = useState<'my_jobs' | 'other_jobs'>('my_jobs');
  const [localSpecialtyOverride, setLocalSpecialtyOverride] = useState<string | null>(null);
  const [addingSkillJobId, setAddingSkillJobId] = useState<string | null>(null);
  const [skillAddErrorByJob, setSkillAddErrorByJob] = useState<Record<string, string>>({});
  const [expandedJobIds, setExpandedJobIds] = useState<Record<string, boolean>>({});
  const pushedDetailKeysRef = useRef<Set<string>>(new Set());
  const previewUrlsRef = useRef<string[]>([]);
  const dismissFloatingToast = useCallback(() => setFloatingToast(null), []);

  useEffect(() => {
    setLocalSpecialtyOverride(null);
  }, [workerProfile?.specialty]);

  const effectiveSpecialty = localSpecialtyOverride ?? workerProfile?.specialty ?? '';

  const [chatUnreadByJob, setChatUnreadByJob] = useState<Record<string, JobChatUnreadSummary>>({});

  // Zero-cost alert tracking refs
  const alertedAtByJobRef = useRef<Map<string, number>>(new Map());
  const seenJobIdsRef = useRef<Set<string>>(new Set());
  const remindedJobIdsRef = useRef<Set<string>>(new Set());
  const confirmedSeededRef = useRef(false);
  const knownConfirmedIdsRef = useRef<Set<string>>(new Set());
  const releasedSeededRef = useRef(false);
  const knownReleasedIdsRef = useRef<Set<string>>(new Set());
  const cancelledSeededRef = useRef(false);
  const knownCancelledIdsRef = useRef<Set<string>>(new Set());
  const repairedLtjSignatureRef = useRef<string>('');
  const fetchedEscrowIdsRef = useRef<Set<string>>(new Set());
  const inFlightEscrowIdsRef = useRef<Set<string>>(new Set());
  const onCountsChangeRef = useRef(onCountsChange);
  onCountsChangeRef.current = onCountsChange;
  const autoRetriedCycleRef = useRef(false);
  const jobsAutoRetryTimerRef = useRef<number | null>(null);
  const partnerJobsLoadedCountRef = useRef(0);
  const acceptedJobsLoadedCountRef = useRef(0);
  const [timeTick, setTimeTick] = useState(0);

  // Reset silent auto-retry flag when partner account changes
  useEffect(() => {
    autoRetriedCycleRef.current = false;
  }, [partnerUid]);

  // Focus & expand the exact confirmed job when clicked from the top action banner or alert drawer
  useEffect(() => {
    if (!focusConfirmedJob?.jobId) return;
    const rawTarget = focusConfirmedJob.jobId;
    const matched = [...acceptedJobs, ...allPartnerJobs].find(
      (j) => j.jobId === rawTarget || j.referenceCode === rawTarget
    );
    const targetId = matched?.jobId || rawTarget;
    setExpandedJobIds((prev) => ({
      ...prev,
      [`my-${targetId}`]: true,
      [`conf-${targetId}`]: true,
    }));
    setHighlightedConfirmedJobId(targetId);
    const scrollToCard = () => {
      const el = document.getElementById(`partner-confirmed-job-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    const scrollTimer1 = window.setTimeout(scrollToCard, 90);
    const scrollTimer2 = window.setTimeout(scrollToCard, 260);
    const highlightTimer = window.setTimeout(() => {
      setHighlightedConfirmedJobId((curr) => (curr === targetId ? null : curr));
    }, 3200);
    return () => {
      window.clearTimeout(scrollTimer1);
      window.clearTimeout(scrollTimer2);
      window.clearTimeout(highlightTimer);
    };
  }, [focusConfirmedJob, activeTab, acceptedJobs, allPartnerJobs]);

  // Open chat directly when triggered from Alerts drawer
  useEffect(() => {
    if (!openChatRequest?.jobId) return;
    const rawId = openChatRequest.jobId;
    const found = [...acceptedJobs, ...allPartnerJobs].find(
      (j) => j.jobId === rawId || j.referenceCode === rawId
    );
    if (found) {
      setChatJob(found);
    }
  }, [openChatRequest, acceptedJobs, allPartnerJobs]);

  // Clean up local object URL previews on unmount
  useEffect(() => {
    return () => {
      previewUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      });
    };
  }, []);

  // Handle phone/browser Back button so partner returns to dashboard list instead of home
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const activeDetailKey = (event.state as { partnerJobDetailKey?: string } | null)?.partnerJobDetailKey;
      if (pushedDetailKeysRef.current.size > 0 && !activeDetailKey) {
        pushedDetailKeysRef.current.clear();
        setExpandedJobIds({});
      } else if (activeDetailKey) {
        setExpandedJobIds({ [activeDetailKey]: true });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openJobDetails = (detailKey: string) => {
    setExpandedJobIds((prev) => ({ ...prev, [detailKey]: true }));
    if (typeof window !== 'undefined' && !pushedDetailKeysRef.current.has(detailKey)) {
      pushedDetailKeysRef.current.add(detailKey);
      try {
        window.history.pushState(
          { partnerJobDetailKey: detailKey },
          '',
          window.location.hash || '#worker'
        );
      } catch {
        // ignore history error
      }
    }
  };

  const closeJobDetails = (detailKey: string) => {
    if (typeof window !== 'undefined' && pushedDetailKeysRef.current.has(detailKey)) {
      pushedDetailKeysRef.current.delete(detailKey);
      setExpandedJobIds((prev) => ({ ...prev, [detailKey]: false }));
      const stateKey = (window.history.state as { partnerJobDetailKey?: string } | null)?.partnerJobDetailKey;
      if (stateKey === detailKey) {
        try {
          window.history.back();
        } catch {
          // ignore
        }
      }
      return;
    }
    setExpandedJobIds((prev) => ({ ...prev, [detailKey]: false }));
  };

  const effectivePartnerPhone = workerProfile?.phone || auth.currentUser?.phoneNumber || '';

  const isTestPartner = useMemo(
    () => isTestPartnerContext(partnerUid, effectivePartnerPhone, auth.currentUser?.email),
    [partnerUid, effectivePartnerPhone]
  );

  const workerMatchCtx = useMemo(
    () => ({
      uid: partnerUid,
      phone: effectivePartnerPhone,
      name: workerProfile?.name,
      email: auth.currentUser?.email,
    }),
    [partnerUid, effectivePartnerPhone, workerProfile?.name]
  );

  const hasPartnerAlreadyBid = (job: ServiceJobRequest): boolean =>
    job.partnerId === partnerUid ||
    job.acceptedPartnerUid === partnerUid ||
    job.workerId === partnerUid ||
    (myBidsByJob[job.jobId]?.length || 0) > 0 ||
    (Boolean(job.referenceCode) && (myBidsByJob[job.referenceCode]?.length || 0) > 0);

  const allEligibleOpenJobs = useMemo(
    () =>
      allPartnerJobs.filter((j) => {
        if (!isVerified) return false;
        if (hasPartnerAlreadyBid(j)) return false;
        if ((j.acceptedPartnerUid && j.acceptedPartnerUid !== partnerUid) || (j.workerId && j.workerId !== partnerUid)) {
          return false;
        }
        const norm = (j.status || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
        if (
          norm === 'confirmed' ||
          norm === 'escrow confirmed' ||
          norm === 'cancelled' ||
          norm === 'completed' ||
          norm === 'completed awaiting release' ||
          norm === 'released' ||
          norm === 'disputed' ||
          norm === 'in progress' ||
          norm === 'bid accepted awaiting escrow' ||
          norm === 'payment waiting'
        ) {
          return false;
        }
        if (
          isScheduledDateBeforeTodayPK(j.preferredDate) ||
          isPendingServiceJobExpired(j, Date.now())
        ) {
          return false;
        }
        return isOpenForBidsStatus(j.status) || isRateSentStatus(j.status);
      }),
    [allPartnerJobs, myBidsByJob, partnerUid, isVerified, timeTick]
  );

  const openJobs = useMemo(
    () =>
      allEligibleOpenJobs.filter((j) =>
        partnerHasSkill(effectiveSpecialty, jobSkillForCategory(j.categoryId))
      ),
    [allEligibleOpenJobs, effectiveSpecialty]
  );

  const otherSkillOpenJobs = useMemo(
    () =>
      allEligibleOpenJobs.filter(
        (j) => !partnerHasSkill(effectiveSpecialty, jobSkillForCategory(j.categoryId))
      ),
    [allEligibleOpenJobs, effectiveSpecialty]
  );

  const isSettledOrConfirmedStatus = (job?: ServiceJobRequest): boolean => {
    if (!job) return false;
    const norm = (job.status || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    if (
      norm === 'confirmed' ||
      norm === 'escrow confirmed' ||
      norm === 'bid accepted awaiting escrow' ||
      norm === 'payment waiting' ||
      norm === 'in progress' ||
      norm === 'completed' ||
      norm === 'completed awaiting release' ||
      norm === 'released' ||
      norm === 'cancelled' ||
      norm === 'disputed'
    ) {
      return true;
    }
    if (
      job.escrowStatus === 'held_in_escrow' ||
      job.escrowStatus === 'released' ||
      job.escrowStatus === 'disputed' ||
      job.escrowStatus === 'awaiting_verification'
    ) {
      return true;
    }
    return (
      isConfirmedActiveServiceJob(job.status) ||
      isCompletedServiceJob(job.status) ||
      ACTIVE_ASSIGNED_STATUSES.includes(job.status as (typeof ACTIVE_ASSIGNED_STATUSES)[number])
    );
  };

  const myAcceptedJobsList = useMemo(() => {
    const byKey = new Map<string, ServiceJobRequest>();
    const isAllowedAssignedStatus = (j: ServiceJobRequest): boolean => {
      const norm = (j.status || '').trim().toLowerCase();
      if (norm === 'cancelled') return false;
      if (isPendingServiceJobExpired(j, Date.now())) return false;
      return (
        isConfirmedActiveServiceJob(j.status) ||
        isCompletedServiceJob(j.status) ||
        ACTIVE_ASSIGNED_STATUSES.includes(j.status as (typeof ACTIVE_ASSIGNED_STATUSES)[number])
      );
    };

    const insertUnique = (j: ServiceJobRequest) => {
      const dedupeKey = j.referenceCode || j.jobId;
      if (!byKey.has(dedupeKey)) {
        byKey.set(dedupeKey, j);
      } else {
        const prev = byKey.get(dedupeKey)!;
        if (j.updatedAt > prev.updatedAt) {
          byKey.set(dedupeKey, j);
        }
      }
    };

    allPartnerJobs
      .filter((j) => doesJobMatchWorker(j, workerMatchCtx) && isAllowedAssignedStatus(j))
      .forEach(insertUnique);
    acceptedJobs
      .filter((j) => doesJobMatchWorker(j, workerMatchCtx) && isAllowedAssignedStatus(j))
      .forEach(insertUnique);

    return Array.from(byKey.values())
      .map((j) => {
        const override = localJobOverrides[j.jobId];
        return override ? { ...j, ...override } : j;
      })
      .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }, [allPartnerJobs, acceptedJobs, workerMatchCtx, localJobOverrides, timeTick]);

  const trulyConfirmedJobsList = useMemo(
    () => myAcceptedJobsList.filter((j) => isJobEscrowConfirmed(j)),
    [myAcceptedJobsList]
  );

  const pendingVerificationJobsList = useMemo(
    () => myAcceptedJobsList.filter((j) => !isJobEscrowConfirmed(j)),
    [myAcceptedJobsList]
  );

  const myAcceptedJobIds = useMemo(
    () => new Set(myAcceptedJobsList.map((j) => j.jobId)),
    [myAcceptedJobsList]
  );

  const myAcceptedRefs = useMemo(
    () => new Set(myAcceptedJobsList.map((j) => j.referenceCode).filter(Boolean)),
    [myAcceptedJobsList]
  );

  const rateSentJobs = useMemo(
    () =>
      allPartnerJobs
        .filter((j) => {
          if (myAcceptedJobIds.has(j.jobId) || (j.referenceCode && myAcceptedRefs.has(j.referenceCode))) {
            return false;
          }
          if (isSettledOrConfirmedStatus(j)) return false;
          if (isPendingServiceJobExpired(j, Date.now())) return false;
          const isDirectRateSent =
            isRateSentStatus(j.status) ||
            (j.partnerId === partnerUid && Boolean(j.partnerRate)) ||
            (j.workerId === partnerUid && Boolean(j.partnerRate));
          if (!isDirectRateSent) return false;
          const bids = myBidsByJob[j.jobId] || (j.referenceCode ? myBidsByJob[j.referenceCode] : []) || [];
          const hasAcceptedOrRejected = bids.some(
            (b) => b.status === 'accepted' || b.status === 'rejected'
          );
          if (hasAcceptedOrRejected) return false;
          return (
            j.partnerId === partnerUid ||
            j.workerId === partnerUid ||
            bids.some((b) => b.status === 'pending')
          );
        })
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)),
    [allPartnerJobs, myBidsByJob, partnerUid, myAcceptedJobIds, myAcceptedRefs, timeTick]
  );

  const rateSentJobIds = useMemo(
    () =>
      new Set([
        ...rateSentJobs.map((j) => j.jobId),
        ...rateSentJobs.map((j) => j.referenceCode).filter(Boolean),
      ]),
    [rateSentJobs]
  );

  // Synchronize & repair LTJ-11037 assignment + auto-confirm if customer already accepted & paid
  useEffect(() => {
    if (!isTestPartner || !partnerUid) return;
    const target = myAcceptedJobsList.find(
      (j) => j.referenceCode === 'LTJ-11037' || j.jobId === 'LTJ-11037'
    );
    if (!target) return;

    const resolvedName =
      workerProfile?.name && !isPlaceholderWorkerName(workerProfile.name)
        ? workerProfile.name
        : 'Test Partner';
    const resolvedPhone = effectivePartnerPhone || '+923001234567';
    const needsUidRepair =
      target.acceptedPartnerUid !== partnerUid ||
      target.workerId !== partnerUid ||
      !target.workerPhone ||
      !target.workerName ||
      isPlaceholderWorkerName(target.workerName);

    if (needsUidRepair && !isCompletedServiceJob(target.status)) {
      const signature = `${target.jobId}:${partnerUid}:${target.workerId || ''}:${target.workerPhone || ''}:${target.status}:${target.escrowStatus}`;
      if (repairedLtjSignatureRef.current !== signature) {
        repairedLtjSignatureRef.current = signature;
        void ensureAssignedPartnerUid(
          target.jobId,
          partnerUid,
          resolvedName,
          resolvedPhone,
          target
        );
      }
    }
  }, [myAcceptedJobsList, partnerUid, workerProfile?.name, effectivePartnerPhone, isTestPartner]);

  // Clear newly-confirmed badge once partner views Confirmed Jobs tab
  useEffect(() => {
    if (activeTab === 'my_jobs' && newlyConfirmedCount > 0) {
      setNewlyConfirmedCount(0);
    }
  }, [activeTab, newlyConfirmedCount]);

  // One-time toast when offer is accepted (awaiting customer advance)
  useEffect(() => {
    if (!partnerUid || pendingVerificationJobsList.length === 0) return;
    const unseen = pendingVerificationJobsList.filter(
      (j) => !hasSeenToastEvent(partnerUid, `w:offer_accepted:${j.jobId}`)
    );
    if (unseen.length === 0) return;
    markToastEventSeen(
      partnerUid,
      pendingVerificationJobsList.map((j) => `w:offer_accepted:${j.jobId}`)
    );
    const latest = unseen[0];
    setFloatingToast({
      id: `w:offer_accepted:${latest.jobId}`,
      tone: 'gold',
      title: isUr ? 'Offer Qabool Ho Gayi' : 'Offer Accepted',
      message: isUr
        ? `${latest.referenceCode} par customer ne offer accept kar li — advance payment verify ho rahi hai.`
        : `Customer accepted your offer on ${latest.referenceCode}. Awaiting advance verification.`,
      actionLabel: isUr ? 'Dekhein' : 'View',
      onAction: onOpenMyJobs,
    });
  }, [partnerUid, pendingVerificationJobsList, isUr, onOpenMyJobs]);

  // Notify partner once when Admin verifies escrow payment (held_in_escrow / escrow_confirmed)
  useEffect(() => {
    const confirmedNow = myAcceptedJobsList.filter(
      (j) =>
        j.escrowStatus === 'held_in_escrow' ||
        j.status === 'escrow_confirmed'
    );
    const activeConfirmedNow = confirmedNow.filter((j) => !isCompletedServiceJob(j.status));
    const unseenActiveConfirmed = activeConfirmedNow.filter(
      (j) => !hasSeenToastEvent(partnerUid, `w:confirmed:${j.jobId}`)
    );

    // Mark completed ones silently so old historical jobs never pop a toast
    const completedConfirmedKeys = confirmedNow
      .filter((j) => isCompletedServiceJob(j.status))
      .map((j) => `w:confirmed:${j.jobId}`);
    if (completedConfirmedKeys.length > 0) {
      markToastEventSeen(partnerUid, completedConfirmedKeys);
    }

    if (unseenActiveConfirmed.length > 0 && partnerUid) {
      markToastEventSeen(
        partnerUid,
        activeConfirmedNow.map((j) => `w:confirmed:${j.jobId}`)
      );
      const latest = unseenActiveConfirmed[0];
      const latestAmt = latest.agreedAmount || latest.partnerRate || latest.baseBidAmount || 0;
      const latestAdv = computeHandymanEscrowAdvance(latestAmt);
      const msg =
        latestAmt > 0
          ? isUr
            ? `${latest.referenceCode} confirm ho gayi! Rs. ${latestAdv.advance20Online} advance verify, Rs. ${latestAdv.remaining80AfterWork} cash kaam ke baad.`
            : `${latest.referenceCode} confirmed! Rs. ${latestAdv.advance20Online} advance verified; Rs. ${latestAdv.remaining80AfterWork} cash to collect.`
          : isUr
          ? `${latest.referenceCode} confirm ho gayi!`
          : `${latest.referenceCode} confirmed!`;
      setFloatingToast({
        id: `w:confirmed:${latest.jobId}`,
        tone: 'emerald',
        title: isUr ? 'Booking Confirm' : 'Booking Confirmed',
        message: msg,
        actionLabel: isUr ? 'Dekhein' : 'View',
        onAction: onOpenMyJobs,
      });
    }

    if (!confirmedSeededRef.current) {
      if (myAcceptedJobsList.length > 0 || allPartnerJobs.length > 0 || acceptedJobs.length > 0) {
        confirmedSeededRef.current = true;
        confirmedNow.forEach((j) => knownConfirmedIdsRef.current.add(j.jobId));
      }
      return;
    }

    const newlyConfirmed = confirmedNow.filter(
      (j) => !knownConfirmedIdsRef.current.has(j.jobId)
    );
    if (newlyConfirmed.length > 0) {
      newlyConfirmed.forEach((j) => knownConfirmedIdsRef.current.add(j.jobId));
      if (activeTab !== 'my_jobs') {
        setNewlyConfirmedCount((c) => c + newlyConfirmed.length);
      }
      void triggerFreeWorkerAppAlert({ job: newlyConfirmed[0], isReminder: false, isUr });
    }
  }, [partnerUid, myAcceptedJobsList, allPartnerJobs.length, acceptedJobs.length, activeTab, isUr, onOpenMyJobs]);

  // Notify partner once when customer releases payment (status === 'released')
  useEffect(() => {
    const releasedNow = myAcceptedJobsList.filter(
      (j) => j.status === 'released' || j.escrowStatus === 'released'
    );
    const recentCutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const recentUnseenReleased = releasedNow.filter((j) => {
      const key = `w:released:${j.jobId}`;
      if (hasSeenToastEvent(partnerUid, key)) return false;
      const ts = parseTimeMs(j.releasedAt || j.updatedAt || j.createdAt);
      return ts === 0 || ts >= recentCutoffMs;
    });
    // Mark older released jobs silently seen
    const oldReleasedKeys = releasedNow
      .filter((j) => {
        const ts = parseTimeMs(j.releasedAt || j.updatedAt || j.createdAt);
        return ts > 0 && ts < recentCutoffMs;
      })
      .map((j) => `w:released:${j.jobId}`);
    if (oldReleasedKeys.length > 0) {
      markToastEventSeen(partnerUid, oldReleasedKeys);
    }

    if (recentUnseenReleased.length > 0 && partnerUid) {
      markToastEventSeen(
        partnerUid,
        releasedNow.map((j) => `w:released:${j.jobId}`)
      );
      const latest = recentUnseenReleased[0];
      const latestAmt = latest.agreedAmount || latest.partnerRate || latest.baseBidAmount || 0;
      const latestSplit = computeServiceCommissionSplit(latestAmt);
      setFloatingToast({
        id: `w:released:${latest.jobId}`,
        tone: 'emerald',
        title: isUr ? 'Payment Release Ho Gayi' : 'Payment Released',
        message: isUr
          ? `${latest.referenceCode} — Kaam Mukammal, cash mil gaya (${formatPKR(latestSplit.partnerPayout)}), advance release.`
          : `${latest.referenceCode} — Job Completed, cash collected (${formatPKR(latestSplit.partnerPayout)}), advance released.`,
      });
    }

    if (!releasedSeededRef.current) {
      if (myAcceptedJobsList.length > 0 || allPartnerJobs.length > 0 || acceptedJobs.length > 0) {
        releasedSeededRef.current = true;
        releasedNow.forEach((j) => knownReleasedIdsRef.current.add(j.jobId));
      }
      return;
    }

    const newlyReleased = releasedNow.filter((j) => !knownReleasedIdsRef.current.has(j.jobId));
    if (newlyReleased.length > 0) {
      newlyReleased.forEach((j) => knownReleasedIdsRef.current.add(j.jobId));
      const latest = newlyReleased[0];
      const latestAmt = latest.agreedAmount || latest.partnerRate || latest.baseBidAmount || 0;
      const latestSplit = computeServiceCommissionSplit(latestAmt);
      void triggerFreeWorkerPaymentReleasedAlert({
        job: latest,
        partnerCashRs: latestSplit.partnerPayout,
        isUr,
      });
    }
  }, [partnerUid, myAcceptedJobsList, allPartnerJobs.length, acceptedJobs.length, isUr]);

  // Notify partner once when an accepted job is cancelled (e.g. advance timer ended after rejection)
  useEffect(() => {
    const cancelledNow = myAcceptedJobsList.filter((j) => j.status === 'cancelled');
    if (!cancelledSeededRef.current) {
      if (myAcceptedJobsList.length > 0 || allPartnerJobs.length > 0 || acceptedJobs.length > 0) {
        cancelledSeededRef.current = true;
        cancelledNow.forEach((j) => knownCancelledIdsRef.current.add(j.jobId));
      }
      return;
    }

    const newlyCancelled = cancelledNow.filter((j) => !knownCancelledIdsRef.current.has(j.jobId));
    if (newlyCancelled.length > 0) {
      newlyCancelled.forEach((j) => knownCancelledIdsRef.current.add(j.jobId));
      const latest = newlyCancelled[0];
      const cancelKey = `w:cancelled:${latest.jobId}`;
      if (!hasSeenToastEvent(partnerUid, cancelKey)) {
        markToastEventSeen(partnerUid, cancelKey);
        setFloatingToast({
          id: cancelKey,
          tone: 'gold',
          title: isUr ? 'Booking Cancel' : 'Booking Cancelled',
          message: isUr
            ? `${latest.referenceCode} cancel ho gayi kyun ke advance payment timer khatam ho gaya.`
            : `${latest.referenceCode} was cancelled because the advance payment timer ended.`,
        });
      }
      void triggerFreeWorkerJobCancelledAlert({ job: latest, isUr });
    }
  }, [partnerUid, myAcceptedJobsList, allPartnerJobs.length, acceptedJobs.length, isUr]);

  useEffect(() => {
    setErrorMsg('');
    setJobsLoadError(false);
    setHasLoadedPartnerJobs(!isFirestoreApproved);
    setHasLoadedAcceptedJobs(false);

    const scheduleSilentRetryOrShowError = (err: unknown, label: string) => {
      console.error(`[PartnerBiddingJobsPanel] ${label} error:`, err);
      if (!autoRetriedCycleRef.current) {
        autoRetriedCycleRef.current = true;
        if (jobsAutoRetryTimerRef.current) {
          window.clearTimeout(jobsAutoRetryTimerRef.current);
        }
        jobsAutoRetryTimerRef.current = window.setTimeout(() => {
          setJobsRetryKey((k) => k + 1);
        }, 650);
        return;
      }
      if (
        partnerJobsLoadedCountRef.current === 0 &&
        acceptedJobsLoadedCountRef.current === 0
      ) {
        setJobsLoadError(true);
      }
    };

    const u1 = isFirestoreApproved
      ? subscribePartnerServiceJobs(
          (jobs) => {
            if (jobsAutoRetryTimerRef.current) {
              window.clearTimeout(jobsAutoRetryTimerRef.current);
              jobsAutoRetryTimerRef.current = null;
            }
            partnerJobsLoadedCountRef.current = jobs.length;
            setJobsLoadError(false);
            setAllPartnerJobs(jobs);
            setHasLoadedPartnerJobs(true);
          },
          (err) => {
            scheduleSilentRetryOrShowError(err, 'partner jobs');
            setHasLoadedPartnerJobs(true);
          },
          { partnerUid, partnerPhone: effectivePartnerPhone, isVerified }
        )
      : (() => {
          setAllPartnerJobs([]);
          setHasLoadedPartnerJobs(true);
          return () => {};
        })();
    const u2 = subscribePartnerAcceptedServiceJobs(
      partnerUid,
      (jobs) => {
        if (jobsAutoRetryTimerRef.current) {
          window.clearTimeout(jobsAutoRetryTimerRef.current);
          jobsAutoRetryTimerRef.current = null;
        }
        acceptedJobsLoadedCountRef.current = jobs.length;
        setJobsLoadError(false);
        setAcceptedJobs(jobs);
        setHasLoadedAcceptedJobs(true);
      },
      (err) => {
        scheduleSilentRetryOrShowError(err, 'accepted jobs');
        setHasLoadedAcceptedJobs(true);
      },
      effectivePartnerPhone
    );
    return () => {
      if (jobsAutoRetryTimerRef.current) {
        window.clearTimeout(jobsAutoRetryTimerRef.current);
        jobsAutoRetryTimerRef.current = null;
      }
      u1();
      u2();
    };
  }, [partnerUid, isVerified, isUr, isFirestoreApproved, effectivePartnerPhone, jobsRetryKey]);

  // Subscribe to this partner's own bids & chat offers on all fetched + accepted jobs (no collectionGroup index needed)
  const bidSubJobIdsKey = useMemo(
    () =>
      Array.from(
        new Set([
          ...allPartnerJobs
            .filter(
              (j) =>
                isOpenForBidsStatus(j.status) ||
                isRateSentStatus(j.status) ||
                j.partnerId === partnerUid ||
                j.workerId === partnerUid ||
                j.acceptedPartnerUid === partnerUid
            )
            .map((j) => j.jobId),
          ...acceptedJobs.map((j) => j.jobId),
        ])
      )
        .sort()
        .join('|'),
    [allPartnerJobs, acceptedJobs, partnerUid]
  );

  useEffect(() => {
    if (!bidSubJobIdsKey) return;
    const jobIds = bidSubJobIdsKey.split('|').filter(Boolean);
    const unsubs = jobIds.map((jobId) =>
      subscribePartnerBidsForJob(jobId, partnerUid, (bids) => {
        setMyBidsByJob((prev) => {
          const existing = prev[jobId];
          if (
            existing &&
            existing.length === bids.length &&
            existing.every(
              (b, i) =>
                b.bidId === bids[i]?.bidId &&
                b.status === bids[i]?.status &&
                b.bidAmount === bids[i]?.bidAmount &&
                b.updatedAt === bids[i]?.updatedAt
            )
          ) {
            return prev;
          }
          const next = { ...prev, [jobId]: bids };
          const matchedJob = allPartnerJobs.find((j) => j.jobId === jobId);
          if (matchedJob?.referenceCode && matchedJob.referenceCode !== jobId) {
            next[matchedJob.referenceCode] = bids;
          }
          return next;
        });
      })
    );
    return () => unsubs.forEach((u) => u());
  }, [bidSubJobIdsKey, partnerUid, allPartnerJobs]);

  // Subscribe to unread chat summaries for visible jobs (filtered by this partner's thread)
  const chatSubJobIdsKey = useMemo(
    () =>
      Array.from(
        new Set([
          ...openJobs.map((j) => j.jobId),
          ...myAcceptedJobsList.map((j) => j.jobId),
        ])
      )
        .sort()
        .join('|'),
    [openJobs, myAcceptedJobsList]
  );

  useEffect(() => {
    if (!partnerUid || !chatSubJobIdsKey) return;
    const jobIds = chatSubJobIdsKey.split('|').filter(Boolean);
    const unsubs = jobIds.map((jobId) =>
      subscribeJobChatUnreadSummary(
        jobId,
        partnerUid,
        (summary) => {
          setChatUnreadByJob((prev) => {
            const existing = prev[jobId];
            if (
              existing &&
              existing.unreadCount === summary.unreadCount &&
              existing.pendingOffersCount === summary.pendingOffersCount &&
              existing.totalMessagesCount === summary.totalMessagesCount
            ) {
              return prev;
            }
            return { ...prev, [jobId]: summary };
          });
        },
        partnerUid
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [chatSubJobIdsKey, partnerUid]);

  // Mark currently viewed open jobs as seen when partner opens New Tasks tab
  useEffect(() => {
    if (activeTab === 'new_tasks') {
      openJobs.forEach((job) => seenJobIdsRef.current.add(job.jobId));
    }
  }, [activeTab, openJobs]);

  // One-time notification when customer sends a new unread chat message
  useEffect(() => {
    if (!partnerUid || !isVerified) return;
    const allKnownJobs = [...openJobs, ...myAcceptedJobsList, ...rateSentJobs];
    for (const [jobId, summary] of Object.entries(chatUnreadByJob)) {
      if (summary.unreadCount > 0 && summary.totalMessagesCount > 0) {
        const msgKey = `w:msg:${jobId}:${summary.totalMessagesCount}`;
        if (!hasSeenToastEvent(partnerUid, msgKey)) {
          markToastEventSeen(partnerUid, msgKey);
          const matchedJob = allKnownJobs.find((j) => j.jobId === jobId);
          const refLabel = matchedJob?.referenceCode || jobId;
          setFloatingToast({
            id: msgKey,
            tone: 'sky',
            title: isUr ? 'Customer Ka Paigham' : 'New Message',
            message: isUr
              ? `${refLabel} par customer ne naya message bheja hai.`
              : `New customer message on ${refLabel}.`,
            actionLabel: matchedJob ? (isUr ? 'Chat Kholen' : 'Open Chat') : undefined,
            onAction: matchedJob ? () => setChatJob(matchedJob) : undefined,
          });
          break;
        }
      }
    }
  }, [partnerUid, isVerified, chatUnreadByJob, openJobs, myAcceptedJobsList, rateSentJobs, isUr]);

  // Zero-cost notification evaluator + one-time floating toast for new category jobs + background audio reminder
  useEffect(() => {
    if (!isVerified) return;

    const evaluateAlerts = () => {
      const nowMs = Date.now();
      const newAlertJobs: Array<{ job: ServiceJobRequest; isEscalatedFar: boolean }> = [];
      const reminderAlertJobs: ServiceJobRequest[] = [];
      openJobs.forEach((job) => {
        const alreadyAlertedAt = alertedAtByJobRef.current.get(job.jobId);
        if (!alreadyAlertedAt) {
          const decision = evaluateTaskAlertForWorker(
            job,
            effectiveSpecialty,
            workerProfile?.area,
            nowMs
          );
          if (decision.shouldAlertNow) {
            alertedAtByJobRef.current.set(job.jobId, nowMs);
            newAlertJobs.push({ job, isEscalatedFar: decision.isEscalatedFar });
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
          reminderAlertJobs.push(job);
        }
      });

      const sortNewestFirst = (a: ServiceJobRequest, b: ServiceJobRequest) =>
        (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);

      if (newAlertJobs.length > 0) {
        newAlertJobs.sort((a, b) => sortNewestFirst(a.job, b.job));
        const unseenNewJobs = newAlertJobs.filter(
          ({ job }) => !hasSeenToastEvent(partnerUid, `w:new_job:${job.jobId}`)
        );
        markToastEventSeen(
          partnerUid,
          openJobs.map((j) => `w:new_job:${j.jobId}`)
        );
        if (unseenNewJobs.length > 0) {
          const { job, isEscalatedFar } = unseenNewJobs[0];
          const snippet = (job.issueTitle || job.issueDescription || 'New task').slice(0, 48);
          const areaLabel = formatAreaOptionLabel(job.lahoreArea, language);
          const refPrefix = job.referenceCode ? `${job.referenceCode} · ` : '';
          const msg = isUr
            ? isEscalatedFar
              ? `Door area ka kaam 15 min se khaali hai: ${refPrefix}${areaLabel}, ${snippet}`
              : `Naya kaam aaya hai: ${refPrefix}${areaLabel}, ${snippet}`
            : isEscalatedFar
            ? `Unbid task (15m+): ${refPrefix}${areaLabel} — ${snippet}`
            : `New job (${job.referenceCode || 'Job'}) in ${areaLabel}: ${snippet}`;
          setFloatingToast({
            id: `w:new_job:${job.jobId}`,
            tone: 'gold',
            title: isUr ? 'Naya Kaam' : 'New Job in Category',
            message: msg,
            actionLabel: isUr ? 'Dekhein' : 'View',
            onAction: onOpenNewTasks,
          });
          void triggerFreeWorkerAppAlert({ job, isReminder: false, isUr });
        }
      } else if (reminderAlertJobs.length > 0) {
        reminderAlertJobs.sort(sortNewestFirst);
        const job = reminderAlertJobs[0];
        void triggerFreeWorkerAppAlert({ job, isReminder: true, isUr });
      }
    };

    evaluateAlerts();
    const timer = window.setInterval(() => {
      setTimeTick((n) => n + 1);
      evaluateAlerts();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [openJobs, isVerified, effectiveSpecialty, workerProfile?.area, isUr, partnerUid, language, onOpenNewTasks]);

  // Unlock private address & customer phone ONLY for the assigned partner AFTER payment is verified
  useEffect(() => {
    const unlockedEscrowStatuses = new Set(['held_in_escrow', 'released', 'disputed']);
    const unlockedJobs = myAcceptedJobsList.filter(
      (job) =>
        doesJobMatchWorker(job, workerMatchCtx) &&
        (isJobEscrowConfirmed(job) || unlockedEscrowStatuses.has(job.escrowStatus))
    );
    unlockedJobs.forEach((job) => {
      if (
        !fetchedEscrowIdsRef.current.has(job.jobId) &&
        !inFlightEscrowIdsRef.current.has(job.jobId)
      ) {
        inFlightEscrowIdsRef.current.add(job.jobId);
        void fetchEscrowDetails(job.jobId)
          .then((details) => {
            if (details) {
              fetchedEscrowIdsRef.current.add(job.jobId);
              setEscrowDetailsByJob((prev) => ({ ...prev, [job.jobId]: details }));
            }
          })
          .finally(() => {
            inFlightEscrowIdsRef.current.delete(job.jobId);
          });
      }
    });
  }, [myAcceptedJobsList, workerMatchCtx]);

  // Sort ALL open/pending tasks needing offers by latest activity first
  const sortedOpenJobs = useMemo(() => {
    return [...openJobs].sort(
      (a, b) =>
        Math.max(parseTimeMs(b.updatedAt), parseTimeMs(b.createdAt)) -
        Math.max(parseTimeMs(a.updatedAt), parseTimeMs(a.createdAt))
    );
  }, [openJobs]);

  const sortedOtherOpenJobs = useMemo(() => {
    return [...otherSkillOpenJobs].sort(
      (a, b) =>
        Math.max(parseTimeMs(b.updatedAt), parseTimeMs(b.createdAt)) -
        Math.max(parseTimeMs(a.updatedAt), parseTimeMs(a.createdAt))
    );
  }, [otherSkillOpenJobs]);

  const handleAddSkillForJob = async (job: ServiceJobRequest) => {
    if (addingSkillJobId) return;
    const jobSkill = jobSkillForCategory(job.categoryId);
    const prevSpecialty = effectiveSpecialty;
    const result = addSkillToSpecialty(prevSpecialty, jobSkill);
    if (result.ok === false) {
      setSkillAddErrorByJob((prev) => ({
        ...prev,
        [job.jobId]: isUr ? result.errorUr : result.errorEn,
      }));
      return;
    }
    if (result.alreadyPresent) {
      setLocalSpecialtyOverride(result.nextSpecialty);
      setNewTasksSubTab('my_jobs');
      return;
    }

    setAddingSkillJobId(job.jobId);
    setSkillAddErrorByJob((prev) => {
      const next = { ...prev };
      delete next[job.jobId];
      return next;
    });
    // Optimistically update local specialty so job moves to "Mere Kaam" immediately
    setLocalSpecialtyOverride(result.nextSpecialty);
    try {
      await updatePartnerSpecialtySkills(partnerUid, result.nextSpecialty);
      onWorkerSpecialtyUpdated?.(result.nextSpecialty);
      const skillLabel = isUr
        ? CANONICAL_SKILL_LABELS[jobSkill].ur
        : CANONICAL_SKILL_LABELS[jobSkill].en;
      setInfoMsg(
        isUr
          ? `Skill add ho gayi: ${skillLabel}. Ab ye kaam "Mere Kaam" mein hai.`
          : `Skill added: ${skillLabel}. This job is now in "My Jobs".`
      );
      setNewTasksSubTab('my_jobs');
    } catch (err: unknown) {
      // Revert optimistic update on failure
      setLocalSpecialtyOverride(prevSpecialty);
      setSkillAddErrorByJob((prev) => ({
        ...prev,
        [job.jobId]:
          extractFirestoreErrorMessage(err) ||
          (isUr ? 'Skill add nahi ho saki. Dobara koshish karein.' : 'Could not add skill. Please try again.'),
      }));
    } finally {
      setAddingSkillJobId(null);
    }
  };

  const handleAcceptFixedCarWashJob = async (
    job: ServiceJobRequest,
    fixedPrice: number,
    pkgLabel: string,
    carTypeLabel: string
  ) => {
    if (carWashAcceptingId) return;
    const alreadyTakenMsg = isUr ? 'Ye kaam koi aur le gaya hai' : 'Already taken';
    const takenByOther =
      Boolean(job.acceptedPartnerUid && job.acceptedPartnerUid !== partnerUid) ||
      Boolean(job.workerId && job.workerId !== partnerUid) ||
      Boolean(job.partnerId && job.partnerId !== partnerUid);
    if (takenByOther) {
      setCarWashAcceptErrorByJob((prev) => ({ ...prev, [job.jobId]: alreadyTakenMsg }));
      return;
    }

    setCarWashAcceptingId(job.jobId);
    setCarWashAcceptErrorByJob((prev) => {
      const next = { ...prev };
      delete next[job.jobId];
      return next;
    });
    try {
      const pName = workerProfile?.name || auth.currentUser?.displayName || 'Approved Partner';
      const updated = await partnerSendRate({
        job,
        partnerUid,
        partnerName: pName,
        rate: fixedPrice,
      });
      setLocalJobOverrides((prev) => ({
        ...prev,
        [job.jobId]: {
          ...prev[job.jobId],
          partnerRate: fixedPrice,
          partnerId: partnerUid,
          partnerName: pName,
          status: updated.status || SERVICE_JOB_STATUS.RATE_SENT,
        },
      }));
      // Best-effort mirror to chat offer card so Chat & Offers button also shows the fixed rate
      try {
        await sendJobChatOffer({
          jobId: job.jobId,
          partnerUid,
          partnerName: pName,
          partnerPhone: workerProfile?.phone,
          partnerSpecialty: workerProfile?.specialty || 'Mobile Car Wash',
          partnerArea: workerProfile?.area || job.lahoreArea,
          partnerRating: '5.0',
          amount: fixedPrice,
          note: `${pkgLabel} · ${carTypeLabel}`,
        });
      } catch {
        // Non-blocking: partnerSendRate already wrote the existing rate fields
      }
      setFloatingToast({
        id: `w:carwash_accept:${job.jobId}:${Date.now()}`,
        tone: 'emerald',
        title: isUr ? 'Kaam Qabool' : 'Job Accepted',
        message: isUr
          ? `Car Wash kaam accept ho gaya — Rs. ${fixedPrice.toLocaleString('en-PK')}. Customer 20% advance jama karega.`
          : `Car Wash job accepted at Rs. ${fixedPrice.toLocaleString('en-PK')}. Waiting for customer's 20% advance.`,
      });
    } catch (err) {
      const raw = extractFirestoreErrorMessage(err) || (err instanceof Error ? err.message : '');
      const isConflict =
        /permission|denied|locked|already|taken|precondition/i.test(raw);
      setCarWashAcceptErrorByJob((prev) => ({
        ...prev,
        [job.jobId]: isConflict
          ? alreadyTakenMsg
          : raw || (isUr ? 'Kaam accept nahi ho saka.' : 'Unable to accept job.'),
      }));
    } finally {
      setCarWashAcceptingId(null);
    }
  };

  const myBidsList = useMemo(() => {
    const jobMap = new Map<string, ServiceJobRequest>();
    allPartnerJobs.forEach((j) => {
      jobMap.set(j.jobId, j);
      if (j.referenceCode) jobMap.set(j.referenceCode, j);
    });
    acceptedJobs.forEach((j) => {
      jobMap.set(j.jobId, j);
      if (j.referenceCode) jobMap.set(j.referenceCode, j);
    });

    // Only keep waiting (pending) offers on non-accepted/non-confirmed jobs, deduped to 1 card per booking
    const latestPendingByJob = new Map<string, { bid: ServiceJobBid; job?: ServiceJobRequest }>();
    Object.entries(myBidsByJob).forEach(([jobId, bids]) => {
      if (myAcceptedJobIds.has(jobId) || rateSentJobIds.has(jobId)) return;
      const job = jobMap.get(jobId);
      if (job && job.referenceCode && myAcceptedRefs.has(job.referenceCode)) return;
      if (job && isSettledOrConfirmedStatus(job)) return;
      // If any bid on this job is already accepted or rejected, do NOT show in Rate Sent
      if (bids.some((b) => b.status === 'accepted' || b.status === 'rejected')) return;

      const pendingBids = bids
        .filter((b) => b.status === 'pending')
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      if (pendingBids.length > 0) {
        const dedupeKey = job?.referenceCode || job?.jobId || jobId;
        latestPendingByJob.set(dedupeKey, { bid: pendingBids[0], job });
      }
    });
    return Array.from(latestPendingByJob.values()).sort((a, b) =>
      b.bid.createdAt > a.bid.createdAt ? 1 : -1
    );
  }, [myBidsByJob, allPartnerJobs, acceptedJobs, myAcceptedJobIds, myAcceptedRefs, rateSentJobIds]);

  const unifiedRateSentCards = useMemo(() => {
    type RateSentCardEntry = {
      key: string;
      jobId: string;
      referenceCode: string;
      title: string;
      categoryLabel: string;
      areaLabel: string;
      preferredDate: string;
      preferredTime: string;
      offerAmount: number;
      note?: string;
      issueDescription?: string;
      voiceNoteUrl?: string;
      photos: string[];
      sortAt: string;
      job?: ServiceJobRequest;
    };

    const byKey = new Map<string, RateSentCardEntry>();

    rateSentJobs.forEach((job) => {
      const dedupeKey = job.referenceCode || job.jobId;
      const bids = (myBidsByJob[job.jobId] || [])
        .filter((b) => b.status === 'pending')
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      const latestBid = bids[0];
      const offerAmount = latestBid?.bidAmount || job.partnerRate || 0;
      byKey.set(dedupeKey, {
        key: dedupeKey,
        jobId: job.jobId,
        referenceCode: job.referenceCode || job.jobId,
        title: job.issueTitle || 'Service Task',
        categoryLabel: getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr),
        areaLabel: formatAreaOptionLabel(job.lahoreArea, language),
        preferredDate: job.preferredDate || '',
        preferredTime: job.preferredTime || '',
        offerAmount,
        note: latestBid?.note,
        issueDescription: job.issueDescription,
        voiceNoteUrl: job.voiceNoteUrl,
        photos: job.photos || [],
        sortAt: latestBid?.createdAt || job.updatedAt || job.createdAt || '',
        job,
      });
    });

    myBidsList.forEach(({ bid, job }) => {
      const dedupeKey = job?.referenceCode || bid.jobId;
      const existing = byKey.get(dedupeKey);
      const sortAt = bid.createdAt || job?.updatedAt || '';
      if (existing && existing.sortAt >= sortAt) return;
      byKey.set(dedupeKey, {
        key: dedupeKey,
        jobId: job?.jobId || bid.jobId,
        referenceCode: job?.referenceCode || bid.jobId,
        title: job?.issueTitle || 'Service Task',
        categoryLabel: job
          ? getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr)
          : isUr
          ? 'Service Task'
          : 'Service Task',
        areaLabel: job ? formatAreaOptionLabel(job.lahoreArea, language) : 'Lahore',
        preferredDate: job?.preferredDate || '',
        preferredTime: job?.preferredTime || '',
        offerAmount: bid.bidAmount || job?.partnerRate || 0,
        note: bid.note,
        issueDescription: job?.issueDescription,
        voiceNoteUrl: job?.voiceNoteUrl,
        photos: job?.photos || [],
        sortAt,
        job,
      });
    });

    return Array.from(byKey.values()).sort((a, b) => (b.sortAt > a.sortAt ? 1 : -1));
  }, [rateSentJobs, myBidsList, myBidsByJob, isUr, language]);

  const confirmedSummary = useMemo(() => {
    let activeCount = 0;
    let completedCount = 0;
    let activePayout = 0;
    let completedPayout = 0;
    let completedFee = 0;

    trulyConfirmedJobsList.forEach((j) => {
      const amt = j.agreedAmount || j.partnerRate || j.baseBidAmount || 0;
      const split = computeServiceCommissionSplit(amt);
      if (isCompletedServiceJob(j.status)) {
        completedCount += 1;
        completedPayout += split.partnerPayout;
        completedFee += split.platformFee;
      } else {
        activeCount += 1;
        activePayout += split.partnerPayout;
      }
    });
    return {
      activeCount,
      completedCount,
      activePayout,
      completedPayout,
      completedFee,
    };
  }, [trulyConfirmedJobsList]);

  const isPendingLoading =
    isFirestoreApproved && !hasLoadedPartnerJobs && sortedOpenJobs.length === 0 && !jobsLoadError;
  const isRateSentLoading =
    isFirestoreApproved &&
    !hasLoadedPartnerJobs &&
    unifiedRateSentCards.length === 0 &&
    !jobsLoadError;
  const isAcceptedLoading =
    !hasLoadedAcceptedJobs && myAcceptedJobsList.length === 0 && !jobsLoadError;

  const releasedJobsList = useMemo(
    () =>
      trulyConfirmedJobsList
        .filter((j) => j.status === 'released' || j.escrowStatus === 'released')
        .sort((a, b) =>
          (b.releasedAt || b.updatedAt || '') > (a.releasedAt || a.updatedAt || '') ? 1 : -1
        ),
    [trulyConfirmedJobsList]
  );

  const activeConfirmedJobsList = useMemo(
    () => getActiveConfirmedServiceJobs(trulyConfirmedJobsList),
    [trulyConfirmedJobsList]
  );

  const confirmedNeedsStartOtpCount = useMemo(
    () => activeConfirmedJobsList.filter((j) => doesServiceJobNeedStartOtp(j)).length,
    [activeConfirmedJobsList]
  );

  const unreadChatCount = useMemo(
    () =>
      Object.values(chatUnreadByJob).reduce(
        (sum, summary) => sum + (summary?.unreadCount || 0),
        0
      ),
    [chatUnreadByJob]
  );

  const inProgressCount = useMemo(
    () => activeConfirmedJobsList.filter((j) => j.status === 'in_progress').length,
    [activeConfirmedJobsList]
  );

  const workerAlerts = useMemo(
    () =>
      buildWorkerAlerts({
        openJobs: sortedOpenJobs,
        pendingVerificationJobs: pendingVerificationJobsList,
        activeConfirmedJobs: activeConfirmedJobsList,
        releasedJobs: releasedJobsList,
        rateSentJobs,
        chatUnreadByJob,
        language,
      }),
    [
      sortedOpenJobs,
      pendingVerificationJobsList,
      activeConfirmedJobsList,
      releasedJobsList,
      rateSentJobs,
      chatUnreadByJob,
      language,
    ]
  );

  useEffect(() => {
    onCountsChangeRef.current?.({
      newTasks: sortedOpenJobs.length,
      myBids: unifiedRateSentCards.length,
      acceptedJobs: trulyConfirmedJobsList.length,
      activeConfirmedCount: confirmedSummary.activeCount,
      inProgressCount,
      completedConfirmedCount: confirmedSummary.completedCount,
      confirmedNeedsStartOtpCount,
      activeConfirmedJobs: activeConfirmedJobsList,
      pendingVerificationCount: pendingVerificationJobsList.length,
      unreadChatCount,
      activeConfirmedPayoutRs: confirmedSummary.activePayout,
      completedConfirmedPayoutRs: confirmedSummary.completedPayout,
      completedConfirmedFeeRs: confirmedSummary.completedFee,
      newlyConfirmedCount,
      isLoading: isPendingLoading,
      isAcceptedLoading,
      alertBanner: floatingToast?.message || null,
      releasedJobs: releasedJobsList,
      workerAlerts,
    });
  }, [
    sortedOpenJobs.length,
    unifiedRateSentCards.length,
    trulyConfirmedJobsList.length,
    pendingVerificationJobsList.length,
    confirmedSummary,
    inProgressCount,
    confirmedNeedsStartOtpCount,
    activeConfirmedJobsList,
    unreadChatCount,
    newlyConfirmedCount,
    isPendingLoading,
    isAcceptedLoading,
    floatingToast?.message,
    releasedJobsList,
    workerAlerts,
  ]);

  const displayedAcceptedJobs = useMemo(() => {
    const compareCompleted = (a: ServiceJobRequest, b: ServiceJobRequest) =>
      Math.max(
        parseTimeMs(b.releasedAt),
        parseTimeMs(b.completeOtpVerifiedAt),
        parseTimeMs(b.updatedAt),
        parseTimeMs(b.createdAt)
      ) -
      Math.max(
        parseTimeMs(a.releasedAt),
        parseTimeMs(a.completeOtpVerifiedAt),
        parseTimeMs(a.updatedAt),
        parseTimeMs(a.createdAt)
      );

    if (activeTab === 'completed') {
      return trulyConfirmedJobsList
        .filter((j) => isCompletedServiceJob(j.status))
        .sort(compareCompleted);
    }
    if (activeTab === 'my_jobs' || activeTab === 'new_tasks') {
      return trulyConfirmedJobsList
        .filter((j) => !isCompletedServiceJob(j.status))
        .sort(compareWorkerConfirmedUpcomingJobs);
    }
    const base = !statusFilter
      ? [...trulyConfirmedJobsList]
      : trulyConfirmedJobsList.filter((j) =>
          statusFilter === 'Completed'
            ? isCompletedServiceJob(j.status)
            : !isCompletedServiceJob(j.status)
        );
    return base.sort((a, b) => {
      const aComp = isCompletedServiceJob(a.status);
      const bComp = isCompletedServiceJob(b.status);
      if (aComp !== bComp) return aComp ? 1 : -1;
      return aComp ? compareCompleted(a, b) : compareWorkerConfirmedUpcomingJobs(a, b);
    });
  }, [trulyConfirmedJobsList, statusFilter, activeTab]);

  const formatPartnerActionError = (err: unknown, fallbackEn: string, fallbackUr: string): string => {
    const raw = extractFirestoreErrorMessage(err) || (err instanceof Error ? err.message : String(err || ''));
    const lower = raw.toLowerCase();
    console.error('[PartnerBiddingJobsPanel] technical error:', err);

    if (
      raw === 'OTP_INVALID' ||
      lower.includes('incorrect') ||
      lower.includes('otp verification failed')
    ) {
      return isUr
        ? 'OTP ghalat hai, dobara check karein.'
        : 'Incorrect OTP. Please check and try again.';
    }
    if (
      raw === 'OTP_NETWORK_ERROR' ||
      lower.includes('unavailable') ||
      lower.includes('network') ||
      lower.includes('offline') ||
      lower.includes('failed to fetch')
    ) {
      return isUr
        ? 'Internet connection ka masla hai. Dobara koshish karein.'
        : 'Connection issue. Please check your internet and try again.';
    }
    if (raw === 'OTP_VERIFY_FAILED') {
      return isUr
        ? 'OTP verify nahi ho saka, dobara koshish karein.'
        : 'Could not verify OTP. Please try again.';
    }
    if (raw === 'JOBS_LOAD_FAILED') {
      return isUr
        ? 'Jobs load nahi hue, dobara koshish karein.'
        : 'Could not load jobs. Please try again.';
    }
    if (raw === 'PHOTO_TOO_LARGE' || lower.includes('too large') || lower.includes('exceeds')) {
      return isUr
        ? 'Photo upload nahi ho saki, koi aur photo chunein.'
        : 'Could not upload this photo. Please try another photo.';
    }
    if (
      raw === 'PHOTO_EMPTY' ||
      raw === 'PHOTO_UNREADABLE' ||
      raw === 'PHOTO_COMPRESS_FAILED' ||
      lower.includes('decode') ||
      lower.includes('could not read') ||
      lower.includes('empty')
    ) {
      return isUr
        ? 'Photo upload nahi ho saki, dobara koshish karein.'
        : 'Could not read this photo. Please try another photo.';
    }
    if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
      return isUr ? fallbackUr : fallbackEn;
    }
    return isUr ? fallbackUr : fallbackEn;
  };

  const setJobFeedback = (
    jobId: string,
    type: 'error' | 'info',
    text: string,
    action?: 'upload_after_photo'
  ) => {
    setJobFeedbackByJob((prev) => ({ ...prev, [jobId]: { type, text, action } }));
    if (type === 'info') {
      setInfoMsg(text);
    }
  };

  const clearJobFeedback = (jobId: string) => {
    setJobFeedbackByJob((prev) => {
      if (!prev[jobId]) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
  };

  const clearOtpError = (jobId: string) => {
    setOtpErrorByJob((prev) => {
      if (!prev[jobId]) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
  };

  const clearPhotoError = (jobId: string) => {
    setPhotoErrorByJob((prev) => {
      if (!prev[jobId]) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
  };


  const runJobAction = async (
    jobId: string,
    busyKey: string,
    fn: () => Promise<void>,
    successText: string,
    fallbackEn: string,
    fallbackUr: string,
    optimisticPatch?: Partial<ServiceJobRequest>,
    otpErrorSlot?: 'start' | 'complete'
  ) => {
    clearJobFeedback(jobId);
    if (otpErrorSlot) {
      clearOtpError(jobId);
    }
    setInfoMsg('');
    setBusyId(busyKey);
    try {
      await fn();
      if (optimisticPatch) {
        setLocalJobOverrides((prev) => ({
          ...prev,
          [jobId]: { ...(prev[jobId] || {}), ...optimisticPatch },
        }));
      }
      setJobFeedback(jobId, 'info', successText);
    } catch (err) {
      console.error('[PartnerBiddingJobsPanel] action error:', err);
      const userText = formatPartnerActionError(err, fallbackEn, fallbackUr);
      if (otpErrorSlot) {
        setOtpErrorByJob((prev) => ({
          ...prev,
          [jobId]: { kind: otpErrorSlot, text: userText },
        }));
      } else {
        setJobFeedback(jobId, 'error', userText);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePhotoUpload = async (
    jobId: string,
    kind: 'before' | 'after',
    file: File,
    onResetInput?: () => void
  ) => {
    const busyKey = `${jobId}-${kind}`;
    clearPhotoError(jobId);
    clearJobFeedback(jobId);
    setInfoMsg('');

    let localPreview = '';
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        localPreview = URL.createObjectURL(file);
        previewUrlsRef.current.push(localPreview);
      }
    } catch {
      localPreview = '';
    }

    if (localPreview) {
      if (kind === 'before') {
        setPendingBeforePreviewByJob((prev) => ({ ...prev, [jobId]: localPreview }));
      } else {
        setPendingAfterPreviewByJob((prev) => ({ ...prev, [jobId]: localPreview }));
      }
    }

    setBusyId(busyKey);
    try {
      const uploadedUrl =
        kind === 'before'
          ? await partnerUploadBeforeWorkPhoto(jobId, file)
          : await partnerUploadAfterWorkPhoto(jobId, file);

      setLocalJobOverrides((prev) => ({
        ...prev,
        [jobId]: {
          ...(prev[jobId] || {}),
          ...(kind === 'before'
            ? { beforeWorkPhotoUrl: uploadedUrl, beforeWorkUploadedAt: new Date().toISOString() }
            : {
                afterWorkPhotoUrl: uploadedUrl,
                afterWorkUploadedAt: new Date().toISOString(),
                status: 'completed_awaiting_release',
              }),
        },
      }));

      // Swap seamlessly from temporary blob preview to persisted compressed data URL immediately.
      if (kind === 'before') {
        setPendingBeforePreviewByJob((prev) => {
          const next = { ...prev };
          delete next[jobId];
          return next;
        });
      } else {
        setPendingAfterPreviewByJob((prev) => {
          const next = { ...prev };
          delete next[jobId];
          return next;
        });
        // Automatically dismiss "Please upload After Work photo first" alert after upload succeeds.
        clearJobFeedback(jobId);
        clearOtpError(jobId);
      }

      setInfoMsg(
        kind === 'before'
          ? isUr
            ? 'Before photo upload ho gayi.'
            : 'Before-work photo uploaded.'
          : isUr
          ? 'After photo upload ho gayi! 24 ghante customer check timer shuru.'
          : 'After-work photo uploaded! 24-hour customer inspection timer started.'
      );
    } catch (err) {
      console.error(`[PartnerBiddingJobsPanel] ${kind} photo upload failed:`, err);
      if (kind === 'before') {
        setPendingBeforePreviewByJob((prev) => {
          const next = { ...prev };
          delete next[jobId];
          return next;
        });
      } else {
        setPendingAfterPreviewByJob((prev) => {
          const next = { ...prev };
          delete next[jobId];
          return next;
        });
      }
      const userErr = formatPartnerActionError(
        err,
        kind === 'before'
          ? 'Could not upload before-work photo. Please try again.'
          : 'Could not upload after-work photo. Please try again.',
        kind === 'before'
          ? 'Kaam se pehle ki photo upload nahi ho saki. Dobara koshish karein.'
          : 'Kaam ke baad ki photo upload nahi ho saki. Dobara koshish karein.'
      );
      setPhotoErrorByJob((prev) => ({ ...prev, [jobId]: userErr }));
    } finally {
      setBusyId(null);
      try {
        onResetInput?.();
      } catch {
        // ignore
      }
    }
  };

  const [rqAmountByJob, setRqAmountByJob] = useState<Record<string, string>>({});
  const [rqReasonByJob, setRqReasonByJob] = useState<Record<string, string>>({});

  const renderCompletionChecklist = (job: ServiceJobRequest) => {
    const draft = completeDraftByJob[job.jobId];
    const override = localJobOverrides[job.jobId];
    const normStatus = String(job.status || '').trim().toLowerCase();
    const isCompletedOrAwaiting =
      isCompletedServiceJob(job.status) ||
      normStatus === 'completed_awaiting_release' ||
      normStatus === 'released' ||
      normStatus === 'completed' ||
      job.escrowStatus === 'released';
    const beforePhotoReady = Boolean(
      override?.beforeWorkPhotoUrl ||
        job.beforeWorkPhotoUrl ||
        pendingBeforePreviewByJob[job.jobId]
    );
    const cleanAttemptOtp = String(
      override?.completeOtpAttempt || job.completeOtpAttempt || ''
    ).replace(/\D/g, '');
    const cleanDraftOtp = String(draft?.otp || '').replace(/\D/g, '');
    const photoReady = Boolean(
      isCompletedOrAwaiting ||
        override?.afterWorkPhotoUrl ||
        override?.afterWorkUploadedAt ||
        job.afterWorkPhotoUrl ||
        job.afterWorkUploadedAt ||
        pendingAfterPreviewByJob[job.jobId] ||
        draft?.photoUrl
    );
    const otpReady = Boolean(
      isCompletedOrAwaiting ||
        override?.completeOtpVerifiedAt ||
        job.completeOtpVerifiedAt ||
        cleanAttemptOtp.length === 4 ||
        draft?.otpVerified ||
        cleanDraftOtp.length === 4
    );
    return (
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] font-semibold"
        aria-label={isUr ? 'Kaam mukammal karne ki tayyari' : 'Completion checklist'}
      >
        {beforePhotoReady && (
          <span className="inline-flex items-center gap-1 text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{isUr ? 'Before Photo ✓' : 'Before Photo ✓'}</span>
          </span>
        )}
        <span
          className={`inline-flex items-center gap-1 ${
            photoReady ? 'text-emerald-400' : 'text-slate-400'
          }`}
        >
          {photoReady ? (
            <CheckSquare className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Square className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{isUr ? 'Kaam Ke Baad Photo' : 'After Work Photo'}</span>
        </span>
        <span
          className={`inline-flex items-center gap-1 ${
            otpReady ? 'text-emerald-400' : 'text-slate-400'
          }`}
        >
          {otpReady ? (
            <CheckSquare className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Square className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{isUr ? 'Customer OTP' : 'Customer OTP'}</span>
        </span>
      </div>
    );
  };

  const renderJobsLoadingState = (message: string) => (
    <div className="space-y-4" role="status" aria-live="polite">
      <div className="flex items-center justify-center gap-2.5 rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 px-4 py-3 text-sm font-semibold text-[#F4E4B0]">
        <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37] shrink-0" />
        <span>{message}</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-[#0B0D13] border border-white/10 p-4 space-y-3 animate-pulse"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="h-4 w-24 rounded bg-[#1A1F2E]" />
              <div className="h-4 w-16 rounded bg-[#1A1F2E]" />
            </div>
            <div className="h-5 w-3/4 rounded bg-[#1A1F2E]" />
            <div className="h-3.5 w-1/2 rounded bg-[#131620]" />
            <div className="h-10 w-full rounded-xl bg-[#131620]" />
          </div>
        ))}
      </div>
    </div>
  );

  const renderInlineUploadAfterPhotoButton = (jobId: string) => {
    const isUploadingAfter = busyId === `${jobId}-after`;
    return (
      <label
        className={`shrink-0 min-h-[32px] px-2.5 py-1 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap ${
          isUploadingAfter ? 'opacity-70 cursor-wait' : 'cursor-pointer'
        }`}
      >
        {isUploadingAfter ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : (
          <Camera className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>
          {isUploadingAfter
            ? isUr
              ? 'Upload...'
              : 'Uploading...'
            : isUr
            ? 'Upload Photo'
            : 'Upload Photo'}
        </span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif,image/*"
          disabled={isUploadingAfter}
          className="sr-only"
          onChange={(e) => {
            const inputEl = e.currentTarget;
            const f = inputEl.files?.[0];
            if (f) {
              void handlePhotoUpload(jobId, 'after', f, () => {
                inputEl.value = '';
              });
            } else {
              inputEl.value = '';
            }
          }}
        />
      </label>
    );
  };

  const renderPendingVerificationSection = () => {
    if (pendingVerificationJobsList.length === 0) return null;
    return (
      <section className="space-y-3 pt-4 border-t border-white/10">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-amber-400 shrink-0" />
              <span>{isUr ? 'Payment Tasdeeq Baqi Hai' : 'Payment Verification Pending'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              {isUr
                ? 'Admin tasdeeq ke baad mukammal pata aur number khulega.'
                : 'Full address and phone number will be shown after Admin verification.'}
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-amber-950/75 border border-amber-400/50 text-xs font-extrabold text-amber-200 tabular-nums">
            {pendingVerificationJobsList.length}{' '}
            {isUr ? 'Tasdeeq Baqi' : 'Pending Verification'}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pendingVerificationJobsList.map((job) => {
            const categoryLabel = getJobCategoryDisplayName(
              job.subCategoryId,
              job.subCategoryTitle,
              isUr
            );
            const agreedAmt = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
            const split = computeServiceCommissionSplit(agreedAmt);
            const adv = computeHandymanEscrowAdvance(agreedAmt);
            const isAwaitingVerification = isJobAdvanceAwaitingVerification(job);
            const chatUnread = chatUnreadByJob[job.jobId]?.unreadCount || 0;
            const expandKey = `pendver-${job.jobId}`;
            const isExpanded = Boolean(expandedJobIds[expandKey]);
            const hasDetails = Boolean(
              job.issueDescription || job.photos.length > 0 || job.voiceNoteUrl
            );
            const advState: 'pending' | 'submitted' = isAwaitingVerification ? 'submitted' : 'pending';
            const pendingLabels = getEscrowBreakdownLabels(language, advState, 'partner');

            return (
              <article
                key={expandKey}
                className="rounded-2xl bg-[#0B0D13] border border-amber-400/50 p-3.5 sm:p-4 space-y-2.5 shadow-[0_6px_18px_rgba(245,158,11,0.06)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-300">{categoryLabel}</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-950/85 border border-amber-400/55 text-amber-200 text-[10px] font-extrabold">
                        {formatJobDisplayStatusLabel(
                          {
                            isAwaitingVerification,
                            isOfferAcceptedAwaitingPayment: !isAwaitingVerification,
                          },
                          language
                        )}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-white mt-0.5 leading-snug">
                      {job.issueTitle}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 mt-0.5">
                      <span className="font-semibold text-[#F4E4B0]">
                        {job.customerFirstName || 'Customer'}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#D4AF37]" />
                        {formatAreaOptionLabel(job.lahoreArea, language)}
                      </span>
                      {(job.preferredDate || job.preferredTime) && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3 text-[#D4AF37]" />
                            {formatPreferredDateDisplay(job.preferredDate, language)} ·{' '}
                            {formatPreferredTimeDisplay(job.preferredTime, language)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-sm sm:text-base font-extrabold text-amber-300 tabular-nums">
                      Rs. {agreedAmt}
                    </span>
                    <span className="block text-[10px] text-slate-400 tabular-nums">
                      {isUr ? '80% hissa:' : '80%:'} {formatPKR(split.partnerPayout)}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl bg-amber-950/45 border border-amber-400/50 px-3 py-2 flex items-center gap-2 text-xs font-bold text-amber-200">
                  <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>
                    {isAwaitingVerification
                      ? getPartnerAwaitingVerificationLabel(language)
                      : isUr
                      ? 'Customer ne offer accept kar li hai. Customer ki taraf se advance payment bhejne aur admin tasdeeq ka intezar hai.'
                      : 'Customer accepted your offer. Waiting for advance payment and Admin verification.'}
                  </span>
                </div>

                {agreedAmt > 0 && (
                  <div className="rounded-xl bg-[#131620] border border-amber-500/30 p-2.5 space-y-1 text-xs tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300 font-semibold">{pendingLabels.totalRate}</span>
                      <span className="text-white font-extrabold">{formatPKR(adv.totalAmount)}</span>
                    </div>
                    <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                      <span className="text-[#F4E4B0] font-bold">
                        {pendingLabels.advanceTitle}
                        <span className="block text-[10px] font-normal text-slate-400">
                          {pendingLabels.advanceSub}
                        </span>
                      </span>
                      <span className="text-[#F4E4B0] font-extrabold shrink-0">
                        {formatPKR(adv.advance20Online)}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                      <span className="text-emerald-300 font-bold">
                        {pendingLabels.afterWorkTitle}
                        <span className="block text-[10px] font-normal text-slate-400">
                          {pendingLabels.afterWorkSub}
                        </span>
                      </span>
                      <span className="text-emerald-400 font-extrabold shrink-0">
                        {formatPKR(adv.remaining80AfterWork)}
                      </span>
                    </div>
                  </div>
                )}

                <div className="text-[11px] text-amber-200/90 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>
                    {isUr
                      ? 'Admin tasdeeq ke baad mukammal pata aur number khulega.'
                      : 'Full address and phone number will be shown after Admin verification.'}
                  </span>
                </div>

                {isExpanded && hasDetails && (
                  <div className="rounded-xl bg-[#131620] border border-amber-500/25 p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                      <button
                        type="button"
                        onClick={() => closeJobDetails(expandKey)}
                        aria-label={isUr ? 'Wapas jayein' : 'Go back'}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-[#D4AF37]/45 hover:border-[#D4AF37] hover:bg-[#1A2030] text-[#F4E4B0] hover:text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                      >
                        <ArrowLeft className="w-4 h-4 shrink-0" />
                        <span>{isUr ? 'Wapas' : 'Back'}</span>
                      </button>
                      <span className="text-[11px] font-bold text-slate-400 truncate">
                        {job.referenceCode}
                      </span>
                    </div>
                    {job.issueDescription && (
                      <p className="text-slate-200 leading-relaxed">{job.issueDescription}</p>
                    )}
                    {job.voiceNoteUrl && (
                      <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/30 p-2 flex items-center gap-2">
                        <Mic className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <audio controls src={job.voiceNoteUrl} className="w-full h-7" />
                      </div>
                    )}
                    {job.photos.length > 0 && (
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {job.photos.map((url: string, idx: number) => (
                          <button
                            key={`${job.jobId}-pv-p-${idx}`}
                            type="button"
                            onClick={() =>
                              setLightbox({
                                url,
                                caption: `${job.referenceCode} · Photo ${idx + 1} / ${job.photos.length}`,
                              })
                            }
                            className="w-16 h-16 rounded-lg overflow-hidden border border-amber-500/40 hover:border-amber-400 shrink-0 cursor-pointer group"
                          >
                            <img
                              src={url}
                              alt={`Pending task ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform group-hover:scale-105"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setChatJob(job)}
                      className="min-h-[34px] px-2 rounded-lg bg-[#131620] border border-[#D4AF37]/50 hover:bg-[#1A2030] text-[#F4E4B0] font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      <span>Chat</span>
                      {chatUnread > 0 && (
                        <span className="px-1 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-extrabold leading-none tabular-nums">
                          {chatUnread}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="min-h-[34px] px-2 rounded-lg bg-slate-200/80 text-slate-500 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-not-allowed"
                    >
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      <span>Call</span>
                    </button>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="min-h-[34px] px-2 rounded-lg bg-slate-200/80 text-slate-500 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-not-allowed"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>WhatsApp</span>
                    </button>
                  </div>
                  {hasDetails && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          isExpanded ? closeJobDetails(expandKey) : openJobDetails(expandKey)
                        }
                        className="bg-transparent border-0 p-0 text-[11px] font-medium text-slate-400 hover:text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        <span>
                          {isExpanded
                            ? isUr
                              ? 'Chhupayein'
                              : 'Hide Details'
                            : isUr
                            ? 'Tafseel Dekhein'
                            : 'View Details'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  const renderConfirmedSection = () => (
    <section className="space-y-4">
      {isAcceptedLoading ? (
        renderJobsLoadingState(isUr ? 'Jobs load ho rahe hain...' : 'Loading jobs...')
      ) : displayedAcceptedJobs.length === 0 ? (
        statusFilter ? null : (
          <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/20 p-6 text-center text-xs sm:text-sm text-slate-400">
            {isUr
              ? 'Abhi koi confirmed job nahi hai. Admin ki payment tasdeeq ke baad confirmed jobs yahan dikhengi.'
              : 'No confirmed jobs yet. Once Admin verifies the customer payment, confirmed jobs appear here.'}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {displayedAcceptedJobs.map((job: ServiceJobRequest) => {
            const categoryLabel = getJobCategoryDisplayName(
              job.subCategoryId,
              job.subCategoryTitle,
              isUr
            );
            const confirmedAmount = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
            const escrow = escrowDetailsByJob[job.jobId];
            const split = computeServiceCommissionSplit(confirmedAmount);
            const adv = computeHandymanEscrowAdvance(confirmedAmount);
            const isAssignedMatch = doesJobMatchWorker(job, workerMatchCtx);
            const isEscrowConfirmed = isJobEscrowConfirmed(job);
            const isAwaitingVerification = isJobAdvanceAwaitingVerification(job);
            const canViewPrivateContact = isAssignedMatch && isEscrowConfirmed;

            const customerFirstName = job.customerFirstName || (isUr ? 'Customer' : 'Customer');
            const privatePhone = canViewPrivateContact
              ? escrow?.customerPhone || job.customerPhone || job.phone || ''
              : '';
            const privateAddress = canViewPrivateContact
              ? resolveFullAddressDisplay({
                  escrowFullAddress: escrow?.fullAddress,
                  escrowAddress: escrow?.address,
                  jobFullAddress: job.fullAddress,
                  jobAddress: job.address,
                  escrowArea: escrow?.area,
                  lahoreArea: job.lahoreArea,
                })
              : '';
            const chatUnread = chatUnreadByJob[job.jobId]?.unreadCount || 0;
            const normConfStatus = String(job.status || '').trim().toLowerCase();
            const isJobCompleted =
              isCompletedServiceJob(job.status) ||
              normConfStatus === 'completed_awaiting_release' ||
              normConfStatus === 'released' ||
              normConfStatus === 'completed' ||
              job.escrowStatus === 'released';

            const isExpanded = Boolean(expandedJobIds[`conf-${job.jobId}`]);
            const isHighlighted = highlightedConfirmedJobId === job.jobId;
            const hasDetails = Boolean(job.issueDescription || canViewPrivateContact || job.photos.length > 0 || job.voiceNoteUrl);

            return (
              <article
                key={`confirmed-${job.jobId}`}
                id={`partner-confirmed-job-${job.jobId}`}
                className={`rounded-2xl bg-[#0B0D13] p-3.5 sm:p-4 space-y-2.5 transition-all ${
                  isHighlighted
                    ? 'border-2 border-[#D4AF37] ring-2 ring-emerald-400/50 shadow-[0_0_28px_rgba(212,175,55,0.28)]'
                    : 'border border-emerald-500/45 shadow-[0_6px_18px_rgba(16,185,129,0.06)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-300">{categoryLabel}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${
                          normConfStatus === 'cancelled'
                            ? 'bg-red-950/80 border-red-500/50 text-red-200'
                            : isEscrowConfirmed
                            ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-300'
                            : 'bg-amber-950/80 border-amber-400/50 text-amber-200'
                        }`}
                      >
                        {formatJobDisplayStatusLabel(
                          {
                            status:
                              normConfStatus === 'cancelled'
                                ? 'cancelled'
                                : isJobCompleted
                                ? 'completed'
                                : job.status,
                            isEscrowActive: isEscrowConfirmed,
                            isOfferAcceptedAwaitingPayment:
                              !isEscrowConfirmed &&
                              !isAwaitingVerification &&
                              !isJobCompleted &&
                              normConfStatus !== 'cancelled' &&
                              job.status !== 'in_progress',
                            isAwaitingVerification:
                              !isJobCompleted &&
                              normConfStatus !== 'cancelled' &&
                              isAwaitingVerification,
                          },
                          language
                        )}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-white mt-0.5 leading-snug">
                      {job.issueTitle}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#D4AF37]" />
                        {formatAreaOptionLabel(job.lahoreArea, language)}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 text-[#D4AF37]" />
                        {formatPreferredDateDisplay(job.preferredDate, language)} ·{' '}
                        {formatPreferredTimeDisplay(job.preferredTime, language)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-sm sm:text-base font-extrabold text-emerald-400 tabular-nums">
                      Rs. {confirmedAmount}
                    </span>
                    <span className="block text-[10px] text-slate-400 tabular-nums">
                      {isUr ? '80% hissa:' : '80%:'} {formatPKR(split.partnerPayout)}
                    </span>
                  </div>
                </div>

                {!isJobCompleted && normConfStatus !== 'cancelled' && isAwaitingVerification && (
                  <div className="rounded-xl bg-amber-950/45 border border-amber-400/50 px-3 py-2 flex items-center gap-2 text-xs font-bold text-amber-200">
                    <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>{getPartnerAwaitingVerificationLabel(language)}</span>
                  </div>
                )}

                {confirmedAmount > 0 && (() => {
                  const isJobReleased =
                    job.status === 'released' || job.escrowStatus === 'released';
                  const confAdvState: 'pending' | 'submitted' | 'confirmed' =
                    isEscrowConfirmed
                      ? 'confirmed'
                      : isAwaitingVerification
                      ? 'submitted'
                      : 'pending';
                  const confLabels = getEscrowBreakdownLabels(language, confAdvState, 'partner', isJobReleased);
                  return (
                  <div className="rounded-xl bg-[#131620] border border-emerald-500/30 p-2.5 space-y-1 text-xs tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300 font-semibold">{confLabels.totalRate}</span>
                      <span className="text-white font-extrabold">{formatPKR(adv.totalAmount)}</span>
                    </div>
                    <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                      <span className="text-[#F4E4B0] font-bold">
                        {confLabels.advanceTitle}
                        <span className="block text-[10px] font-normal text-slate-400">
                          {confLabels.advanceSub}
                        </span>
                      </span>
                      <span className="text-[#F4E4B0] font-extrabold shrink-0">
                        {formatPKR(adv.advance20Online)}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                      <span className="text-emerald-300 font-bold">
                        {confLabels.afterWorkTitle}
                        <span className="block text-[10px] font-normal text-slate-400">
                          {confLabels.afterWorkSub}
                        </span>
                      </span>
                      <span className="text-emerald-400 font-extrabold shrink-0">
                        {formatPKR(adv.remaining80AfterWork)}
                      </span>
                    </div>
                  </div>
                  );
                })()}

                {isExpanded && hasDetails && (
                  <div className="rounded-xl bg-[#131620] border border-emerald-500/25 p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                      <button
                        type="button"
                        onClick={() => closeJobDetails(`conf-${job.jobId}`)}
                        aria-label={isUr ? 'Wapas jayein' : 'Go back'}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-[#D4AF37]/45 hover:border-[#D4AF37] hover:bg-[#1A2030] text-[#F4E4B0] hover:text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                      >
                        <ArrowLeft className="w-4 h-4 shrink-0" />
                        <span>{isUr ? 'Wapas' : 'Back'}</span>
                      </button>
                      <span className="text-[11px] font-bold text-slate-400 truncate">
                        {job.referenceCode}
                      </span>
                    </div>
                    {job.issueDescription && (
                      <p className="text-slate-200 leading-relaxed">{job.issueDescription}</p>
                    )}

                    {canViewPrivateContact ? (
                      <div className="space-y-1.5 pt-1 border-t border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-bold text-white">
                            <User className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span>
                              {isUr ? 'Customer:' : 'Customer:'}{' '}
                              <span className="text-[#F4E4B0] font-extrabold">
                                {job.customerName || job.customerFullName || customerFirstName}
                              </span>
                            </span>
                          </div>
                          {privatePhone ? (
                            <span className="text-emerald-300 font-extrabold tabular-nums">
                              {privatePhone}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 italic">
                              {isUr ? 'Phone number darj nahi' : 'Phone not provided'}
                            </span>
                          )}
                        </div>

                        {privateAddress && (
                          <div className="flex items-start gap-1.5 text-slate-200">
                            <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <span className="text-slate-400 text-[10px] font-semibold mr-1">
                                {isUr ? 'Poora Pata:' : 'Full Address:'}
                              </span>
                              <span className="font-semibold text-white break-words">{privateAddress}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <span>
                          {isUr
                            ? 'Admin tasdeeq ke baad mukammal pata aur number khulega.'
                            : 'Full address and phone number will be shown after Admin verification.'}
                        </span>
                      </div>
                    )}

                    {job.voiceNoteUrl && (
                      <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/30 p-2 flex items-center gap-2">
                        <Mic className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <audio controls src={job.voiceNoteUrl} className="w-full h-7" />
                      </div>
                    )}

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
                            className="w-16 h-16 rounded-lg overflow-hidden border border-emerald-500/40 hover:border-emerald-400 shrink-0 cursor-pointer group"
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

                    {!isJobCompleted && isEscrowConfirmed && (
                      <p className="text-slate-400 tabular-nums text-[11px] pt-1 border-t border-white/10">
                        {isUr ? 'Kul' : 'Total'}: {formatPKR(split.grossAmount)} ·{' '}
                        {job.status === 'released' || job.escrowStatus === 'released'
                          ? isUr
                            ? 'Cash Mil Gaya / Payment Clear (80%)'
                            : 'Cash Received / Payment Cleared (80%)'
                          : isUr
                          ? 'Cash Customer Se Lena Hai (80%)'
                          : 'Collect Cash from Customer (80%)'}:{' '}
                        {formatPKR(split.partnerPayout)} ·{' '}
                        {isUr ? 'Company 20% Advance' : 'Advance Paid to Company (20%)'}:{' '}
                        {formatPKR(adv.advance20Online)}
                      </p>
                    )}
                  </div>
                )}

                {isJobCompleted && (
                  <div className="rounded-xl bg-gradient-to-r from-emerald-950/80 to-[#121622] border border-emerald-500/40 p-2.5">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-black/40 p-1.5">
                        <p className="text-[9px] text-slate-400 font-bold uppercase">{isUr ? 'Kul' : 'Total'}</p>
                        <p className="text-xs font-extrabold text-white tabular-nums">{formatPKR(split.grossAmount)}</p>
                      </div>
                      <div className="rounded-lg bg-emerald-950/90 border border-emerald-500/40 p-1.5">
                        <p className="text-[9px] text-emerald-300 font-bold uppercase">
                          {job.status === 'released' || job.escrowStatus === 'released'
                            ? isUr
                              ? 'Cash Mil Gaya (80%)'
                              : 'Cash Received (80%)'
                            : isUr
                            ? 'Cash Lena Hai (80%)'
                            : 'Collect Cash (80%)'}
                        </p>
                        <p className="text-xs font-extrabold text-emerald-300 tabular-nums">{formatPKR(split.partnerPayout)}</p>
                      </div>
                      <div className="rounded-lg bg-black/40 p-1.5">
                        <p className="text-[9px] text-amber-300 font-bold uppercase">
                          {isUr ? 'Company 20% Advance' : 'Advance Paid to Company (20%)'}
                        </p>
                        <p className="text-xs font-extrabold text-[#E5C76B] tabular-nums">{formatPKR(split.platformFee)}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Structured Job Card Action Rows */}
                <div className="space-y-2 pt-2 border-t border-white/10">
                  {/* Row 1: Chat, Call, WhatsApp (small, equal width) */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setChatJob(job)}
                      className="min-h-[34px] px-2 rounded-lg bg-[#131620] border border-[#D4AF37]/50 hover:bg-[#1A2030] text-[#F4E4B0] font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      <span>Chat</span>
                      {chatUnread > 0 && (
                        <span className="px-1 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-extrabold leading-none tabular-nums">
                          {chatUnread}
                        </span>
                      )}
                    </button>

                    {isEscrowConfirmed && privatePhone ? (
                      <>
                        <a
                          href={`tel:${privatePhone}`}
                          className="min-h-[34px] px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>Call</span>
                        </a>
                        <a
                          href={`https://wa.me/${privatePhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Salam, I am your LahoreTask service partner for booking ${job.referenceCode}.`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[34px] px-2 rounded-lg bg-[#25D366] hover:bg-[#20ba5a] text-black font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp</span>
                        </a>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          className="min-h-[34px] px-2 rounded-lg bg-slate-200/80 text-slate-500 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-not-allowed"
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>Call</span>
                        </button>
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          className="min-h-[34px] px-2 rounded-lg bg-slate-200/80 text-slate-500 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-not-allowed"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp</span>
                        </button>
                      </>
                    )}
                  </div>

                  {/* Row 2: State-driven single full-width action button (Start Job OR Complete Job) */}
                  {isEscrowConfirmed && !isJobCompleted && job.status !== 'disputed' && (() => {
                    const isJobInProgress = job.status === 'in_progress';
                    return (
                      <div className="space-y-1.5">
                        {isJobInProgress && renderCompletionChecklist(job)}
                        {!isJobInProgress ? (
                          <button
                            type="button"
                            disabled={busyId === `${job.jobId}-start`}
                            onClick={() => {
                              clearJobFeedback(job.jobId);
                              clearOtpError(job.jobId);
                              setStartSheetJob(job);
                            }}
                            className="w-full min-h-[44px] px-3 rounded-xl font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-all bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-60"
                          >
                            <Play className="w-4 h-4" />
                            <span>{isUr ? 'Kaam Shuru Karein' : 'Start Job'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === `${job.jobId}-complete`}
                            onClick={() => {
                              clearJobFeedback(job.jobId);
                              clearOtpError(job.jobId);
                              setCompleteSheetJob(job);
                            }}
                            className="w-full min-h-[44px] px-3 rounded-xl font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-all bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-60"
                          >
                            <Check className="w-4 h-4" />
                            <span>{isUr ? 'Kaam Mukammal' : 'Complete Job'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Partner Dispute / Support Button on In Progress / Completed jobs */}
                  {(job.status === 'in_progress' || isJobCompleted || job.status === 'disputed') && (
                    <a
                      href={buildOfficialWhatsappSupportUrl(
                        isUr
                          ? `Assalam o Alaikum LahoreTask Support, partner ko job ${job.referenceCode} (${job.jobId}) mein masla aa raha hai / madad chahiye.`
                          : `Hello LahoreTask Support, Partner needs dispute/support help for job ${job.referenceCode} (${job.jobId}).`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full min-h-[38px] px-3 rounded-xl bg-amber-950/50 hover:bg-amber-900/60 border border-amber-500/45 text-amber-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span>{isUr ? 'Dispute / Support (Madad)' : 'Dispute / Support'}</span>
                    </a>
                  )}

                  {/* Row 3: Plain small text link for View / Hide Details */}
                  {hasDetails && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          isExpanded
                            ? closeJobDetails(`conf-${job.jobId}`)
                            : openJobDetails(`conf-${job.jobId}`)
                        }
                        className="bg-transparent border-0 p-0 text-[11px] font-medium text-slate-400 hover:text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        <span>
                          {isExpanded
                            ? isUr
                              ? 'Chhupayein'
                              : 'Hide Details'
                            : isUr
                            ? 'Tafseel Dekhein'
                            : 'View Details'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {jobFeedbackByJob[job.jobId] && (
                  <div
                    role={jobFeedbackByJob[job.jobId].type === 'error' ? 'alert' : 'status'}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold border flex flex-wrap items-center justify-between gap-2 ${
                      jobFeedbackByJob[job.jobId].type === 'error'
                        ? 'bg-red-950/75 border-red-500/60 text-red-100'
                        : 'bg-emerald-950/60 border-emerald-500/45 text-emerald-200'
                    }`}
                  >
                    <span>{jobFeedbackByJob[job.jobId].text}</span>
                    {jobFeedbackByJob[job.jobId].action === 'upload_after_photo' &&
                      !job.afterWorkPhotoUrl &&
                      renderInlineUploadAfterPhotoButton(job.jobId)}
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
      <FloatingToastBanner
        toast={floatingToast}
        onDismiss={dismissFloatingToast}
        language={language}
      />

      {!isFirestoreApproved && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-950/60 border border-amber-500/45 text-xs sm:text-sm text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-bold text-amber-200">
              {isUr
                ? 'Admin ki manzoori ka intizar hai'
                : 'Waiting for Admin approval'}
            </p>
            <p className="text-amber-100/90">
              {isUr
                ? 'Aap ki partner darkhwast review ke marhalay mein hai. Manzoori ke baad naye kaam yahan show honge.'
                : 'Your partner application is under review. Once approved, pending jobs will appear here.'}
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

      {jobsLoadError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-950/75 border border-red-500/65 text-xs sm:text-sm font-semibold text-red-100 flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            {isUr
              ? 'Jobs load nahi hue, dobara koshish karein.'
              : 'Could not load jobs. Please try again.'}
          </span>
          <button
            type="button"
            onClick={() => {
              autoRetriedCycleRef.current = false;
              setJobsLoadError(false);
              setJobsRetryKey((k) => k + 1);
            }}
            className="min-h-[36px] px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold cursor-pointer shrink-0 transition-colors"
          >
            {isUr ? 'Dobara Koshish' : 'Retry'}
          </button>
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
                  {isUr ? 'Naye Customer Kaam' : 'Pending Customer Bookings'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                  {isUr
                    ? 'Har pending kaam par apna rate (Rs.) likh kar Send Offer par tap karein.'
                    : 'View service, problem, area, date/time, and photos. Enter your rate in Rs. and tap Send Offer.'}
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
                <span className="px-3 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/45 text-xs font-extrabold text-[#F4E4B0] tabular-nums inline-flex items-center gap-1.5">
                  {isPendingLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4AF37]" />
                      <span>{isUr ? 'Load ho raha hai...' : 'Loading...'}</span>
                    </>
                  ) : (
                    <>
                      {sortedOpenJobs.length} {isUr ? 'Intezar Mein' : 'Pending'}
                    </>
                  )}
                </span>
              </div>
            </div>

            {!isVerified ? (
              <div className="rounded-xl bg-amber-950/40 border border-amber-400/40 p-4 text-xs text-amber-200">
                {isUr
                  ? 'Rate dene se pehle CNIC Verification zaroori hai.'
                  : 'Partner verification is required before sending rates.'}
              </div>
            ) : isPendingLoading ? (
              renderJobsLoadingState(isUr ? 'Jobs load ho rahe hain...' : 'Loading jobs...')
            ) : (
              <>
                {(sortedOtherOpenJobs.length > 0 || newTasksSubTab === 'other_jobs') && (
                  <div className="grid grid-cols-2 gap-2" role="tablist" aria-label={isUr ? 'Naye kaam ke hissay' : 'New jobs tabs'}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={newTasksSubTab === 'my_jobs'}
                      onClick={() => setNewTasksSubTab('my_jobs')}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        newTasksSubTab === 'my_jobs'
                          ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                          : 'bg-[#131620] border-[#D4AF37]/30 text-[#F4E4B0] hover:border-[#D4AF37]/60'
                      }`}
                    >
                      <span>{isUr ? 'Mere Kaam' : 'My Jobs'}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                          newTasksSubTab === 'my_jobs'
                            ? 'bg-[#09090B]/15 text-[#09090B]'
                            : 'bg-[#D4AF37]/20 text-[#F4E4B0]'
                        }`}
                      >
                        {sortedOpenJobs.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={newTasksSubTab === 'other_jobs'}
                      onClick={() => setNewTasksSubTab('other_jobs')}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        newTasksSubTab === 'other_jobs'
                          ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                          : 'bg-[#131620] border-[#D4AF37]/30 text-[#F4E4B0] hover:border-[#D4AF37]/60'
                      }`}
                    >
                      <span>{isUr ? 'Doosre Kaam' : 'Other Jobs'}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                          newTasksSubTab === 'other_jobs'
                            ? 'bg-[#09090B]/15 text-[#09090B]'
                            : 'bg-white/10 text-slate-200'
                        }`}
                      >
                        {sortedOtherOpenJobs.length}
                      </span>
                    </button>
                  </div>
                )}

                {newTasksSubTab === 'other_jobs' ? (
                  sortedOtherOpenJobs.length === 0 ? (
                    jobsLoadError ? null : (
                      <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-8 text-center text-sm text-slate-400">
                        {isUr
                          ? 'Doosri categories mein abhi koi naya kaam nahi hai.'
                          : 'No pending jobs in other skill categories right now.'}
                      </div>
                    )
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {sortedOtherOpenJobs.map((job) => {
                        const reqSkill = jobSkillForCategory(job.categoryId);
                        const reqSkillLabel = isUr
                          ? CANONICAL_SKILL_LABELS[reqSkill].ur
                          : CANONICAL_SKILL_LABELS[reqSkill].en;
                        const categoryLabel = getJobCategoryDisplayName(
                          job.subCategoryId,
                          job.subCategoryTitle,
                          isUr
                        );
                        const postedAgo = formatTimeAgo(job.createdAt, isUr);
                        const carWashSummary =
                          job.categoryId === 'carwash' ? parseCarWashJobSummary(job) : null;
                        const addErr = skillAddErrorByJob[job.jobId];
                        const isExpanded = Boolean(expandedJobIds[`other-${job.jobId}`]);
                        const hasDetails = Boolean(
                          job.issueDescription || job.voiceNoteUrl || job.photos.length > 0
                        );

                        return (
                          <article
                            key={job.jobId}
                            className="rounded-2xl bg-[#0B0D13] p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-white/15"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                                    <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                                    <span className="text-slate-600" aria-hidden="true">·</span>
                                    <span className="text-[#D4AF37]">{categoryLabel}</span>
                                    <span className="text-slate-600" aria-hidden="true">·</span>
                                    <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-200 text-[10px] font-extrabold">
                                      {reqSkillLabel}
                                    </span>
                                  </div>
                                  <h2 className="text-sm sm:text-base font-bold text-white mt-0.5 leading-snug">
                                    {carWashSummary?.isFixedPackage
                                      ? `${isUr ? carWashSummary.packageNameUr : carWashSummary.packageNameEn} · ${isUr ? carWashSummary.carTypeUr : carWashSummary.carTypeEn}`
                                      : job.issueTitle}
                                  </h2>
                                </div>
                                <span className="px-2 py-0.5 rounded-lg bg-[#131620] border border-[#D4AF37]/30 text-[10px] font-bold text-[#F4E4B0] inline-flex items-center gap-1 shrink-0">
                                  <MapPin className="w-3 h-3 text-[#D4AF37]" />
                                  {formatAreaOptionLabel(job.lahoreArea, language)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                                <span className="font-semibold text-[#F4E4B0]">
                                  {job.customerFirstName || 'Customer'}
                                </span>
                                <span className="text-slate-500">·</span>
                                <span className="inline-flex items-center gap-1 tabular-nums font-medium">
                                  <Clock className="w-3 h-3 text-[#D4AF37]" />
                                  {formatPreferredDateDisplay(job.preferredDate, language)} ·{' '}
                                  {formatPreferredTimeDisplay(job.preferredTime, language)}
                                </span>
                                <span className="text-slate-500">· {postedAgo}</span>
                              </div>

                              {isExpanded && hasDetails && (
                                <div className="rounded-xl bg-[#131620] border border-white/10 p-3 space-y-2.5">
                                  {job.issueDescription && (
                                    <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                                      {job.issueDescription}
                                    </p>
                                  )}
                                  {job.photos.length > 0 && (
                                    <div className="flex gap-2 overflow-x-auto pb-1">
                                      {job.photos.map((url, idx) => (
                                        <button
                                          key={`${job.jobId}-other-p-${idx}`}
                                          type="button"
                                          onClick={() =>
                                            setLightbox({
                                              url,
                                              caption: `${formatAreaOptionLabel(job.lahoreArea, language)} · Photo ${idx + 1} / ${job.photos.length}`,
                                            })
                                          }
                                          className="w-16 h-16 rounded-lg overflow-hidden border border-[#D4AF37]/35 shrink-0 cursor-pointer"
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
                                </div>
                              )}
                            </div>

                            {addErr && (
                              <p className="text-xs font-bold text-red-200 bg-red-950/60 border border-red-500/45 rounded-lg px-3 py-1.5">
                                {addErr}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                              <button
                                type="button"
                                disabled={addingSkillJobId === job.jobId}
                                onClick={() => void handleAddSkillForJob(job)}
                                className="min-h-[38px] px-4 rounded-xl bg-[#1C2233] hover:bg-[#262E45] disabled:opacity-55 border border-[#D4AF37]/50 text-[#F4E4B0] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                              >
                                {addingSkillJobId === job.jobId ? (
                                  <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" />
                                ) : (
                                  <Check className="w-4 h-4 text-[#D4AF37]" />
                                )}
                                <span>
                                  {isUr ? 'Ye Skill Add Karo' : 'Add This Skill'}
                                </span>
                              </button>
                              {hasDetails && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedJobIds((prev) => ({
                                      ...prev,
                                      [`other-${job.jobId}`]: !prev[`other-${job.jobId}`],
                                    }))
                                  }
                                  className="min-h-[38px] px-3 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer ml-auto"
                                >
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                  <span>
                                    {isExpanded
                                      ? isUr
                                        ? 'Chhupayein'
                                        : 'Hide Details'
                                      : isUr
                                      ? 'Tafseel Dekhein'
                                      : 'View Details'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )
                ) : sortedOpenJobs.length === 0 ? (
                  jobsLoadError ? null : (() => {
                    const totalConfirmedForCta = confirmedSummary.activeCount + activeFixedCount;
                    return (
                      <div
                        data-testid="worker-pending-empty-state"
                        className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-7 sm:p-8 text-center space-y-4"
                      >
                        <p className="text-sm sm:text-base font-semibold text-slate-300">
                          {isUr
                            ? 'Abhi koi naya pending kaam nahi hai.'
                            : 'No pending jobs available right now.'}
                        </p>
                        {totalConfirmedForCta > 0 && onOpenMyJobs && (
                          <div>
                            <button
                              type="button"
                              onClick={onOpenMyJobs}
                              data-testid="view-confirmed-jobs-cta"
                              className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:opacity-95 text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md transition-opacity"
                            >
                              <CheckCircle2 className="w-4 h-4 text-[#09090B]" />
                              <span>
                                {isUr
                                  ? `Confirm Kaam Dekhein (${totalConfirmedForCta})`
                                  : `View Confirmed Jobs (${totalConfirmedForCta})`}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {sortedOpenJobs.map((job) => {
                      const skillMatch = true;
                      const categoryLabel = getJobCategoryDisplayName(
                        job.subCategoryId,
                        job.subCategoryTitle,
                    isUr
                  );
                  const postedAgo = formatTimeAgo(job.createdAt, isUr);
                  const pendingChatUnread = chatUnreadByJob[job.jobId]?.unreadCount || 0;

                  const carWashSummary =
                    job.categoryId === 'carwash' ? parseCarWashJobSummary(job) : null;
                  const carWashTakenByOther = Boolean(
                    carWashSummary?.isFixedPackage &&
                      ((job.acceptedPartnerUid && job.acceptedPartnerUid !== partnerUid) ||
                        (job.workerId && job.workerId !== partnerUid) ||
                        (job.partnerId && job.partnerId !== partnerUid))
                  );
                  const carWashAcceptErr = carWashAcceptErrorByJob[job.jobId];
                  const isExpanded = Boolean(expandedJobIds[`open-${job.jobId}`]);
                  const hasDetails = Boolean(job.issueDescription || job.voiceNoteUrl || job.photos.length > 0);

                  return (
                    <article
                      key={job.jobId}
                      className={`rounded-2xl bg-[#0B0D13] p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border ${
                        skillMatch
                          ? 'border-[#D4AF37]/45 shadow-[0_6px_18px_rgba(212,175,55,0.06)]'
                          : 'border-[#D4AF37]/30'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                              <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                              <span className="text-slate-600" aria-hidden="true">·</span>
                              <span className="text-[#D4AF37]">{categoryLabel}</span>
                              <span className="text-slate-600" aria-hidden="true">·</span>
                              <span className="px-2 py-0.5 rounded-full bg-amber-950/70 border border-amber-500/40 text-amber-200 text-[10px] font-extrabold">
                                {isUr ? 'Intezar Mein' : 'Pending'}
                              </span>
                            </div>
                            <h2 className="text-sm sm:text-base font-bold text-white mt-0.5 leading-snug">
                              {carWashSummary?.isFixedPackage
                                ? `${isUr ? carWashSummary.packageNameUr : carWashSummary.packageNameEn} · ${isUr ? carWashSummary.carTypeUr : carWashSummary.carTypeEn}`
                                : job.issueTitle}
                            </h2>
                          </div>
                          <span className="px-2 py-0.5 rounded-lg bg-[#131620] border border-[#D4AF37]/30 text-[10px] font-bold text-[#F4E4B0] inline-flex items-center gap-1 shrink-0">
                            <MapPin className="w-3 h-3 text-[#D4AF37]" />
                            {formatAreaOptionLabel(job.lahoreArea, language)}
                          </span>
                        </div>

                        {carWashSummary?.isFixedPackage && (
                          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="space-y-0.5">
                              <p className="font-bold text-white">
                                {isUr ? carWashSummary.packageNameUr : carWashSummary.packageNameEn}
                                <span className="text-slate-400 font-semibold">
                                  {' · '}
                                  {isUr ? carWashSummary.carTypeUr : carWashSummary.carTypeEn}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-300">
                                {isUr ? 'Area: ' : 'Area: '}
                                {formatAreaOptionLabel(job.lahoreArea, language)}
                              </p>
                            </div>
                            <span className="text-sm sm:text-base font-extrabold text-[#F4E4B0] tabular-nums">
                              {formatPKR(carWashSummary.fixedPrice)}
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                          <span className="font-semibold text-[#F4E4B0]">
                            {job.customerFirstName || 'Customer'}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums font-medium">
                            <Clock className="w-3 h-3 text-[#D4AF37]" />
                            {formatPreferredDateDisplay(job.preferredDate, language)} ·{' '}
                            {formatPreferredTimeDisplay(job.preferredTime, language)}
                          </span>
                          <span className="text-slate-500">· {postedAgo}</span>
                        </div>

                        {isExpanded && hasDetails && (
                          <div className="rounded-xl bg-[#131620] border border-white/10 p-3 space-y-2.5">
                            {job.issueDescription && (
                              <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                                {job.issueDescription}
                              </p>
                            )}

                            {job.voiceNoteUrl && (
                              <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/35 p-2 flex items-center gap-2">
                                <Mic className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                                <audio controls src={job.voiceNoteUrl} className="w-full h-7" />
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
                                    className="w-16 h-16 rounded-lg overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer group"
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
                          </div>
                        )}
                      </div>

                      {carWashAcceptErr && (
                        <p className="text-xs font-bold text-amber-200 bg-amber-950/60 border border-amber-500/45 rounded-lg px-3 py-1.5">
                          {carWashAcceptErr}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                        {!isScheduledDateBeforeTodayPK(job.preferredDate) &&
                        !isPendingServiceJobExpired(job) ? (
                          carWashSummary?.isFixedPackage ? (
                            carWashTakenByOther ? (
                              <button
                                type="button"
                                disabled
                                className="min-h-[38px] px-4 rounded-xl bg-[#1A1F2E] border border-white/15 text-slate-400 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                              >
                                <span>{isUr ? 'Ye kaam koi aur le gaya hai' : 'Already taken'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={carWashAcceptingId === job.jobId}
                                onClick={() =>
                                  void handleAcceptFixedCarWashJob(
                                    job,
                                    carWashSummary.fixedPrice,
                                    carWashSummary.packageNameEn,
                                    carWashSummary.carTypeEn
                                  )
                                }
                                className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:opacity-95 disabled:opacity-55 text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                              >
                                {carWashAcceptingId === job.jobId ? (
                                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                                ) : (
                                  <Check className="w-4 h-4 text-black" />
                                )}
                                <span>
                                  {isUr
                                    ? `Kaam Lein – Rs. ${carWashSummary.fixedPrice.toLocaleString('en-PK')}`
                                    : `Accept Job at Rs. ${carWashSummary.fixedPrice.toLocaleString('en-PK')}`}
                                </span>
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              onClick={() => setChatJob(job)}
                              className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:opacity-95 text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                            >
                              <MessageCircle className="w-4 h-4 text-black" />
                              <span>{isUr ? 'Chat / Offer Bhejein' : 'Chat / Send Offer'}</span>
                              {pendingChatUnread > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold tabular-nums">
                                  {pendingChatUnread}
                                </span>
                              )}
                            </button>
                          )
                        ) : (
                          <span className="text-xs font-semibold text-slate-400">
                            {isUr
                              ? 'Is kaam ki date guzar chuki hai'
                              : 'This job’s date has passed'}
                          </span>
                        )}
                        {hasDetails && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedJobIds((prev) => ({
                                ...prev,
                                [`open-${job.jobId}`]: !prev[`open-${job.jobId}`],
                              }))
                            }
                            className="min-h-[38px] px-3 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer ml-auto"
                          >
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            <span>
                              {isExpanded
                                ? isUr
                                  ? 'Chhupayein'
                                  : 'Hide Details'
                                : isUr
                                ? 'Tafseel Dekhein'
                                : 'View Details'}
                            </span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
                )}
              </>
            )}
          </div>

        </div>
      )}

      {/* TAB 2: RATE SENT / MY BIDS */}
      {activeTab === 'my_bids' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-bold text-white">
                {isUr ? 'Bheje Gaye Rates' : 'Rate Sent'}{' '}
                {!isRateSentLoading && (
                  <span className="text-lg font-extrabold text-[#F4E4B0] tabular-nums">
                    ({unifiedRateSentCards.length})
                  </span>
                )}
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

          {isRateSentLoading ? (
            renderJobsLoadingState(isUr ? 'Jobs load ho rahe hain...' : 'Loading jobs...')
          ) : unifiedRateSentCards.length === 0 ? (
            <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-8 text-center text-sm text-slate-400">
              {isUr
                ? 'Abhi koi Rate Sent booking nahi hai.'
                : 'No bookings with Rate Sent right now.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {unifiedRateSentCards.map((card) => {
                const split = computeServiceCommissionSplit(card.offerAmount);
                const expandKey = `tab-rs-${card.key}`;
                const isExpanded = Boolean(expandedJobIds[expandKey]);
                const hasDetails = Boolean(
                  card.note || card.issueDescription || card.voiceNoteUrl || card.photos.length > 0
                );
                return (
                  <article
                    key={`tab-rs-${card.key}`}
                    data-testid="rate-sent-card"
                    className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 p-3.5 sm:p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                          <span className="text-[#E5C76B] tabular-nums">{card.referenceCode}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-[#D4AF37]">{card.categoryLabel}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/50 text-[#F4E4B0] text-[10px] font-extrabold">
                            {isUr ? 'Rate Bheja Gaya' : 'Rate Sent'}
                          </span>
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-white mt-0.5 truncate">
                          {card.title}
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {card.areaLabel}
                          {card.preferredDate || card.preferredTime
                            ? ` · ${[
                                card.preferredDate
                                  ? formatPreferredDateDisplay(card.preferredDate, language)
                                  : '',
                                card.preferredTime
                                  ? formatPreferredTimeDisplay(card.preferredTime, language)
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}`
                            : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block text-sm sm:text-base font-extrabold text-[#F4E4B0] tabular-nums">
                          {formatPKR(card.offerAmount)}
                        </span>
                        <span className="block text-[10px] font-semibold text-emerald-300 tabular-nums">
                          {isUr ? '80% hissa:' : '80% payout:'} {formatPKR(split.partnerPayout)}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <div className="flex items-center gap-2">
                        {card.job && (
                          <button
                            type="button"
                            onClick={() => setChatJob(card.job!)}
                            className="min-h-[34px] px-3.5 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:opacity-95 text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-black" />
                            <span>{isUr ? 'Chat' : 'Chat'}</span>
                          </button>
                        )}
                      </div>
                      {hasDetails && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedJobIds((prev) => ({
                              ...prev,
                              [expandKey]: !prev[expandKey],
                            }))
                          }
                          className="min-h-[34px] px-3 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/40 text-[11px] font-bold text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer ml-auto"
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          <span>
                            {isExpanded
                              ? isUr
                                ? 'Chhupayein'
                                : 'Hide Details'
                              : isUr
                              ? 'Tafseel Dekhein'
                              : 'View Details'}
                          </span>
                        </button>
                      )}
                    </div>
                    {isExpanded && hasDetails && (
                      <div className="rounded-xl bg-[#131620] border border-white/10 p-2.5 space-y-2 text-xs text-slate-300">
                        {card.note && (
                          <p className="text-[#F4E4B0]">&ldquo;{card.note}&rdquo;</p>
                        )}
                        {card.issueDescription && (
                          <p className="text-slate-200">{card.issueDescription}</p>
                        )}
                        {card.voiceNoteUrl && (
                          <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/30 p-2 flex items-center gap-2">
                            <Mic className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <audio controls src={card.voiceNoteUrl} className="w-full h-7" />
                          </div>
                        )}
                        {card.photos.length > 0 && (
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {card.photos.map((url, idx) => (
                              <button
                                key={`tab-rs-${card.key}-p-${idx}`}
                                type="button"
                                onClick={() =>
                                  setLightbox({
                                    url,
                                    caption: `${card.referenceCode} · Photo ${idx + 1} / ${card.photos.length}`,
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
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {renderPendingVerificationSection()}
        </div>
      )}

      {/* TAB 3 & TAB 4: CONFIRMED JOBS (ACTIVE) / COMPLETED JOBS */}
      {(activeTab === 'my_jobs' || activeTab === 'completed') && (
        <div className="space-y-4">
          {activeTab === 'my_jobs' && renderPendingVerificationSection()}

          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>
                  {activeTab === 'completed'
                    ? isUr
                      ? 'Mukammal Kaam (Completed)'
                      : 'Completed Jobs'
                    : inProgressCount > 0
                    ? isUr
                      ? 'Jaari aur Confirm Kaam'
                      : 'Active Jobs (In Progress & Confirmed)'
                    : isUr
                    ? 'Confirm Shuda Kaam (Active)'
                    : 'Confirmed Jobs (Active)'}
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                {activeTab === 'completed'
                  ? isUr
                    ? 'Aapke tamam mukammal aur payment clear shuda kaam yahan hain.'
                    : 'All your completed and payment-cleared jobs are listed here.'
                  : isUr
                  ? 'Abhi chalne walay confirm shuda kaam. Mukammal kaam "Mukammal" tab mein dekhein.'
                  : 'Your active confirmed jobs. Finished jobs are shown in the Completed tab.'}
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
              <span className="px-3 py-1 rounded-full bg-emerald-950/75 border border-emerald-500/45 text-xs font-extrabold text-emerald-300 tabular-nums inline-flex items-center gap-1.5">
                {isAcceptedLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-300" />
                    <span>{isUr ? 'Load ho raha hai...' : 'Loading...'}</span>
                  </>
                ) : activeTab === 'my_jobs' && inProgressCount > 0 ? (
                  <>
                    {inProgressCount} {isUr ? 'Jaari' : 'In Progress'} ·{' '}
                    {Math.max(0, displayedAcceptedJobs.length - inProgressCount)}{' '}
                    {isUr ? 'Confirm' : 'Confirmed'}
                  </>
                ) : (
                  <>
                    {displayedAcceptedJobs.length} {isUr ? 'Kaam' : 'Jobs'}
                  </>
                )}
              </span>
            </div>
          </div>

          {isAcceptedLoading ? (
            renderJobsLoadingState(isUr ? 'Jobs load ho rahe hain...' : 'Loading jobs...')
          ) : displayedAcceptedJobs.length === 0 ? (
            <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/20 p-8 text-center text-xs sm:text-sm text-slate-400">
              {activeTab === 'completed'
                ? isUr
                  ? 'Abhi koi mukammal kaam nahi hai. Jab customer payment clear karega, kaam yahan nazar aayega.'
                  : 'No completed jobs yet. Once a customer releases payment, the job appears here.'
                : isUr
                ? 'Abhi koi jaari confirm shuda kaam nahi hai. Admin ki payment tasdeeq ke baad yahan dikhega.'
                : 'No active confirmed jobs yet. Once Admin verifies customer payment, confirmed jobs appear here.'}
            </div>
          ) : (
            <div className="space-y-4">
              {displayedAcceptedJobs.map((job) => {
                const escrow = escrowDetailsByJob[job.jobId];
                const split = computeServiceCommissionSplit(job.agreedAmount || job.baseBidAmount || job.partnerRate || 0);
                const adv = computeHandymanEscrowAdvance(job.agreedAmount || job.baseBidAmount || job.partnerRate || 0);
                const isAssignedMatch = doesJobMatchWorker(job, workerMatchCtx);
                const isEscrowConfirmed = isJobEscrowConfirmed(job);
                const isAwaitingVerification = isJobAdvanceAwaitingVerification(job);
                const isOfferAcceptedAwaitingPay = isJobOfferAcceptedAwaitingPayment(job);
                const canViewPrivateContact = isAssignedMatch && isEscrowConfirmed;
                const customerFirstName = job.customerFirstName || (isUr ? 'Customer' : 'Customer');
                const privatePhone = canViewPrivateContact
                  ? escrow?.customerPhone || job.customerPhone || job.phone || ''
                  : '';
                const privateAddress = canViewPrivateContact
                  ? resolveFullAddressDisplay({
                      escrowFullAddress: escrow?.fullAddress,
                      escrowAddress: escrow?.address,
                      jobFullAddress: job.fullAddress,
                      jobAddress: job.address,
                      escrowArea: escrow?.area,
                      lahoreArea: job.lahoreArea,
                    })
                  : '';
                const myJobUnread = chatUnreadByJob[job.jobId]?.unreadCount || 0;
                const normStatus = String(job.status || '').trim().toLowerCase();
                const isJobCompleted =
                  isCompletedServiceJob(job.status) ||
                  normStatus === 'completed_awaiting_release' ||
                  normStatus === 'released' ||
                  normStatus === 'completed' ||
                  job.escrowStatus === 'released';

                const isJobFinalized =
                  normStatus === 'released' ||
                  normStatus === 'completed' ||
                  normStatus === 'cancelled' ||
                  job.escrowStatus === 'released';

                const statusBadgeLabel =
                  normStatus === 'cancelled'
                    ? isUr
                      ? 'Mansookh'
                      : 'Cancelled'
                    : job.status === SERVICE_JOB_STATUS.RELEASED ||
                      normStatus === 'completed' ||
                      job.escrowStatus === 'released'
                    ? isUr
                      ? 'Mukammal Aur Paid'
                      : 'Completed & Released'
                    : job.status === SERVICE_JOB_STATUS.COMPLETED_AWAITING_RELEASE
                    ? isUr
                      ? 'Kaam Mukammal · Release Ka Intezar'
                      : 'Work Completed · Awaiting Customer Release'
                    : isAwaitingVerification
                    ? formatJobDisplayStatusLabel({ isAwaitingVerification: true }, language)
                    : isOfferAcceptedAwaitingPay
                    ? formatJobDisplayStatusLabel({ isOfferAcceptedAwaitingPayment: true }, language)
                    : job.status === SERVICE_JOB_STATUS.ESCROW_CONFIRMED
                    ? isUr
                      ? '20% Advance Mehfooz · Kaam Shuru Karein'
                      : '20% Advance Confirmed · Ready to Start'
                    : job.status === SERVICE_JOB_STATUS.IN_PROGRESS
                    ? formatJobDisplayStatusLabel({ status: 'in_progress' }, language)
                    : job.status === SERVICE_JOB_STATUS.DISPUTED
                    ? formatJobDisplayStatusLabel({ status: 'disputed' }, language)
                    : isEscrowConfirmed
                    ? formatJobDisplayStatusLabel({ status: 'escrow_confirmed', isEscrowActive: true }, language)
                    : formatJobDisplayStatusLabel({ isOfferAcceptedAwaitingPayment: true }, language);

                const isExpanded = Boolean(expandedJobIds[`my-${job.jobId}`]);
                const isHighlighted = highlightedConfirmedJobId === job.jobId;

                return (
                  <article
                    key={job.jobId}
                    id={`partner-confirmed-job-${job.jobId}`}
                    className={`rounded-2xl bg-[#0B0D13] p-3.5 sm:p-4 space-y-2.5 transition-all shadow-[0_6px_18px_rgba(16,185,129,0.05)] ${
                      isHighlighted
                        ? 'border-2 border-[#D4AF37] ring-2 ring-emerald-400/50 shadow-[0_0_28px_rgba(212,175,55,0.28)]'
                        : 'border border-emerald-500/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold mb-0.5">
                          <span className="text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-300">
                            {getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${
                              isEscrowConfirmed
                                ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-300'
                                : 'bg-amber-950/80 border-amber-400/50 text-amber-200'
                            }`}
                          >
                            {statusBadgeLabel}
                          </span>
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-white leading-snug">{job.issueTitle}</h3>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 mt-0.5">
                          <span className="font-semibold text-[#F4E4B0]">
                            {canViewPrivateContact
                              ? job.customerName || job.customerFullName || customerFirstName
                              : customerFirstName}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span>{formatAreaOptionLabel(job.lahoreArea, language)}</span>
                          {(job.preferredDate || job.preferredTime) && (
                            <>
                              <span className="text-slate-600">·</span>
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3 h-3 text-[#D4AF37] shrink-0" />
                                <span>
                                  {isJobCompleted && (isUr ? 'Muqarrar Waqt: ' : 'Scheduled: ')}
                                  {job.preferredDate
                                    ? formatPreferredDateDisplay(job.preferredDate, language)
                                    : ''}
                                  {job.preferredDate && job.preferredTime ? ' · ' : ''}
                                  {job.preferredTime
                                    ? formatPreferredTimeDisplay(job.preferredTime, language)
                                    : ''}
                                </span>
                              </span>
                            </>
                          )}
                        </div>
                        {isJobCompleted && (() => {
                          const completedIso =
                            job.releasedAt ||
                            job.completeOtpVerifiedAt ||
                            job.afterWorkUploadedAt ||
                            job.customerConfirmedAt ||
                            job.updatedAt;
                          const completedLabel = formatCompletedDateDisplay(completedIso, language);
                          if (!completedLabel) return null;
                          return (
                            <div className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-500/50 text-[11px] font-extrabold text-emerald-200 tabular-nums">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>
                                {isUr ? 'Mukammal Hua:' : 'Completed:'} {completedLabel}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                      <div className="text-right text-xs tabular-nums shrink-0">
                        <p className="font-extrabold text-white text-sm sm:text-base">
                          {formatPKR(split.grossAmount)}
                        </p>
                        <p className="text-emerald-400 font-bold text-[11px]">
                          80%: {formatPKR(split.partnerPayout)}
                        </p>
                      </div>
                    </div>

                    {!isJobCompleted && normStatus !== 'cancelled' && isAwaitingVerification && (
                      <div className="rounded-xl bg-amber-950/45 border border-amber-400/50 px-3 py-2 flex items-center gap-2 text-xs font-bold text-amber-200">
                        <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>{getPartnerAwaitingVerificationLabel(language)}</span>
                      </div>
                    )}

                    {split.grossAmount > 0 && (() => {
                      const isJobReleased =
                        job.status === 'released' || job.escrowStatus === 'released';
                      const myJobAdvState: 'pending' | 'submitted' | 'confirmed' =
                        isEscrowConfirmed
                          ? 'confirmed'
                          : isAwaitingVerification
                          ? 'submitted'
                          : 'pending';
                      const myJobLabels = getEscrowBreakdownLabels(language, myJobAdvState, 'partner', isJobReleased);
                      return (
                      <div className="rounded-xl bg-[#131620] border border-emerald-500/30 p-2.5 space-y-1 text-xs tabular-nums">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-300 font-semibold">{myJobLabels.totalRate}</span>
                          <span className="text-white font-extrabold">{formatPKR(adv.totalAmount)}</span>
                        </div>
                        <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                          <span className="text-[#F4E4B0] font-bold">
                            {myJobLabels.advanceTitle}
                            <span className="block text-[10px] font-normal text-slate-400">
                              {myJobLabels.advanceSub}
                            </span>
                          </span>
                          <span className="text-[#F4E4B0] font-extrabold shrink-0">
                            {formatPKR(adv.advance20Online)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                          <span className="text-emerald-300 font-bold">
                            {myJobLabels.afterWorkTitle}
                            <span className="block text-[10px] font-normal text-slate-400">
                              {myJobLabels.afterWorkSub}
                            </span>
                          </span>
                          <span className="text-emerald-400 font-extrabold shrink-0">
                            {formatPKR(adv.remaining80AfterWork)}
                          </span>
                        </div>
                      </div>
                      );
                    })()}

                    {/* Structured Job Card Action Rows */}
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      {/* Row 1: Chat, Call, WhatsApp (small, equal width) */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setChatJob(job)}
                          className="min-h-[34px] px-2 rounded-lg bg-[#131620] border border-[#D4AF37]/50 hover:bg-[#1A2030] text-[#F4E4B0] font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span>Chat</span>
                          {myJobUnread > 0 && (
                            <span className="px-1 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-extrabold leading-none tabular-nums">
                              {myJobUnread}
                            </span>
                          )}
                        </button>

                        {isEscrowConfirmed && privatePhone ? (
                          <>
                            <a
                              href={`tel:${privatePhone}`}
                              className="min-h-[34px] px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <Phone className="w-3.5 h-3.5 text-white shrink-0" />
                              <span>Call</span>
                            </a>
                            <a
                              href={`https://wa.me/${privatePhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Salam, I am your LahoreTask service partner for booking ${job.referenceCode}.`)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="min-h-[34px] px-2 rounded-lg bg-[#25D366] hover:bg-[#20ba5a] text-black font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5 text-black shrink-0" />
                              <span>WhatsApp</span>
                            </a>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled
                              aria-disabled="true"
                              className="min-h-[34px] px-2 rounded-lg bg-slate-200/80 text-slate-500 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-not-allowed"
                            >
                              <Phone className="w-3.5 h-3.5 shrink-0" />
                              <span>Call</span>
                            </button>
                            <button
                              type="button"
                              disabled
                              aria-disabled="true"
                              className="min-h-[34px] px-2 rounded-lg bg-slate-200/80 text-slate-500 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-not-allowed"
                            >
                              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>WhatsApp</span>
                            </button>
                          </>
                        )}
                      </div>

                      {/* Row 2: State-driven single full-width action button (Start Job OR Complete Job), or completed checklist under Awaiting Release */}
                      {isEscrowConfirmed && job.status !== 'disputed' && (
                        isJobCompleted ? (
                          normStatus === 'completed_awaiting_release' ? (
                            <div className="rounded-xl bg-[#131620] border border-emerald-500/30 p-2.5">
                              {renderCompletionChecklist(job)}
                            </div>
                          ) : null
                        ) : (() => {
                          const isJobInProgress = normStatus === 'in_progress';
                          return (
                            <div className="space-y-1.5">
                              {isJobInProgress && renderCompletionChecklist(job)}
                              {!isJobInProgress ? (
                                <button
                                  type="button"
                                  disabled={busyId === `${job.jobId}-start`}
                                  onClick={() => {
                                    clearJobFeedback(job.jobId);
                                    clearOtpError(job.jobId);
                                    setStartSheetJob(job);
                                  }}
                                  className="w-full min-h-[44px] px-3 rounded-xl font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-all bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-60"
                                >
                                  <Play className="w-4 h-4" />
                                  <span>{isUr ? 'Kaam Shuru Karein' : 'Start Job'}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyId === `${job.jobId}-complete`}
                                  onClick={() => {
                                    clearJobFeedback(job.jobId);
                                    clearOtpError(job.jobId);
                                    setCompleteSheetJob(job);
                                  }}
                                  className="w-full min-h-[44px] px-3 rounded-xl font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-all bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-60"
                                >
                                  <Check className="w-4 h-4" />
                                  <span>{isUr ? 'Kaam Mukammal' : 'Complete Job'}</span>
                                </button>
                              )}
                            </div>
                          );
                        })()
                      )}

                      {/* Partner Dispute / Support Button on In Progress / Completed jobs */}
                      {(job.status === 'in_progress' || isJobCompleted || job.status === 'disputed') && (
                        <a
                          href={buildOfficialWhatsappSupportUrl(
                            isUr
                              ? `Assalam o Alaikum LahoreTask Support, partner ko job ${job.referenceCode} (${job.jobId}) mein masla aa raha hai / madad chahiye.`
                              : `Hello LahoreTask Support, Partner needs dispute/support help for job ${job.referenceCode} (${job.jobId}).`
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full min-h-[38px] px-3 rounded-xl bg-amber-950/50 hover:bg-amber-900/60 border border-amber-500/45 text-amber-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span>{isUr ? 'Dispute / Support (Madad)' : 'Dispute / Support'}</span>
                        </a>
                      )}

                      {/* Row 3: Plain small text link for View / Hide Details */}
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            isExpanded
                              ? closeJobDetails(`my-${job.jobId}`)
                              : openJobDetails(`my-${job.jobId}`)
                          }
                          className="bg-transparent border-0 p-0 text-[11px] font-medium text-slate-400 hover:text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          <span>
                            {isExpanded
                              ? isUr
                                ? 'Chhupayein'
                                : 'Hide Details'
                              : isUr
                              ? 'Tafseel Dekhein'
                              : 'View Details'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {jobFeedbackByJob[job.jobId] && (
                      <div
                        role={jobFeedbackByJob[job.jobId].type === 'error' ? 'alert' : 'status'}
                        className={`rounded-xl px-3 py-2 text-xs font-semibold border flex flex-wrap items-center justify-between gap-2 ${
                          jobFeedbackByJob[job.jobId].type === 'error'
                            ? 'bg-red-950/75 border-red-500/60 text-red-100'
                            : 'bg-emerald-950/60 border-emerald-500/45 text-emerald-200'
                        }`}
                      >
                        <span>{jobFeedbackByJob[job.jobId].text}</span>
                        {jobFeedbackByJob[job.jobId].action === 'upload_after_photo' &&
                          !job.afterWorkPhotoUrl &&
                          renderInlineUploadAfterPhotoButton(job.jobId)}
                      </div>
                    )}

                    {/* Expandable Details (Description, Address, Voice Note, Photos, OTP, Quotes) */}
                    {isExpanded && (
                      <div className="space-y-3 pt-2 border-t border-white/10">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                          <button
                            type="button"
                            onClick={() => closeJobDetails(`my-${job.jobId}`)}
                            aria-label={isUr ? 'Wapas jayein' : 'Go back'}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-[#D4AF37]/45 hover:border-[#D4AF37] hover:bg-[#1A2030] text-[#F4E4B0] hover:text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                          >
                            <ArrowLeft className="w-4 h-4 shrink-0" />
                            <span>{isUr ? 'Wapas' : 'Back'}</span>
                          </button>
                          <span className="text-[11px] font-bold text-slate-400 truncate">
                            {job.referenceCode}
                          </span>
                        </div>
                        {job.issueDescription && (
                          <p className="text-xs text-slate-200 leading-relaxed">{job.issueDescription}</p>
                        )}
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {isUr
                            ? `20% Advance: ${formatPKR(adv.advance20Online)} · Kaam ke baad 80%: ${formatPKR(adv.remaining80AfterWork)}`
                            : `20% Advance: ${formatPKR(adv.advance20Online)} · 80% after work: ${formatPKR(adv.remaining80AfterWork)}`}
                        </p>
                        {canViewPrivateContact ? (
                          <div className="rounded-xl bg-[#131620] border border-emerald-500/35 p-3 space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-emerald-300 font-bold flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span>
                                  {isJobFinalized
                                    ? isUr
                                      ? 'Customer Rabta'
                                      : 'Customer Contact'
                                    : isUr
                                    ? '20% Advance Confirmed · Rabta Khul Gaya'
                                    : '20% Advance Paid · Contact Unlocked'}
                                </span>
                              </span>
                              {privatePhone && (
                                <a
                                  href={`tel:${privatePhone}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 font-extrabold hover:bg-emerald-900 transition-colors tabular-nums"
                                >
                                  <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  <span>{privatePhone}</span>
                                </a>
                              )}
                            </div>
                            {privateAddress && (
                              <p className="text-white font-semibold">
                                <span className="text-slate-400 font-normal">
                                  {isUr ? 'Poora Pata: ' : 'Full Address: '}
                                </span>
                                {privateAddress}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-amber-300 inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isAwaitingVerification
                                ? isUr
                                  ? 'Customer ne Transaction ID (TID) bhej diya hai. Admin tasdeeq ke baad mukammal pata aur number khulega.'
                                  : 'Customer has submitted the Transaction ID (TID). Full address and phone number will be shown after Admin verification.'
                                : isUr
                                ? `Customer se 20% advance (${formatPKR(adv.advance20Online)}) ka intezar hai — Admin tasdeeq ke baad mukammal pata aur number khulega.`
                                : `Waiting for customer's 20% advance (${formatPKR(adv.advance20Online)}) — full address and phone number will be shown after Admin verification.`}
                            </span>
                          </p>
                        )}

                        {job.voiceNoteUrl && (
                          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-2 flex items-center gap-2">
                            <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                            <audio controls src={job.voiceNoteUrl} className="w-full h-7" />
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
                                className="w-16 h-16 rounded-lg overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer group"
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
                      </div>
                    )}

                    {isEscrowConfirmed && (
                      <>
                        {isExpanded && (
                          <div className="space-y-2.5">

                    {/* Earnings Breakup on Completed Job */}
                    {(job.status === 'completed_awaiting_release' || job.status === 'released') && (
                      <div className="rounded-xl bg-gradient-to-r from-emerald-950/80 to-[#121622] border-2 border-emerald-500/50 p-4 space-y-2.5">
                        <div className="flex items-center justify-between border-b border-white/10 pb-2">
                          <span className="text-xs uppercase font-extrabold text-emerald-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            <span>{isUr ? 'Kamai Ka Hisaab' : 'Earnings Breakup'}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-900/60 text-emerald-200 text-[10px] font-extrabold">
                            {isUr ? 'Company 20% Advance' : 'Advance Paid to Company (20%)'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-lg bg-black/40 p-2">
                            <p className="text-[10px] text-slate-400 font-bold uppercase">
                              {isUr ? 'Kul' : 'Total'}
                            </p>
                            <p className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                              {formatPKR(split.grossAmount)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-emerald-950/90 border border-emerald-500/40 p-2">
                            <p className="text-[10px] text-emerald-300 font-bold uppercase">
                              {job.status === 'released' || job.escrowStatus === 'released'
                                ? isUr
                                  ? 'Cash Mil Gaya / Payment Clear (80%)'
                                  : 'Cash Received / Payment Cleared (80%)'
                                : isUr
                                ? 'Cash Customer Se Lena Hai (80%)'
                                : 'Collect Cash from Customer (80%)'}
                            </p>
                            <p className="text-sm sm:text-base font-extrabold text-emerald-300 tabular-nums mt-0.5">
                              {formatPKR(split.partnerPayout)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-black/40 p-2">
                            <p className="text-[10px] text-amber-300 font-bold uppercase">
                              {isUr ? 'Company 20% Advance' : 'Advance Paid to Company (20%)'}
                            </p>
                            <p className="text-sm sm:text-base font-extrabold text-[#E5C76B] tabular-nums mt-0.5">
                              {formatPKR(split.platformFee)}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Unified Start Job trigger opens Before Work Photo + Start OTP sheet */}
                    {!isJobCompleted && job.status !== 'disputed' && !job.startOtpVerifiedAt && job.status !== 'in_progress' && (
                      <div className="space-y-2 rounded-xl bg-[#131620] p-3">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] font-semibold">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              job.beforeWorkPhotoUrl || pendingBeforePreviewByJob[job.jobId]
                                ? 'text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {job.beforeWorkPhotoUrl || pendingBeforePreviewByJob[job.jobId] ? (
                              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Square className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{isUr ? 'Kaam Se Pehle Photo' : 'Before Work Photo'}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Square className="w-3.5 h-3.5 shrink-0" />
                            <span>{isUr ? 'Customer Start OTP' : 'Customer Start OTP'}</span>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            clearJobFeedback(job.jobId);
                            clearOtpError(job.jobId);
                            setStartSheetJob(job);
                          }}
                          className="w-full min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Play className="w-4 h-4" />
                          <span>{isUr ? 'Kaam Shuru Karein' : 'Start Job'}</span>
                        </button>
                      </div>
                    )}

                    {/* Before & After Photos */}
                    {(() => {
                      const beforePreview = job.beforeWorkPhotoUrl || pendingBeforePreviewByJob[job.jobId];
                      const afterPreview = job.afterWorkPhotoUrl || pendingAfterPreviewByJob[job.jobId];
                      const isUploadingBefore = busyId === `${job.jobId}-before`;
                      const isUploadingAfter = busyId === `${job.jobId}-after`;
                      const isJobInProgress = job.status === 'in_progress';

                      return (
                        <div className="space-y-2.5">
                          {(beforePreview || afterPreview) && (
                            <div className="flex flex-wrap gap-3">
                              {beforePreview && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightbox({
                                      url: beforePreview,
                                      caption: isUr ? 'Kaam Se Pehle Photo' : 'Before Work Photo',
                                    })
                                  }
                                  className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/45 cursor-pointer group"
                                >
                                  <img
                                    src={beforePreview}
                                    alt="Before work"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  {isUploadingBefore && (
                                    <span className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                      <Loader2 className="w-5 h-5 text-[#F4E4B0] animate-spin" />
                                    </span>
                                  )}
                                  <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[9px] font-bold text-[#F4E4B0] text-center py-0.5">
                                    {isUploadingBefore
                                      ? isUr
                                        ? 'Upload...'
                                        : 'Uploading...'
                                      : isUr
                                      ? 'Pehle'
                                      : 'Before'}
                                  </span>
                                </button>
                              )}
                              {afterPreview && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightbox({
                                      url: afterPreview,
                                      caption: isUr ? 'Kaam Ke Baad Photo' : 'After Work Photo',
                                    })
                                  }
                                  className="relative w-20 h-20 rounded-xl overflow-hidden border border-emerald-500/50 cursor-pointer group"
                                >
                                  <img
                                    src={afterPreview}
                                    alt="After work"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  {isUploadingAfter && (
                                    <span className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                      <Loader2 className="w-5 h-5 text-emerald-300 animate-spin" />
                                    </span>
                                  )}
                                  <span className="absolute bottom-0 inset-x-0 bg-emerald-950/90 text-[9px] font-bold text-emerald-300 text-center py-0.5">
                                    {isUploadingAfter
                                      ? isUr
                                        ? 'Upload...'
                                        : 'Uploading...'
                                      : isUr
                                      ? 'Baad'
                                      : 'After'}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}
                          {!isJobCompleted && (
                          <div className="flex flex-wrap items-center gap-3">
                            <label
                              className={`min-h-[38px] px-3.5 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 ${
                                isUploadingBefore ? 'opacity-60 cursor-wait' : 'cursor-pointer hover:border-[#D4AF37]'
                              }`}
                            >
                              {isUploadingBefore ? (
                                <Loader2 className="w-4 h-4 text-[#D4AF37] animate-spin" />
                              ) : (
                                <Camera className="w-4 h-4 text-[#D4AF37]" />
                              )}
                              <span>
                                {isUploadingBefore
                                  ? isUr
                                    ? 'Upload ho rahi hai...'
                                    : 'Uploading...'
                                  : isUr
                                  ? job.beforeWorkPhotoUrl
                                    ? 'Pehle Photo Badlein'
                                    : 'Kaam Se Pehle Photo'
                                  : job.beforeWorkPhotoUrl
                                  ? 'Replace Before Photo'
                                  : 'Upload Before Work Photo'}
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif,image/*"
                                disabled={isUploadingBefore}
                                className="sr-only"
                                onChange={(e) => {
                                  const inputEl = e.currentTarget;
                                  const f = inputEl.files?.[0];
                                  if (f) {
                                    void handlePhotoUpload(job.jobId, 'before', f, () => {
                                      inputEl.value = '';
                                    });
                                  } else {
                                    inputEl.value = '';
                                  }
                                }}
                              />
                            </label>

                            {isJobInProgress && (
                              <label
                                className={`min-h-[38px] px-3.5 py-2 rounded-xl bg-[#131620] border border-emerald-500/45 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5 ${
                                  isUploadingAfter ? 'opacity-60 cursor-wait' : 'cursor-pointer hover:border-emerald-400'
                                }`}
                              >
                                {isUploadingAfter ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Camera className="w-4 h-4" />
                                )}
                                <span>
                                  {isUploadingAfter
                                    ? isUr
                                      ? 'Upload ho rahi hai...'
                                      : 'Uploading...'
                                    : isUr
                                    ? job.afterWorkPhotoUrl
                                      ? 'Baad Photo Badlein'
                                      : 'Kaam Ke Baad Photo'
                                    : job.afterWorkPhotoUrl
                                    ? 'Replace After Photo'
                                    : 'Upload After Work Photo'}
                                </span>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif,image/*"
                                  disabled={isUploadingAfter}
                                  className="sr-only"
                                  onChange={(e) => {
                                    const inputEl = e.currentTarget;
                                    const f = inputEl.files?.[0];
                                    if (f) {
                                      void handlePhotoUpload(job.jobId, 'after', f, () => {
                                        inputEl.value = '';
                                      });
                                    } else {
                                      inputEl.value = '';
                                    }
                                  }}
                                />
                              </label>
                            )}
                          </div>
                          )}
                          {photoErrorByJob[job.jobId] && (
                            <div
                              role="alert"
                              className="rounded-lg px-3 py-2 text-xs font-semibold bg-red-950/75 border border-red-500/60 text-red-100"
                            >
                              {photoErrorByJob[job.jobId]}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Checklist shown ticked while awaiting customer release; hidden once finalized */}
                    {normStatus === 'completed_awaiting_release' && (
                      <div className="rounded-xl bg-[#131620] border border-emerald-500/35 p-3">
                        {renderCompletionChecklist(job)}
                      </div>
                    )}

                    {/* Unified Complete Job trigger opens the step-by-step bottom sheet */}
                    {normStatus === 'in_progress' && !isJobCompleted && (
                      <div className="space-y-2 rounded-xl bg-[#131620] p-3">
                        {renderCompletionChecklist(job)}
                        <button
                          type="button"
                          onClick={() => {
                            clearJobFeedback(job.jobId);
                            clearOtpError(job.jobId);
                            setCompleteSheetJob(job);
                          }}
                          className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isUr ? 'Kaam Mukammal' : 'Complete Job'}</span>
                        </button>
                      </div>
                    )}

                    {/* Rate locked after Confirmed */}
                    {isEscrowConfirmed && job.status !== 'released' && job.status !== 'cancelled' && (
                      <div className="rounded-xl bg-emerald-950/30 border border-emerald-500/35 p-3 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">
                          {isUr
                            ? 'Confirm hone ke baad rate lock ho jata hai — rate, 20% commission aur 80% payout tabdeel nahi ho sakte.'
                            : 'Rate locked after Confirmed — rate, 20% commission & 80% payout cannot be changed.'}
                        </span>
                        <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                          {isUr ? 'Tay Shuda Rate:' : 'Agreed Rate:'} {formatPKR(split.grossAmount)}
                        </span>
                      </div>
                    )}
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
          workerProfile={workerProfile}
          language={language}
          onClose={() => setChatJob(null)}
          onMessagesRead={(readJobId) => {
            setChatUnreadByJob((prev) => {
              const existing = prev[readJobId];
              if (!existing || existing.unreadCount === 0) return prev;
              return {
                ...prev,
                [readJobId]: { ...existing, unreadCount: 0 },
              };
            });
          }}
          onOfferSent={(sentJob, amount, offerId) => {
            setInfoMsg(isUr ? 'Offer bhej di gayi' : 'Offer sent');
            setMyBidsByJob((prev) => {
              const existing = prev[sentJob.jobId] || [];
              if (existing.some((b) => b.status === 'pending' || b.status === 'accepted')) {
                return prev;
              }
              const nowIso = new Date().toISOString();
              const optimisticBid: ServiceJobBid = {
                bidId: offerId,
                jobId: sentJob.jobId,
                partnerUid,
                partnerFirstName: (workerProfile?.name || 'Partner').split(' ')[0],
                partnerDisplayName: workerProfile?.name || 'Partner',
                partnerVerified: isVerified,
                partnerRating: 5,
                partnerReviewsCount: 0,
                bidAmount: amount,
                visitTime: `${workerProfile?.specialty || sentJob.subCategoryTitle} · ${workerProfile?.area || sentJob.lahoreArea}`,
                note: `Official Offer: Rs. ${amount.toLocaleString()}`,
                status: 'pending',
                createdAt: nowIso,
                updatedAt: nowIso,
              };
              return { ...prev, [sentJob.jobId]: [optimisticBid, ...existing] };
            });
          }}
        />
      )}

      <StartJobSheet
        job={
          startSheetJob
            ? {
                ...startSheetJob,
                ...(localJobOverrides[startSheetJob.jobId] || {}),
              }
            : null
        }
        language={language}
        initialDraft={startSheetJob ? startDraftByJob[startSheetJob.jobId] : undefined}
        onDraftChange={(jobId, draft) => {
          setStartDraftByJob((prev) => {
            if (!draft.photoUrl && !draft.otp) {
              const next = { ...prev };
              delete next[jobId];
              return next;
            }
            return { ...prev, [jobId]: draft };
          });
        }}
        onPartialSync={(jobId, patch) => {
          setLocalJobOverrides((prev) => ({
            ...prev,
            [jobId]: { ...(prev[jobId] || {}), ...patch },
          }));
          if (patch.beforeWorkPhotoUrl) {
            setPendingBeforePreviewByJob((prev) => ({
              ...prev,
              [jobId]: patch.beforeWorkPhotoUrl!,
            }));
          }
        }}
        onClose={() => setStartSheetJob(null)}
        onStarted={(jobId, patch) => {
          setLocalJobOverrides((prev) => ({
            ...prev,
            [jobId]: { ...prev[jobId], ...patch },
          }));
          setStartDraftByJob((prev) => {
            const next = { ...prev };
            delete next[jobId];
            return next;
          });
          if (patch.beforeWorkPhotoUrl) {
            setPendingBeforePreviewByJob((prev) => ({
              ...prev,
              [jobId]: patch.beforeWorkPhotoUrl!,
            }));
          }
          clearJobFeedback(jobId);
          clearOtpError(jobId);
          setJobFeedback(
            jobId,
            'info',
            isUr
              ? 'Start OTP verify ho gaya! Kaam shuru ho gaya hai.'
              : 'Start Job OTP verified! Job marked In Progress.'
          );
          setInfoMsg(isUr ? 'Kaam shuru ho gaya!' : 'Job marked In Progress!');
          setStartSheetJob(null);
        }}
      />

      <CompleteJobSheet
        job={
          completeSheetJob
            ? {
                ...completeSheetJob,
                ...(localJobOverrides[completeSheetJob.jobId] || {}),
              }
            : null
        }
        language={language}
        initialDraft={completeSheetJob ? completeDraftByJob[completeSheetJob.jobId] : undefined}
        onDraftChange={(jobId, draft) => {
          setCompleteDraftByJob((prev) => {
            if (!draft.photoUrl && !draft.otp && !draft.otpVerified) {
              const next = { ...prev };
              delete next[jobId];
              return next;
            }
            return { ...prev, [jobId]: draft };
          });
        }}
        onPartialSync={(jobId, patch) => {
          setLocalJobOverrides((prev) => ({
            ...prev,
            [jobId]: { ...(prev[jobId] || {}), ...patch },
          }));
          if (patch.afterWorkPhotoUrl) {
            setPendingAfterPreviewByJob((prev) => ({
              ...prev,
              [jobId]: patch.afterWorkPhotoUrl!,
            }));
          }
        }}
        onClose={() => setCompleteSheetJob(null)}
        onCompleted={(jobId, { patch, split: cSplit }) => {
          setLocalJobOverrides((prev) => ({
            ...prev,
            [jobId]: { ...prev[jobId], ...patch },
          }));
          setCompleteDraftByJob((prev) => {
            const next = { ...prev };
            delete next[jobId];
            return next;
          });
          if (patch.afterWorkPhotoUrl) {
            setPendingAfterPreviewByJob((prev) => ({
              ...prev,
              [jobId]: patch.afterWorkPhotoUrl!,
            }));
          }
          clearJobFeedback(jobId);
          clearOtpError(jobId);
          setJobFeedback(
            jobId,
            'info',
            isUr
              ? `Kaam mukammal! Kul: ${formatPKR(cSplit.totalAmount)} | Cash Customer Se Lena Hai (80%): ${formatPKR(cSplit.partnerPayout)} | Company 20% Advance: ${formatPKR(cSplit.platformFee)}`
              : `Job Completed! Total: ${formatPKR(cSplit.totalAmount)} | Collect Cash from Customer (80%): ${formatPKR(cSplit.partnerPayout)} | Advance Paid to Company (20%): ${formatPKR(cSplit.platformFee)}`
          );
          setInfoMsg(isUr ? 'Kaam mukammal ho gaya!' : 'Job completed!');
          setCompleteSheetJob(null);
        }}
      />

      <PhotoLightboxModal
        imageUrl={lightbox?.url || null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />
    </section>
  );
};

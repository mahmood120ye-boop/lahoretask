import { BookingRecord, LanguageMode } from '../types';
import { ServiceJobRequest } from '../types/jobs';
import {
  computeHandymanEscrowAdvance,
  getJobCategoryDisplayName,
  isPendingFixedBookingExpired,
  isPendingServiceJobExpired,
} from './handymanAutoDetect';
import { isJobEscrowConfirmed } from '../services/jobsService';
import {
  compareWorkerConfirmedUpcomingJobs,
  getFixedBookingLastActivityMs,
  getScheduledStartMs,
} from './bookingSorting';
import { doesJobMatchWorker, isCompletedServiceJob } from './workerMatching';

export interface WorkerIdentityContext {
  uid?: string | null;
  phone?: string | null;
  name?: string | null;
  email?: string | null;
}

export type SmartWorkerTab = 'new_tasks' | 'my_bids' | 'my_jobs' | 'completed';

export interface WorkerActionBannerData {
  count: number;
  inProgressCount: number;
  confirmedOnlyCount: number;
  source: 'service' | 'fixed';
  jobId: string;
  referenceCode: string;
  categoryLabel: string;
  cashToCollectRs: number;
  needsStartOtp: boolean;
  isInProgress: boolean;
  message: string;
  actionLabel: string;
}

export function doesServiceJobNeedStartOtp(job: ServiceJobRequest): boolean {
  if (!isJobEscrowConfirmed(job)) return false;
  if (isCompletedServiceJob(job.status)) return false;
  if (isPendingServiceJobExpired(job)) return false;
  if (job.status === 'cancelled' || job.status === 'disputed') return false;
  return !job.startOtpVerifiedAt;
}

function getWorkerConfirmedPriorityRank(job: ServiceJobRequest): number {
  if (job.status === 'in_progress') return 0;
  if (doesServiceJobNeedStartOtp(job)) return 1;
  return 2;
}

export function getActiveConfirmedServiceJobs(
  jobs: ServiceJobRequest[]
): ServiceJobRequest[] {
  return jobs
    .filter(
      (j) =>
        isJobEscrowConfirmed(j) &&
        !isCompletedServiceJob(j.status) &&
        j.status !== 'cancelled' &&
        j.status !== 'disputed' &&
        !isPendingServiceJobExpired(j)
    )
    .sort((a, b) => {
      const rankDiff =
        getWorkerConfirmedPriorityRank(a) - getWorkerConfirmedPriorityRank(b);
      if (rankDiff !== 0) return rankDiff;
      return compareWorkerConfirmedUpcomingJobs(a, b);
    });
}

export function getActiveConfirmedFixedBookings(
  bookings: BookingRecord[]
): BookingRecord[] {
  return bookings
    .filter(
      (b) =>
        b.status === 'Upcoming' &&
        b.workerProgress !== 'Job Completed' &&
        !isPendingFixedBookingExpired(b)
    )
    .sort((a, b) => {
      const schedDiff =
        getScheduledStartMs(a.date, a.timeSlot, a.createdAt) -
        getScheduledStartMs(b.date, b.timeSlot, b.createdAt);
      if (schedDiff !== 0) return schedDiff;
      return getFixedBookingLastActivityMs(b) - getFixedBookingLastActivityMs(a);
    });
}

export function chooseSmartWorkerDefaultTab(params: {
  confirmedJobs: ServiceJobRequest[];
  fixedActiveBookings: BookingRecord[];
  newPendingCount: number;
}): SmartWorkerTab {
  const { confirmedJobs, fixedActiveBookings, newPendingCount } = params;
  const hasConfirmedNeedingStartOtp = confirmedJobs.some((j) =>
    doesServiceJobNeedStartOtp(j)
  );
  const hasInProgress = confirmedJobs.some((j) => j.status === 'in_progress');
  const hasActiveFixedUpcoming = getActiveConfirmedFixedBookings(fixedActiveBookings).length > 0;

  if (hasInProgress || hasConfirmedNeedingStartOtp || hasActiveFixedUpcoming) {
    return 'my_jobs';
  }
  if (newPendingCount > 0) {
    return 'new_tasks';
  }
  return 'my_jobs';
}

function buildRemainingJobsSuffix(params: {
  remainingInProgress: number;
  remainingConfirmed: number;
  isUr: boolean;
}): string {
  const { remainingInProgress, remainingConfirmed, isUr } = params;
  const totalRemaining = remainingInProgress + remainingConfirmed;
  if (totalRemaining <= 0) return '';
  if (remainingInProgress === 0) {
    return isUr
      ? ` ${remainingConfirmed} mazeed confirm kaam.`
      : ` ${remainingConfirmed} more confirmed job${remainingConfirmed === 1 ? '' : 's'}.`;
  }
  if (remainingConfirmed === 0) {
    return isUr
      ? ` ${remainingInProgress} mazeed jaari kaam.`
      : ` ${remainingInProgress} more in-progress job${remainingInProgress === 1 ? '' : 's'}.`;
  }
  return isUr
    ? ` ${remainingInProgress} jaari aur ${remainingConfirmed} confirm kaam.`
    : ` ${remainingInProgress} more in progress, ${remainingConfirmed} confirmed.`;
}

export function buildWorkerActionBanner(params: {
  confirmedServiceJobs: ServiceJobRequest[];
  fixedActiveBookings: BookingRecord[];
  language: LanguageMode;
}): WorkerActionBannerData | null {
  const { confirmedServiceJobs, fixedActiveBookings, language } = params;
  const isUr = language === 'ur';
  const activeServiceJobs = getActiveConfirmedServiceJobs(confirmedServiceJobs);
  const activeFixed = getActiveConfirmedFixedBookings(fixedActiveBookings);
  const totalCount = activeServiceJobs.length + activeFixed.length;
  if (totalCount === 0) return null;

  const serviceInProgressCount = activeServiceJobs.filter(
    (j) => j.status === 'in_progress'
  ).length;
  const fixedInProgressCount = activeFixed.filter(
    (b) => b.workerProgress === 'Started Work' || b.workerProgress === 'On the Way'
  ).length;
  const inProgressCount = serviceInProgressCount + fixedInProgressCount;
  const confirmedOnlyCount = Math.max(0, totalCount - inProgressCount);

  if (activeServiceJobs.length > 0) {
    const top = activeServiceJobs[0];
    const isTopInProgress = top.status === 'in_progress';
    const refCode = top.referenceCode || top.jobId;
    const categoryLabel = getJobCategoryDisplayName(
      top.subCategoryId,
      top.subCategoryTitle,
      isUr
    );
    const totalAmt = top.agreedAmount || top.partnerRate || top.baseBidAmount || 0;
    const adv = computeHandymanEscrowAdvance(totalAmt);
    const cashRs = adv.remaining80AfterWork;
    const cashText = cashRs > 0 ? `Rs. ${cashRs.toLocaleString('en-PK')}` : '';

    const remainingInProgress = Math.max(0, inProgressCount - (isTopInProgress ? 1 : 0));
    const remainingConfirmed = Math.max(0, confirmedOnlyCount - (isTopInProgress ? 0 : 1));
    const suffix = buildRemainingJobsSuffix({
      remainingInProgress,
      remainingConfirmed,
      isUr,
    });

    const leadEn = isTopInProgress
      ? cashText
        ? `In Progress ${refCode}, ${cashText} cash to collect.`
        : `In Progress ${refCode}, ${categoryLabel}.`
      : cashText
      ? `Next job ${refCode}, ${cashText} cash to collect.`
      : `Next job ${refCode}, ${categoryLabel}.`;

    const leadUr = isTopInProgress
      ? cashText
        ? `Kaam Jaari ${refCode}, ${cashText} cash lena hai.`
        : `Kaam Jaari ${refCode}, ${categoryLabel}.`
      : cashText
      ? `Agla kaam ${refCode}, ${cashText} cash lena hai.`
      : `Agla kaam ${refCode}, ${categoryLabel}.`;

    return {
      count: totalCount,
      inProgressCount,
      confirmedOnlyCount,
      source: 'service',
      jobId: top.jobId,
      referenceCode: refCode,
      categoryLabel,
      cashToCollectRs: cashRs,
      needsStartOtp: doesServiceJobNeedStartOtp(top),
      isInProgress: isTopInProgress,
      message: `${isUr ? leadUr : leadEn}${suffix}`,
      actionLabel: isUr ? 'Dekhein' : 'View',
    };
  }

  const topFixed = activeFixed[0];
  const isTopFixedInProgress =
    topFixed.workerProgress === 'Started Work' || topFixed.workerProgress === 'On the Way';
  const refCode = topFixed.referenceCode || topFixed.id;
  const categoryLabel = topFixed.categoryName || topFixed.serviceName || 'Service';
  const total = Math.max(0, Number(topFixed.price) || 0);
  const workerShare = Math.max(0, total - Math.round(total * 0.2));
  const cashText = workerShare > 0 ? `Rs. ${workerShare.toLocaleString('en-PK')}` : '';

  const remainingInProgress = Math.max(0, inProgressCount - (isTopFixedInProgress ? 1 : 0));
  const remainingConfirmed = Math.max(0, confirmedOnlyCount - (isTopFixedInProgress ? 0 : 1));
  const suffix = buildRemainingJobsSuffix({
    remainingInProgress,
    remainingConfirmed,
    isUr,
  });

  const leadEn = isTopFixedInProgress
    ? cashText
      ? `In Progress ${refCode}, ${cashText} cash to collect.`
      : `In Progress ${refCode}, ${categoryLabel}.`
    : cashText
    ? `Next job ${refCode}, ${cashText} cash to collect.`
    : `Next job ${refCode}, ${categoryLabel}.`;

  const leadUr = isTopFixedInProgress
    ? cashText
      ? `Kaam Jaari ${refCode}, ${cashText} cash lena hai.`
      : `Kaam Jaari ${refCode}, ${categoryLabel}.`
    : cashText
    ? `Agla kaam ${refCode}, ${cashText} cash lena hai.`
    : `Agla kaam ${refCode}, ${categoryLabel}.`;

  return {
    count: totalCount,
    inProgressCount,
    confirmedOnlyCount,
    source: 'fixed',
    jobId: topFixed.id,
    referenceCode: refCode,
    categoryLabel,
    cashToCollectRs: workerShare,
    needsStartOtp: false,
    isInProgress: isTopFixedInProgress,
    message: `${isUr ? leadUr : leadEn}${suffix}`,
    actionLabel: isUr ? 'Dekhein' : 'View',
  };
}

export function computeWorkerNavActionCount(params: {
  partnerAcceptedJobs: ServiceJobRequest[];
  workerBookings: BookingRecord[];
  workerMatchCtx: WorkerIdentityContext;
}): number {
  const { partnerAcceptedJobs, workerBookings, workerMatchCtx } = params;
  const seenRefs = new Set<string>();
  let serviceCount = 0;

  partnerAcceptedJobs.forEach((job) => {
    if (!doesJobMatchWorker(job, workerMatchCtx)) return;
    if (!isJobEscrowConfirmed(job) || isCompletedServiceJob(job.status)) return;
    if (job.status === 'cancelled' || job.status === 'disputed') return;
    if (isPendingServiceJobExpired(job)) return;
    const key = job.referenceCode || job.jobId;
    if (seenRefs.has(key)) return;
    seenRefs.add(key);
    serviceCount += 1;
  });

  const fixedCount = workerBookings.filter(
    (b) =>
      doesJobMatchWorker(b, workerMatchCtx) &&
      b.status === 'Upcoming' &&
      b.workerProgress !== 'Job Completed' &&
      !isPendingFixedBookingExpired(b)
  ).length;

  return serviceCount + fixedCount;
}

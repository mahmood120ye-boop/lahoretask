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
  source: 'service' | 'fixed';
  jobId: string;
  referenceCode: string;
  categoryLabel: string;
  cashToCollectRs: number;
  needsStartOtp: boolean;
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
      const aNeedsOtp = doesServiceJobNeedStartOtp(a) ? 0 : 1;
      const bNeedsOtp = doesServiceJobNeedStartOtp(b) ? 0 : 1;
      if (aNeedsOtp !== bNeedsOtp) return aNeedsOtp - bNeedsOtp;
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
  const hasActiveFixedUpcoming = getActiveConfirmedFixedBookings(fixedActiveBookings).length > 0;

  if (hasConfirmedNeedingStartOtp || hasActiveFixedUpcoming) {
    return 'my_jobs';
  }
  if (newPendingCount > 0) {
    return 'new_tasks';
  }
  return 'my_jobs';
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

  if (activeServiceJobs.length > 0) {
    const top = activeServiceJobs[0];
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
    const countLabelEn = totalCount === 1 ? '1 Confirmed job' : `${totalCount} Confirmed jobs`;
    const countLabelUr = `${totalCount} Confirm Kaam`;
    const message = isUr
      ? cashText
        ? `${countLabelUr}: ${refCode}, ${categoryLabel}, ${cashText} cash lena hai`
        : `${countLabelUr}: ${refCode}, ${categoryLabel}`
      : cashText
      ? `${countLabelEn}: ${refCode}, ${categoryLabel}, ${cashText} cash to collect`
      : `${countLabelEn}: ${refCode}, ${categoryLabel}`;

    return {
      count: totalCount,
      source: 'service',
      jobId: top.jobId,
      referenceCode: refCode,
      categoryLabel,
      cashToCollectRs: cashRs,
      needsStartOtp: doesServiceJobNeedStartOtp(top),
      message,
      actionLabel: isUr ? 'Dekhein' : 'View',
    };
  }

  const topFixed = activeFixed[0];
  const refCode = topFixed.referenceCode || topFixed.id;
  const categoryLabel = topFixed.categoryName || topFixed.serviceName || 'Service';
  const total = Math.max(0, Number(topFixed.price) || 0);
  const workerShare = Math.max(0, total - Math.round(total * 0.2));
  const cashText = workerShare > 0 ? `Rs. ${workerShare.toLocaleString('en-PK')}` : '';
  const countLabelEn = totalCount === 1 ? '1 Confirmed job' : `${totalCount} Confirmed jobs`;
  const countLabelUr = `${totalCount} Confirm Kaam`;
  const message = isUr
    ? cashText
      ? `${countLabelUr}: ${refCode}, ${categoryLabel}, ${cashText} cash lena hai`
      : `${countLabelUr}: ${refCode}, ${categoryLabel}`
    : cashText
    ? `${countLabelEn}: ${refCode}, ${categoryLabel}, ${cashText} cash to collect`
    : `${countLabelEn}: ${refCode}, ${categoryLabel}`;

  return {
    count: totalCount,
    source: 'fixed',
    jobId: topFixed.id,
    referenceCode: refCode,
    categoryLabel,
    cashToCollectRs: workerShare,
    needsStartOtp: false,
    message,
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

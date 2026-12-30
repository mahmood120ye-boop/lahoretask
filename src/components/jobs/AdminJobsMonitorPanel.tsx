import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FastForward,
  MessageCircle,
  Mic,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import { extractFirestoreErrorMessage } from '../../firebase';
import {
  adminDeleteServiceJob,
  adminResolveJobEscrow,
  adminSimulate24hElapsedForJob,
  adminVerifyJobEscrowPayment,
  fetchEscrowDetails,
  subscribeAllServiceJobsForAdmin,
  subscribeBidsForJob,
  subscribeRevisedQuotes,
} from '../../services/jobsService';
import {
  buildAdminWorkerWhatsappAlertUrl,
  WHATSAPP_BUSINESS_API_ENABLED,
} from '../../services/taskNotificationService';
import { WorkerProfile } from '../../types';
import {
  isWorkerProfileApproved,
  ServiceJobBid,
  ServiceJobEscrowDetails,
  ServiceJobRequest,
  ServiceJobRevisedQuote,
} from '../../types/jobs';
import { computeServiceCommissionSplit } from '../../utils/commission';
import {
  computeHandymanEscrowAdvance,
  doesWorkerSkillMatchJob,
  formatTimeAgo,
} from '../../utils/handymanAutoDetect';
import { formatPkDateTime } from '../../utils/i18n';

interface AdminJobsMonitorPanelProps {
  workers?: WorkerProfile[];
}

export const AdminJobsMonitorPanel: React.FC<AdminJobsMonitorPanelProps> = ({
  workers = [],
}) => {
  const [jobs, setJobs] = useState<ServiceJobRequest[]>([]);
  const [bidsByJob, setBidsByJob] = useState<Record<string, ServiceJobBid[]>>({});
  const [quotesByJob, setQuotesByJob] = useState<Record<string, ServiceJobRevisedQuote[]>>({});
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const [noteByJob, setNoteByJob] = useState<Record<string, string>>({});
  const [selectedWorkerByJob, setSelectedWorkerByJob] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    const unsub = subscribeAllServiceJobsForAdmin(setJobs, (err) => {
      setFeedback(`Could not load service jobs: ${err.message}`);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    jobs.forEach((job) => {
      unsubs.push(
        subscribeBidsForJob(job.jobId, (bids) => {
          setBidsByJob((prev) => ({ ...prev, [job.jobId]: bids }));
        })
      );
      unsubs.push(
        subscribeRevisedQuotes(job.jobId, (quotes) => {
          setQuotesByJob((prev) => ({ ...prev, [job.jobId]: quotes }));
        })
      );
      if (!escrowDetailsByJob[job.jobId]) {
        void fetchEscrowDetails(job.jobId).then((details) => {
          if (details) {
            setEscrowDetailsByJob((prev) => ({ ...prev, [job.jobId]: details }));
          }
        });
      }
    });
    return () => unsubs.forEach((u) => u());
  }, [jobs, escrowDetailsByJob]);

  const activeWorkers = workers.filter((w) => isWorkerProfileApproved(w));

  const totalEscrowHeld = jobs
    .filter((j) => j.escrowStatus === 'held_in_escrow' || j.escrowStatus === 'disputed')
    .reduce((sum, j) => sum + (j.escrowAdvanceAmount || computeHandymanEscrowAdvance(j.agreedAmount || 0).advance20Online), 0);
  const totalFeeEarned = jobs
    .filter((j) => j.escrowStatus === 'released')
    .reduce((sum, j) => sum + (j.platformFeeAmount || 0), 0);
  const disputedCount = jobs.filter((j) => j.status === 'disputed').length;

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-4">
          <span className="text-xs text-slate-400">Total Bidding Jobs</span>
          <p className="text-2xl font-extrabold text-white tabular-nums mt-1">{jobs.length}</p>
        </div>
        <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 p-4">
          <span className="text-xs text-[#F4E4B0]">20% Escrow Held</span>
          <p className="text-2xl font-extrabold text-[#D4AF37] tabular-nums mt-1">
            {formatPKR(totalEscrowHeld)}
          </p>
        </div>
        <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/35 p-4">
          <span className="text-xs text-emerald-300">20% Fee Earned</span>
          <p className="text-2xl font-extrabold text-emerald-400 tabular-nums mt-1">
            {formatPKR(totalFeeEarned)}
          </p>
        </div>
        <div className="rounded-2xl bg-[#0B0D13] border border-red-500/35 p-4">
          <span className="text-xs text-red-300">Open Disputes</span>
          <p className="text-2xl font-extrabold text-red-400 tabular-nums mt-1">{disputedCount}</p>
        </div>
      </div>

      {!WHATSAPP_BUSINESS_API_ENABLED && (
        <div className="rounded-xl bg-[#131620] border border-emerald-500/35 px-4 py-2.5 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Zero-Cost Mode Active: Click <strong>&ldquo;Worker Ko WhatsApp Karo&rdquo;</strong> on any new task to send area, problem &amp; app link manually (customer phone is never included).
          </span>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-8 text-center text-xs text-slate-400">
          No Handyman bidding jobs posted yet.
        </div>
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => {
            const bids = bidsByJob[job.jobId] || [];
            const quotes = quotesByJob[job.jobId] || [];
            const split = computeServiceCommissionSplit(job.agreedAmount || job.baseBidAmount || 0);
            const adv = computeHandymanEscrowAdvance(job.agreedAmount || job.baseBidAmount || 0);
            const autoElapsed =
              job.autoReleaseAt && Date.now() >= new Date(job.autoReleaseAt).getTime();

            const matchedWorkers = activeWorkers.filter((w) =>
              doesWorkerSkillMatchJob(w.specialty, job.subCategoryId, job.categoryId)
            );
            const workerOptions = matchedWorkers.length > 0 ? matchedWorkers : activeWorkers;
            const pickedWorkerUid = selectedWorkerByJob[job.jobId] || workerOptions[0]?.uid || '';
            const pickedWorker = workerOptions.find((w) => w.uid === pickedWorkerUid);
            const waAlertUrl = buildAdminWorkerWhatsappAlertUrl({
              job,
              workerPhone: pickedWorker?.phone,
            });

            return (
              <article
                key={job.jobId}
                className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-5 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[#D4AF37]">
                      {job.referenceCode} · {job.subCategoryTitle} · {job.lahoreArea} ·{' '}
                      {formatTimeAgo(job.createdAt, false)}
                    </p>
                    <h3 className="text-base font-bold text-white">{job.issueTitle}</h3>
                    <p className="text-[#F4E4B0] font-semibold mt-0.5">
                      <span className="text-slate-400 font-normal">Customer: </span>
                      {job.customerName || job.customerFirstName || 'Customer'}
                    </p>
                    <p className="text-slate-300 mt-0.5">{job.issueDescription}</p>
                    {(escrowDetailsByJob[job.jobId]?.fullAddress ||
                      escrowDetailsByJob[job.jobId]?.address ||
                      job.fullAddress ||
                      job.address) && (
                      <p className="text-emerald-200 mt-1 break-words">
                        <span className="font-bold text-slate-300">Address (Admin only): </span>
                        {escrowDetailsByJob[job.jobId]?.fullAddress ||
                          escrowDetailsByJob[job.jobId]?.address ||
                          job.fullAddress ||
                          job.address}
                        {escrowDetailsByJob[job.jobId]?.customerPhone
                          ? ` · Phone: ${escrowDetailsByJob[job.jobId]?.customerPhone}`
                          : ''}
                      </p>
                    )}
                    <p className="text-slate-400 mt-1">
                      Bids: {bids.length} · Revised Quotes: {quotes.length} · Start OTP:{' '}
                      <span className={job.startOtpVerifiedAt ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                        {job.startOtpVerifiedAt ? 'Verified' : 'Pending'}
                      </span>{' '}
                      · Complete OTP:{' '}
                      <span className={job.completeOtpVerifiedAt ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                        {job.completeOtpVerifiedAt ? 'Verified' : 'Pending'}
                      </span>
                    </p>
                  </div>
                  <div className="text-right space-y-0.5 tabular-nums shrink-0">
                    <span className="px-2 py-0.5 rounded bg-[#131620] text-[#F4E4B0] font-bold uppercase text-[10px]">
                      {job.status.replace(/_/g, ' ')}
                    </span>
                    <p className="text-white font-bold">Agreed: {formatPKR(split.grossAmount)}</p>
                    <p className="text-[#F4E4B0]">
                      20% Escrow: {formatPKR(adv.advance20Online)} · 80% After: {formatPKR(adv.remaining80AfterWork)}
                    </p>
                    <p className="text-emerald-400">
                      Partner 80%: {formatPKR(split.partnerPayout)} · Fee 20%: {formatPKR(split.platformFee)}
                    </p>
                  </div>
                </div>

                {/* Voice Note Player for Admin Review */}
                {job.voiceNoteUrl && (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-2.5 flex flex-wrap items-center gap-2">
                    <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <span className="font-bold text-[#F4E4B0]">Voice Note</span>
                    <audio controls src={job.voiceNoteUrl} className="flex-1 min-w-[180px] h-8" />
                  </div>
                )}

                {/* Free Manual WhatsApp Alert to Matched Worker (NEVER includes customer phone) */}
                <div className="rounded-xl bg-[#131620] border border-emerald-500/35 p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                    <span className="font-bold text-emerald-300">Alert Worker (Free):</span>
                    {workerOptions.length > 0 ? (
                      <select
                        value={pickedWorkerUid}
                        onChange={(e) =>
                          setSelectedWorkerByJob((prev) => ({
                            ...prev,
                            [job.jobId]: e.target.value,
                          }))
                        }
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white max-w-full"
                      >
                        {workerOptions.map((w) => (
                          <option key={w.uid} value={w.uid}>
                            {w.name} ({w.area || 'Lahore'} · {w.specialty || 'Handyman'})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-slate-400">Open WhatsApp &amp; pick worker manually</span>
                    )}
                  </div>
                  <a
                    href={waAlertUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Worker Ko WhatsApp Karo</span>
                  </a>
                </div>

                {/* Before / After Photos */}
                {(job.beforeWorkPhotoUrl || job.afterWorkPhotoUrl) && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {job.beforeWorkPhotoUrl && (
                      <a href={job.beforeWorkPhotoUrl} target="_blank" rel="noreferrer" className="block">
                        <span className="block text-[10px] text-slate-400 mb-0.5">Before Photo</span>
                        <img
                          src={job.beforeWorkPhotoUrl}
                          alt="Before"
                          className="w-full h-24 rounded-lg object-cover border border-white/15"
                        />
                      </a>
                    )}
                    {job.afterWorkPhotoUrl && (
                      <a href={job.afterWorkPhotoUrl} target="_blank" rel="noreferrer" className="block">
                        <span className="block text-[10px] text-emerald-300 mb-0.5">After Photo</span>
                        <img
                          src={job.afterWorkPhotoUrl}
                          alt="After"
                          className="w-full h-24 rounded-lg object-cover border border-emerald-500/40"
                        />
                      </a>
                    )}
                  </div>
                )}

                {job.disputeReason && (
                  <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-3 text-red-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>Dispute:</strong> {job.disputeReason}
                    </span>
                  </div>
                )}

                {/* 20% Escrow Payment Verification (Admin Only) */}
                {job.escrowStatus === 'awaiting_verification' && (
                  <div className="rounded-xl bg-amber-950/40 border border-[#D4AF37]/55 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs">
                      <p className="font-extrabold text-[#F4E4B0] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>20% Escrow Payment Awaiting Verification</span>
                      </p>
                      <p className="text-white font-semibold tabular-nums">
                        <span className="text-slate-400 font-normal">Customer: </span>
                        {job.customerName || job.customerFullName || job.customerFirstName || 'Customer'}
                        {' · '}
                        <span className="text-sky-300">
                          {escrowDetailsByJob[job.jobId]?.customerPhone || job.customerPhone || job.phone || '—'}
                        </span>
                      </p>
                      <p className="text-emerald-300 font-semibold">
                        <span className="text-slate-400 font-normal">Partner: </span>
                        {job.acceptedPartnerName || job.workerName || job.partnerName || 'Not assigned'}
                      </p>
                      <p className="text-slate-200 tabular-nums">
                        Method: <strong>{job.paymentMethod || 'JazzCash / EasyPaisa'}</strong> · TXN ID:{' '}
                        <strong className="text-[#F4E4B0]">{job.escrowTransactionId || '—'}</strong> · Amount:{' '}
                        <strong className="text-emerald-300">
                          {formatPKR(job.escrowAdvanceAmount || adv.advance20Online)}
                        </strong>
                      </p>
                      {job.escrowPaidAt && (
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          Submitted: {formatPkDateTime(job.escrowPaidAt)}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyId === job.jobId}
                      onClick={async () => {
                        setBusyId(job.jobId);
                        try {
                          await adminVerifyJobEscrowPayment(job);
                          setFeedback(
                            `Payment verified for ${job.referenceCode}. escrowStatus is now held_in_escrow and assigned partner can view address & phone.`
                          );
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="min-h-[38px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Verify Payment &amp; Confirm</span>
                    </button>
                  </div>
                )}

                {/* 24h Auto-Release & Dispute Controls */}
                {(job.status === 'completed_awaiting_release' || job.status === 'disputed') && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    <input
                      type="text"
                      placeholder="Admin resolution note..."
                      value={noteByJob[job.jobId] || ''}
                      onChange={(e) =>
                        setNoteByJob((prev) => ({ ...prev, [job.jobId]: e.target.value }))
                      }
                      className="flex-1 min-w-[180px] min-h-[36px] px-3 rounded-lg bg-[#131620] border border-white/15 text-xs text-white"
                    />
                    {job.status === 'completed_awaiting_release' && !autoElapsed && (
                      <button
                        type="button"
                        disabled={busyId === job.jobId}
                        onClick={async () => {
                          setBusyId(job.jobId);
                          await adminSimulate24hElapsedForJob(job.jobId);
                          setFeedback(`QA: Simulated 24h elapsed for ${job.referenceCode}.`);
                          setBusyId(null);
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-amber-500/20 border border-amber-400/45 text-amber-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                        <span>QA: Sim 24h</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === job.jobId}
                      onClick={async () => {
                        setBusyId(job.jobId);
                        await adminResolveJobEscrow(
                          job,
                          'release_to_partner',
                          noteByJob[job.jobId] ||
                            (autoElapsed ? '24h Auto-Release executed.' : 'Released by Admin.')
                        );
                        setFeedback(`Escrow released (80% Partner / 20% Fee) for ${job.referenceCode}.`);
                        setBusyId(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Release 80%</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === job.jobId}
                      onClick={async () => {
                        setBusyId(job.jobId);
                        await adminResolveJobEscrow(
                          job,
                          'refund_to_customer',
                          noteByJob[job.jobId] || 'Refunded to customer by Admin.'
                        );
                        setFeedback(`Escrow refunded to customer for ${job.referenceCode}.`);
                        setBusyId(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-red-600/80 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Refund Customer</span>
                    </button>
                    {job.autoReleaseAt && (
                      <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {autoElapsed ? '24h Elapsed' : `Auto-release: ${formatPkDateTime(job.autoReleaseAt)}`}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
                  {confirmDeleteId === job.jobId ? (
                    <>
                      <span className="text-red-300 font-semibold mr-auto">
                        Delete job {job.referenceCode}?
                      </span>
                      <button
                        type="button"
                        disabled={busyId === job.jobId}
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-3 rounded-lg border border-white/20 text-slate-200 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busyId === job.jobId}
                        onClick={async () => {
                          setBusyId(job.jobId);
                          try {
                            await adminDeleteServiceJob(job.jobId);
                            setJobs((prev) => prev.filter((item) => item.jobId !== job.jobId));
                            setConfirmDeleteId(null);
                            setFeedback(`Deleted job ${job.referenceCode}.`);
                          } catch (err) {
                            setFeedback(
                              `Delete failed for ${job.referenceCode}: ${extractFirestoreErrorMessage(err)}`
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{busyId === job.jobId ? 'Deleting...' : 'Confirm Delete'}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === job.jobId}
                      onClick={() => setConfirmDeleteId(job.jobId)}
                      className="min-h-[34px] px-3 rounded-lg border border-red-500/40 bg-red-950/40 hover:bg-red-900/60 text-red-200 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Job</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};

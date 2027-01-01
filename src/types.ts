export type CategoryId = 'solar' | 'rentals' | 'carwash' | 'courier' | 'handyman';

export type LanguageMode = 'en' | 'ur';

export type PaymentMethod =
  | 'Direct Transfer to Admin JazzCash/EasyPaisa'
  | 'JazzCash'
  | 'EasyPaisa';

export type PaymentStatus = 'Pending' | 'Awaiting Wallet PIN' | 'Cash on Arrival' | 'Paid';

export interface SubService {
  id: string;
  categoryId: CategoryId;
  name: string;
  romanName: string;
  description: string;
  romanDescription: string;
  price: number;
  priceUnit?: string;
  romanPriceUnit?: string;
  duration: string;
  romanDuration?: string;
  highlights: string[];
  romanHighlights?: string[];
  handymanSubCategory?: string;
  requiresInspection?: boolean;
}

export interface ServiceCategory {
  id: CategoryId;
  index: string;
  name: string;
  romanTitle: string;
  tagline: string;
  romanTagline: string;
  description: string;
  romanDescription: string;
  image: string;
  startingPrice: number;
  subServices: SubService[];
}

export type BookingStatus = 'Upcoming' | 'Completed' | 'Cancelled';

export type WorkerProgress = 'Pending' | 'On the Way' | 'Started Work' | 'Job Completed';

export type WorkerAssignmentStatus =
  | 'Assigned'
  | 'Pending Admin Confirmation'
  | 'Pending Confirmation / Auto-Assign Queue'
  | 'Confirmed by Admin';

export type ProviderSpecialty = 'Solar' | 'Car Wash' | 'Rentals' | 'Courier' | 'Handyman';

export type WorkerVerificationStatus =
  | 'Pending Verification'
  | 'Verified & Active'
  | 'Rejected / Blocked';

export interface WorkerProfile {
  uid: string;
  docId?: string;
  name: string;
  phone?: string;
  specialty?: string;
  area?: string;
  cnicNumber?: string;
  payoutWallet?: string;
  active: boolean;
  verified?: boolean;
  status?: WorkerVerificationStatus;
  rejectReason?: string;
  adminNotes?: string;
  cnicFrontUrl?: string;
  cnicBackUrl?: string;
  selfieUrl?: string;
  selfieSource?: 'camera' | 'gallery';
  createdAt: string;
  updatedAt?: string;
}

export interface ActiveWorkerOption {
  uid: string;
  name: string;
  phone?: string;
  specialty?: string;
  area?: string;
  photoUrl?: string;
  active: boolean;
  verified?: boolean;
  pendingJobsCount?: number;
}

export interface BookedSlotRecord {
  slotId: string;
  workerUid: string;
  categoryId: CategoryId;
  date: string;
  timeSlot: string;
  bookedCount: number;
}

export interface BookingRecord {
  id: string;
  userId: string;
  customerName?: string;
  customerPhone?: string;
  workerId?: string;
  workerName?: string;
  workerPhone?: string;
  assignedWorker?: string;
  assignedWorkerUid?: string;
  assignedWorkerPhone?: string;
  assignedWorkerVerified?: boolean;
  workerAssignmentStatus?: WorkerAssignmentStatus;
  workerProgress?: WorkerProgress;
  workerUpdatedAt?: string;
  packageWeightKg?: number;
  distanceKm?: number;
  pickupArea?: string;
  dropArea?: string;
  customerRating?: number;
  customerReview?: string;
  feedbackSubmittedAt?: string;
  adminNotes?: string;
  flaggedIssue?: boolean;
  referenceCode: string;
  categoryId: CategoryId;
  categoryName: string;
  serviceId: string;
  serviceName: string;
  price: number;
  priceUnit?: string;
  advanceAmount?: number;
  remainingCashAmount?: number;
  transactionId?: string;
  paymentMethod: PaymentMethod;
  paymentAccount?: string;
  paymentStatus: PaymentStatus;
  date: string;
  timeSlot: string;
  address: string;
  notes: string;
  status: BookingStatus;
  createdAt: string;
}

export type AuthMethod = 'google' | 'phone';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  preferredContact: 'WhatsApp' | 'Email' | 'Phone Call';
  authMethod: AuthMethod;
  avatarUrl: string;
  notificationsEnabled: boolean;
  memberSince: string;
}

export type AppTab = 'home' | 'bookings' | 'profile';

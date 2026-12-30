import { HANDYMAN_SUB_CATEGORIES, HandymanSubCategoryId } from '../data/handyman';
import { SERVICE_CATEGORIES } from '../data/services';
import { ServiceCategory } from '../types';
import {
  HANDYMAN_ADDRESS_AREA_OPTIONS,
  isOpenForBidsStatus,
  isRateSentStatus,
} from '../types/jobs';

export type DetectedHandymanCategoryId = HandymanSubCategoryId | 'general_handyman';

export interface AutoDetectedCategory {
  id: DetectedHandymanCategoryId;
  titleEn: string;
  titleUr: string;
  wasAutoDetected: boolean;
}

const KEYWORD_RULES: { id: HandymanSubCategoryId; keywords: string[] }[] = [
  {
    id: 'plumbing',
    keywords: [
      'nal',
      'naal',
      'tap',
      'taps',
      'leak',
      'leaking',
      'leakage',
      'tapak',
      'pipe',
      'tanki',
      'tank',
      'bathroom',
      'washroom',
      'commode',
      'flush',
      'shower',
      'drain',
      'sink',
      'basin',
      'pani',
      'paani',
      'paan8',
      'ppaan8',
      'paaan8',
      'ppani',
      'paanii',
      'panni',
      'panii',
      'toti',
      'tooti',
      'sanitary',
      'geyser',
      'water',
      'water leak',
      'no water',
      'pani nahi',
      'pani nhi',
      'paani nahi',
      'paani nhi',
      'plumb',
      'plumber',
      'plumbing',
      'mixer',
      'valve',
      'gutter',
      'sewer',
      'motor',
    ],
  },
  {
    id: 'ac_service',
    keywords: [
      'ac',
      'a/c',
      'air condition',
      'split',
      'inverter',
      'cooling',
      'cool',
      'gas refill',
      'gas',
      'freon',
      'r22',
      'r32',
      'r410',
      'ton',
      'compressor',
      'ac service',
      'blower',
      'outdoor',
      'indoor',
      'coil',
      'pcb',
    ],
  },
  {
    id: 'electrician',
    keywords: [
      'light',
      'lights',
      'bulb',
      'led',
      'switch',
      'socket',
      'fan',
      'pankha',
      'pankhay',
      'bijli',
      'electric',
      'electrician',
      'wire',
      'wiring',
      'taar',
      'breaker',
      'db board',
      'board',
      'ups',
      'short circuit',
      'short',
      'voltage',
      'dimmer',
      'exhaust',
      'holder',
      'current',
      'trip',
      'tripping',
    ],
  },
  {
    id: 'carpenter',
    keywords: [
      'door',
      'darwaza',
      'darwaze',
      'lock',
      'handle',
      'hinge',
      'kabza',
      'furniture',
      'bed',
      'almari',
      'cupboard',
      'drawer',
      'wood',
      'lakri',
      'chair',
      'kursi',
      'table',
      'sofa leg',
      'drill',
      'drilling',
      'curtain',
      'parda',
      'bracket',
      'shelf',
      'carpenter',
      'mistri',
      'kitchen cabinet',
      'cabinet',
    ],
  },
  {
    id: 'painter',
    keywords: [
      'paint',
      'painter',
      'painting',
      'deewar',
      'wall',
      'seelan',
      'damp',
      'polish',
      'putty',
      'rang',
      'color',
      'colour',
      'ceiling',
      'chhat',
      'distemper',
      'weather shield',
      'touch up',
      'touchup',
      'plaster',
    ],
  },
  {
    id: 'appliance_repair',
    keywords: [
      'fridge',
      'refrigerator',
      'freezer',
      'washing machine',
      'washer',
      'machine',
      'microwave',
      'oven',
      'geyser',
      'heater',
      'dispenser',
      'juicer',
      'hood',
      'stove',
      'chulha',
      'appliance',
      'iron',
      'istri',
    ],
  },
  {
    id: 'deep_cleaning',
    keywords: [
      'deep clean',
      'cleaning',
      'clean',
      'safai',
      'sofa',
      'carpet',
      'qaleen',
      'floor',
      'farsh',
      'tiles',
      'tile',
      'dhulai',
      'dust',
      'grease',
      'chiknai',
    ],
  },
  {
    id: 'pest_control',
    keywords: [
      'pest',
      'deemak',
      'termite',
      'cockroach',
      'khatmal',
      'bedbug',
      'machar',
      'mosquito',
      'keere',
      'ant',
      'cheenti',
      'spray',
      'chuha',
      'rat',
      'mouse',
      'fumigation',
    ],
  },
];

/**
 * Automatically detects the best Handyman sub-category from plain English or Roman Urdu text.
 * Falls back to "General Handyman" when no clear keyword matches.
 */
export function detectHandymanCategory(rawText: string): AutoDetectedCategory {
  const lower = (rawText || '').toLowerCase().trim();
  if (!lower) {
    return {
      id: 'general_handyman',
      titleEn: 'General Handyman',
      titleUr: 'General Handyman',
      wasAutoDetected: false,
    };
  }

  let bestId: HandymanSubCategoryId | null = null;
  let bestScore = 0;

  // Catch common Roman Urdu typo variants of "pani" / "paani" / "ppaan8" / "paaan8"
  const hasPaaniVariant = /(^|[^a-z0-9])p+a+n+(i+|8|ee|y)([^a-z0-9]|$)/i.test(lower);
  const hasTankiOrMotorVariant = /(tanki|plumb|leak|pipe|motor|washroom|commode|flush|toti|tooti)/i.test(lower);

  for (const rule of KEYWORD_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (kw.includes(' ')) {
        if (lower.includes(kw)) score += 3;
      } else {
        const regex = new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
        if (regex.test(lower)) score += kw.length >= 4 ? 2 : 1.5;
      }
    }
    if (rule.id === 'plumbing') {
      if (hasPaaniVariant) score += 3;
      if (hasTankiOrMotorVariant) score += 2.5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = rule.id;
    }
  }

  if (bestId) {
    const found = HANDYMAN_SUB_CATEGORIES.find((s) => s.id === bestId);
    if (found) {
      return {
        id: found.id,
        titleEn: found.name,
        titleUr: found.romanName,
        wasAutoDetected: true,
      };
    }
  }

  return {
    id: 'general_handyman',
    titleEn: 'General Handyman',
    titleUr: 'General Handyman',
    wasAutoDetected: false,
  };
}

/**
 * Detects a matching sub-service within Solar, Rentals, or Car Wash (or Handyman).
 */
export function detectServiceSubCategoryForCategory(
  rawText: string,
  category: ServiceCategory
): { id: string; titleEn: string; titleUr: string; wasAutoDetected: boolean } {
  if (category.id === 'handyman') {
    return detectHandymanCategory(rawText);
  }
  const lower = (rawText || '').toLowerCase().trim();
  const subs = category.subServices || [];
  if (subs.length === 0) {
    return {
      id: category.id,
      titleEn: category.name,
      titleUr: category.romanTitle,
      wasAutoDetected: false,
    };
  }
  if (lower) {
    const matched = subs.find((s) => {
      const nameWords = `${s.name} ${s.romanName} ${s.id}`
        .toLowerCase()
        .split(/[\s-_]+/)
        .filter((w) => w.length >= 3);
      return nameWords.some((w) => lower.includes(w));
    });
    if (matched) {
      return {
        id: matched.id,
        titleEn: matched.name,
        titleUr: matched.romanName,
        wasAutoDetected: true,
      };
    }
  }
  const fallback = subs[0];
  return {
    id: fallback.id,
    titleEn: fallback.name,
    titleUr: fallback.romanName,
    wasAutoDetected: false,
  };
}

/**
 * Returns true if the partner's specialty matches the job's category or sub-category.
 * General / All-Services partners match across home-service categories; specialized workers match their trade.
 */
export function doesWorkerSkillMatchJob(
  workerSpecialty: string | undefined,
  jobSubCategoryId: string,
  jobCategoryId?: string
): boolean {
  const spec = (workerSpecialty || '').toLowerCase().trim();
  if (!spec) return false;

  const isAllServiceWorker =
    spec.includes('all service') ||
    spec.includes('general');

  // Category-level matching for Solar, Rentals, Car Wash, and Courier
  if (jobCategoryId === 'solar') {
    return (
      isAllServiceWorker ||
      spec.includes('solar') ||
      spec.includes('panel') ||
      spec.includes('safai')
    );
  }
  if (jobCategoryId === 'rentals') {
    return (
      isAllServiceWorker ||
      spec.includes('rental') ||
      spec.includes('wedding') ||
      spec.includes('bridal') ||
      spec.includes('jora') ||
      spec.includes('sherwani') ||
      spec.includes('jewellery') ||
      spec.includes('jewelry') ||
      spec.includes('dress') ||
      spec.includes('marquee') ||
      spec.includes('event')
    );
  }
  if (jobCategoryId === 'carwash') {
    return (
      isAllServiceWorker ||
      spec.includes('car') ||
      spec.includes('wash') ||
      spec.includes('dhulai') ||
      spec.includes('ceramic') ||
      spec.includes('detail')
    );
  }
  if (jobCategoryId === 'courier') {
    return (
      isAllServiceWorker ||
      spec.includes('courier') ||
      spec.includes('delivery') ||
      spec.includes('parcel') ||
      spec.includes('rider') ||
      spec.includes('van')
    );
  }

  // All-rounder / general handyman matches all handyman tasks
  const isGeneralHandymanWorker =
    isAllServiceWorker ||
    spec.includes('handyman') ||
    spec.includes('home service') ||
    spec.includes('ghar ke kaam');

  if (jobSubCategoryId === 'general_handyman') {
    return isGeneralHandymanWorker || (jobCategoryId === 'handyman' && spec.length > 0);
  }

  if (isGeneralHandymanWorker) {
    // A broad "Handyman & Home Services" registered partner can bid on all 8 sub-categories
    return true;
  }

  const subKeywords: Record<string, string[]> = {
    ac_service: ['ac', 'cooling', 'hvac', 'air condition'],
    plumbing: ['plumb', 'nal', 'pipe', 'water', 'sanitary'],
    electrician: ['electr', 'bijli', 'wiring', 'ups'],
    carpenter: ['carpenter', 'wood', 'furniture', 'door'],
    painter: ['paint', 'polish', 'seelan'],
    appliance_repair: ['appliance', 'fridge', 'washer', 'machine', 'geyser', 'microwave'],
    deep_cleaning: ['clean', 'safai', 'sofa', 'carpet'],
    pest_control: ['pest', 'deemak', 'termite', 'spray', 'fumig'],
  };

  const targets = subKeywords[jobSubCategoryId] || [];
  return targets.some((t) => spec.includes(t));
}

const LAHORE_AREA_ZONE_COORDS: Record<string, [number, number]> = {
  'all lahore': [31.52, 74.35],
  dha: [31.47, 74.40],
  gulberg: [31.51, 74.35],
  'model town': [31.48, 74.32],
  'johar town': [31.47, 74.28],
  cantt: [31.53, 74.38],
  bahria: [31.37, 74.18],
  'iqbal town': [31.51, 74.29],
  shahdara: [31.62, 74.29],
  township: [31.45, 74.30],
  'faisal town': [31.48, 74.31],
  'garden town': [31.50, 74.32],
  samanabad: [31.53, 74.30],
  'wapda town': [31.43, 74.27],
  askari: [31.50, 74.40],
  'gulshan-e-ravi': [31.54, 74.28],
  shadbagh: [31.59, 74.34],
  'nishtar colony': [31.41, 74.36],
  'green town': [31.44, 74.31],
  'kot lakhpat': [31.46, 74.34],
};

/**
 * Estimates road distance in km between two Lahore areas.
 */
export function estimateLahoreAreaDistanceKm(pickupArea: string, dropArea: string): number {
  const pKey = (pickupArea || '').toLowerCase().trim();
  const dKey = (dropArea || '').toLowerCase().trim();
  if (!pKey || !dKey || pKey === dKey) return 5;
  const pCoord = LAHORE_AREA_ZONE_COORDS[pKey];
  const dCoord = LAHORE_AREA_ZONE_COORDS[dKey];
  if (!pCoord || !dCoord) return 10;
  const dLat = (dCoord[0] - pCoord[0]) * 111;
  const dLon = (dCoord[1] - pCoord[1]) * 95;
  const straight = Math.sqrt(dLat * dLat + dLon * dLon);
  return Math.max(3, Math.min(45, Math.round(straight * 1.3)));
}

/**
 * Computes fixed Courier rate dynamically from parcel weight (kg) and distance (km).
 */
export function calculateCourierRate(
  weightKg: number,
  distanceKm: number,
  minPackagePrice = 350
): number {
  const w = Math.max(0.5, Math.min(100, Number(weightKg) || 1));
  const d = Math.max(1, Math.min(60, Number(distanceKm) || 5));
  const raw = 200 + w * 60 + d * 30;
  const rounded = Math.round(raw / 10) * 10;
  return Math.max(minPackagePrice, rounded);
}

const NEARBY_LAHORE_CLUSTERS: Record<string, string[]> = {
  DHA: ['dha', 'cantt', 'cavalry', 'gulberg'],
  Gulberg: ['gulberg', 'model town', 'garden town', 'dha', 'cantt', 'cavalry', 'liberty', 'shadman'],
  'Model Town': ['model town', 'gulberg', 'garden town', 'faisal town', 'johar town'],
  'Johar Town': ['johar town', 'model town', 'faisal town', 'wapda town', 'township', 'bahria'],
  Cantt: ['cantt', 'dha', 'gulberg', 'cavalry'],
  Bahria: ['bahria', 'johar town', 'wapda town'],
};

/**
 * Checks whether a worker's registered Lahore area is the same or nearby to the task area.
 */
export function isWorkerAreaNearJob(workerArea: string | undefined, jobArea: string): boolean {
  const w = (workerArea || '').toLowerCase().trim();
  const j = (jobArea || '').toLowerCase().trim();
  if (!w || !j) return false;
  if (
    w.includes('all lahore') ||
    w.includes('poora lahore') ||
    w.includes('pura lahore') ||
    j.includes('all lahore') ||
    j.includes('poora lahore') ||
    j.includes('pura lahore')
  ) {
    return true;
  }
  if (w === j || w.includes(j) || j.includes(w)) return true;

  for (const [key, neighbors] of Object.entries(NEARBY_LAHORE_CLUSTERS)) {
    if (j.includes(key.toLowerCase())) {
      if (neighbors.some((n) => w.includes(n))) return true;
    }
  }
  return false;
}

/**
 * Computes clean "10 min ago" / "10 minute pehle" time-ago labels.
 */
export function formatTimeAgo(isoDate: string, isUr: boolean): string {
  const ms = Date.now() - new Date(isoDate).getTime();
  if (!Number.isFinite(ms) || ms < 45 * 1000) {
    return isUr ? 'Abhi abhi' : 'Just now';
  }
  const mins = Math.floor(ms / 60000);
  if (mins < 60) {
    return isUr ? `${mins} minute pehle` : `${mins} min ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return isUr
      ? `${hours} ghante pehle`
      : `${hours} ${hours === 1 ? 'hr' : 'hrs'} ago`;
  }
  const days = Math.floor(hours / 24);
  return isUr
    ? `${days} din pehle`
    : `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

/**
 * Computes the mandatory Handyman 20% Escrow Advance / 80% After-Work split.
 */
export function computeHandymanEscrowAdvance(agreedAmount: number): {
  totalAmount: number;
  advance20Online: number;
  remaining80AfterWork: number;
} {
  const totalAmount = Math.max(0, Math.round(Number(agreedAmount) || 0));
  const advance20Online = Math.round(totalAmount * 0.2);
  const remaining80AfterWork = Math.max(0, totalAmount - advance20Online);
  return { totalAmount, advance20Online, remaining80AfterWork };
}

/**
 * Formats a clean localized short label for a Handyman sub-category.
 */
export function getJobCategoryDisplayName(
  subCategoryId: string,
  fallbackTitle: string,
  isUr: boolean
): string {
  if (subCategoryId === 'general_handyman') {
    return isUr ? 'General Handyman' : 'General Handyman';
  }
  const found = HANDYMAN_SUB_CATEGORIES.find((s) => s.id === subCategoryId);
  if (found) return isUr ? found.romanName : found.name;
  for (const cat of SERVICE_CATEGORIES) {
    const sub = cat.subServices.find((s) => s.id === subCategoryId);
    if (sub) return isUr ? sub.romanName : sub.name;
  }
  const normalizedFallback = (fallbackTitle || '').trim().toLowerCase();
  if (normalizedFallback) {
    const byName = HANDYMAN_SUB_CATEGORIES.find(
      (s) =>
        s.name.toLowerCase() === normalizedFallback ||
        s.romanName.toLowerCase() === normalizedFallback
    );
    if (byName) return isUr ? byName.romanName : byName.name;
    for (const cat of SERVICE_CATEGORIES) {
      const subByName = cat.subServices.find(
        (s) =>
          s.name.toLowerCase() === normalizedFallback ||
          s.romanName.toLowerCase() === normalizedFallback
      );
      if (subByName) return isUr ? subByName.romanName : subByName.name;
    }
  }
  return fallbackTitle;
}

export interface HandymanTimeSlotOption {
  id: string;
  labelEn: string;
  labelUr: string;
  startMinutes: number;
  endMinutes: number;
  isUrgent?: boolean;
}

export const HANDYMAN_TIME_SLOTS: HandymanTimeSlotOption[] = [
  {
    id: 'urgent',
    labelEn: 'Within 2 Hours (Urgent)',
    labelUr: '2 Ghantay Ke Andar (Fori)',
    startMinutes: 0,
    endMinutes: 22 * 60,
    isUrgent: true,
  },
  {
    id: '10_12',
    labelEn: '10:00 AM - 12:00 PM',
    labelUr: 'Subah 10:00 - 12:00',
    startMinutes: 10 * 60,
    endMinutes: 12 * 60,
  },
  {
    id: '12_14',
    labelEn: '12:00 PM - 02:00 PM',
    labelUr: 'Dopehar 12:00 - 02:00',
    startMinutes: 12 * 60,
    endMinutes: 14 * 60,
  },
  {
    id: '14_16',
    labelEn: '02:00 PM - 04:00 PM',
    labelUr: 'Dopehar 02:00 - 04:00',
    startMinutes: 14 * 60,
    endMinutes: 16 * 60,
  },
  {
    id: '16_18',
    labelEn: '04:00 PM - 06:00 PM',
    labelUr: 'Shaam 04:00 - 06:00',
    startMinutes: 16 * 60,
    endMinutes: 18 * 60,
  },
  {
    id: '18_20',
    labelEn: '06:00 PM - 08:00 PM',
    labelUr: 'Shaam 06:00 - 08:00',
    startMinutes: 18 * 60,
    endMinutes: 20 * 60,
  },
  {
    id: '20_22',
    labelEn: '08:00 PM - 10:00 PM',
    labelUr: 'Raat 08:00 - 10:00',
    startMinutes: 20 * 60,
    endMinutes: 22 * 60,
  },
];

export const SOLAR_TIME_SLOTS: HandymanTimeSlotOption[] = [
  {
    id: '08_10',
    labelEn: '08:00 AM - 10:00 AM',
    labelUr: 'Subah 08:00 - 10:00',
    startMinutes: 8 * 60,
    endMinutes: 10 * 60,
  },
  {
    id: '10_12',
    labelEn: '10:00 AM - 12:00 PM',
    labelUr: 'Subah 10:00 - 12:00',
    startMinutes: 10 * 60,
    endMinutes: 12 * 60,
  },
  {
    id: '12_14',
    labelEn: '12:00 PM - 02:00 PM',
    labelUr: 'Dopehar 12:00 - 02:00',
    startMinutes: 12 * 60,
    endMinutes: 14 * 60,
  },
  {
    id: '14_16',
    labelEn: '02:00 PM - 04:00 PM',
    labelUr: 'Dopehar 02:00 - 04:00',
    startMinutes: 14 * 60,
    endMinutes: 16 * 60,
  },
  {
    id: '16_18',
    labelEn: '04:00 PM - 06:00 PM',
    labelUr: 'Shaam 04:00 - 06:00',
    startMinutes: 16 * 60,
    endMinutes: 18 * 60,
  },
];

export const MODAL_TIME_SLOTS: string[] = [
  '09:00 AM – 12:00 PM',
  '12:00 PM – 03:00 PM',
  '03:00 PM – 06:00 PM',
  '06:00 PM – 09:00 PM',
  '09:00 PM – 11:00 PM',
];

/**
 * Returns the current date (YYYY-MM-DD) and minutes since midnight strictly in
 * Pakistan Standard Time (Asia/Karachi, UTC+5), completely independent of the
 * device's local timezone (e.g. UAE UTC+4, UK, US).
 */
export function getKarachiNow(nowMs: number = Date.now()): {
  dateIso: string;
  hour: number;
  minute: number;
  minutesSinceMidnight: number;
} {
  // Pakistan observes UTC+5 year-round with no DST
  const pktDate = new Date(nowMs + 5 * 60 * 60 * 1000);
  const year = pktDate.getUTCFullYear();
  const month = String(pktDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(pktDate.getUTCDate()).padStart(2, '0');
  const hour = pktDate.getUTCHours();
  const minute = pktDate.getUTCMinutes();
  return {
    dateIso: `${year}-${month}-${day}`,
    hour,
    minute,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

/**
 * Formats the current Asia/Karachi (PKT) clock time as e.g. "7:52 PM PKT".
 */
export function formatKarachiTime12h(nowMs: number = Date.now()): string {
  const { hour, minute } = getKarachiNow(nowMs);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix} PKT`;
}

/**
 * Returns YYYY-MM-DD offset by `days` relative to today in Asia/Karachi (UTC+5).
 */
export function getKarachiDateOffset(days: number, nowMs: number = Date.now()): string {
  const { dateIso } = getKarachiNow(nowMs);
  const [y, m, d] = dateIso.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

/**
 * Extracts YYYY-MM-DD from stored date strings such as "Today (2026-12-22)",
 * "Aaj (2026-12-22)", "2026-12-22", "2026-12-22T10:00:00Z", or "22 Dec 2026".
 */
export function extractIsoDateFromLabel(rawDate: string | undefined | null): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const parsedIso = Date.parse(trimmed);
    if (Number.isFinite(parsedIso)) {
      return getKarachiNow(parsedIso).dateIso;
    }
  }
  const match = trimmed.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (match) return match[1];
  const lower = trimmed.toLowerCase();
  if (lower.includes('today') || lower.includes('aaj')) return getKarachiDateOffset(0);
  if (lower.includes('tomorrow') || lower.includes('kal')) return getKarachiDateOffset(1);
  if (/\d{4}/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return getKarachiNow(parsed).dateIso;
    }
  }
  return null;
}

export const URGENT_PENDING_EXPIRY_MS = 2 * 60 * 60 * 1000;

/**
 * Returns true if the time slot string represents an urgent "Within 2 Hours" request.
 */
export function isUrgentTimeSlot(timeSlot: string | undefined | null): boolean {
  if (!timeSlot) return false;
  const trimmed = timeSlot.trim();
  const matched =
    HANDYMAN_TIME_SLOTS.find((s) => s.labelEn === trimmed || s.labelUr === trimmed) ||
    SOLAR_TIME_SLOTS.find((s) => s.labelEn === trimmed || s.labelUr === trimmed);
  if (matched) return Boolean(matched.isUrgent);
  const lower = trimmed.toLowerCase();
  return (
    lower.includes('urgent') ||
    lower.includes('fori') ||
    lower.includes('jaldi') ||
    lower.includes('2 hour') ||
    lower.includes('2 ghant')
  );
}

function toMinutes24(hourRaw: number, minuteRaw: number, meridiem?: string): number {
  let h = hourRaw;
  const m = minuteRaw || 0;
  if (meridiem) {
    const mer = meridiem.toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
  }
  return h * 60 + m;
}

/**
 * Parses the START cutoff (in minutes since midnight, PKT) of a handyman time slot.
 * Once PKT reaches or passes this minute, the slot is blocked for new bookings.
 * For "Within 2 Hours (Urgent)", the cutoff is 8:00 PM PKT (2 hours before 10:00 PM close).
 */
export function parseSlotStartMinutes(timeSlot: string | undefined | null): number | null {
  if (!timeSlot) return null;
  const trimmed = timeSlot.trim();
  const matched =
    HANDYMAN_TIME_SLOTS.find((s) => s.labelEn === trimmed || s.labelUr === trimmed) ||
    SOLAR_TIME_SLOTS.find((s) => s.labelEn === trimmed || s.labelUr === trimmed);
  if (matched) {
    return matched.isUrgent ? 20 * 60 : matched.startMinutes;
  }

  if (isUrgentTimeSlot(trimmed)) {
    return 20 * 60;
  }

  const lower = trimmed.toLowerCase();

  const rangeAmPm = trimmed.match(
    /(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i
  );
  if (rangeAmPm) {
    const startHourRaw = Number(rangeAmPm[1]);
    const startMinRaw = Number(rangeAmPm[2]);
    let startMer = rangeAmPm[3]?.toUpperCase();
    const endMer = rangeAmPm[6]?.toUpperCase();
    if (!startMer) {
      if (lower.includes('subah')) startMer = startHourRaw === 12 ? 'PM' : 'AM';
      else if (lower.includes('dopehar') || lower.includes('shaam') || lower.includes('raat')) {
        startMer = 'PM';
      } else if (endMer) {
        startMer = startHourRaw <= 11 && endMer === 'PM' && startHourRaw >= 8 ? 'AM' : endMer;
      }
    }
    return toMinutes24(startHourRaw, startMinRaw, startMer);
  }

  return null;
}

/**
 * Parses the END time (in minutes since midnight, PKT) of a handyman time slot string.
 */
export function parseSlotEndMinutes(timeSlot: string | undefined | null): number | null {
  if (!timeSlot) return null;
  const trimmed = timeSlot.trim();
  const matched =
    HANDYMAN_TIME_SLOTS.find((s) => s.labelEn === trimmed || s.labelUr === trimmed) ||
    SOLAR_TIME_SLOTS.find((s) => s.labelEn === trimmed || s.labelUr === trimmed);
  if (matched) return matched.endMinutes;

  if (isUrgentTimeSlot(trimmed)) {
    return 22 * 60;
  }

  const lower = trimmed.toLowerCase();

  // Handle "10:00 AM - 12:00 PM", "09:00 AM – 12:00 PM", or "Subah 10:00 - 12:00"
  const rangeAmPm = trimmed.match(
    /(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i
  );
  if (rangeAmPm) {
    const endHourRaw = Number(rangeAmPm[4]);
    const endMinRaw = Number(rangeAmPm[5]);
    let endMer = rangeAmPm[6]?.toUpperCase();
    if (!endMer) {
      if (lower.includes('subah')) endMer = endHourRaw === 12 ? 'PM' : 'AM';
      else if (lower.includes('dopehar') || lower.includes('shaam') || lower.includes('raat')) {
        endMer = 'PM';
      }
    }
    return toMinutes24(endHourRaw, endMinRaw, endMer);
  }

  return null;
}

/**
 * Returns true if the specified date + time slot has already passed strictly in
 * Asia/Karachi (PKT, UTC+5) time.
 * - mode 'booking' (default): blocks a slot once its START time has passed in PKT
 *   (e.g. at 7:50 PM PKT, "06:00 PM - 08:00 PM" is Passed and NOT selectable).
 * - mode 'expiry': marks an already-posted open job expired once its END time has passed.
 */
export function isTimeSlotPassedForDate(
  dateOrLabel: string | undefined | null,
  timeSlot: string | undefined | null,
  mode: 'booking' | 'expiry' = 'booking',
  nowMs: number = Date.now()
): boolean {
  const isoDate = extractIsoDateFromLabel(dateOrLabel);
  if (!isoDate) return false;
  const now = getKarachiNow(nowMs);
  if (isoDate < now.dateIso) return true;
  if (isoDate > now.dateIso) return false;
  const cutoffMinutes =
    mode === 'expiry'
      ? parseSlotEndMinutes(timeSlot)
      : parseSlotStartMinutes(timeSlot);
  if (cutoffMinutes === null) return false;
  return now.minutesSinceMidnight >= cutoffMinutes;
}

/**
 * Determines whether a Pending booking's scheduled window has fully passed in PKT.
 * - Any date strictly before today in PKT -> expired.
 * - Any date strictly after today in PKT -> NOT expired.
 * - Today (or urgent with no parseable date):
 *   - Urgent "Within 2 Hours" slot: expired 2 hours after `createdAt` (fallback: 10:00 PM PKT if `createdAt` missing).
 *   - Regular time slot: expired once current PKT time >= slot's END time (e.g., 10:00 AM - 12:00 PM expires at 12:00 PM PKT).
 * - Unparseable date (non-urgent) or unparseable time on today -> NOT expired (safe default).
 */
export function isTimeSlotPassedForPendingExpiry(
  preferredDate: string | undefined | null,
  preferredTime: string | undefined | null,
  createdAt?: string | null,
  nowMs: number = Date.now()
): boolean {
  const isoDate = extractIsoDateFromLabel(preferredDate);
  const now = getKarachiNow(nowMs);
  if (isoDate && isoDate < now.dateIso) return true;
  if (isoDate && isoDate > now.dateIso) return false;

  if (isUrgentTimeSlot(preferredTime)) {
    const createdMs = createdAt ? Date.parse(createdAt) : NaN;
    if (Number.isFinite(createdMs) && createdMs > 0) {
      return nowMs >= createdMs + URGENT_PENDING_EXPIRY_MS;
    }
    if (!isoDate) return false;
    return isTimeSlotPassedForDate(preferredDate, preferredTime, 'expiry', nowMs);
  }

  if (!isoDate) return false;
  return isTimeSlotPassedForDate(preferredDate, preferredTime, 'expiry', nowMs);
}

/**
 * Returns true ONLY when a Pending / Open-for-Bids / Rate Sent service job
 * (with or without an assigned worker) has NO submitted payment TID and NO
 * verified/waiting/released/disputed escrow payment, and has fully passed its
 * scheduled time slot (or 2-hour window for Urgent bookings).
 * Never matches accepted/confirmed (`bid_accepted_awaiting_escrow`, `Confirmed`,
 * `escrow_confirmed`), payment waiting/verified, in-progress, completed,
 * disputed, cancelled, or future-dated Pending jobs.
 */
export function isPendingServiceJobExpired(
  job: {
    status: string;
    escrowStatus?: string;
    escrowTransactionId?: string;
    acceptedPartnerUid?: string;
    workerId?: string;
    preferredDate?: string;
    preferredTime?: string;
    createdAt?: string;
  },
  nowMs: number = Date.now()
): boolean {
  const status = job.status || '';
  if (!isOpenForBidsStatus(status) && !isRateSentStatus(status)) return false;
  const escrow = String(job.escrowStatus || '').trim().toLowerCase();
  if (escrow && escrow !== 'not_funded' && escrow !== 'unpaid') return false;
  if (String(job.escrowTransactionId || '').trim()) return false;
  return isTimeSlotPassedForPendingExpiry(
    job.preferredDate,
    job.preferredTime,
    job.createdAt,
    nowMs
  );
}

/**
 * Returns true when a service job is either currently expired-while-pending OR
 * was already auto-cancelled because its scheduled slot/urgent window passed.
 */
export function isServiceJobMarkedExpired(
  job: {
    status: string;
    escrowStatus?: string;
    escrowTransactionId?: string;
    acceptedPartnerUid?: string;
    workerId?: string;
    preferredDate?: string;
    preferredTime?: string;
    createdAt?: string;
    adminResolutionNote?: string;
    bidLockExpiresAt?: string;
  },
  nowMs: number = Date.now()
): boolean {
  if (isPendingServiceJobExpired(job, nowMs)) return true;
  if (String(job.status || '').trim().toLowerCase() !== 'cancelled') return false;
  if (String(job.adminResolutionNote || '').toLowerCase().includes('auto-expired')) return true;
  if (String(job.escrowTransactionId || '').trim()) return false;
  if (String(job.bidLockExpiresAt || '').trim()) return false;
  const escrow = String(job.escrowStatus || '').trim().toLowerCase();
  if (escrow && escrow !== 'not_funded' && escrow !== 'unpaid') return false;
  return isTimeSlotPassedForPendingExpiry(
    job.preferredDate,
    job.preferredTime,
    job.createdAt,
    nowMs
  );
}

/**
 * Returns true when an unpaid Pending/Upcoming fixed booking's scheduled
 * slot (or 2-hour Urgent window) has fully passed in PKT.
 * Protects Paid, Awaiting Wallet PIN, submitted transactionId, active workerProgress,
 * and confirmed (`Upcoming` with `assignedWorker` already assigned and not pending).
 */
export function isPendingFixedBookingExpired(
  booking: {
    status?: string;
    paymentStatus?: string;
    transactionId?: string;
    assignedWorker?: string;
    assignedWorkerUid?: string;
    workerId?: string;
    workerName?: string;
    workerAssignmentStatus?: string;
    workerProgress?: string;
    date?: string;
    timeSlot?: string;
    createdAt?: string;
  },
  nowMs: number = Date.now()
): boolean {
  const normStatus = String(booking.status || '').trim().toLowerCase();
  if (normStatus !== 'upcoming' && normStatus !== 'pending') return false;
  const normPay = String(booking.paymentStatus || '').trim().toLowerCase();
  if (normPay === 'paid' || normPay === 'awaiting wallet pin') return false;
  if (String(booking.transactionId || '').trim()) return false;
  const normProgress = String(booking.workerProgress || '').trim().toLowerCase();
  if (normProgress && normProgress !== 'pending') return false;
  // On fixed bookings, Admin treats `Upcoming` + `assignedWorker` as Confirmed unless assignment is still pending
  const normAssign = String(booking.workerAssignmentStatus || '').trim().toLowerCase();
  const isAssignmentPending = !normAssign || normAssign.includes('pending');
  if (
    normStatus === 'upcoming' &&
    String(booking.assignedWorker || '').trim() &&
    !isAssignmentPending
  ) {
    return false;
  }
  return isTimeSlotPassedForPendingExpiry(
    booking.date,
    booking.timeSlot,
    booking.createdAt,
    nowMs
  );
}

/**
 * Returns true when a fixed booking is currently expired-while-pending or was
 * auto-expired (status Cancelled with an expiry note).
 */
export function isFixedBookingMarkedExpired(
  booking: {
    status?: string;
    paymentStatus?: string;
    transactionId?: string;
    assignedWorker?: string;
    assignedWorkerUid?: string;
    workerId?: string;
    workerName?: string;
    date?: string;
    timeSlot?: string;
    createdAt?: string;
    adminNotes?: string;
  },
  nowMs: number = Date.now()
): boolean {
  if (isPendingFixedBookingExpired(booking, nowMs)) return true;
  return (
    String(booking.status || '').trim().toLowerCase() === 'cancelled' &&
    String(booking.adminNotes || '').toLowerCase().includes('auto-expired')
  );
}

/**
 * Returns true when an open-for-bids / pending job's preferred date + time slot
 * (or 2-hour urgent window) has already passed in Asia/Karachi time.
 */
export function isJobTimeExpired(
  job: {
    status: string;
    escrowStatus?: string;
    escrowTransactionId?: string;
    acceptedPartnerUid?: string;
    workerId?: string;
    preferredDate?: string;
    preferredTime?: string;
    createdAt?: string;
  },
  nowMs: number = Date.now()
): boolean {
  return isPendingServiceJobExpired(job, nowMs);
}

/**
 * Returns the first valid (non-passed in PKT) Handyman slot label for the given YYYY-MM-DD date.
 * Returns null if all slots for that date have already passed.
 */
export function getFirstValidHandymanSlot(
  dateIso: string,
  isUr: boolean,
  nowMs: number = Date.now()
): string | null {
  const todayIso = getKarachiNow(nowMs).dateIso;
  const valid = HANDYMAN_TIME_SLOTS.find((s) => {
    if (s.isUrgent && dateIso !== todayIso) return false;
    return !isTimeSlotPassedForDate(
      dateIso,
      isUr ? s.labelUr : s.labelEn,
      'booking',
      nowMs
    );
  });
  if (!valid) return null;
  return isUr ? valid.labelUr : valid.labelEn;
}

/**
 * Returns the first valid (non-passed in PKT) daytime Solar slot label for the given YYYY-MM-DD date.
 * Returns null if all daytime slots for that date have already passed.
 */
export function getFirstValidSolarSlot(
  dateIso: string,
  isUr: boolean,
  nowMs: number = Date.now()
): string | null {
  const valid = SOLAR_TIME_SLOTS.find(
    (s) =>
      !isTimeSlotPassedForDate(
        dateIso,
        isUr ? s.labelUr : s.labelEn,
        'booking',
        nowMs
      )
  );
  if (!valid) return null;
  return isUr ? valid.labelUr : valid.labelEn;
}

/**
 * Returns the first valid slot label for the modal picker strictly in PKT.
 */
export function getFirstValidModalSlot(
  dateIso: string,
  nowMs: number = Date.now()
): string | null {
  const valid = MODAL_TIME_SLOTS.find(
    (slot) => !isTimeSlotPassedForDate(dateIso, slot, 'booking', nowMs)
  );
  return valid || null;
}

const KNOWN_BARE_AREA_OR_CITY_NAMES = new Set<string>([
  'lahore',
  'lahore pakistan',
  'pakistan',
  'punjab',
  'dha',
  'defence',
  'defense',
  'cantt',
  'gulberg',
  'model town',
  'johar town',
  'wapda town',
  'bahria town',
  'valencia',
  'valencia town',
  'iqbal town',
  'allama iqbal town',
  'samanabad',
  'ichhra',
  'garden town',
  'faisal town',
  'township',
  'cavalry ground',
  'shadman',
  'askari',
  'lake city',
  'gulshan ravi',
  'gulshan-e-ravi',
  'shadbagh',
  'mughalpura',
  'garhi shahu',
  'davis road',
  'mall road',
  'harbanspura',
  'walton',
  'green town',
  'sabzazar',
  'muslim town',
  'pak arab',
  'central park',
  'eme',
  'lda',
  'wapda',
  'canal view',
  'al rehman garden',
  ...HANDYMAN_ADDRESS_AREA_OPTIONS.filter((a) => a !== 'Other').map((a) =>
    a.toLowerCase().trim()
  ),
]);

export function isBareAreaAddress(
  candidate: string | undefined | null,
  areaName?: string | null
): boolean {
  const clean = (candidate || '').trim().replace(/[.,]+$/g, '').replace(/\s+/g, ' ');
  if (!clean) return true;
  const lower = clean.toLowerCase();
  const normalizedSpaces = lower.replace(/[,.\-/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const areaClean = (areaName || '').trim().toLowerCase();
  const areaNormalized = areaClean.replace(/[,.\-/]+/g, ' ').replace(/\s+/g, ' ').trim();

  if (
    lower === 'lahore' ||
    normalizedSpaces === 'lahore' ||
    (areaClean && (lower === areaClean || normalizedSpaces === areaNormalized))
  ) {
    return true;
  }

  const withoutAreaAndLahore = lower
    .replace(
      areaNormalized
        ? new RegExp(
            `\\b${areaNormalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s\\-]+')}\\b`,
            'g'
          )
        : /$^/,
      ' '
    )
    .replace(/\b(lahore|pakistan|punjab)\b/g, ' ')
    .replace(/[,.\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return (
    !withoutAreaAndLahore ||
    KNOWN_BARE_AREA_OR_CITY_NAMES.has(lower) ||
    KNOWN_BARE_AREA_OR_CITY_NAMES.has(normalizedSpaces) ||
    KNOWN_BARE_AREA_OR_CITY_NAMES.has(withoutAreaAndLahore)
  );
}

/**
 * Resolves the fullest available street + area address string for display to an authorized viewer
 * (customer or verified/escrow-confirmed partner), preferring non-area street details over bare area names.
 */
export function resolveFullAddressDisplay(opts: {
  escrowFullAddress?: string | null;
  escrowAddress?: string | null;
  jobFullAddress?: string | null;
  jobAddress?: string | null;
  escrowArea?: string | null;
  lahoreArea?: string | null;
}): string {
  const areaClean = (opts.escrowArea || opts.lahoreArea || '').trim();
  const candidates = [
    opts.escrowFullAddress,
    opts.escrowAddress,
    opts.jobFullAddress,
    opts.jobAddress,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);

  const detailed = candidates.find((c) => !isBareAreaAddress(c, areaClean));
  const chosen = detailed || candidates[0] || '';
  if (!chosen) return '';

  if (
    areaClean &&
    areaClean.toLowerCase() !== 'lahore' &&
    areaClean.toLowerCase() !== 'all lahore'
  ) {
    const chosenLower = chosen.toLowerCase().replace(/[,.\-/]+/g, ' ').replace(/\s+/g, ' ');
    const areaNorm = areaClean.toLowerCase().replace(/[,.\-/]+/g, ' ').replace(/\s+/g, ' ');
    if (!chosenLower.includes(areaNorm)) {
      return `${chosen}, ${areaClean}`;
    }
  }
  return chosen;
}

/**
 * Validates that a booking address contains a house/flat/plot number AND street/block/road detail,
 * requiring at least 10 characters and rejecting empty strings, bare area names (e.g. "Shadman"),
 * and city-only entries ("Shadman Lahore").
 */
export function validateFullHouseStreetAddress(
  rawStreet: string,
  resolvedArea: string = '',
  isUr: boolean = false
): { valid: boolean; error?: string } {
  const errEn = 'Please enter your full address (house number, street, block).';
  const errUr = 'Baraye meharbani poora pata likhein (ghar number, gali, block).';
  const message = isUr ? errUr : errEn;

  const clean = rawStreet.trim().replace(/[.,]+$/g, '').replace(/\s+/g, ' ');
  if (!clean || clean.length < 10) {
    return { valid: false, error: message };
  }

  const lower = clean.toLowerCase();
  const normalizedSpaces = lower.replace(/[,.\-/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const areaLower = resolvedArea.trim().toLowerCase();
  const areaNormalized = areaLower.replace(/[,.\-/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const areaRegex = areaNormalized
    ? new RegExp(
        `\\b${areaNormalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s\\-]+')}\\b`,
        'g'
      )
    : /$^/;
  const withoutAreaAndLahore = lower
    .replace(areaRegex, ' ')
    .replace(/\b(lahore|pakistan|punjab)\b/g, ' ')
    .replace(/[,.\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    !withoutAreaAndLahore ||
    lower === areaLower ||
    normalizedSpaces === areaNormalized ||
    KNOWN_BARE_AREA_OR_CITY_NAMES.has(lower) ||
    KNOWN_BARE_AREA_OR_CITY_NAMES.has(normalizedSpaces) ||
    KNOWN_BARE_AREA_OR_CITY_NAMES.has(withoutAreaAndLahore)
  ) {
    return { valid: false, error: message };
  }

  const hasHouseOrStreetMarker =
    /\d/.test(withoutAreaAndLahore) ||
    /\b(house|h#|h\.|flat|apt|apartment|plot|villa|street|st\.?|gali|road|rd\.?|lane|ln\.?|block|blk|sector|sec|phase|building|plaza|floor|near|opposite|opp|chowk|makaan|gahr|ghar)\b/i.test(
      withoutAreaAndLahore
    );

  const tokens = withoutAreaAndLahore.split(/\s+/).filter(Boolean);
  if (!hasHouseOrStreetMarker || tokens.length < 2) {
    return { valid: false, error: message };
  }

  return { valid: true };
}


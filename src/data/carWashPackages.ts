import { formatPKR } from './services';

export type CarWashCarTypeId = 'hatchback' | 'sedan' | 'suv_van';
export type CarWashPackageId = 'carwash-foam' | 'carwash-full' | 'carwash-premium';

export interface CarWashCarType {
  id: CarWashCarTypeId;
  labelEn: string;
  labelUr: string;
  surcharge: number;
}

export interface CarWashPackage {
  id: CarWashPackageId;
  nameEn: string;
  nameUr: string;
  includesEn: string;
  includesUr: string;
  basePrice: number;
}

export const CAR_WASH_SUV_SURCHARGE = 300;

export const CAR_WASH_WATER_NOTE_EN =
  'Please keep a water tap and electricity point available.';
export const CAR_WASH_WATER_NOTE_UR =
  'Pani ka nal aur bijli ka point tayyar rakhein.';

export const CAR_WASH_CAR_TYPES: readonly CarWashCarType[] = [
  {
    id: 'hatchback',
    labelEn: 'Hatchback',
    labelUr: 'Chhoti Gari',
    surcharge: 0,
  },
  {
    id: 'sedan',
    labelEn: 'Sedan',
    labelUr: 'Sedan',
    surcharge: 0,
  },
  {
    id: 'suv_van',
    labelEn: 'SUV / Van',
    labelUr: 'SUV / Van',
    surcharge: CAR_WASH_SUV_SURCHARGE,
  },
] as const;

export const CAR_WASH_PACKAGES: readonly CarWashPackage[] = [
  {
    id: 'carwash-foam',
    nameEn: 'Foam Wash',
    nameUr: 'Foam Wash',
    includesEn: 'Exterior foam wash + tyre shine + glass cleaning',
    includesUr: 'Bahar Se Dhulai + Tyre Shine + Sheeshay',
    basePrice: 800,
  },
  {
    id: 'carwash-full',
    nameEn: 'Full Wash',
    nameUr: 'Full Wash',
    includesEn: 'Foam Wash + Interior Vacuum + dashboard wipe',
    includesUr: 'Bahar + Andar Vacuum',
    basePrice: 1500,
  },
  {
    id: 'carwash-premium',
    nameEn: 'Premium Wash',
    nameUr: 'Premium Wash',
    includesEn: 'Full Wash + Dashboard Wax + Tyre Shine',
    includesUr: 'Full Wash + Dashboard Wax + Tyre Shine',
    basePrice: 2500,
  },
] as const;

export function getCarWashPackage(id: string | undefined | null): CarWashPackage | undefined {
  return CAR_WASH_PACKAGES.find((p) => p.id === id);
}

export function getCarWashCarType(id: string | undefined | null): CarWashCarType | undefined {
  return CAR_WASH_CAR_TYPES.find((t) => t.id === id);
}

export function computeCarWashTotal(
  packageId: CarWashPackageId,
  carTypeId: CarWashCarTypeId
): {
  basePrice: number;
  surcharge: number;
  totalPrice: number;
} {
  const pkg = getCarWashPackage(packageId) || CAR_WASH_PACKAGES[0];
  const carType = getCarWashCarType(carTypeId) || CAR_WASH_CAR_TYPES[0];
  return {
    basePrice: pkg.basePrice,
    surcharge: carType.surcharge,
    totalPrice: pkg.basePrice + carType.surcharge,
  };
}

/**
 * Encodes Car Wash fixed-package details into the EXISTING service_job_requests
 * fields (subCategoryId, subCategoryTitle, issueTitle, issueDescription).
 * Does NOT invent any new Firestore fields.
 */
export function buildCarWashJobPayloadFields(input: {
  packageId: CarWashPackageId;
  carTypeId: CarWashCarTypeId;
  customerNotes?: string;
}): {
  subCategoryId: string;
  subCategoryTitle: string;
  issueTitle: string;
  issueDescription: string;
  totalPrice: number;
} {
  const pkg = getCarWashPackage(input.packageId) || CAR_WASH_PACKAGES[0];
  const carType = getCarWashCarType(input.carTypeId) || CAR_WASH_CAR_TYPES[0];
  const { basePrice, surcharge, totalPrice } = computeCarWashTotal(pkg.id, carType.id);
  const shortPkgSlug = pkg.id.replace('carwash-', '');
  const subCategoryId = `carwash_${shortPkgSlug}_${carType.id}`;
  const priceBreakdown =
    surcharge > 0
      ? `${formatPKR(totalPrice)} (${formatPKR(basePrice)} + ${formatPKR(surcharge)} SUV/Van)`
      : formatPKR(totalPrice);
  const cleanNote = (input.customerNotes || '').trim().slice(0, 400);
  const lines = [
    `Package: ${pkg.nameEn}`,
    `Car Type: ${carType.labelEn}`,
    `Fixed Price: ${priceBreakdown}`,
    `Includes: ${pkg.includesEn}`,
    `Note: ${CAR_WASH_WATER_NOTE_EN}`,
  ];
  if (cleanNote) {
    lines.push(`Customer Notes: ${cleanNote}`);
  }
  return {
    subCategoryId,
    subCategoryTitle: `${pkg.nameEn} (${carType.labelEn})`.slice(0, 80),
    issueTitle: `Mobile Car Wash – ${pkg.nameEn} (${carType.labelEn})`.slice(0, 120),
    issueDescription: lines.join('\n').slice(0, 1000),
    totalPrice,
  };
}

export interface ParsedCarWashJobSummary {
  isFixedPackage: boolean;
  packageId: CarWashPackageId;
  packageNameEn: string;
  packageNameUr: string;
  carTypeId: CarWashCarTypeId;
  carTypeEn: string;
  carTypeUr: string;
  surcharge: number;
  fixedPrice: number;
}

/**
 * Extracts locked Car Wash fixed-package metadata from EXISTING fields
 * strictly for categoryId === 'carwash'. Returns null for all other categories
 * or legacy non-package Car Wash bookings.
 */
export function parseCarWashJobSummary(job: {
  categoryId?: string | null;
  subCategoryId?: string | null;
  subCategoryTitle?: string | null;
  issueTitle?: string | null;
  issueDescription?: string | null;
}): ParsedCarWashJobSummary | null {
  if (job.categoryId !== 'carwash') return null;

  const subIdLower = String(job.subCategoryId || '').toLowerCase();
  const desc = job.issueDescription || '';
  const pkgFromId =
    getCarWashPackage(job.subCategoryId) ||
    (subIdLower.includes('premium')
      ? CAR_WASH_PACKAGES[2]
      : subIdLower.includes('full')
      ? CAR_WASH_PACKAGES[1]
      : subIdLower.includes('foam')
      ? CAR_WASH_PACKAGES[0]
      : undefined);
  const pkgLineMatch = desc.match(/^Package:\s*(.+)$/im);
  const pkgFromLine = pkgLineMatch
    ? CAR_WASH_PACKAGES.find(
        (p) => p.nameEn.toLowerCase() === pkgLineMatch[1].trim().toLowerCase()
      )
    : undefined;
  const titleHint = String(job.subCategoryTitle || job.issueTitle || '').toLowerCase();
  const pkgFromTitle = titleHint.includes('premium wash')
    ? CAR_WASH_PACKAGES[2]
    : titleHint.includes('full wash')
    ? CAR_WASH_PACKAGES[1]
    : titleHint.includes('foam wash')
    ? CAR_WASH_PACKAGES[0]
    : undefined;
  const pkg = pkgFromId || pkgFromLine || pkgFromTitle;
  if (!pkg) return null;

  const carLineMatch = desc.match(/^Car Type:\s*(.+)$/im);
  const combinedHint = [
    subIdLower,
    carLineMatch ? carLineMatch[1] : '',
    job.subCategoryTitle || '',
    job.issueTitle || '',
  ]
    .join(' ')
    .toLowerCase();

  let carType: CarWashCarType = CAR_WASH_CAR_TYPES[0];
  if (combinedHint.includes('suv') || combinedHint.includes('van')) {
    carType = CAR_WASH_CAR_TYPES[2];
  } else if (combinedHint.includes('sedan')) {
    carType = CAR_WASH_CAR_TYPES[1];
  } else if (combinedHint.includes('hatchback') || combinedHint.includes('chhoti')) {
    carType = CAR_WASH_CAR_TYPES[0];
  } else if (!carLineMatch) {
    return null;
  }

  const { surcharge, totalPrice } = computeCarWashTotal(pkg.id, carType.id);
  return {
    isFixedPackage: true,
    packageId: pkg.id,
    packageNameEn: pkg.nameEn,
    packageNameUr: pkg.nameUr,
    carTypeId: carType.id,
    carTypeEn: carType.labelEn,
    carTypeUr: carType.labelUr,
    surcharge,
    fixedPrice: totalPrice,
  };
}

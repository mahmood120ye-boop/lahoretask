export type CanonicalSkill =
  | 'Handyman'
  | 'Solar'
  | 'Mobile Car Wash'
  | 'City Courier'
  | 'Wedding Rental';

export const ACTIVE_CANONICAL_SKILLS: readonly CanonicalSkill[] = [
  'Handyman',
  'Solar',
  'Mobile Car Wash',
] as const;

export const OPTIONAL_COMING_SOON_SKILLS: readonly CanonicalSkill[] = [
  'Wedding Rental',
  'City Courier',
] as const;

export const ALL_CANONICAL_SKILLS: readonly CanonicalSkill[] = [
  ...ACTIVE_CANONICAL_SKILLS,
  ...OPTIONAL_COMING_SOON_SKILLS,
] as const;

export const SPECIALTY_MAX_LENGTH = 80;

export const CANONICAL_SKILL_LABELS: Record<
  CanonicalSkill,
  { en: string; ur: string; subtitleEn: string; subtitleUr: string; comingSoon?: boolean }
> = {
  Handyman: {
    en: 'Handyman',
    ur: 'Handyman',
    subtitleEn: 'AC, Plumbing, Electrician & more',
    subtitleUr: 'AC, Plumbing, Electrician aur mazeed',
  },
  Solar: {
    en: 'Solar',
    ur: 'Solar',
    subtitleEn: 'Solar panel wash & check',
    subtitleUr: 'Solar plates ki dhulai aur jaanch',
  },
  'Mobile Car Wash': {
    en: 'Mobile Car Wash',
    ur: 'Mobile Car Wash',
    subtitleEn: 'Doorstep fixed-price wash',
    subtitleUr: 'Ghar par fixed-rate gari dhulai',
  },
  'Wedding Rental': {
    en: 'Wedding Rental',
    ur: 'Wedding Rental',
    subtitleEn: 'Coming Soon',
    subtitleUr: 'Jald Aa Raha Hai',
    comingSoon: true,
  },
  'City Courier': {
    en: 'City Courier',
    ur: 'City Courier',
    subtitleEn: 'Coming Soon',
    subtitleUr: 'Jald Aa Raha Hai',
    comingSoon: true,
  },
};

function normalizeSingleSkillToken(rawToken: string): CanonicalSkill | null {
  const s = rawToken.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;

  if (
    s === 'all handyman services' ||
    s === 'all handyman' ||
    s === 'general handyman' ||
    s === 'handyman' ||
    s.includes('handyman') ||
    s.includes('home service') ||
    s.includes('ghar ke kaam') ||
    s.includes('ac ') ||
    s === 'ac' ||
    s.includes('plumb') ||
    s.includes('electr') ||
    s.includes('carpenter') ||
    s.includes('paint') ||
    s.includes('appliance') ||
    s.includes('pest') ||
    s.includes('repair')
  ) {
    return 'Handyman';
  }

  if (s === 'solar' || s.includes('solar') || s.includes('panel')) {
    return 'Solar';
  }

  if (
    s === 'mobile car wash' ||
    s === 'car wash' ||
    s === 'carwash' ||
    s === 'wash' ||
    s.includes('car wash') ||
    s.includes('carwash') ||
    s.includes('wash') ||
    s.includes('gari') ||
    s.includes('dhulai') ||
    s.includes('ceramic') ||
    s.includes('detail')
  ) {
    return 'Mobile Car Wash';
  }

  if (
    s === 'city courier' ||
    s === 'courier' ||
    s.includes('courier') ||
    s.includes('delivery') ||
    s.includes('parcel') ||
    s.includes('rider')
  ) {
    return 'City Courier';
  }

  if (
    s === 'wedding rental' ||
    s === 'rentals' ||
    s === 'rental' ||
    s.includes('rental') ||
    s.includes('wedding') ||
    s.includes('bridal') ||
    s.includes('jora') ||
    s.includes('sherwani') ||
    s.includes('jewel') ||
    s.includes('dress') ||
    s.includes('kiraye')
  ) {
    return 'Wedding Rental';
  }

  return null;
}

/**
 * Splits a comma-separated specialty string, trims, and normalizes legacy values
 * into canonical skill tokens.
 */
export function parseSkills(specialty?: string | null): CanonicalSkill[] {
  const raw = String(specialty || '').trim();
  if (!raw) return [];

  const found = new Set<CanonicalSkill>();
  const parts = raw.split(/[,/|]+/);
  for (const part of parts) {
    const token = normalizeSingleSkillToken(part);
    if (token) {
      found.add(token);
    }
  }
  return Array.from(found);
}

/**
 * Joins canonical skills with ", " and keeps length <= 80 chars.
 */
export function serializeSkills(skills: readonly string[]): string {
  const normalized: CanonicalSkill[] = [];
  for (const raw of skills) {
    const token = normalizeSingleSkillToken(raw);
    if (token && !normalized.includes(token)) {
      normalized.push(token);
    }
  }
  let result = '';
  for (const skill of normalized) {
    const candidate = result ? `${result}, ${skill}` : skill;
    if (candidate.length <= SPECIALTY_MAX_LENGTH) {
      result = candidate;
    } else {
      break;
    }
  }
  return result;
}

/**
 * Maps a booking/job categoryId to its canonical partner skill token.
 */
export function jobSkillForCategory(categoryId?: string | null): CanonicalSkill {
  switch ((categoryId || '').trim().toLowerCase()) {
    case 'solar':
      return 'Solar';
    case 'carwash':
      return 'Mobile Car Wash';
    case 'courier':
      return 'City Courier';
    case 'rentals':
      return 'Wedding Rental';
    case 'handyman':
    default:
      return 'Handyman';
  }
}

/**
 * Case-insensitive check whether a partner's specialty contains jobSkill.
 */
export function partnerHasSkill(
  specialty: string | undefined | null,
  jobSkill: string | undefined | null
): boolean {
  const targetNorm = normalizeSingleSkillToken(String(jobSkill || ''))?.toLowerCase() ||
    String(jobSkill || '').trim().toLowerCase();
  if (!targetNorm) return false;
  const parsed = parseSkills(specialty);
  return parsed.some((s) => s.toLowerCase() === targetNorm);
}

/**
 * Safely appends a skill to an existing specialty string with duplicate
 * and 80-char length guards.
 */
export function addSkillToSpecialty(
  currentSpecialty: string | undefined | null,
  skillToAdd: CanonicalSkill
):
  | { ok: true; nextSpecialty: string; alreadyPresent: boolean }
  | { ok: false; errorEn: string; errorUr: string } {
  const existing = parseSkills(currentSpecialty);
  if (existing.includes(skillToAdd)) {
    return {
      ok: true,
      nextSpecialty: serializeSkills(existing),
      alreadyPresent: true,
    };
  }
  const combined = [...existing, skillToAdd];
  const joined = combined.join(', ');
  if (joined.length > SPECIALTY_MAX_LENGTH) {
    return {
      ok: false,
      errorEn: `Cannot add skill — specialty exceeds ${SPECIALTY_MAX_LENGTH} characters.`,
      errorUr: `Skill add nahi ho saki — specialty ${SPECIALTY_MAX_LENGTH} harf se lambi ho rahi hai.`,
    };
  }
  return {
    ok: true,
    nextSpecialty: joined,
    alreadyPresent: false,
  };
}

export function formatSkillsDisplay(
  specialty: string | undefined | null,
  isUr: boolean
): string {
  const parsed = parseSkills(specialty);
  if (parsed.length === 0) {
    return String(specialty || '').trim();
  }
  return parsed
    .map((s) => (isUr ? CANONICAL_SKILL_LABELS[s].ur : CANONICAL_SKILL_LABELS[s].en))
    .join(', ');
}

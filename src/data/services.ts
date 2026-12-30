import { CategoryId, LanguageMode, ServiceCategory } from '../types';
import { HANDYMAN_ALL_SERVICES, HANDYMAN_HERO_IMAGE } from './handyman';

export const HERO_IMAGE = '/src/assets/images/hero_getserve_concierge_1796759617649.jpg';
export const HOME_HERO_BANNER_IMAGE = '/src/assets/images/hero_handyman_clean_banner_1797847710086.jpg';
export const DEFAULT_AVATAR = '/src/assets/images/avatar_concierge_member_1796759618955.jpg';

export const SERVICE_AREAS_LAHORE =
  'All Lahore (Pura Lahore) — DHA, Gulberg, Model Town, Johar Town, Cantt, Bahria, Iqbal Town & more';

export const SERVICE_AREAS_LAHORE_UR =
  'All Lahore (Pura Lahore) — DHA, Gulberg, Model Town, Johar Town, Cantt, Bahria, Iqbal Town aur mazeed';

export function getServiceAreasLahore(lang: LanguageMode): string {
  return lang === 'ur' ? SERVICE_AREAS_LAHORE_UR : SERVICE_AREAS_LAHORE;
}

export function formatAreaOptionLabel(area: string, _lang?: LanguageMode): string {
  const normalized = (area || '').trim().toLowerCase();
  if (
    normalized === 'all lahore' ||
    normalized === 'poora lahore' ||
    normalized === 'pura lahore' ||
    normalized === 'all lahore (pura lahore)'
  ) {
    return 'All Lahore (Pura Lahore)';
  }
  return area;
}

export const LAHORE_AREA_OPTIONS = [
  'All Lahore',
  'DHA',
  'Gulberg',
  'Model Town',
  'Johar Town',
  'Cantt',
  'Bahria',
  'Iqbal Town',
  'Shahdara',
  'Township',
  'Faisal Town',
  'Garden Town',
  'Samanabad',
  'Wapda Town',
  'Askari',
  'Gulshan-e-Ravi',
  'Shadbagh',
  'Nishtar Colony',
  'Green Town',
  'Kot Lakhpat',
] as const;

export const ADMIN_CONTACT_EMAIL = 'lahoretask@gmail.com';
export const ADMIN_CONTACT_PHONE = '0325-9883600';
export const ADMIN_CONTACT_TEL = 'tel:03259883600';
export const ADMIN_WALLET_NUMBER = '03259883600';

export function formatPKR(amount: number, unit?: string): string {
  const formatted = `Rs. ${amount.toLocaleString('en-PK')}`;
  return unit ? `${formatted}${unit}` : formatted;
}

export const COMING_SOON_CATEGORY_IDS: ReadonlySet<CategoryId> = new Set([
  'courier',
  'rentals',
]);

export function isComingSoonCategory(categoryId: string | null | undefined): boolean {
  return Boolean(categoryId && COMING_SOON_CATEGORY_IDS.has(categoryId as CategoryId));
}

export const SERVICE_CATEGORIES: ServiceCategory[] = [
  {
    id: 'handyman',
    index: '01',
    name: 'Handyman & Home Services',
    romanTitle: 'Handyman Aur Ghar Ke Kaam',
    tagline: 'AC, Plumbing, Electrician & more',
    romanTagline: 'AC, Plumbing, Electrician aur mazeed',
    description:
      'Verified technicians for AC service, plumbing, electrical work, carpentry, painting, appliances, deep cleaning, and pest control.',
    romanDescription:
      'AC service, plumbing, electrician, carpenter, painter, appliance repair, deep cleaning aur pest control ke liye verified partners.',
    image: HANDYMAN_HERO_IMAGE,
    startingPrice: 500,
    subServices: HANDYMAN_ALL_SERVICES,
  },
  {
    id: 'solar',
    index: '02',
    name: 'Solar Service',
    romanTitle: 'Solar Safai',
    tagline: 'Clean panels & full power',
    romanTagline: 'Saaf plates aur poori bijli',
    description:
      'Pure-water solar wash, deep wash, bird-proofing mesh, and annual care plans at your home.',
    romanDescription:
      'Ghar aakar solar plates ki safai, gehri dhulai, parindon se bachao jaali aur saalana mansuba.',
    image: '/src/assets/images/solar_safai_worker_1796986754516.jpg',
    startingPrice: 800,
    subServices: [
      {
        id: 'solar-wash',
        categoryId: 'solar',
        name: 'Solar Wash',
        romanName: 'Solar Safai',
        description:
          'Soft brush pure-water wash to clear dust and smog from up to 12 panels.',
        romanDescription:
          '12 solar plates tak naram brush aur saaf pani se mitti aur dhool ki mukammal safai.',
        price: 800,
        duration: '45 min',
        romanDuration: '45 minute',
        highlights: ['Clean pure water wash', 'Soft zero-scratch brush', 'Power check after wash'],
        romanHighlights: [
          'Saaf pani se dhulai',
          'Naram bina kharash brush',
          'Dhulai ke baad bijli check',
        ],
      },
      {
        id: 'solar-deep-wash',
        categoryId: 'solar',
        name: 'Deep Wash + Checking',
        romanName: 'Gehri Safai aur Inverter Jaanch',
        description:
          'Full multi-pass panel wash, bird mark cleaning, inverter check, and wire check.',
        romanDescription:
          'Plates ki gehri safai, parindon ke daagh khatam, aur inverter aur taaron ki jaanch.',
        price: 1500,
        duration: '90 min',
        romanDuration: '90 minute',
        highlights: ['Deep frame & glass wash', 'Inverter & earthing check', 'Clean output report'],
        romanHighlights: [
          'Frame aur sheeshe ki gehri safai',
          'Inverter aur tar ki jaanch',
          'Saaf bijli ki tafseel',
        ],
      },
      {
        id: 'solar-mesh-sealing',
        categoryId: 'solar',
        name: 'Bird-Proofing',
        romanName: 'Parindon Se Bachao Jaali',
        description:
          'Strong mesh around panels and safe wire covers so birds cannot nest underneath.',
        romanDescription:
          'Solar plates ke charon taraf mazboot jaali aur taaron ka cover taake parinde neeche na baithein.',
        price: 4500,
        duration: '3 hrs',
        romanDuration: '3 ghante',
        highlights: ['No-drill safe clips', 'Heat-safe wire cover', '2-year work guarantee'],
        romanHighlights: [
          'Bina surakh mazboot clips',
          'Garmi se mehfooz tar cover',
          '2 saal ke kaam ki guarantee',
        ],
      },
      {
        id: 'solar-annual-plan',
        categoryId: 'solar',
        name: 'Annual Plan',
        romanName: 'Saalana Solar Safai Mansuba',
        description:
          'Six scheduled washes across the full year plus fast inverter check support in Lahore.',
        romanDescription:
          'Poore saal mein 6 dafa Solar Safai aur Lahore mein tez inverter madad.',
        price: 7500,
        duration: 'Full Year',
        romanDuration: 'Poora Saal',
        highlights: ['6 planned visits', 'Priority same-day team', 'Battery & grid check'],
        romanHighlights: [
          '6 tay shuda visits',
          'Tarjeehi usi din team',
          'Battery aur bijli ki jaanch',
        ],
      },
    ],
  },
  {
    id: 'rentals',
    index: '03',
    name: 'Wedding Dress & Jewellery Rental',
    romanTitle: 'Shadi Jora aur Jewellery Kiraya',
    tagline: 'Bridal, Groom & 1 Carat Gold Plated Look',
    romanTagline: 'Bridal, Groom aur 1 Carat Gold Plated Look',
    description:
      'Verified bridal dresses, groom sherwanis, and 1 Carat Gold Plated Look bridal jewellery with in-app escrow & KYC safety.',
    romanDescription:
      'Verified bridal joray, groom sherwani aur 1 Carat Gold Plated Look jewellery in-app escrow aur KYC safety ke sath.',
    image: '/src/assets/images/card_wedding_royal_collage_1797537799931.jpg',
    startingPrice: 3000,
    subServices: [
      {
        id: 'rentals-drill-machine',
        categoryId: 'rentals',
        name: 'Drill Machine',
        romanName: 'Drill Machine (Bits Ke Sath)',
        description:
          'Strong hammer drill machine with wall, steel, and wood bits delivered to your door.',
        romanDescription:
          'Mazboot drill machine aur deewar, loha, lakri ke bits aapke ghar tak delivery ke sath.',
        price: 300,
        priceUnit: '/day',
        romanPriceUnit: '/din',
        duration: '24 hr rental',
        romanDuration: '24 ghante kiraya',
        highlights: ['Full bit box included', 'Extension wire included', 'Same-day Lahore delivery'],
        romanHighlights: [
          'Mukammal bit dabba shamil',
          'Lambi bijli tar shamil',
          'Usi din Lahore mein delivery',
        ],
      },
      {
        id: 'rentals-generator',
        categoryId: 'rentals',
        name: 'Generator',
        romanName: 'Kam Shor Generator (5 kVA)',
        description:
          'Low-noise backup generator for home events and dinners, ready to run with setup.',
        romanDescription:
          'Ghar ki dawat aur taqreeb ke liye kam shor wala generator, mukammal setup ke sath.',
        price: 6500,
        priceUnit: '/day',
        romanPriceUnit: '/din',
        duration: '24 hr rental',
        romanDuration: '24 ghante kiraya',
        highlights: ['Quiet home unit', 'Setup technician included', 'Heavy-duty power lead'],
        romanHighlights: [
          'Kam shor gharailu machine',
          'Setup partner shamil',
          'Mazboot bijli tar',
        ],
      },
      {
        id: 'rentals-place-settings',
        categoryId: 'rentals',
        name: 'Brass Plates',
        romanName: 'Peetal Plates aur Bartan (50 Mehmaan)',
        description:
          'Gold cutlery, clean glasses, and pressed table cloths prepared for 50 wedding guests.',
        romanDescription:
          '50 mehmaanon ke liye sunehri bartan, saaf glass, peetal plates aur istri shuda mezposh.',
        price: 18000,
        priceUnit: '/event',
        romanPriceUnit: '/taqreeb',
        duration: '48 hr rental',
        romanDuration: '48 ghante kiraya',
        highlights: ['50 guest full setup', 'Pressed clean linens', 'Pickup & wash included'],
        romanHighlights: [
          '50 mehmaanon ka poora setup',
          'Saaf istri shuda kapre',
          'Wapisi aur dhulai shamil',
        ],
      },
      {
        id: 'rentals-estate-marquee',
        categoryId: 'rentals',
        name: 'Marquee',
        romanName: 'Poora Bagh Pandal (120 Mehmaan)',
        description:
          'Full lawn marquee tent, warm lights, and classic chairs set up for 120 guests.',
        romanDescription:
          '120 mehmaanon ke liye bagh ka pandal, roshniyan aur kursi setup ghar ke bagh mein.',
        price: 55000,
        priceUnit: '/event',
        romanPriceUnit: '/taqreeb',
        duration: '72 hr rental',
        romanDuration: '72 ghante kiraya',
        highlights: ['Custom lawn layout', 'Warm lights included', 'Setup & removal team'],
        romanHighlights: [
          'Bagh ke mutabiq setup',
          'Khushnuma roshniyan shamil',
          'Laganay aur utarnay ki team',
        ],
      },
    ],
  },
  {
    id: 'carwash',
    index: '04',
    name: 'Mobile Car Wash',
    romanTitle: 'Ghar Pe Gari Dhulai',
    tagline: 'Car wash right in your driveway',
    romanTagline: 'Aapke ghar par gari ki safai',
    description:
      'Mobile foam wash, deep wash, ceramic shine, and dual car packages at your doorstep.',
    romanDescription:
      'Ghar baithe jhaag dhulai, gehri dhulai, ceramic chamak aur 2 garion ki ek sath dhulai.',
    image: '/src/assets/images/mobile_car_wash_1796847592389.jpg',
    startingPrice: 800,
    subServices: [
      {
        id: 'carwash-exterior',
        categoryId: 'carwash',
        name: 'Foam Wash',
        romanName: 'Jhaag Dhulai',
        description:
          'Thick snow foam wash, wheel rinse, soft microfiber dry, and shiny tire polish.',
        romanDescription:
          'Ghaara baraf jhaag dhulai, tyre aur rim ki safai, aur naram kapre se chamak.',
        price: 800,
        duration: '45 min',
        romanDuration: '45 minute',
        highlights: ['Thick snow foam', 'Alloy & tire shine', 'Clean streak-free glass'],
        romanHighlights: [
          'Ghaara baraf jhaag',
          'Rim aur tyre ki chamak',
          'Bina daagh saaf sheesha',
        ],
      },
      {
        id: 'carwash-deep-wash',
        categoryId: 'carwash',
        name: 'Deep Wash',
        romanName: 'Gehri Dhulai aur Andar Safai',
        description:
          'Full outer wash, engine bay wipe, deep seat vacuum, and clean dashboard care.',
        romanDescription:
          'Bahar ki mukammal dhulai, engine safai, seats ki safai aur dashboard ki chamak.',
        price: 1500,
        duration: '75 min',
        romanDuration: '75 minute',
        highlights: ['Full body & wheel wash', 'Deep carpet & seat vacuum', 'AC vent clean'],
        romanHighlights: [
          'Poori gari aur tyre dhulai',
          'Farsh aur seats ki gehri safai',
          'AC hawa ke rasto ki safai',
        ],
      },
      {
        id: 'carwash-ceramic',
        categoryId: 'carwash',
        name: 'Ceramic',
        romanName: 'Ceramic Chamak aur Chamra Hifazat',
        description:
          'Water-shield ceramic coat with soft leather seat care for lasting showroom shine.',
        romanDescription:
          'Pani aur mitti se bachao wali ceramic polish aur leather seats ki hifazat.',
        price: 4500,
        duration: '2.5 hrs',
        romanDuration: '2.5 ghante',
        highlights: ['6-month water shield', 'Soft leather seat care', 'Headlight clear polish'],
        romanHighlights: [
          '6 mahine pani se bachao',
          'Naram leather seat hifazat',
          'Headlight saaf chamak',
        ],
      },
      {
        id: 'carwash-dual',
        categoryId: 'carwash',
        name: 'Dual Car',
        romanName: '2 Garion Ka Package',
        description:
          'Deep wash and inside cleaning for two family cars in one home visit.',
        romanDescription:
          'Ek hi visit mein ghar ki 2 garion ki mukammal andar aur bahar se dhulai.',
        price: 2800,
        duration: '2 hrs',
        romanDuration: '2 ghante',
        highlights: ['2 cars in one visit', 'Two trained washers', 'Fast morning slot'],
        romanHighlights: [
          'Ek visit mein 2 garian',
          'Do tajurbakar dhulai walay',
          'Subah ka tez waqt',
        ],
      },
    ],
  },
  {
    id: 'courier',
    index: '05',
    name: 'City Courier',
    romanTitle: 'Shehar Courier',
    tagline: 'Fast, safe Lahore parcel delivery',
    romanTagline: 'Lahore mein tez aur mehfooz delivery',
    description:
      'Trusted riders and AC vans for documents, gift parcels, valuables, and half-day chauffeur van.',
    romanDescription:
      'Kaghazat, tohfe, qeemti saman aur 4 ghante AC gari ke liye bharosemand courier.',
    image: '/src/assets/images/courier_lahoretask_brand_1796987075418.jpg',
    startingPrice: 350,
    subServices: [
      {
        id: 'courier-express-docs',
        categoryId: 'courier',
        name: 'Document',
        romanName: 'Kaghazat Delivery',
        description:
          'Fast sealed folder delivery by verified bike rider anywhere in Lahore.',
        romanDescription:
          'Lahore mein kahin bhi band kaghazat aur files ki tez aur mehfooz delivery.',
        price: 350,
        duration: 'Under 45 min',
        romanDuration: '45 minute se kam',
        highlights: ['Waterproof file pouch', 'Photo & OTP proof', 'Direct rider contact'],
        romanHighlights: [
          'Pani se mehfooz file pouch',
          'Tasveer aur OTP saboot',
          'Seedha rider se rabta',
        ],
      },
      {
        id: 'courier-luxury-parcel',
        categoryId: 'courier',
        name: 'Gift Parcel',
        romanName: 'Tohfa Parcel (AC Gari)',
        description:
          'Clean AC car delivery for flowers, cakes, and gift boxes across the city.',
        romanDescription:
          'Cake, phool aur tohfe ke dabbon ke liye thandi AC gari mein hifazat ke sath delivery.',
        price: 650,
        duration: '90 min',
        romanDuration: '90 minute',
        highlights: ['Cool AC car cabin', 'Careful hand delivery', 'SMS update on arrival'],
        romanHighlights: [
          'Thandi AC gari',
          'Hifazat se hath mein delivery',
          'Pohnchnay par SMS ittila',
        ],
      },
      {
        id: 'courier-fine-art',
        categoryId: 'courier',
        name: 'Valuables',
        romanName: 'Qeemti Saman',
        description:
          'Locked box delivery for high-value items with PIN confirmation at handover.',
        romanDescription:
          'Qeemti saman ke liye tala band dabba aur PIN tasdeeq ke sath mehfooz courier.',
        price: 2500,
        duration: 'Scheduled',
        romanDuration: 'Tay Waqt',
        highlights: ['PIN code handover', 'Sealed padded lockbox', 'Direct non-stop trip'],
        romanHighlights: [
          'PIN code se hawala',
          'Tala band mehfooz dabba',
          'Seedha bina ruke safar',
        ],
      },
      {
        id: 'courier-half-day',
        categoryId: 'courier',
        name: 'Chauffeur Van',
        romanName: 'Driver Wali Van (4 Ghante)',
        description:
          'Private AC van and driver with helper for multi-stop Lahore delivery or luggage.',
        romanDescription:
          '4 ghante ke liye driver aur madadgar ke sath AC van, poore Lahore mein kahin bhi.',
        price: 6000,
        duration: '4 hrs',
        romanDuration: '4 ghante',
        highlights: ['Multiple Lahore stops', 'Uniformed driver & helper', 'Fuel included in city'],
        romanHighlights: [
          'Lahore mein kayi jagah stops',
          'Wardi wala driver aur madadgar',
          'Shehar mein petrol shamil',
        ],
      },
    ],
  },
];

export interface CountryThresholdConfig {
  code: string;
  name: string;
  isEu: boolean;
  defaultLimitEur: number;
  note?: string;
}

export const DEFAULT_COUNTRY_CODE = 'DE';
export const EU_TOTAL_CROSS_BORDER_LIMIT_EUR = 100_000;

export const COUNTRY_OPTIONS: CountryThresholdConfig[] = [
  {
    code: 'DE',
    name: 'Deutschland',
    isEu: true,
    defaultLimitEur: 25_000,
    note: '§ 19 UStG Vorjahres-/Standardgrenze (25.000 €)',
  },
  {
    code: 'AT',
    name: 'Österreich',
    isEu: true,
    defaultLimitEur: 55_000,
    note: 'Richtwert AT-Kleinunternehmergrenze (55.000 €)',
  },
  {
    code: 'BE',
    name: 'Belgien',
    isEu: true,
    defaultLimitEur: 25_000,
  },
  {
    code: 'BG',
    name: 'Bulgarien',
    isEu: true,
    defaultLimitEur: 51_130,
  },
  {
    code: 'DK',
    name: 'Dänemark',
    isEu: true,
    defaultLimitEur: 6_700,
  },
  {
    code: 'EE',
    name: 'Estland',
    isEu: true,
    defaultLimitEur: 40_000,
  },
  {
    code: 'FI',
    name: 'Finnland',
    isEu: true,
    defaultLimitEur: 20_000,
  },
  {
    code: 'FR',
    name: 'Frankreich',
    isEu: true,
    defaultLimitEur: 85_000,
  },
  {
    code: 'GR',
    name: 'Griechenland',
    isEu: true,
    defaultLimitEur: 10_000,
  },
  {
    code: 'IE',
    name: 'Irland',
    isEu: true,
    defaultLimitEur: 85_000,
  },
  {
    code: 'IT',
    name: 'Italien',
    isEu: true,
    defaultLimitEur: 85_000,
  },
  {
    code: 'HR',
    name: 'Kroatien',
    isEu: true,
    defaultLimitEur: 60_000,
  },
  {
    code: 'LV',
    name: 'Lettland',
    isEu: true,
    defaultLimitEur: 50_000,
  },
  {
    code: 'LT',
    name: 'Litauen',
    isEu: true,
    defaultLimitEur: 45_000,
  },
  {
    code: 'LU',
    name: 'Luxemburg',
    isEu: true,
    defaultLimitEur: 50_000,
  },
  {
    code: 'MT',
    name: 'Malta',
    isEu: true,
    defaultLimitEur: 35_000,
  },
  {
    code: 'NL',
    name: 'Niederlande',
    isEu: true,
    defaultLimitEur: 20_000,
  },
  {
    code: 'PL',
    name: 'Polen',
    isEu: true,
    defaultLimitEur: 46_000,
  },
  {
    code: 'PT',
    name: 'Portugal',
    isEu: true,
    defaultLimitEur: 15_000,
  },
  {
    code: 'RO',
    name: 'Rumänien',
    isEu: true,
    defaultLimitEur: 60_000,
  },
  {
    code: 'SE',
    name: 'Schweden',
    isEu: true,
    defaultLimitEur: 10_500,
  },
  {
    code: 'SK',
    name: 'Slowakei',
    isEu: true,
    defaultLimitEur: 50_000,
  },
  {
    code: 'SI',
    name: 'Slowenien',
    isEu: true,
    defaultLimitEur: 60_000,
  },
  {
    code: 'ES',
    name: 'Spanien',
    isEu: true,
    defaultLimitEur: 85_000,
  },
  {
    code: 'CZ',
    name: 'Tschechien',
    isEu: true,
    defaultLimitEur: 80_000,
  },
  {
    code: 'HU',
    name: 'Ungarn',
    isEu: true,
    defaultLimitEur: 31_000,
  },
  {
    code: 'CY',
    name: 'Zypern',
    isEu: true,
    defaultLimitEur: 15_600,
  },
  {
    code: 'CH',
    name: 'Schweiz (Drittland)',
    isEu: false,
    defaultLimitEur: 100_000,
    note: 'Nicht-EU / Ausfuhrlieferung',
  },
  {
    code: 'OTHER',
    name: 'Sonstiges Drittland',
    isEu: false,
    defaultLimitEur: 100_000,
    note: 'Nicht-EU / Ausfuhrlieferung',
  },
];

const COUNTRY_MAP = new Map(COUNTRY_OPTIONS.map((c) => [c.code, c]));

export function normalizeCountryCode(code?: string): string {
  if (!code || typeof code !== 'string') return DEFAULT_COUNTRY_CODE;
  const upper = code.trim().toUpperCase();
  return COUNTRY_MAP.has(upper) ? upper : DEFAULT_COUNTRY_CODE;
}

export function getCountryConfig(code?: string): CountryThresholdConfig {
  const normalized = normalizeCountryCode(code);
  return COUNTRY_MAP.get(normalized) ?? COUNTRY_OPTIONS[0];
}

export function getCountryName(code?: string): string {
  return getCountryConfig(code).name;
}

export function getCountryLimitEur(
  code?: string,
  customLimits?: Record<string, number>
): number {
  const normalized = normalizeCountryCode(code);
  const custom = customLimits?.[normalized];
  if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
    return custom;
  }
  return getCountryConfig(normalized).defaultLimitEur;
}

import type { DownPaymentMode } from './analysis';
import type { MetricKey } from './metrics';
import type { RentValueSource } from './rent-values';
import type { UnitRentConfig } from './unit-rents';

export type PanelFontSize = 'compact' | 'standard' | 'large';
export type ModeId = 'rental' | 'flip' | 'brrrr';
/** `recommended` is retained only to migrate records saved before underwriting estimates became the default. */
export type TaxValueSource = 'zip' | 'recommended' | 'rate' | 'history';

export type ParamKey =
  | 'price'
  | 'percentDown'
  | 'interestRate'
  | 'closingCostRate'
  | 'pmiRate'
  | 'additionalCashInvestment'
  | 'monthlyRent'
  | 'propertyTaxRate'
  | 'insuranceRate'
  | 'vacancyRate'
  | 'maintenanceRate'
  | 'capExRate'
  | 'managementRate'
  | 'arv'
  | 'rehabBudget'
  | 'holdMonths'
  | 'sellingCostRate'
  | 'maoRulePercent'
  | 'refiLtv'
  | 'refiRate'
  | 'refiCostRate'
  | 'seasoningMonths';

export interface RentEstimate {
  min: number;
  iqrlow: number;
  mid: number;
  iqrhigh: number;
  max: number;
}

export interface TaxHistoryEntry {
  year: number;
  annualAmount: number | null;
  assessedValue: number | null;
  landValue?: number | null;
  improvementValue?: number | null;
}

export interface ListingTaxDetails {
  /** Most recent paid/reported annual tax, not a purchase-price estimate. */
  annualAmount?: number | null;
  year?: number | null;
  assessedValue?: number | null;
  landValue?: number | null;
  improvementValue?: number | null;
  /** Forward-looking tax estimate shown by the site's payment calculator. */
  estimatedAnnualAmount?: number | null;
  estimatedMonthlyAmount?: number | null;
  sourceKind?: 'public-history' | 'listing-reported' | 'payment-estimate';
  sourceLabel?: string;
  annualSourceLabel?: string;
  estimatedSourceLabel?: string;
  history?: TaxHistoryEntry[];
}

export interface ListingDetails {
  schemaVersion?: number;
  enrichedAt?: number;
  source?: 'redfin' | 'zillow' | 'homes';
  listingStatus?: 'active' | 'pending' | 'sold' | 'rental' | 'off-market' | null;
  propertyType?: string | null;
  yearBuilt?: number | null;
  lotSizeSqft?: number | null;
  parkingSpaces?: number | null;
  stories?: number | null;
  daysOnMarket?: number | null;
  listedDate?: string | null;
  mlsId?: string | null;
  brokerage?: string | null;
  description?: string | null;
  tax?: ListingTaxDetails;
  extraFacts?: Array<{ label: string; value: string }>;
}

export interface Comp {
  source: 'redfin' | 'zillow' | 'homes';
  propertyID: string;
  kind: 'rent' | 'sold';
  address: string;
  amount: number;
  amountLabel: 'rent' | 'list' | 'sold' | 'last-list';
  listingStatus?: 'active' | 'sold';
  beds: string;
  baths: string;
  sqft: string;
  url: string;
  listingLinks?: Array<{
    source: 'redfin' | 'zillow' | 'homes';
    propertyID?: string;
    url: string;
  }>;
  soldDate?: string | null;
  capturedAt: number;
  unitGroupId?: string;
}

export type StoredLocalParams = {
  mode?: ModeId | null;
  sliderValue?: number;
  rentValueSource?: RentValueSource;
  taxValueSource?: TaxValueSource;
  /** Editable per-house override for the matched underwriting baseline, expressed as a percent. */
  zipTaxRate?: number | null;
  taxHistoryYear?: number | null;
  unitRent?: UnitRentConfig | null;
  cardMetrics?: Partial<Record<ModeId, MetricKey[]>>;
  downPaymentMode?: DownPaymentMode | null;
  downPaymentDollars?: number | null;
} & Partial<Record<Exclude<ParamKey, 'monthlyRent'>, number | null>>;

export interface House {
  source?: 'redfin' | 'zillow' | 'homes';
  address: string;
  price: string;
  beds: string;
  baths: string;
  sqft: string;
  propertyID: string;
  url: string;
  latitude: number | null;
  longitude: number | null;
  rentEstimate?: RentEstimate | null;
  rentError?: string | null;
  apiTaxRate?: number | null;
  taxError?: string | null;
  hoa?: number;
  details?: ListingDetails;
  rev?: number;
  lastWriter?: string | null;
  localParams?: StoredLocalParams;
  comps?: Comp[];
}

export interface GlobalParameters {
  percentDown: number;
  downPaymentMode: DownPaymentMode;
  downPaymentDollars: number;
  interestRate: number;
  cardMetrics: Partial<Record<ModeId, MetricKey[]>>;
  mode: ModeId;
  isDarkMode: boolean;
  fontSize: PanelFontSize;
  propertyTaxRate?: number | null;
  vacancyRate: number;
  maintenanceRate: number;
  capExRate: number;
  managementRate: number;
  insuranceRate: number;
  closingCostRate: number;
  pmiRate: number;
  holdMonths: number;
  sellingCostRate: number;
  maoRulePercent: number;
  refiLtv: number;
  refiRate: number;
  refiCostRate: number;
  seasoningMonths: number;
  paramsVersion?: number;
}

export type SortOrder = 'newest' | MetricKey;

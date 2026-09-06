import type { House, ListingDetails } from './types';

export interface ZillowEnrichmentTabRequest {
  action: 'startZillowEnrichment';
  propertyID: string;
  url: string;
}

const MEANINGFUL_DETAIL_FIELDS: Array<keyof ListingDetails> = [
  'propertyType',
  'yearBuilt',
  'lotSizeSqft',
  'parkingSpaces',
  'stories',
  'daysOnMarket',
  'listedDate',
  'mlsId',
  'brokerage',
  'description'
];

const present = (value: unknown) => value !== null && value !== undefined && value !== '';

/**
 * Results/map cards provide the basic underwriting facts. A detail page is considered
 * complete only when it contributes at least one supplemental listing fact; a timestamp
 * merely proves that a message ran and is not evidence that Zillow exposed any data.
 */
export function hasSupplementalListingDetails(
  house: Pick<House, 'details' | 'hoa'>
): boolean {
  if (present(house.hoa)) return true;
  const details = house.details;
  if (!details) return false;
  if (MEANINGFUL_DETAIL_FIELDS.some((field) => present(details[field]))) return true;
  return Array.isArray(details.extraFacts) && details.extraFacts.some((fact) =>
    present(fact?.label) && present(fact?.value));
}

/**
 * Zillow canonicalizes detail URLs during navigation, including removing fragments.
 * Ask the extension worker to create the enrichment tab so it can identify that exact
 * tab later without putting a marker in a URL Zillow controls.
 */
export function enrichmentTabRequest(
  url: string,
  source: 'redfin' | 'zillow' | 'homes' | undefined,
  propertyID: string
): ZillowEnrichmentTabRequest | null {
  if (source !== 'zillow') return null;
  return { action: 'startZillowEnrichment', propertyID, url };
}

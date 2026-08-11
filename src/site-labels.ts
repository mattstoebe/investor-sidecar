export type ListingSource = 'redfin' | 'zillow' | 'homes';

export const SITE_NAMES: Record<ListingSource, string> = {
  redfin: 'Redfin',
  zillow: 'Zillow',
  homes: 'Homes.com'
};

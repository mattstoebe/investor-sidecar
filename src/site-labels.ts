export type ListingSource = 'redfin' | 'zillow' | 'homes';

export const SITE_NAMES: Record<ListingSource, string> = {
  redfin: 'Redfin',
  zillow: 'Zillow',
  homes: 'Homes.com'
};

export const SITE_START_URLS: Record<ListingSource, string> = {
  redfin: 'https://www.redfin.com/city/29470/IL/Chicago',
  zillow: 'https://www.zillow.com/chicago-il/',
  homes: 'https://www.homes.com/chicago-il/'
};

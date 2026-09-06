import { describe, expect, it } from 'vitest';
import { enrichmentTabRequest, hasSupplementalListingDetails } from '../src/enrichment';

describe('enrichment navigation', () => {
  it('asks the worker to create and track the exact Zillow enrichment tab', () => {
    expect(enrichmentTabRequest(
      'https://www.zillow.com/homedetails/example/123_zpid/', 'zillow', '123'
    )).toEqual({
      action: 'startZillowEnrichment',
      propertyID: '123',
      url: 'https://www.zillow.com/homedetails/example/123_zpid/'
    });
  });

  it('leaves non-Zillow enrichment tabs on the normal open path', () => {
    expect(enrichmentTabRequest('https://www.redfin.com/example', 'redfin', '123')).toBeNull();
  });
});

describe('listing detail completeness', () => {
  it('treats a map/search capture as basic even if an empty merge was timestamped', () => {
    expect(hasSupplementalListingDetails({ details: {
      enrichedAt: 1234,
      listingStatus: 'active',
      extraFacts: []
    } })).toBe(false);
  });

  it.each([
    ['property type', { details: { propertyType: 'Condo' } }],
    ['year built', { details: { yearBuilt: 1925 } }],
    ['HOA', { hoa: 425 }],
    ['extra facts', { details: { extraFacts: [{ label: 'Heating', value: 'Forced air' }] } }]
  ])('recognizes supplemental detail supplied by %s', (_label, listing) => {
    expect(hasSupplementalListingDetails(listing)).toBe(true);
  });
});

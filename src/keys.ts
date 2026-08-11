import type { House } from './types';

export const houseKey = (house: Pick<House, 'propertyID'> & { source?: string }) =>
  `${house.source || 'redfin'}:${house.propertyID}`;

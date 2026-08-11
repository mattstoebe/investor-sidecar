export interface CompLike {
  source: 'redfin' | 'zillow' | 'homes';
  propertyID: string;
  kind: 'rent' | 'sold';
  address: string;
  amount: number;
  url: string;
  unitGroupId?: string;
  listingLinks?: CompListingLink[];
}

export interface CompListingLink {
  source: 'redfin' | 'zillow' | 'homes';
  propertyID?: string;
  url: string;
}

export function compKey(comp: CompLike): string;
export function normalizedCompAddress(address?: string | null): string;
export function samePhysicalComp(left: CompLike, right: CompLike): boolean;
export function compListingLinks(comp: CompLike): CompListingLink[];
export function mergeCompLinks<T extends CompLike>(primary: T, incoming: CompLike): T;
export function mergeDuplicateComps<T extends CompLike>(comps: T[]): T[];
export function mergeDuplicateHouseComps<T extends { comps?: CompLike[] }>(houses: T[]): T[] | null;

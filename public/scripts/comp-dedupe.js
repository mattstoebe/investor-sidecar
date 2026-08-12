/** Identifies a comp within one house's list, for dedupe and removal. */
export function compKey(comp) {
  const base = `${comp?.source}:${comp?.propertyID}:${comp?.kind}`;
  return comp?.kind === 'rent' && comp?.unitGroupId ? `${base}:${comp.unitGroupId}` : base;
}

/** A deliberately simple address fingerprint for cross-site comp dedupe. */
export function normalizedCompAddress(address) {
  return String(address || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Cross-site-only physical identity. Keeping same-site listings separate avoids folding
 * two apartments in one building together. Rent matches also require the same amount;
 * sale sites can legitimately disagree about whether the displayed number is sold/list.
 */
export function samePhysicalComp(left, right) {
  if (!left || !right || left.source === right.source || left.kind !== right.kind) return false;
  if ((left.unitGroupId || '') !== (right.unitGroupId || '')) return false;
  const address = normalizedCompAddress(left.address);
  if (!address || address !== normalizedCompAddress(right.address)) return false;
  return left.kind !== 'rent' || Number(left.amount) === Number(right.amount);
}

/** Returns every known listing URL for a physical comp, including legacy records. */
export function compListingLinks(comp) {
  const candidates = [
    ...(Array.isArray(comp?.listingLinks) ? comp.listingLinks : []),
    comp?.source && comp?.url
      ? { source: comp.source, propertyID: comp.propertyID, url: comp.url }
      : null
  ].filter((link) => link?.source && link?.url);
  const seen = new Set();
  return candidates.filter((link) => {
    const key = `${link.source}:${link.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function mergeCompLinks(primary, incoming) {
  return {
    ...primary,
    listingLinks: compListingLinks({
      ...primary,
      listingLinks: [...compListingLinks(primary), ...compListingLinks(incoming)]
    })
  };
}

/** Collapses legacy cross-site duplicates while retaining each source URL. */
export function mergeDuplicateComps(comps) {
  const merged = [];
  for (const comp of Array.isArray(comps) ? comps : []) {
    const index = merged.findIndex((candidate) =>
      compKey(candidate) === compKey(comp) || samePhysicalComp(candidate, comp));
    if (index === -1) merged.push(comp);
    else merged[index] = mergeCompLinks(merged[index], comp);
  }
  return merged;
}

/** Normalizes every stored house and reports null when no migration is needed. */
export function mergeDuplicateHouseComps(houses) {
  let changed = false;
  const updatedHouses = (Array.isArray(houses) ? houses : []).map((house) => {
    const existing = Array.isArray(house?.comps) ? house.comps : [];
    const comps = mergeDuplicateComps(existing);
    if (comps.length === existing.length
      && comps.every((comp, index) => comp === existing[index])) return house;
    changed = true;
    return { ...house, comps };
  });
  return changed ? updatedHouses : null;
}

/** Pure comp-session helpers shared by the service worker and tests. */

const unitTarget = (value) => value?.unitGroupId || null;

export function isSameCompTarget(current, next) {
  return Boolean(current && next
    && current.targetKey === next.targetKey
    && current.kind === next.kind
    && unitTarget(current) === unitTarget(next));
}

/**
 * A second provider extends the active hunt only when it points at the same subject,
 * comp kind, and optional unit layout. A different target deliberately replaces it.
 */
export function mergeCompSession(current, next) {
  const nextSources = [next.searchSource].filter(Boolean);
  if (!isSameCompTarget(current, next)) {
    return { ...next, searchSources: [...new Set(nextSources)] };
  }

  const currentSources = Array.isArray(current.searchSources)
    ? current.searchSources
    : [current.searchSource].filter(Boolean);
  return {
    ...current,
    ...next,
    tabIds: [...new Set([...(current.tabIds || []), ...(next.tabIds || [])])],
    searchSources: [...new Set([...currentSources, ...nextSources])]
  };
}

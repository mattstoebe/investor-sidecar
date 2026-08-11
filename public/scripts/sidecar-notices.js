export const NOTICE_MAX_COUNT = 20;
export const NOTICE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const NOTICE_DEDUPE_MS = 5 * 60 * 1000;

const SOURCES = new Set(['redfin', 'zillow', 'homes']);
const SEVERITIES = new Set(['info', 'warning', 'error']);

export function normalizedNotice(value) {
  if (!value || typeof value !== 'object') return null;
  const message = String(value.message ?? '').trim();
  if (!message) return null;
  return {
    id: String(value.id ?? ''),
    severity: SEVERITIES.has(value.severity) ? value.severity : 'error',
    source: SOURCES.has(value.source) ? value.source : 'redfin',
    propertyID: value.propertyID == null ? null : String(value.propertyID),
    address: value.address == null ? null : String(value.address).trim() || null,
    unitGroupId: value.unitGroupId == null ? null : String(value.unitGroupId),
    message,
    createdAt: Number.isFinite(Number(value.createdAt)) ? Number(value.createdAt) : 0
  };
}

function sameNotice(a, b) {
  return a.source === b.source
    && a.propertyID === b.propertyID
    && a.unitGroupId === b.unitGroupId
    && a.message === b.message;
}

export function appendSidecarNotice(current, incoming, { now = Date.now(), id } = {}) {
  const cutoff = now - NOTICE_RETENTION_MS;
  const retained = (Array.isArray(current) ? current : [])
    .map(normalizedNotice)
    .filter((notice) => notice && notice.createdAt >= cutoff);
  const candidate = normalizedNotice({ ...incoming, id, createdAt: now });
  if (!candidate) return { notices: retained, notice: null, duplicate: false };

  const duplicate = retained.find((notice) =>
    sameNotice(notice, candidate) && now - notice.createdAt < NOTICE_DEDUPE_MS
  );
  if (duplicate) return { notices: retained, notice: duplicate, duplicate: true };

  const notice = { ...candidate, id: candidate.id || `${now}` };
  return {
    notices: [...retained, notice].slice(-NOTICE_MAX_COUNT),
    notice,
    duplicate: false
  };
}

export function dismissSidecarNotice(current, id) {
  return (Array.isArray(current) ? current : [])
    .map(normalizedNotice)
    .filter((notice) => notice && notice.id !== id);
}

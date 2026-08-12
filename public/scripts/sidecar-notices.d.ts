export interface SidecarNotice {
  id: string;
  severity: 'info' | 'warning' | 'error';
  source: 'redfin' | 'zillow' | 'homes';
  propertyID: string | null;
  address: string | null;
  unitGroupId: string | null;
  message: string;
  createdAt: number;
}

export const NOTICE_MAX_COUNT: number;
export const NOTICE_RETENTION_MS: number;
export const NOTICE_DEDUPE_MS: number;

export function normalizedNotice(value: unknown): SidecarNotice | null;
export function appendSidecarNotice(
  current: unknown,
  incoming: Partial<SidecarNotice>,
  options?: { now?: number; id?: string }
): { notices: SidecarNotice[]; notice: SidecarNotice | null; duplicate: boolean };
export function dismissSidecarNotice(current: unknown, id: string): SidecarNotice[];

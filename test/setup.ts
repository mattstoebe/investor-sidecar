import '@testing-library/jest-dom/vitest';
import { vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * Minimal in-memory stand-in for the chrome.* surface the side panel touches.
 * Enough to render components under test without a real extension host.
 */
const store: Record<string, unknown> = {};
const storageListeners = new Set<(
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  areaName: string
) => void>();

const chromeMock = {
  storage: {
    local: {
      get: vi.fn(async (keys: string | string[]) => {
        const wanted = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(
          wanted.filter((k) => k in store).map((k) => [k, store[k]])
        );
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        const changes = Object.fromEntries(Object.entries(items).map(([key, newValue]) => [key, {
          oldValue: store[key],
          newValue
        }]));
        Object.assign(store, items);
        storageListeners.forEach((listener) => listener(changes, 'local'));
      })
    },
    onChanged: {
      addListener: vi.fn((listener) => storageListeners.add(listener)),
      removeListener: vi.fn((listener) => storageListeners.delete(listener))
    }
  },
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
    sendMessage: vi.fn(),
    onMessage: {
      addListener: vi.fn(),
      removeListener: vi.fn()
    }
  }
};

vi.stubGlobal('chrome', chromeMock);
vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => ({
  ok: true,
  text: async () => {
    const path = String(url);
    if (path.includes('property-tax-market-rates')) {
      return 'level,state,name,county_fips,effective_rate,property_count,source_as_of_date,source_url\n';
    }
    if (path.includes('property-tax-zip-counties')) {
      return 'zip,county_fips,county_name,land_share,dominant\n';
    }
    if (path.includes('property-tax-calculator-rates')) {
      return 'state,county_name,county_fips,effective_rate,retrieved_on,source_url\n';
    }
    return 'zip,effective_rate,aggregate_tax,aggregate_home_value,tax_margin_of_error,home_value_margin_of_error,relative_margin_of_error,confidence,vintage\n';
  }
})));

// ResizeObserver is required by recharts' ResponsiveContainer and absent in jsdom.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

afterEach(() => {
  cleanup();
  for (const key of Object.keys(store)) delete store[key];
  vi.clearAllMocks();
});

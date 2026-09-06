import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain JS module shipped as-is to the service worker, no types.
import { isSameCompTarget, mergeCompSession } from '../public/scripts/comp-session.js';

const session = (overrides: Record<string, unknown> = {}) => ({
  tabIds: [10],
  targetKey: 'redfin:subject',
  kind: 'rent',
  searchSource: 'zillow',
  searchSources: ['zillow'],
  unitGroupId: 'second-floor',
  subject: { address: '123 Example St' },
  startedAt: 100,
  ...overrides
});

describe('multi-source comp sessions', () => {
  it('serializes starts, ends, reads, and tab membership through one worker queue', () => {
    const worker = readFileSync(resolve(__dirname, '../public/scripts/background.js'), 'utf8');
    expect(worker).not.toContain('compSessionStartQueue');
    expect(worker.match(/queueCompSession\(/g)?.length).toBeGreaterThanOrEqual(6);
  });

  it('treats provider changes as the same hunt for one subject and unit', () => {
    expect(isSameCompTarget(
      session(),
      session({ tabIds: [20], searchSource: 'homes', searchSources: undefined })
    )).toBe(true);
  });

  it('keeps every participating provider tab for the same hunt', () => {
    const merged = mergeCompSession(
      session(),
      session({ tabIds: [20], searchSource: 'homes', searchSources: undefined, startedAt: 200 })
    );

    expect(merged.tabIds).toEqual([10, 20]);
    expect(merged.searchSources).toEqual(['zillow', 'homes']);
    expect(merged.searchSource).toBe('homes');
    expect(merged.startedAt).toBe(200);
  });

  it('deduplicates tabs and providers when a source is started twice', () => {
    const merged = mergeCompSession(session(), session({ tabIds: [10], startedAt: 200 }));
    expect(merged.tabIds).toEqual([10]);
    expect(merged.searchSources).toEqual(['zillow']);
  });

  it.each([
    ['another subject', { targetKey: 'redfin:other' }],
    ['another comp kind', { kind: 'sold' }],
    ['another unit', { unitGroupId: 'first-floor' }]
  ])('replaces the session for %s', (_label, change) => {
    const replacement = session({ tabIds: [30], searchSource: 'redfin', ...change, startedAt: 300 });
    const merged = mergeCompSession(session(), replacement);

    expect(merged.tabIds).toEqual([30]);
    expect(merged.searchSources).toEqual(['redfin']);
  });

  it('normalizes absent and null unit ids as the same property-level target', () => {
    expect(isSameCompTarget(
      session({ unitGroupId: undefined }),
      session({ unitGroupId: null })
    )).toBe(true);
  });
});

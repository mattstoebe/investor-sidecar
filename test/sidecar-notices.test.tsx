import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NoticeCenter, SuccessToast } from '../src/App';
import {
  NOTICE_MAX_COUNT,
  appendSidecarNotice,
  dismissSidecarNotice
} from '../public/scripts/sidecar-notices.js';

const incoming = {
  severity: 'error' as const,
  source: 'homes' as const,
  propertyID: 'abc123',
  address: '123 Main St',
  unitGroupId: 'second-floor',
  message: "Couldn't read a monthly rent for this listing."
};

describe('Sidecar notice queue', () => {
  it('deduplicates a repeated recent website error without losing the original', () => {
    const first = appendSidecarNotice([], incoming, { now: 1_000_000, id: 'one' });
    const repeated = appendSidecarNotice(first.notices, incoming, { now: 1_000_100, id: 'two' });

    expect(repeated.duplicate).toBe(true);
    expect(repeated.notices).toEqual(first.notices);
    expect(repeated.notice?.id).toBe('one');
  });

  it('retains independent failures, caps the queue, and dismisses one by id', () => {
    let notices: unknown[] = [];
    for (let index = 0; index < NOTICE_MAX_COUNT + 3; index += 1) {
      notices = appendSidecarNotice(notices, {
        ...incoming,
        propertyID: `${index}`,
        message: `Failure ${index}`
      }, { now: 2_000_000 + index, id: `${index}` }).notices;
    }
    expect(notices).toHaveLength(NOTICE_MAX_COUNT);
    expect((notices[0] as { id: string }).id).toBe('3');
    expect(dismissSidecarNotice(notices, '4').some((notice) => notice.id === '4')).toBe(false);
  });
});

describe('NoticeCenter', () => {
  it('shows the source, address, full reason, and a working dismiss action', () => {
    const onDismiss = vi.fn();
    render(<NoticeCenter notices={[{
      ...incoming,
      id: 'notice-1',
      createdAt: Date.now()
    }]} onDismiss={onDismiss} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Homes.com · 123 Main St');
    expect(screen.getByRole('alert')).toHaveTextContent(incoming.message);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Homes.com message' }));
    expect(onDismiss).toHaveBeenCalledWith('notice-1');
  });

  it('renders as a fixed popup and automatically dismisses like Undo', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { container } = render(<NoticeCenter notices={[{
      ...incoming,
      id: 'notice-2',
      createdAt: Date.now()
    }]} onDismiss={onDismiss} aboveUndo />);

    expect(container.querySelector('[aria-label="Website messages"]')).toHaveClass(
      'fixed', 'bottom-16'
    );
    act(() => vi.advanceTimersByTime(1999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledWith('notice-2');
    vi.useRealTimers();
  });
});

describe('SuccessToast', () => {
  it('shows clipped website success feedback in Sidecar for one second', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<SuccessToast notice={{
      id: 'success-1', source: 'homes', address: '123 Main St', message: 'Added as a comp'
    }} onDismiss={onDismiss} />);

    expect(screen.getByRole('status')).toHaveTextContent('Added as a comp · 123 Main St');
    act(() => vi.advanceTimersByTime(999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

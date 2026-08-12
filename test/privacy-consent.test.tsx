import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SidePanel, { PRIVACY_CONSENT_VERSION } from '../src/App';

describe('privacy consent', () => {
  it('explains local listing-data use before loading the calculator', async () => {
    render(<SidePanel />);

    expect(await screen.findByText('Before you start')).toBeInTheDocument();
    expect(screen.queryByText('Global Parameters')).not.toBeInTheDocument();
    expect(screen.getByText(/stay in this browser/i)).toBeInTheDocument();
  });

  it('stores consent and then loads the calculator', async () => {
    render(<SidePanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalledWith({
      privacyConsentVersion: PRIVACY_CONSENT_VERSION
    }));
    expect(await screen.findByText('Global Parameters')).toBeInTheDocument();
    expect(vi.mocked(chrome.runtime.onMessage.addListener)).toHaveBeenCalled();
  });
});

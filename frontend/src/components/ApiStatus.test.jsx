import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ApiStatus from './ApiStatus.jsx';
import { getHealth } from '../services/healthService.js';
import { ApiError } from '../services/apiClient.js';

vi.mock('../services/healthService.js', () => ({ getHealth: vi.fn() }));

describe('ApiStatus', () => {
  it('shows checking, then online when backend and database are up', async () => {
    getHealth.mockResolvedValue({ status: 'ok', database: 'connected' });
    render(<ApiStatus />);

    expect(screen.getByRole('status')).toHaveTextContent('Checking server');
    expect(await screen.findByText('Server online')).toBeInTheDocument();
  });

  it('shows unreachable with the error message when the request fails', async () => {
    getHealth.mockRejectedValue(new ApiError('Cannot reach the server.'));
    render(<ApiStatus />);

    const badge = await screen.findByText('Server unreachable');
    expect(badge).toHaveAttribute('title', 'Cannot reach the server.');
  });

  it('shows unreachable when the database is down', async () => {
    getHealth.mockResolvedValue({ status: 'error', database: 'unreachable' });
    render(<ApiStatus />);

    expect(await screen.findByText('Server unreachable')).toHaveAttribute('title', 'Database unavailable');
  });
});

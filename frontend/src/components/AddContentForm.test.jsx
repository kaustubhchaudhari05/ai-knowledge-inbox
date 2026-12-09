import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AddContentForm from './AddContentForm.jsx';
import { saveNote, saveUrl } from '../services/ingestService.js';
import { ApiError } from '../services/apiClient.js';

vi.mock('../services/ingestService.js', () => ({ saveNote: vi.fn(), saveUrl: vi.fn() }));

const savedNote = { id: 1, title: 'Learning RAG', sourceType: 'note', sourceUrl: null, chunkCount: 1 };
const savedUrl = { id: 2, title: 'Example Domain', sourceType: 'url', sourceUrl: 'https://example.com/', chunkCount: 3 };

/** A promise the test resolves by hand, to observe the loading state. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AddContentForm — notes', () => {
  it('saves a trimmed note, shows success, clears the form and reports the item', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    saveNote.mockResolvedValue(savedNote);
    render(<AddContentForm onSaved={onSaved} />);

    await user.type(screen.getByLabelText('Title'), '  Learning RAG ');
    await user.type(screen.getByLabelText('Content'), ' RAG combines retrieval and generation. ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(saveNote).toHaveBeenCalledWith({ title: 'Learning RAG', content: 'RAG combines retrieval and generation.' });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved “Learning RAG” (1 chunk).');
    expect(screen.getByLabelText('Title')).toHaveValue('');
    expect(screen.getByLabelText('Content')).toHaveValue('');
    expect(onSaved).toHaveBeenCalledWith(savedNote);
  });

  it('asks for a title and content without calling the API', async () => {
    const user = userEvent.setup();
    render(<AddContentForm />);

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a title.');

    await user.type(screen.getByLabelText('Title'), 'Only a title');
    await user.type(screen.getByLabelText('Content'), '   ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter some content.');
    expect(saveNote).not.toHaveBeenCalled();
  });

  it('disables the form and shows "Saving…" while the request runs', async () => {
    const user = userEvent.setup();
    const request = deferred();
    saveNote.mockReturnValue(request.promise);
    render(<AddContentForm />);

    await user.type(screen.getByLabelText('Title'), 'T');
    await user.type(screen.getByLabelText('Content'), 'C');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.getByLabelText('URL')).toBeDisabled();

    request.resolve(savedNote);
    expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows the backend error and keeps what the user typed', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    saveNote.mockRejectedValue(new ApiError('The AI provider rate limit was reached. Please wait and try again.', { status: 429 }));
    render(<AddContentForm onSaved={onSaved} />);

    await user.type(screen.getByLabelText('Title'), 'Keep me');
    await user.type(screen.getByLabelText('Content'), 'Body');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('rate limit was reached');
    expect(screen.getByLabelText('Title')).toHaveValue('Keep me');
    expect(screen.getByLabelText('Content')).toHaveValue('Body');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('limits input length like the backend', () => {
    render(<AddContentForm />);
    expect(screen.getByLabelText('Title')).toHaveAttribute('maxLength', '200');
    expect(screen.getByLabelText('Content')).toHaveAttribute('maxLength', '100000');
  });
});

describe('AddContentForm — URLs', () => {
  it('switches to URL mode and saves a trimmed URL', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    saveUrl.mockResolvedValue(savedUrl);
    render(<AddContentForm onSaved={onSaved} />);

    await user.click(screen.getByLabelText('URL'));
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Web page URL'), ' https://example.com/ ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(saveUrl).toHaveBeenCalledWith('https://example.com/');
    expect(await screen.findByRole('status')).toHaveTextContent('Saved “Example Domain” (3 chunks).');
    expect(screen.getByLabelText('Web page URL')).toHaveValue('');
    expect(onSaved).toHaveBeenCalledWith(savedUrl);
    expect(saveNote).not.toHaveBeenCalled();
  });

  it('asks for a URL without calling the API', async () => {
    const user = userEvent.setup();
    render(<AddContentForm />);
    await user.click(screen.getByLabelText('URL'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a URL.');
    expect(saveUrl).not.toHaveBeenCalled();
  });

  it('explains that fetching takes time while a URL is saving', async () => {
    const user = userEvent.setup();
    const request = deferred();
    saveUrl.mockReturnValue(request.promise);
    render(<AddContentForm />);

    await user.click(screen.getByLabelText('URL'));
    await user.type(screen.getByLabelText('Web page URL'), 'https://example.com');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Fetching the page can take a few seconds.')).toBeInTheDocument();

    request.reject(new ApiError('The web page could not be reached.', { status: 502 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The web page could not be reached.');
    expect(screen.getByLabelText('Web page URL')).toHaveValue('https://example.com');
  });

  it('switching type clears old messages but keeps typed values', async () => {
    const user = userEvent.setup();
    render(<AddContentForm />);

    await user.type(screen.getByLabelText('Title'), 'Draft');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    await user.click(screen.getByLabelText('URL'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Note'));
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Draft'));
  });
});

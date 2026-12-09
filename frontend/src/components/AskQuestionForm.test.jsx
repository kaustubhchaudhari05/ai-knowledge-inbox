import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AskQuestionForm from './AskQuestionForm.jsx';
import { askQuestion } from '../services/queryService.js';
import { ApiError } from '../services/apiClient.js';

vi.mock('../services/queryService.js', () => ({ askQuestion: vi.fn() }));

const ANSWERED = {
  answer: 'RAG combines retrieval with generation [1]. It cites sources [2].',
  sources: [
    { itemId: 1, title: 'Learning RAG', chunkId: 3, snippet: 'RAG combines retrieval and generation…', similarity: 0.8912 },
    { itemId: 4, title: 'Citations', chunkId: 9, snippet: 'Answers reference their sources.', similarity: 0.5 },
  ],
};

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AskQuestionForm', () => {
  it('sends the trimmed question and shows the answer, citations and sources', async () => {
    const user = userEvent.setup();
    askQuestion.mockResolvedValue(ANSWERED);
    render(<AskQuestionForm />);

    await user.type(screen.getByLabelText('Question'), '  What is RAG?  ');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(askQuestion).toHaveBeenCalledWith('What is RAG?');
    expect(await screen.findByText('You asked:')).toBeInTheDocument();
    expect(screen.getByText('You asked:').parentElement).toHaveTextContent('You asked: What is RAG?');
    expect(screen.getByText(/RAG combines retrieval with generation/)).toBeInTheDocument();

    const citation1 = screen.getByRole('link', { name: 'Source 1: Learning RAG' });
    const citation2 = screen.getByRole('link', { name: 'Source 2: Citations' });
    expect(citation1).toHaveTextContent('[1]');

    const sources = screen.getAllByRole('listitem');
    expect(sources).toHaveLength(2);
    expect(within(sources[0]).getByText('Learning RAG')).toBeInTheDocument();
    expect(within(sources[0]).getByText('RAG combines retrieval and generation…')).toBeInTheDocument();
    expect(within(sources[0]).getByText('similarity 0.89')).toBeInTheDocument();
    expect(within(sources[1]).getByText('similarity 0.50')).toBeInTheDocument();

    // Each citation links to the element of its source.
    expect(citation1.getAttribute('href')).toBe(`#${sources[0].id}`);
    expect(citation2.getAttribute('href')).toBe(`#${sources[1].id}`);
  });

  it('keeps the question in the input after answering', async () => {
    const user = userEvent.setup();
    askQuestion.mockResolvedValue(ANSWERED);
    render(<AskQuestionForm />);

    await user.type(screen.getByLabelText('Question'), 'What is RAG?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await screen.findByText('You asked:');

    expect(screen.getByLabelText('Question')).toHaveValue('What is RAG?');
  });

  it('shows a loading state while asking and disables the form', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    askQuestion.mockReturnValue(pending.promise);
    render(<AskQuestionForm />);

    await user.type(screen.getByLabelText('Question'), 'What is RAG?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(screen.getByRole('button', { name: 'Asking…' })).toBeDisabled();
    expect(screen.getByLabelText('Question')).toBeDisabled();
    expect(screen.getByText(/Searching your saved content/)).toBeInTheDocument();

    pending.resolve(ANSWERED);
    expect(await screen.findByRole('button', { name: 'Ask' })).toBeEnabled();
    expect(screen.queryByText(/Searching your saved content/)).not.toBeInTheDocument();
  });

  it('does not send a blank question', async () => {
    const user = userEvent.setup();
    render(<AskQuestionForm />);

    await user.type(screen.getByLabelText('Question'), '   ');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a question.');
    expect(askQuestion).not.toHaveBeenCalled();
  });

  it('shows the answer without sources when nothing relevant was found', async () => {
    const user = userEvent.setup();
    askQuestion.mockResolvedValue({
      answer: 'None of your saved content seems relevant to this question.',
      sources: [],
    });
    render(<AskQuestionForm />);

    await user.type(screen.getByLabelText('Question'), 'Best pizza in Rome?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText('None of your saved content seems relevant to this question.')).toBeInTheDocument();
    expect(screen.getByText('No saved content was used for this answer.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sources' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the backend error and keeps the question', async () => {
    const user = userEvent.setup();
    askQuestion.mockRejectedValue(
      new ApiError('The AI provider rate limit was reached. Try again later.', { status: 429, code: 'AI_RATE_LIMITED' }),
    );
    render(<AskQuestionForm />);

    await user.type(screen.getByLabelText('Question'), 'What is RAG?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The AI provider rate limit was reached. Try again later.');
    expect(screen.getByLabelText('Question')).toHaveValue('What is RAG?');
    expect(screen.queryByText('You asked:')).not.toBeInTheDocument();
  });

  it('replaces the previous answer when asking again', async () => {
    const user = userEvent.setup();
    askQuestion.mockResolvedValueOnce(ANSWERED).mockResolvedValueOnce({ answer: 'Second answer.', sources: [] });
    render(<AskQuestionForm />);

    const input = screen.getByLabelText('Question');
    await user.type(input, 'First?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await screen.findByText(/RAG combines retrieval with generation/);

    await user.clear(input);
    await user.type(input, 'Second?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText('Second answer.')).toBeInTheDocument();
    expect(screen.queryByText(/RAG combines retrieval with generation/)).not.toBeInTheDocument();
    expect(screen.getByText('You asked:').parentElement).toHaveTextContent('You asked: Second?');
  });
});

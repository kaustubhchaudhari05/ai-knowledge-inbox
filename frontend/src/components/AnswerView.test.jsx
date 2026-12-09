import { describe, it, expect } from 'vitest';
import { splitCitations } from './AnswerView.jsx';

describe('splitCitations', () => {
  it('turns [n] markers with a matching source into citations', () => {
    expect(splitCitations('A [1] and B [2].', 2)).toEqual([
      { type: 'text', text: 'A ' },
      { type: 'citation', number: 1 },
      { type: 'text', text: ' and B ' },
      { type: 'citation', number: 2 },
      { type: 'text', text: '.' },
    ]);
  });

  it('handles adjacent markers and markers at the edges', () => {
    expect(splitCitations('[1][2]', 2)).toEqual([
      { type: 'citation', number: 1 },
      { type: 'citation', number: 2 },
    ]);
  });

  it('keeps markers without a matching source as text', () => {
    expect(splitCitations('See [0], [3] and [1].', 2)).toEqual([
      { type: 'text', text: 'See [0], [3] and ' },
      { type: 'citation', number: 1 },
      { type: 'text', text: '.' },
    ]);
  });

  it('returns the whole answer as text when there are no sources', () => {
    expect(splitCitations('Nothing relevant [1].', 0)).toEqual([{ type: 'text', text: 'Nothing relevant [1].' }]);
  });

  it('returns no parts for an empty answer', () => {
    expect(splitCitations('', 3)).toEqual([]);
  });
});

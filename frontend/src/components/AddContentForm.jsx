import { useState } from 'react';
import { useIngest } from '../hooks/useIngest.js';
import { LIMITS } from '../utils/limits.js';
import StatusMessage from './StatusMessage.jsx';

const SOURCE_TYPES = [
  { value: 'note', label: 'Note' },
  { value: 'url', label: 'URL' },
];

function validate(sourceType, { title, content, url }) {
  if (sourceType === 'url') return url.trim() === '' ? 'Enter a URL.' : null;
  if (title.trim() === '') return 'Enter a title.';
  if (content.trim() === '') return 'Enter some content.';
  return null;
}

function chunkLabel(count) {
  return `${count} ${count === 1 ? 'chunk' : 'chunks'}`;
}

/**
 * "Add Content" form: save a note (title + content) or a URL.
 * @param {{ onSaved?: (item) => void }} props called after a successful save
 */
export default function AddContentForm({ onSaved }) {
  const [sourceType, setSourceType] = useState('note');
  const [values, setValues] = useState({ title: '', content: '', url: '' });
  const [validationError, setValidationError] = useState(null);
  const { status, item, error, saveNote, saveUrl, reset } = useIngest();
  const saving = status === 'saving';

  function update(field) {
    return (event) => setValues((current) => ({ ...current, [field]: event.target.value }));
  }

  function changeSourceType(event) {
    setSourceType(event.target.value);
    setValidationError(null);
    reset();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const problem = validate(sourceType, values);
    setValidationError(problem);
    if (problem) return;

    const saved =
      sourceType === 'url'
        ? await saveUrl(values.url.trim())
        : await saveNote({ title: values.title.trim(), content: values.content.trim() });

    if (saved) {
      setValues((current) => (sourceType === 'url' ? { ...current, url: '' } : { ...current, title: '', content: '' }));
      onSaved?.(saved);
    }
  }

  return (
    <form className="add-content" onSubmit={handleSubmit} noValidate aria-busy={saving}>
      <fieldset className="segmented" disabled={saving}>
        <legend className="visually-hidden">Content type</legend>
        {SOURCE_TYPES.map((option) => (
          <label key={option.value} className={sourceType === option.value ? 'segmented__option is-active' : 'segmented__option'}>
            <input
              type="radio"
              name="sourceType"
              value={option.value}
              checked={sourceType === option.value}
              onChange={changeSourceType}
            />
            {option.label}
          </label>
        ))}
      </fieldset>

      <fieldset className="form-fields" disabled={saving}>
        <legend className="visually-hidden">{sourceType === 'url' ? 'Web page' : 'Note'}</legend>
        {sourceType === 'note' ? (
          <>
            <label className="field">
              <span className="field__label">Title</span>
              <input type="text" value={values.title} onChange={update('title')} maxLength={LIMITS.titleMaxLength} />
            </label>
            <label className="field">
              <span className="field__label">Content</span>
              <textarea value={values.content} onChange={update('content')} rows={6} maxLength={LIMITS.contentMaxLength} />
            </label>
          </>
        ) : (
          <label className="field">
            <span className="field__label">Web page URL</span>
            <input
              type="url"
              inputMode="url"
              placeholder="https://example.com/article"
              value={values.url}
              onChange={update('url')}
              maxLength={LIMITS.urlMaxLength}
            />
          </label>
        )}
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="button button--primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        {saving && sourceType === 'url' && <span className="hint">Fetching the page can take a few seconds.</span>}
      </div>

      {validationError && <StatusMessage type="error">{validationError}</StatusMessage>}
      {!validationError && status === 'error' && <StatusMessage type="error">{error.message}</StatusMessage>}
      {status === 'success' && (
        <StatusMessage type="success">
          Saved “{item.title}” ({chunkLabel(item.chunkCount)}).
        </StatusMessage>
      )}
    </form>
  );
}

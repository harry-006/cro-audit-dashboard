'use client';

import { useState } from 'react';

/** Starts the same audit again. A rejected promise shows its message under the button. */
export function RunAgain({ onRunAgain }: { onRunAgain: () => void | Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await onRunAgain();
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : 'The audit could not be started.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="run-again">
      {/* aria-disabled rather than disabled, so the button keeps keyboard focus while starting. */}
      <button
        type="button"
        className="btn btn-secondary run-again__btn"
        onClick={run}
        aria-busy={pending || undefined}
        aria-disabled={pending || undefined}
      >
        {pending && <span className="spinner" aria-hidden="true" />}
        {pending ? 'Starting' : 'Run again'}
      </button>
      {error && (
        <p className="run-again__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

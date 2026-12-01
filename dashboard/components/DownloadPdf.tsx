'use client';

import { useState } from 'react';
import { signInAgain } from './audit-client';
import { requestPdf } from './pdf-client';

type Props = {
  auditId: string;
  variant?: 'primary' | 'secondary';
  /** Takes over showing why there is no PDF; it is called with '' when a new attempt starts. */
  onError?: (message: string) => void;
};

/** Makes the client PDF on the server and saves it. A refusal is shown under the button. */
export function DownloadPdf({ auditId, variant = 'primary', onError }: Props) {
  const [state, setState] = useState<{ pending: boolean; error: string; saved: string }>({
    pending: false,
    error: '',
    saved: '',
  });

  async function download() {
    if (state.pending) return;
    setState({ pending: true, error: '', saved: '' });
    onError?.('');
    try {
      const { blob, filename } = await requestPdf(auditId, signInAgain);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      // Some browsers read the file after the click returns.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState({ pending: false, error: '', saved: filename });
    } catch (caught) {
      const error = caught instanceof Error && caught.message ? caught.message : 'The PDF could not be made.';
      setState({ pending: false, error, saved: '' });
      onError?.(error);
    }
  }

  return (
    <div className="pdf">
      {/* aria-disabled rather than disabled, so the button keeps keyboard focus while working. */}
      <button
        type="button"
        className={`btn btn-${variant} pdf__btn`}
        onClick={download}
        aria-busy={state.pending || undefined}
        aria-disabled={state.pending || undefined}
      >
        {state.pending && <span className="spinner" aria-hidden="true" />}
        {state.pending ? 'Preparing PDF' : 'Download PDF'}
      </button>
      {state.error && !onError && (
        <p className="pdf__error" role="alert">
          {state.error}
        </p>
      )}
      <p className="visually-hidden" role="status">
        {state.pending ? 'Preparing the PDF' : state.saved ? `Downloaded ${state.saved}` : ''}
      </p>
    </div>
  );
}

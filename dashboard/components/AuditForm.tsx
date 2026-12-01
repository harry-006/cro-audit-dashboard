'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { readTraffic, requestAudit } from './audit-client';

export function AuditForm() {
  const router = useRouter();
  const address = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ text: string; address: boolean } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const url = String(form.get('url') ?? '').trim();
    if (!url) {
      setError({ text: 'Enter a website address, such as example.com.', address: true });
      address.current?.focus();
      return;
    }
    const traffic = readTraffic(String(form.get('conversions') ?? ''), String(form.get('cvr') ?? ''));
    if ('error' in traffic) {
      setError({ text: traffic.error, address: false });
      return;
    }
    setPending(true);
    setError(null);
    try {
      router.push(`/audits/${await requestAudit({ url, ...traffic })}`);
    } catch (caught) {
      const text = (caught as Error).message;
      // Address messages come from the URL check; the others are not the field's fault.
      setError({ text, address: /address|http|Could not find/i.test(text) });
      setPending(false);
    }
  }

  return (
    <form className="audit-form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="url">Website address</label>
        <div className="field__row">
          <input
            ref={address}
            className="input"
            id="url"
            name="url"
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="example.com"
            aria-describedby="url-help"
            aria-invalid={error?.address || undefined}
          />
          <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>
            {pending && <span className="spinner" aria-hidden="true" />}
            {pending ? 'Starting' : 'Run audit'}
            {!pending && <span aria-hidden="true">→</span>}
          </button>
        </div>
        <p id="url-help" className={error ? 'help help--error' : 'help'} role={error ? 'alert' : undefined}>
          {error?.text ?? 'Public sites only. The homepage is audited; other pages are not.'}
        </p>
      </div>
      <details className="more">
        <summary>Add traffic numbers (optional)</summary>
        <div className="more__grid">
          <div className="field">
            <label htmlFor="conversions">Conversions per month</label>
            <input className="input input--num" id="conversions" name="conversions" inputMode="decimal" autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="cvr">Conversion rate, %</label>
            <input className="input input--num" id="cvr" name="cvr" inputMode="decimal" autoComplete="off" />
          </div>
        </div>
        <p className="help">
          Give both for a test-readiness verdict. Without them the report treats the baseline as assumed and the site as
          not testable.
        </p>
      </details>
    </form>
  );
}

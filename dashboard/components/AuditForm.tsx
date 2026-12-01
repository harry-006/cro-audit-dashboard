'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { readLead } from '@/lib/lead';
import { FormError, readTraffic, requestAudit } from './audit-client';

type Problem = { text: string; field?: string };

const FIELDS = ['name', 'email', 'url'];

export function AuditForm({ sample }: { sample: boolean }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Problem | null>(null);

  function show(problem: Problem) {
    setError(problem);
    if (problem.field) (form.current?.elements.namedItem(problem.field) as HTMLInputElement | null)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? '').trim();
    const lead = readLead(text('name'), text('email'));
    if ('error' in lead) return show({ text: lead.error, field: lead.field });
    const url = text('url');
    if (!url) return show({ text: 'Enter a website address, such as example.com.', field: 'url' });
    const traffic = readTraffic(text('conversions'), text('cvr'));
    if ('error' in traffic) return show({ text: traffic.error });
    setPending(true);
    setError(null);
    try {
      router.push(`/audits/${await requestAudit({ url, ...lead, ...traffic })}`);
    } catch (caught) {
      show({ text: (caught as Error).message, field: caught instanceof FormError ? caught.field : undefined });
      setPending(false);
    }
  }

  const field = (name: string, label: string, input: InputHTMLAttributes<HTMLInputElement>) => {
    const wrong = error?.field === name;
    return (
      <div className="field">
        <label htmlFor={name}>{label}</label>
        <input
          className="input"
          id={name}
          name={name}
          required
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? `${name}-error` : undefined}
          {...input}
        />
        {wrong && (
          <p id={`${name}-error`} className="help help--error" role="alert">
            {error.text}
          </p>
        )}
      </div>
    );
  };

  return (
    <form className="audit-form" ref={form} onSubmit={submit} onInput={() => setError(null)} noValidate>
      <div className="audit-form__who">
        {field('name', 'Name', { type: 'text', autoComplete: 'name', maxLength: 100 })}
        {field('email', 'Email', {
          type: 'email',
          autoComplete: 'email',
          autoCapitalize: 'none',
          spellCheck: false,
          placeholder: 'name@example.com',
          maxLength: 254,
        })}
      </div>
      {field('url', 'Website', {
        type: 'text',
        inputMode: 'url',
        autoComplete: 'url',
        autoCapitalize: 'none',
        spellCheck: false,
        placeholder: 'example.com',
      })}
      <p className="help">Public sites only. The homepage is audited; other pages are not.</p>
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
      {error && !FIELDS.includes(error.field ?? '') && (
        <p className="help help--error" role="alert">
          {error.text}
        </p>
      )}
      {sample && (
        <p className="note">
          <strong>Sample mode:</strong> no audit runs yet. You will see a saved example report, whatever address you
          enter.
        </p>
      )}
      <div>
        <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>
          {pending && <span className="spinner" aria-hidden="true" />}
          {pending ? 'Starting' : 'Run audit'}
          {!pending && <span aria-hidden="true">→</span>}
        </button>
      </div>
    </form>
  );
}

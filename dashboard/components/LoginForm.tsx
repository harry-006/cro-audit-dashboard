'use client';

import { useRef, useState, type FormEvent } from 'react';

export function LoginForm() {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const password = input.current?.value ?? '';
    if (!password) {
      setError('Enter the password.');
      input.current?.focus();
      return;
    }
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (response.ok) {
        window.location.assign('/');
        return;
      }
      const answer = (await response.json().catch(() => null)) as { error?: string } | null;
      setError(answer?.error || 'Sign-in failed. Check the server terminal.');
    } catch {
      setError('The app is not responding. Check that it is still running.');
    }
    setPending(false);
    input.current?.select();
  }

  return (
    // method="post" keeps the password out of the address bar if the script has not loaded.
    <form className="audit-form login-form" method="post" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          ref={input}
          className="input"
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'password-error' : undefined}
        />
        {error && (
          <p id="password-error" className="help help--error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div>
        <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>
          {pending && <span className="spinner" aria-hidden="true" />}
          {pending ? 'Signing in' : 'Sign in'}
          {!pending && <span aria-hidden="true">→</span>}
        </button>
      </div>
    </form>
  );
}

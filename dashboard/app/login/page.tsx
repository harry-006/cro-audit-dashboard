import type { Metadata } from 'next';
import { LoginForm } from '@/components/LoginForm';
import { isConfigured } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sign in · Geeks of Digital' };

export default function Login() {
  return (
    <div className="band">
      <section className="container hero">
        <h1>Sign in to run audits.</h1>
        <p className="lead">This area is for the Geeks of Digital team.</p>
        {isConfigured() ? (
          <LoginForm />
        ) : (
          <div className="state state--error" role="alert">
            <h2>No password is set</h2>
            <p>
              Run <code>npm run set-password</code> in the dashboard folder, then restart the app.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

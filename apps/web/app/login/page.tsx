'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionForm } from '@/components/ui';
import { api } from '@/lib/api';

type Step = 'password' | 'enroll' | 'verify';

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('password');
  const [enrollment, setEnrollment] = useState<{ secret: string; otpauthUrl: string } | null>(null);

  async function login(v: Record<string, string>) {
    const r = await api<{ mfaRequired: boolean; mfaEnrollmentRequired: boolean }>('/auth/login', { method: 'POST', body: { email: v.email, password: v.password } });
    if (r.mfaEnrollmentRequired) {
      setEnrollment(await api('/auth/mfa/enroll', { method: 'POST' }));
      setStep('enroll');
    } else if (r.mfaRequired) setStep('verify');
    else router.replace('/');
  }

  async function verify(v: Record<string, string>) {
    await api('/auth/mfa/verify', { method: 'POST', body: { code: v.code } });
    router.replace('/');
  }

  return (
    <div className="login-wrap"><div className="login card">
      <div className="brand" style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}><span className="logo" style={{ width: 30, height: 30, borderRadius: 8, background: 'var(--ink)', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700 }}>AZ</span><h1>InfraOps</h1></div>
      <p className="sub">Sign in with your company account.</p>
      {step === 'password' && (
        <ActionForm submit="Sign in" onSubmit={login}>
          <label>Email<input name="email" type="email" autoComplete="username" required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        </ActionForm>
      )}
      {step === 'enroll' && enrollment && (
        <>
          <p>Your role requires two-factor authentication. Add this key to an authenticator app (1Password, Google Authenticator, Authy), then enter the 6-digit code.</p>
          <p>Key: <code>{enrollment.secret}</code></p>
          <details><summary>Setup link (otpauth)</summary><code>{enrollment.otpauthUrl}</code></details>
        </>
      )}
      {(step === 'enroll' || step === 'verify') && (
        <ActionForm submit="Verify" onSubmit={verify}>
          <label>Authenticator code<input name="code" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" required /></label>
        </ActionForm>
      )}
    </div></div>
  );
}

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useApp } from '../context';
import { Field } from '../components/ui';
import Icon from '../components/Icon';
import FactCards from '../components/FactCards';
import { useT, LangToggle } from '../i18n';

import InstallButton from '../components/Install';

function AuthShell({ title, subtitle, children }) {
  const { t } = useT();
  return (
    <div className="auth-wrap">
      <div className="auth-hero">
        <div className="auth-brand"><span className="logo logo-lg"><Icon name="home" size={24} /></span><span>GharHelp</span><LangToggle className="lang-light" /></div>
        <h1>{t('Trusted help,')}<br />{t('at your door.')}</h1>
        <p>{t('Maids, cooks, drivers and more, rated by your neighbours. Book once and keep attendance and payments in one place.')}</p>
        <div style={{ margin: '4px 0 12px' }}><InstallButton /></div>
        <FactCards kind="guest" dark />
      </div>
      <div className="auth-card card">
        <h2>{t(title)}</h2>
        <p className="muted">{t(subtitle)}</p>
        {children}
      </div>
    </div>
  );
}

function OtpStep({ phone, devOtp: initial, onDone }) {
  const { login, toast } = useApp();
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/auth/verify-otp', { phone, otp });
      await login(r.token);
      toast('Phone verified. Welcome!', 'success');
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    try {
      const r = await api.post('/auth/resend-otp', { phone });
      setDevOtp(r.devOtp);
      toast('A new OTP was sent', 'success');
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <form onSubmit={submit} className="stack">
      <p>We sent a 6-digit code to <b>+91 {phone}</b>.</p>
      {devOtp && (
        <div className="alert alert-blue">
          <b>Demo mode:</b> no real SMS is sent. Your OTP is <b className="mono big">{devOtp}</b>{' '}
          <button type="button" className="btn btn-sm" onClick={() => setOtp(devOtp)}>Fill it in</button>
        </div>
      )}
      <Field label="Enter OTP">
        <input className="input mono" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} autoFocus placeholder="123456" />
      </Field>
      {error && <div className="alert alert-red">{error}</div>}
      <button className="btn btn-primary btn-block" disabled={busy || otp.length !== 6}>{busy ? 'Verifying...' : 'Verify and continue'}</button>
      <button type="button" className="linklike" onClick={resend}>Send a new OTP</button>
    </form>
  );
}

export function Login() {
  const { t } = useT();
  const { login, toast } = useApp();
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [otpFor, setOtpFor] = useState(null);

  const doLogin = async (p, pw) => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/auth/login', { phone: p, password: pw });
      await login(r.token);
      nav('/');
    } catch (err) {
      if (err instanceof ApiError && err.data.needsOtp) setOtpFor({ phone: err.data.phone, devOtp: err.data.devOtp });
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    doLogin(phone.replace(/\D/g, ''), password);
  };
  if (otpFor) {
    return (
      <AuthShell title="Verify your phone" subtitle="One last step before you can log in.">
        <OtpStep phone={otpFor.phone} devOtp={otpFor.devOtp} onDone={() => { toast('Logged in', 'success'); nav('/'); }} />
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Welcome back" subtitle="Log in with your mobile number.">
      <form onSubmit={submit} className="stack">
        <Field label={t('Mobile number')}>
          <input className="input" inputMode="numeric" placeholder={t('10-digit number')} value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
        </Field>
        <Field label={t('Password')}>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <div className="alert alert-red">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || !phone || !password}>{busy ? t('Logging in...') : t('Log in')}</button>
      </form>
      <div className="demo-box">
        <div className="small muted">{t('Just looking around? Log in with a demo account:')}</div>
        <div className="row gap">
          <button className="btn btn-sm" onClick={() => doLogin('9000000001', 'demo123')}>{t('Demo customer')}</button>
          <button className="btn btn-sm" onClick={() => doLogin('9000000101', 'demo123')}>{t('Demo helper')}</button>
        </div>
      </div>
      <p className="center small">{t('New here?')} <Link to="/register">{t('Create an account')}</Link></p>
    </AuthShell>
  );
}

export function Register() {
  const { meta, toast } = useApp();
  const nav = useNavigate();
  const [role, setRole] = useState('customer');
  const [form, setForm] = useState({ name: '', phone: '', password: '', locality: '', email: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [otpFor, setOtpFor] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/auth/register', { role, ...form, email: form.email || undefined, locality: form.locality || undefined });
      setOtpFor({ phone: r.phone, devOtp: r.devOtp });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  if (otpFor) {
    return (
      <AuthShell title="Verify your phone" subtitle="Confirm your number to finish signing up.">
        <OtpStep phone={otpFor.phone} devOtp={otpFor.devOtp} onDone={() => { toast(role === 'helper' ? 'Next: complete your profile so customers can find you.' : 'You can now search for help.', 'info'); nav(role === 'helper' ? '/profile' : '/'); }} />
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Create your account" subtitle="Join as someone who needs help, or as a helper.">
      <form onSubmit={submit} className="stack">
        <div className="seg">
          <button type="button" className={role === 'customer' ? 'on' : ''} onClick={() => setRole('customer')}>I need help</button>
          <button type="button" className={role === 'helper' ? 'on' : ''} onClick={() => setRole('helper')}>I offer help</button>
        </div>
        <Field label="Full name"><input className="input" value={form.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Mobile number" hint="10 digits, starting with 6-9">
          <input className="input" inputMode="numeric" value={form.phone} onChange={set('phone')} />
        </Field>
        <Field label="Your locality">
          <select className="input" value={form.locality} onChange={set('locality')}>
            <option value="">Select...</option>
            {Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}
          </select>
        </Field>
        <Field label="Email (optional)"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Password" hint="At least 6 characters"><input className="input" type="password" value={form.password} onChange={set('password')} /></Field>
        {error && <div className="alert alert-red">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creating...' : 'Create account'}</button>
      </form>
      <p className="center small">Already have an account? <Link to="/login">Log in</Link></p>
    </AuthShell>
  );
}

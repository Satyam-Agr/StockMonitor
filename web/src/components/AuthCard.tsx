import { useEffect, useState, type FormEvent } from 'react';
import { api, type AuthUser } from '../api';

interface AuthCardProps {
  onAuthenticated: (user: AuthUser) => void;
  onNotify: (msg: string, type: 'info' | 'success' | 'error') => void;
}

type Step = 'PHONE' | 'LINK_TELEGRAM' | 'OTP';

export function AuthCard({ onAuthenticated, onNotify }: AuthCardProps) {
  const [step, setStep] = useState<Step>('PHONE');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [deepLink, setDeepLink] = useState('');
  const [otpMessage, setOtpMessage] = useState('We sent a 6-digit OTP to your Telegram chat.');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (step !== 'LINK_TELEGRAM' || !token) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.getSessionStatus(token);
        if (res.status === 'AWAITING_OTP') {
          setOtpMessage('Your 6-digit registration OTP was sent in Telegram! Enter it below.');
          setStep('OTP');
        } else if (res.status === 'EXPIRED') {
          setStep('PHONE');
          setToken(null);
          onNotify('Registration link expired. Please try again.', 'error');
        }
      } catch {
        // Ignore transient network poll errors
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [step, token, onNotify]);

  async function handlePhoneSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.sendOtp(phone.trim());
      setToken(res.token);
      if (res.mode === 'DIRECT_OTP') {
        setOtpMessage(res.message);
        setStep('OTP');
        onNotify('6-digit Login OTP sent to your Telegram!', 'success');
      } else {
        setDeepLink(res.telegramDeepLink || '#');
        setStep('LINK_TELEGRAM');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send OTP.', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setLoading(true);
    try {
      const res = await api.verifyOtp(token, otp.trim());
      onNotify('Logged in successfully!', 'success');
      onAuthenticated(res.user);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'OTP verification failed.', 'error');
    } finally {
      setLoading(false);
    }
  }

  function resetToPhone() {
    setStep('PHONE');
    setToken(null);
    setOtp('');
  }

  return (
    <section className="auth-card glass">
      <div className="auth-header">
        <span className="badge badge-accent">Telegram OTP Authentication</span>
        <h2>Sign In or Register</h2>
        <p className="muted">
          Enter your Telegram phone number. New users connect our bot once to receive a 6-digit OTP;
          returning users receive their login OTP directly in Telegram.
        </p>
      </div>

      {step === 'PHONE' && (
        <form className="stack" onSubmit={handlePhoneSubmit}>
          <label className="field">
            <span>Telegram Phone Number (with country code)</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210 or +1 415 555 1234"
              autoComplete="tel"
              required
            />
            <small className="hint">
              10-digit numbers without a prefix automatically default to +91 (India).
            </small>
          </label>
          <button type="submit" disabled={loading} className="btn btn-primary btn-full">
            {loading ? 'Checking Telegram account...' : 'Continue with Telegram OTP'}
          </button>
        </form>
      )}

      {step === 'LINK_TELEGRAM' && (
        <div className="stack">
          <div className="info-box">
            <h3>One-Time Telegram Bot Link Required</h3>
            <p className="muted">
              Click below to open our Telegram Bot, tap <b>Start</b>, and tap{' '}
              <b>&quot;📱 Confirm Phone &amp; Get OTP&quot;</b>. This page will automatically advance
              as soon as your OTP is sent!
            </p>
          </div>
          <a
            href={deepLink}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-telegram btn-full"
          >
            ✈️ Open Telegram Bot &amp; Get 6-Digit OTP
          </a>
          <div className="polling-status">
            <span className="spinner" />
            <span>Waiting for Telegram confirmation...</span>
          </div>
          <div className="row-between">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setOtpMessage('Enter the 6-digit OTP sent by our Telegram bot.');
                setStep('OTP');
              }}
            >
              I already got my OTP →
            </button>
            <button type="button" className="btn btn-ghost" onClick={resetToPhone}>
              Change Phone
            </button>
          </div>
        </div>
      )}

      {step === 'OTP' && (
        <form className="stack" onSubmit={handleOtpSubmit}>
          <div className="info-box success-tint">
            <p>{otpMessage}</p>
          </div>
          <label className="field">
            <span>6-Digit OTP Code</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              placeholder="123456"
              className="otp-input"
              autoComplete="one-time-code"
              autoFocus
              required
            />
          </label>
          <button type="submit" disabled={loading} className="btn btn-primary btn-full">
            {loading ? 'Verifying...' : 'Verify OTP & Open Dashboard'}
          </button>
          <button type="button" className="btn btn-ghost btn-full" onClick={resetToPhone}>
            ← Use a Different Phone Number
          </button>
        </form>
      )}
    </section>
  );
}

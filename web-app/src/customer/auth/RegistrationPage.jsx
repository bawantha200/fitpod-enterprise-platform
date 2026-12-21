import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Footer from '../layout/Footer';
import Header from '../layout/Header';
import authService from '../../shared/services/auth/authService';

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B6FF00]';
const providerButton = 'flex min-h-12 items-center justify-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.035] px-3 py-3 text-sm font-semibold text-white/75 disabled:cursor-not-allowed';

function SocialOptions() {
  return (
    <div className="mt-6 grid grid-cols-1 gap-3">
      <button type="button" disabled aria-describedby="registration-social-note" className={providerButton}>
        <svg aria-hidden="true" viewBox="0 0 48 48" className="size-4 shrink-0">
          <path fill="#4285F4" d="M43.6 24.5c0-1.5-.1-3-.4-4.5H24v8.5h11a9.4 9.4 0 0 1-4.1 6.2v5h6.7c3.9-3.5 6-8.7 6-15.2Z" />
          <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.6-4.9l-6.7-5c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.7v5.2A20 20 0 0 0 24 44Z" />
          <path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.2H5.7a20 20 0 0 0 0 17.6l6.9-5.2Z" />
          <path fill="#EA4335" d="M24 12c3 0 5.6 1 7.7 3l5.9-5.9A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.7 15.2l6.9 5.2A12 12 0 0 1 24 12Z" />
        </svg>
        Continue with Google
      </button>
      <p id="registration-social-note" className="text-center text-xs text-white/60">
        Google sign-up is unavailable on the web.
      </p>
    </div>
  );
}

function RegistrationField({ name, label, error, hint, trailing, ...input }) {
  const id = `registration-${name}`;
  const description = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  return (
    <div className="min-w-0">
      <div className={`relative rounded-xl border bg-[#090b09] px-3.5 pt-2.5 pb-1.5 focus-within:border-[#B6FF00] ${error ? 'border-red-400' : 'border-white/15'} ${trailing ? 'pr-20' : ''}`}>
        <label htmlFor={id} className="block text-xs font-semibold text-white/85">{label}</label>
        <input
          {...input}
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={description || undefined}
          className="block min-h-8 w-full bg-transparent py-1 text-base text-white placeholder:text-white/45 focus:outline-none sm:text-sm"
        />
        {trailing}
      </div>
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-xs text-white/60">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1.5 text-xs text-red-300">{error}</p>}
    </div>
  );
}

function PasswordField({ name, label, placeholder, error, hint }) {
  const [visible, setVisible] = useState(false);

  return (
    <RegistrationField
      name={name}
      label={label}
      placeholder={placeholder}
      error={error}
      hint={hint}
      type={visible ? 'text' : 'password'}
      autoComplete="new-password"
      required
      trailing={(
        <button
          type="button"
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-controls={`registration-${name}`}
          onClick={() => setVisible(!visible)}
          className={`absolute inset-y-2 right-2 flex min-w-12 items-center justify-center rounded-md px-2.5 text-xs font-bold text-[#B6FF00] hover:bg-white/5 ${focusRing}`}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      )}
    />
  );
}

export default function RegistrationPage() {
  const navigate = useNavigate();
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(null);

  useEffect(() => () => pending.current?.abort(), []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (pending.current) return;

    const form = event.currentTarget;
    const { name, email, phone, password, confirmPassword } = Object.fromEntries(new FormData(form));
    const problems = {};
    if (!name.trim()) problems.name = 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) problems.email = 'Enter a valid email address.';
    if (password.length < 8) problems.password = 'Use at least 8 characters.';
    if (!confirmPassword || confirmPassword !== password) problems.confirmPassword = 'Enter the same password again.';
    setErrors(problems);
    setError('');

    const firstInvalid = Object.keys(problems)[0];
    if (firstInvalid) {
      form.elements.namedItem(firstInvalid).focus();
      return;
    }

    const request = new AbortController();
    pending.current = request;
    setSubmitting(true);
    try {
      const response = await authService.register({ name, email, phone, password }, request.signal);
      if (request.signal.aborted) return;

      const session = response?.data;
      if (response?.success !== true || !session?.token || session.user?.userType !== 'CUSTOMER') {
        setError('FitPod could not start your session. Try logging in if your account was created.');
        return;
      }
      authService.saveSession(session.token, session.user);
      navigate('/customer/home', { replace: true });
    } catch (registrationError) {
      if (request.signal.aborted) return;

      const status = registrationError.response?.status;
      if (status === 400 || status === 409) {
        setError(registrationError.response.data?.message || 'Check your registration details and try again.');
      } else if (status === 429) {
        setError('Too many attempts. Please try again shortly.');
      } else {
        setError(status ? 'FitPod could not create your account. Please try again.'
          : 'Could not connect to FitPod. Check your connection and try again.');
      }
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setSubmitting(false);
    }
  }

  function clearFieldError(event) {
    const { name } = event.target;
    setErrors((current) => {
      if (!current[name] && !(name === 'password' && current.confirmPassword)) return current;
      return { ...current, [name]: undefined, ...(name === 'password' && { confirmPassword: undefined }) };
    });
    setError('');
  }

  return (
    <div className="min-h-screen bg-[#080908] text-white">
      <Header />
      <main className="px-4 pb-9 pt-[106px] sm:px-8 sm:pb-12 sm:pt-[122px]">
        <div className="mx-auto grid max-w-[600px] items-start gap-7 lg:max-w-[1200px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10 xl:gap-16">
          <section aria-labelledby="registration-intro" className="min-w-0">
            <div className="relative isolate aspect-[16/10] overflow-hidden rounded-2xl border border-white/10 bg-[#182019] sm:rounded-3xl">
              <img
                src="/images/registration-gym.jpg"
                alt=""
                className="absolute inset-0 -z-20 size-full object-cover"
                onError={(event) => { event.currentTarget.hidden = true; }}
              />
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-black/60 via-transparent to-transparent" />
              <p className="absolute bottom-4 left-4 rounded-full border border-white/15 bg-black/80 px-3 py-2 text-[10px] font-extrabold tracking-[0.18em] text-[#B6FF00] sm:bottom-5 sm:left-5">
                PRIVATE GYM PODS
              </p>
            </div>
            <div className="mt-5 sm:mt-7">
              <h2 id="registration-intro" className="text-4xl leading-[1.02] font-black tracking-tight sm:text-5xl xl:text-6xl">
                Your space.<br />
                <span className="text-[#B6FF00]">Your pace.</span>
              </h2>
              <p className="mt-3.5 max-w-sm text-sm leading-6 text-white/70 sm:mt-4 sm:text-base sm:leading-7">
                Book a private gym pod, manage your sessions, and train on your own terms.
              </p>
            </div>
          </section>

          <section aria-labelledby="registration-title" className="min-w-0 rounded-2xl border border-white/10 bg-[#111311] px-5 py-6 sm:rounded-3xl sm:px-9 sm:py-8">
            <div className="mx-auto max-w-[460px]">
              <p className="text-xs font-extrabold tracking-[0.22em] text-[#B6FF00]">NEW TO FITPOD</p>
              <h1 id="registration-title" className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Create your account</h1>
              <p className="mt-2 text-sm leading-6 text-white/65">Join FitPod to book and manage your private workouts.</p>

              <SocialOptions />

              <div className="my-5 flex items-center gap-3 text-xs text-white/60">
                <span aria-hidden="true" className="h-px flex-1 bg-white/15" />
                <span>or sign up with email</span>
                <span aria-hidden="true" className="h-px flex-1 bg-white/15" />
              </div>

              <form noValidate aria-busy={submitting} onSubmit={handleSubmit} onInput={clearFieldError} className="space-y-3.5">
                <RegistrationField name="name" label="Full name" placeholder="Enter your full name" type="text" autoComplete="name" required error={errors.name} />
                <RegistrationField name="email" label="Email address" placeholder="you@example.com" type="email" autoComplete="email" required error={errors.email} />
                <RegistrationField name="phone" label={<>Phone number <span className="font-normal text-white/55">(optional)</span></>} placeholder="Enter your phone number" type="tel" autoComplete="tel" />
                <PasswordField name="password" label="Password" placeholder="Create a password" hint="Use at least 8 characters." error={errors.password} />
                <PasswordField name="confirmPassword" label="Confirm password" placeholder="Re-enter your password" error={errors.confirmPassword} />

                {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

                <button type="submit" disabled={submitting} className={`min-h-12 w-full rounded-xl bg-[#B6FF00] px-4 py-3 text-center font-extrabold text-black transition-colors hover:bg-[#ceff54] disabled:cursor-wait disabled:opacity-70 ${focusRing}`}>
                  {submitting ? 'Creating account…' : 'Create account'}
                </button>
              </form>

              <p className="mt-3.5 text-center text-xs leading-5 text-white/60">
                Terms &amp; Conditions and Privacy Policy are currently unavailable.
              </p>
              <p className="mt-5 border-t border-white/10 pt-4 text-center text-sm text-white/70">
                Already have an account?{' '}
                <Link to="/login" className={`rounded-sm font-bold text-[#B6FF00] hover:underline ${focusRing}`}>Log in</Link>
              </p>
            </div>
          </section>
        </div>
      </main>
      <Footer legalLinks={<><span>Privacy policy (unavailable)</span><span>Terms &amp; conditions (unavailable)</span></>} />
    </div>
  );
}

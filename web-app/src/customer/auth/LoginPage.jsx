import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import authService from '../../shared/services/auth/authService';
import GoogleSignIn from './GoogleSignIn.jsx';

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [passwordEstablished] = useState(() => Number(sessionStorage.getItem('fitpod-password-established')) > Date.now());
  useEffect(() => { sessionStorage.removeItem('fitpod-password-established'); }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting || googleBusy) return;
    // Password managers can replace fields without firing React change events.
    const fields = new FormData(event.currentTarget);
    setError('');
    setIsSubmitting(true);
    try {
      const response = await authService.login(fields.get('email').trim(), fields.get('password'));
      const session = response?.data;
      if (!session?.token || !session?.user) throw new Error('The server did not return a valid login session.');
      if (session.user.userType !== 'CUSTOMER') throw new Error('Please sign in with a customer account.');
      authService.saveSession(session.token, session.user);

      const requestedPath = new URLSearchParams(location.search).get('next');
      const nextPath = requestedPath?.startsWith('/') && !/[\\\p{Cc}]/u.test(requestedPath)
        && !requestedPath.startsWith('//')
        && !new URL(requestedPath, window.location.origin).pathname.startsWith('//')
        ? requestedPath
        : '/customer/home';
      navigate(nextPath, { replace: true });
    } catch (loginError) {
      setError(loginError.response?.data?.message
        || (!loginError.response ? 'Cannot reach the FitPod API. Check the backend and VITE_API_URL.' : loginError.message)
        || 'Could not sign in. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="customer-login flex min-h-screen items-center justify-center bg-[#050605] px-3 py-8 text-white">
      <section className="w-full min-w-0 max-w-md rounded-3xl border border-white/10 bg-[#111311] p-5 shadow-2xl sm:p-9">
        <Link to="/" className="text-2xl font-extrabold tracking-tight">
          <span className="text-[#B6FF00]">.</span>FitPod
        </Link>
        <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-[#B6FF00]">Customer account</p>
        <h1 className="mt-2 text-3xl font-extrabold">Sign in</h1>
        <p className="mt-2 text-sm text-white/55">Sign in to access your customer portal.</p>

        {passwordEstablished && <p role="status" className="mt-4 text-[#C6F135]">Password set. Sign in again to continue.</p>}
        <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-semibold text-white/80" htmlFor="login-email">
            Email
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="mt-2 w-full rounded-xl border border-white/10 bg-black px-4 py-3 text-white outline-none focus:border-[#B6FF00]"
            />
          </label>
          <label className="block text-sm font-semibold text-white/80" htmlFor="login-password">
            Password
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="mt-2 w-full rounded-xl border border-white/10 bg-black px-4 py-3 text-white outline-none focus:border-[#B6FF00]"
            />
          </label>

          <Link className="block py-3 text-right text-sm font-semibold text-[#B6FF00] hover:underline" to="/forgot-password">Forgot password?</Link>
          {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}

          <button
            type="submit"
            disabled={isSubmitting || googleBusy}
            className="w-full rounded-xl bg-[#B6FF00] px-4 py-3 font-bold text-black transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="my-5 flex items-center gap-4 text-xs font-medium text-white/60">
          <span className="h-px flex-1 bg-white/15" />or continue with<span className="h-px flex-1 bg-white/15" />
        </div>
        <GoogleSignIn disabled={isSubmitting} onBusyChange={setGoogleBusy} />
        {!(import.meta.env.DEV && import.meta.env.VITE_CUSTOMER_IDENTITY_ONLY === 'true') &&
          <p className="mt-5 text-center text-sm text-white/65">New to FitPod? <Link to="/register" className="font-semibold text-[#B6FF00] underline">Create an account</Link></p>}
      </section>
    </main>
  );
};

export default LoginPage;

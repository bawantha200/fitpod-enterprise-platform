import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import authService from '../../shared/services/auth/authService';
import CustomerAuthLayout from './CustomerAuthLayout';
import GoogleSignIn from './GoogleSignIn.jsx';
import { requestedCustomerReturnPath } from './returnPath';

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
      if (!session?.token || !session?.user) throw new Error('The server did not return a valid sign-in session.');
      if (session.user.userType !== 'CUSTOMER') throw new Error('Please sign in with a customer account.');
      authService.saveSession(session.token, session.user);

      const nextPath = requestedCustomerReturnPath(location.search);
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
    <CustomerAuthLayout titleId="login-title">
      <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#B6FF00]">Customer account</p>
      <h1 id="login-title" className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Sign In</h1>
      <p className="mt-2 text-sm leading-6 text-white/65">Please sign in to continue.</p>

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
            className="mt-2 w-full rounded-xl border border-white/15 bg-[#090b09] px-4 py-3 text-base text-white outline-none focus:border-[#B6FF00] sm:text-sm"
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
            className="mt-2 w-full rounded-xl border border-white/15 bg-[#090b09] px-4 py-3 text-base text-white outline-none focus:border-[#B6FF00] sm:text-sm"
          />
        </label>

        <Link className="block py-3 text-right text-sm font-semibold text-[#B6FF00] hover:underline" to="/forgot-password">Forgot password?</Link>
        {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}

        <button
          type="submit"
          disabled={isSubmitting || googleBusy}
          className="min-h-12 w-full rounded-xl bg-[#B6FF00] px-4 py-3 font-extrabold text-black transition-colors hover:bg-[#ceff54] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B6FF00] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Signing in…' : 'Sign In'}
        </button>
      </form>
      <div className="my-5 flex items-center gap-4 text-xs font-medium text-white/60">
        <span className="h-px flex-1 bg-white/15" />or continue with<span className="h-px flex-1 bg-white/15" />
      </div>
      <GoogleSignIn disabled={isSubmitting} onBusyChange={setGoogleBusy} />
      {!(import.meta.env.DEV && import.meta.env.VITE_CUSTOMER_IDENTITY_ONLY === 'true') &&
        <p className="mt-5 border-t border-white/10 pt-4 text-center text-sm text-white/70">Don’t have an account? <Link to={`/register?next=${encodeURIComponent(requestedCustomerReturnPath(location.search))}`} className="font-semibold text-[#B6FF00] underline">Sign Up</Link></p>}
    </CustomerAuthLayout>
  );
};

export default LoginPage;

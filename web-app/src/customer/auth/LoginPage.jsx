import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import authService from '../../shared/services/auth/authService';
import GoogleSignIn from './GoogleSignIn.jsx';

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting || googleBusy) return;
    setError('');
    setIsSubmitting(true);
    try {
      const response = await authService.login(email.trim(), password);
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
    <main className="customer-login flex min-h-screen items-center justify-center bg-[#050605] px-4 py-12 text-white">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#111311] p-7 shadow-2xl sm:p-9">
        <Link to="/" className="text-2xl font-extrabold tracking-tight">
          <span className="text-[#B6FF00]">.</span>FitPod
        </Link>
        <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-[#B6FF00]">Customer account</p>
        <h1 className="mt-2 text-3xl font-extrabold">Sign in</h1>
        <p className="mt-2 text-sm text-white/55">Sign in to access your customer portal.</p>

        <div className="mt-6"><GoogleSignIn disabled={isSubmitting} onBusyChange={setGoogleBusy} /></div>
        <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-semibold text-white/80" htmlFor="login-email">
            Email
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-xl border border-white/10 bg-black px-4 py-3 text-white outline-none focus:border-[#B6FF00]"
            />
          </label>
          <label className="block text-sm font-semibold text-white/80" htmlFor="login-password">
            Password
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-white/10 bg-black px-4 py-3 text-white outline-none focus:border-[#B6FF00]"
            />
          </label>

          {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#B6FF00] px-4 py-3 font-bold text-black transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-white/65">New to FitPod? <Link to="/register" className="font-semibold text-[#B6FF00] underline">Create an account</Link></p>
      </section>
    </main>
  );
};

export default LoginPage;

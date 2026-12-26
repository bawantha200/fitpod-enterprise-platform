import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import auth from '../../shared/services/auth/authService';
import { loadGoogleIdentity, renderGoogleAttempt } from './googleIdentityClient';
import { requestedCustomerReturnPath } from './returnPath';

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const messages = {
  ACCOUNT_LINKING_REQUIRED: 'Sign in using your existing FitPod method, then open Profile to link Google with your FitPod password.',
  ACCOUNT_REAUTHENTICATION_REQUIRED: 'Confirm your current FitPod password to link Google.',
  PROVIDER_PROFILE_INCOMPLETE: 'Google could not establish ownership of that email for a new account. Choose a Gmail or Google Workspace account, or register with email.',
  INVALID_OR_REPLAYED_CREDENTIAL: 'This Google sign-in attempt has expired. Try again.',
  INVALID_PROVIDER_CREDENTIAL: 'FitPod could not verify the Google credential. Try again.',
  DIRECT_SOCIAL_AUTH_DISABLED: 'Google sign-in is currently unavailable.',
};

export default function GoogleSignIn({ disabled, onBusyChange, linkAccount, verifyPassword }) {
  const configured = /^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId || '');
  const navigate = useNavigate();
  const button = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!configured) return;
    const request = new AbortController();
    const element = button.current;
    const current = () => !request.signal.aborted;
    let expiry;
    let stopObserving;
    async function setup() {
      try {
        const sdk = await loadGoogleIdentity();
        if (!current()) return;
        const challenge = verifyPassword
          ? await auth.passwordSetup('nonce', {}, request.signal)
          : await auth.startGoogleWeb(request.signal);
        if (!current()) return;
        stopObserving = renderGoogleAttempt({ sdk, element, clientId, challenge, state: crypto.randomUUID(), current,
          onSelect() {
            onBusyChange(true);
            setStatus('selecting');
          },
          async onCredential(credential, nonceProof) {
            clearTimeout(expiry);
            setStatus('exchanging');
            try {
              if (verifyPassword) {
                await verifyPassword(credential, nonceProof, request.signal);
                return;
              }
              if (linkAccount) {
                await linkAccount(credential, nonceProof, request.signal);
                return;
              }
              const session = await auth.completeGoogleWeb(credential, nonceProof, request.signal);
              if (!current()) return;
              auth.saveSession(session.token, session.user);
              navigate(requestedCustomerReturnPath(window.location.search), { replace: true });
            } catch (error) {
              if (verifyPassword && current()) {
                fail(error.response?.status === 403 ? 'Choose the Google account linked to this profile and try again.'
                  : 'Google verification could not be completed. Try again.');
                return;
              }
              if (current()) fail(messages[error.code] || (linkAccount
                ? 'Google could not be linked to this account. Check your password or try another Google account.'
                : 'Google sign-in could not be completed. Try again.'));
            }
          },
        });
        setStatus('ready');
        expiry = setTimeout(() => fail('This Google sign-in attempt has expired. Try again.'), 285_000);
      } catch (error) {
        if (current()) fail(messages[error.code] || 'Google sign-in could not load. Try again.');
      }
    }
    function fail(text) {
      stopObserving?.();
      request.abort();
      element.replaceChildren();
      setMessage(text);
      setStatus('error');
      onBusyChange(false);
    }
    setup();
    return () => {
      stopObserving?.();
      request.abort();
      clearTimeout(expiry);
      element.replaceChildren();
      onBusyChange(false);
    };
  }, [attempt, configured, navigate, onBusyChange, linkAccount, verifyPassword]);

  function retry() {
    setMessage('');
    setStatus('loading');
    setAttempt(previous => previous + 1);
  }

  if (!configured) return <p className="text-center text-sm text-white/60">Google sign-in is unavailable.</p>;
  return <div className="mx-auto flex min-h-10 w-full max-w-[400px] flex-col items-center gap-2 text-center" aria-busy={status === 'loading' || status === 'exchanging'}>
    <div className="relative h-10 w-full rounded-full focus-within:ring-2 focus-within:ring-[#B6FF00] focus-within:ring-offset-4 focus-within:ring-offset-[#111311]">
      {status === 'loading' && <p role="status" className="absolute inset-0 grid place-items-center rounded-full bg-white/5 text-sm text-white/65">Loading Google sign-in…</p>}
      <div ref={button} inert={disabled || status !== 'ready'} className="flex h-10 w-full min-w-0 justify-center inert:opacity-50" />
    </div>
    {status === 'exchanging' && <p role="status" className="text-sm text-white/65">{verifyPassword ? 'Verifying Google account…' : 'Signing in with Google…'}</p>}
    {status === 'selecting' && <button type="button" onClick={retry} className="text-sm text-[#B6FF00] underline">Cancel Google sign-in</button>}
    {message && <p role="alert" className="text-sm text-red-300">{message}</p>}
    {status === 'error' && <button type="button" disabled={disabled} onClick={retry} className="text-sm text-[#B6FF00] underline">Try Google again</button>}
  </div>;
}

const sdkUrl = 'https://accounts.google.com/gsi/client?hl=en';
const challengePattern = /^[A-Za-z0-9_-]{43}$/;
let sdkPromise;

export function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = sdkUrl;
      script.async = true;
      const timeout = setTimeout(fail, 12_000);
      function fail() {
        clearTimeout(timeout);
        script.remove();
        sdkPromise = undefined;
        reject(new Error('Google Identity Services could not load.'));
      }
      script.onerror = fail;
      script.onload = () => {
        if (!window.google?.accounts?.id) return fail();
        clearTimeout(timeout);
        resolve(window.google.accounts.id);
      };
      document.head.append(script);
    });
  }
  return sdkPromise;
}

export function renderGoogleAttempt({ sdk, element, clientId, challenge, state, current, onSelect, onCredential }) {
  const { nonce, nonceProof } = challenge ?? {};
  if (!challengePattern.test(nonce || '') || !challengePattern.test(nonceProof || '') || nonce === nonceProof) {
    throw new Error('Google sign-in challenge is invalid.');
  }
  let selecting = false;
  let consumed = false;
  sdk.initialize({
    client_id: clientId,
    ux_mode: 'popup',
    auto_select: false,
    nonce,
    callback: response => {
      if (!current() || !selecting || consumed || response?.state !== state) return;
      consumed = true;
      onCredential(response.credential, nonceProof);
    },
  });
  const options = {
    type: 'standard', theme: 'outline', size: 'large', shape: 'pill',
    text: 'continue_with', locale: 'en', logo_alignment: 'left', state,
    click_listener: () => {
      if (!current() || selecting || consumed) return;
      selecting = true;
      onSelect();
    },
  };
  let width;
  function render() {
    const next = Math.min(element.clientWidth || 320, 400);
    if (!current() || selecting || consumed || next === width) return;
    width = next;
    element.replaceChildren?.();
    sdk.renderButton(element, { ...options, width });
  }
  render();
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(render);
  observer.observe(element);
  return () => observer.disconnect();
}

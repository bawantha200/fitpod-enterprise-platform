import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import auth from '../../../shared/services/auth/authService';

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

export default function ProfilePhoto({ initials }) {
  const input = useRef(null);
  const request = useRef(null);
  const [photo, setPhoto] = useState(null);
  const [url, setUrl] = useState('');
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    auth.getProfilePhoto(controller.signal).then(stored => {
      if (controller.signal.aborted) return;
      setPhoto(stored);
      setAvailable(true);
    }).catch(() => {
      if (!controller.signal.aborted) setMessage('Profile photos are unavailable.');
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => { controller.abort(); request.current?.abort(); };
  }, []);

  useEffect(() => {
    if (!photo) {
      setUrl('');
      return;
    }
    const photoUrl = URL.createObjectURL(photo);
    setUrl(photoUrl);
    return () => URL.revokeObjectURL(photoUrl);
  }, [photo]);

  async function changePhoto(file) {
    if (request.current || !available) return;
    setError(false);
    setMessage('');
    if (file && (!imageTypes.includes(file.type) || !file.size || file.size > 4 * 1024 * 1024)) {
      setError(true);
      setMessage('Choose a JPEG, PNG, or WebP image up to 4 MiB.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const updated = file ? await auth.saveProfilePhoto(file, controller.signal) : null;
      if (!file) await auth.removeProfilePhoto(controller.signal);
      if (!controller.signal.aborted) {
        setPhoto(updated);
        setMessage(file ? 'Profile photo saved.' : 'Profile photo removed.');
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        let details = failure.response?.data;
        if (details instanceof Blob) details = await details.text().then(JSON.parse).catch(() => null);
        if (controller.signal.aborted) return;
        setError(true);
        setMessage(details?.message || 'Could not update your profile photo. Try again.');
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="fp-profile-photo" aria-busy={busy}>
    {url ? <img className="fp-profile-avatar" src={url} alt="Your profile" />
      : <span className="fp-profile-avatar" aria-label="Profile initials">{initials}</span>}
    <div>
      <input ref={input} type="file" accept={imageTypes.join(',')} aria-label="Select profile photo" hidden
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) changePhoto(file);
        }} />
      <div className="fp-profile-photo-actions">
        <button type="button" disabled={!available || busy} onClick={() => input.current?.click()}>
          <Camera size={16} /> {photo ? 'Change photo' : 'Upload photo'}
        </button>
        {photo && <button type="button" disabled={busy} onClick={() => changePhoto(null)}>Remove photo</button>}
      </div>
      {message && <p role={error ? 'alert' : 'status'}>{message}</p>}
    </div>
  </div>;
}

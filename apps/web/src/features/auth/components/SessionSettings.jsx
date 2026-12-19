import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../services/persistentApi.js';
import {
  PasswordField,
  InputField,
  FormError,
  PrimaryButton,
} from './FormControls.jsx';
export default function SessionSettings() {
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ['account-sessions'],
    queryFn: () => api('/auth/sessions'),
    refetchOnWindowFocus: false,
  });
  const [password, setPassword] = useState(''),
    [code, setCode] = useState(''),
    [action, setAction] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  async function revoke(e) {
    e.preventDefault();
    if (busy || !action) return;
    setBusy(true);
    setError('');
    try {
      const result = await api('/auth/sessions/revoke', {
        method: 'POST',
        body: {
          ...action,
          currentPassword: password,
          ...(code ? { code } : {}),
        },
      });
      setPassword('');
      setCode('');
      setAction(null);
      if (result.signInAgain) {
        window.location.assign('/login');
        return;
      }
      setMessage('Selected sessions revoked.');
      await client.invalidateQueries({ queryKey: ['account-sessions'] });
      await client.invalidateQueries({ queryKey: ['identity-events'] });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="sessions-title">
      <h2 id="sessions-title">Your active sessions</h2>
      <p>
        Five sessions maximum. Sessions expire after 30 minutes without
        successful activity.
      </p>
      <FormError>{error || sessions.error?.message}</FormError>
      {sessions.isPending && <p role="status">Loading sessions…</p>}
      {message && <p role="status">{message}</p>}
      <ul>
        {sessions.data?.map((s) => (
          <li key={s.id}>
            <strong>{s.current ? 'This session' : 'Other session'}</strong>
            <p>
              Created: {new Date(s.createdAt).toLocaleString()}
              <br />
              Last activity:{' '}
              {new Date(s.lastSeenAt || s.createdAt).toLocaleString()}
            </p>
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => {
                setAction({ scope: 'selected', sessionId: s.id });
                setMessage('');
              }}
            >
              Revoke {s.current ? 'this' : 'other'} session
            </button>
          </li>
        ))}
      </ul>
      <button
        className="secondary-button"
        disabled={busy}
        onClick={() => setAction({ scope: 'others' })}
      >
        Revoke all other sessions
      </button>
      <button
        className="secondary-button"
        disabled={busy}
        onClick={() => setAction({ scope: 'all' })}
      >
        Revoke every session
      </button>
      {action && (
        <form onSubmit={revoke}>
          <fieldset disabled={busy}>
            <p>
              Confirm session revocation. Revoking this session signs you out.
              Other/all revocation also cancels pending MFA sign-ins.
            </p>
            <PasswordField
              label="Password to revoke sessions"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <InputField
              label="Authenticator or recovery code (when MFA is enabled)"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <PrimaryButton type="submit" loading={busy}>
              Confirm revocation
            </PrimaryButton>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setAction(null);
                setPassword('');
                setCode('');
              }}
            >
              Cancel revocation
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../services/persistentApi.js';
import {
  InputField,
  PasswordField,
  PrimaryButton,
  FormError,
} from './FormControls.jsx';
export default function MfaSettings() {
  const status = useQuery({
    refetchOnWindowFocus: false,
    queryKey: ['mfa-status'],
    queryFn: () => api('/auth/mfa'),
    retry: false,
  });
  const [password, setPassword] = useState(''),
    [code, setCode] = useState(''),
    [enrollment, setEnrollment] = useState(null),
    [codes, setCodes] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false),
    [saved, setSaved] = useState(false);
  async function run(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api('/auth/mfa/' + action, {
        method: 'POST',
        body:
          action === 'cancel'
            ? {}
            : { currentPassword: password, ...(code ? { code } : {}) },
      });
      setCode('');
      setPassword('');
      if (action === 'enroll') setEnrollment(result);
      if (action === 'cancel') setEnrollment(null);
      if (result.signInAgain) {
        setEnrollment(null);
        setCodes(result.recoveryCodes || null);
        setDone(true);
      } else await status.refetch();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="mfa-heading">
      <h2 id="mfa-heading">Authenticator security</h2>
      <FormError>{error || status.error?.message}</FormError>
      {status.isPending && <p role="status">Loading authenticator status…</p>}
      {done ? (
        <>
          <p role="status">
            Security settings updated. All sessions were revoked. Sign in again.
          </p>
          {codes && (
            <>
              <p>
                Save these ten recovery codes privately. Each works once; they
                will not be displayed again. Do not share them or email them.
              </p>
              <ul
                aria-label="New recovery codes"
                style={{ overflowWrap: 'anywhere' }}
              >
                {codes.map((c) => (
                  <li key={c}>
                    <code>{c}</code>
                  </li>
                ))}
              </ul>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={saved}
                  onChange={(e) => setSaved(e.target.checked)}
                />
                I have saved my recovery codes securely
              </label>
            </>
          )}
          <button
            type="button"
            className="primary-button"
            disabled={Boolean(codes && !saved)}
            onClick={() => {
              setCodes(null);
              window.location.assign('/login');
            }}
          >
            Continue to sign in
          </button>
        </>
      ) : (
        status.data && (
          <>
            <p>
              MFA:{' '}
              <strong>{status.data.enabled ? 'Enabled' : 'Not enabled'}</strong>
              . Unused recovery codes: {status.data.recoveryRemaining}.
            </p>
            {!status.data.enrollmentAvailable && (
              <p>
                Authenticator encryption is not configured. Enrollment is
                unavailable.
              </p>
            )}
            {status.data.pending && !enrollment && (
              <p>
                Enrollment is pending. Its secret cannot be redisplayed. Cancel
                this session’s enrollment or wait ten minutes before restarting.
              </p>
            )}
            {enrollment && (
              <>
                <p>
                  Scan with your authenticator, or enter the manual key.
                  Enrollment expires in ten minutes and is inactive until
                  verified.
                </p>
                <img
                  src={enrollment.qr}
                  alt="Authenticator enrollment QR code"
                  width="240"
                  height="240"
                  style={{ maxWidth: '100%' }}
                />
                <p>
                  Manual key:{' '}
                  <code style={{ overflowWrap: 'anywhere' }}>
                    {enrollment.manualKey}
                  </code>
                </p>
              </>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(enrollment ? 'activate' : 'enroll');
              }}
            >
              <fieldset disabled={busy}>
                <PasswordField
                  label="Password for authenticator changes"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                {(status.data.enabled || enrollment) && (
                  <InputField
                    label={
                      enrollment
                        ? 'New authenticator code'
                        : 'Current authenticator or recovery code'
                    }
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                  />
                )}
                <PrimaryButton
                  loading={busy}
                  type="submit"
                  disabled={!status.data.enrollmentAvailable}
                >
                  {enrollment
                    ? 'Activate authenticator'
                    : status.data.enabled
                      ? 'Replace authenticator'
                      : 'Set up authenticator'}
                </PrimaryButton>
                {(enrollment || status.data.pending) && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => run('cancel')}
                  >
                    Cancel enrollment
                  </button>
                )}
                {status.data.enabled && !enrollment && (
                  <>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        if (
                          window.confirm(
                            'Replace all recovery codes and sign out every session?',
                          )
                        )
                          run('recovery-codes');
                      }}
                    >
                      Regenerate recovery codes
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        if (
                          window.confirm(
                            'Remove MFA and sign out every session?',
                          )
                        )
                          run('disable');
                      }}
                    >
                      Remove authenticator
                    </button>
                  </>
                )}
              </fieldset>
            </form>
            <p>
              Lost your device? Sign in with your password and one saved
              recovery code, then replace your authenticator. Password reset
              does not remove MFA. Without either proof, there is no email-only
              bypass.
            </p>
          </>
        )
      )}
    </section>
  );
}

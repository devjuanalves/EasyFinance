import { API_MODE, api } from '../../../services/persistentApi.js';
import { useEffect, useRef, useState } from 'react';
import { DEMO_CREDENTIALS } from '../services/authService.js';
export default function InfoDialog({ topic, onClose }) {
  const ref = useRef(null);
  const [contacts, setContacts] = useState(null);
  useEffect(() => {
    if (!API_MODE) return;
    const controller = new AbortController();
    api('/auth/beta-policy', { signal: controller.signal })
      .then(setContacts)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (topic) ref.current.showModal();
    else ref.current.close();
  }, [topic]);
  return (
    <dialog
      className="info-dialog"
      ref={ref}
      onCancel={onClose}
      onClose={onClose}
      aria-labelledby="dialog-title"
    >
      <h2 id="dialog-title">
        {topic === 'Support' && !API_MODE ? 'Demo support' : topic}
      </h2>
      {API_MODE ? (
        <>
          <p>
            EasyFinance Private Beta is for invited synthetic-data testing only.
            Accounts and entered records persist on the hosted service. Do not
            enter real financial data, bank credentials or sensitive documents.
          </p>
          <p>
            Final beta terms and privacy information are pending. Keep your MFA
            recovery codes safe. External invitations are not active while
            contact and security prerequisites await approval.
          </p>
          <p>
            Support:{' '}
            {contacts?.supportEmail ||
              'Dedicated contact pending verification.'}
          </p>
          <p>
            Privacy:{' '}
            {contacts?.privacyEmail ||
              'Dedicated contact pending verification.'}
          </p>
        </>
      ) : topic === 'Support' ? (
        <>
          <p>
            Use the development account to explore the simulated sign-in flow.
          </p>
          <dl>
            <dt>Email</dt>
            <dd>{DEMO_CREDENTIALS.email}</dd>
            <dt>Password</dt>
            <dd>{DEMO_CREDENTIALS.password}</dd>
          </dl>
          <p>
            No real account or persistent session is created. Refreshing signs
            you out.
          </p>
        </>
      ) : (
        <p>
          This local demonstration has no published {topic?.toLowerCase()}.
          Registration is simulated and does not create an account or constitute
          acceptance of a production agreement. Do not enter real personal
          information.
        </p>
      )}
      <button type="button" className="primary-button" onClick={onClose}>
        Close
      </button>
    </dialog>
  );
}

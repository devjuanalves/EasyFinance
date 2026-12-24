import { expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import {
  authDiagnostics,
  safeAuthOutcome,
  safeValidation,
} from './auth-diagnostics.js';

it('complete diagnostic snapshot includes outcomes without request or cookie secrets', async () => {
  const page = new EventEmitter();
  const frame = { url: () => 'http://localhost:5173/login?secret=query' };
  page.mainFrame = () => frame;
  page.url = frame.url;
  page.context = () => ({
    cookies: async () => [
      { name: 'ef_session', value: 'secret-cookie', httpOnly: true },
    ],
  });
  page.locator = () => ({
    allTextContents: async () => ['secret-server-message'],
  });
  const snapshot = authDiagnostics(page);
  const request = {
    url: () => 'http://localhost:5173/api/v1/auth/login?secret=query',
    headers: () => ({ 'x-easyfinance-csrf': '1', cookie: 'secret-cookie' }),
  };
  page.emit('request', request);
  await page.listeners('response')[0]({
    request: () => request,
    status: () => 429,
    json: async () => ({
      error: { code: 'RATE_LIMITED', message: 'secret-message' },
    }),
  });
  page.emit('requestfinished', request);
  page.emit('framenavigated', frame);
  const result = await snapshot();
  expect(result.events[0]).toMatchObject({
    action: 'login',
    status: 429,
    errorCode: 'RATE_LIMITED',
    completed: true,
    csrfHeaderPresent: true,
  });
  expect(result.sessionCookiePresent).toBe(true);
  expect(result.navigation[0].route).toBe('/login');
  expect(JSON.stringify(result)).not.toMatch(/secret|ef_session|localhost/);
  expect(page.eventNames()).toEqual([]);
});

it('auth diagnostics discard arbitrary codes, messages, tokens and user details', () => {
  const result = safeAuthOutcome({
    error: { code: 'secret-in-code', message: 'secret-in-message' },
    data: {
      id: 'private-user-id',
      email: 'private@example.test',
      token: 'private-token',
      onboardingComplete: false,
    },
  });
  expect(result).toEqual({
    errorCode: 'OTHER',
    authenticatedUser: true,
    mfaRequired: false,
    onboardingComplete: false,
  });
  expect(JSON.stringify(result)).not.toMatch(/secret|private/);
});
it('auth diagnostics preserve allowlisted rejection categories and MFA state', () => {
  expect(
    safeAuthOutcome({
      error: { code: 'RATE_LIMITED' },
      data: { mfaRequired: true },
    }),
  ).toEqual({
    errorCode: 'RATE_LIMITED',
    authenticatedUser: false,
    mfaRequired: true,
    onboardingComplete: false,
  });
});
it('visible errors report categories rather than server-provided text', () => {
  expect(
    safeValidation([
      'Enter your password.',
      'secret@example.test token=private',
      'unexpected',
    ]),
  ).toEqual(['password_required', 'other_visible_error']);
});

// Temporary CI #25 diagnostics. Never serialize URLs, bodies, headers or cookies.
const paths = new Map([
  ['/api/v1/auth/register', 'register'],
  ['/api/v1/auth/login', 'login'],
  ['/api/v1/auth/session', 'session'],
]);
const codes = new Set([
  'INVALID_CREDENTIALS',
  'RATE_LIMITED',
  'CSRF',
  'VALIDATION',
  'IDENTITY_UNAVAILABLE',
  'INVITATION_REQUIRED',
  'UNAUTHENTICATED',
]);
export function safeAuthOutcome(body) {
  return {
    errorCode: body?.error
      ? codes.has(body.error.code)
        ? body.error.code
        : 'OTHER'
      : null,
    authenticatedUser: typeof body?.data?.id === 'string',
    mfaRequired: body?.data?.mfaRequired === true,
    onboardingComplete: body?.data?.onboardingComplete === true,
  };
}
const messages = new Map([
  ['Enter your email address.', 'email_required'],
  ['Enter a valid email address.', 'email_invalid'],
  ['Enter your password.', 'password_required'],
  ['Email or password is incorrect.', 'invalid_credentials'],
]);
export function safeValidation(texts) {
  return [
    ...new Set(
      texts.map((text) => messages.get(text.trim()) || 'other_visible_error'),
    ),
  ];
}
export function authDiagnostics(page) {
  const events = [],
    navigation = [],
    requests = new Map();
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const onRequest = (request) => {
    const action = paths.get(new URL(request.url()).pathname);
    if (!action || events.length >= 32) return;
    const event = {
      action,
      atMs: elapsed(),
      status: null,
      completed: false,
      failed: false,
      csrfHeaderPresent: request.headers()['x-easyfinance-csrf'] === '1',
    };
    events.push(event);
    requests.set(request, event);
  };
  const onResponse = async (response) => {
    const event = requests.get(response.request());
    if (!event) return;
    event.status = response.status();
    event.responseMs = elapsed() - event.atMs;
    try {
      Object.assign(event, safeAuthOutcome(await response.json()));
    } catch {
      event.bodyUnavailable = true;
    }
  };
  const onFinished = (request) => {
    const event = requests.get(request);
    if (event) {
      event.completed = true;
      event.durationMs = elapsed() - event.atMs;
    }
  };
  const onFailed = (request) => {
    const event = requests.get(request);
    if (event) event.failed = true;
  };
  const onNavigation = (frame) => {
    if (frame !== page.mainFrame() || navigation.length >= 32) return;
    const path = new URL(frame.url()).pathname;
    navigation.push({
      atMs: elapsed(),
      route: ['/login', '/signup', '/onboarding', '/'].includes(path)
        ? path
        : 'other',
    });
  };
  page.on('request', onRequest);
  page.on('response', onResponse);
  page.on('requestfinished', onFinished);
  page.on('requestfailed', onFailed);
  page.on('framenavigated', onNavigation);
  return async () => {
    try {
      const path = new URL(page.url()).pathname;
      const cookies = await page
        .context()
        .cookies('http://localhost:5173/api/v1/auth/session');
      const session = cookies.find((cookie) => cookie.name === 'ef_session');
      const texts = await page
        .locator('.field-error:visible, .form-error:visible')
        .allTextContents();
      return {
        event: 'acceptance_auth_diagnostics',
        route: ['/login', '/signup', '/onboarding', '/'].includes(path)
          ? path
          : 'other',
        sessionCookiePresent: Boolean(session),
        sessionCookieHttpOnly: session?.httpOnly === true,
        visibleValidation: safeValidation(texts),
        events,
        navigation,
      };
    } finally {
      page.off('request', onRequest);
      page.off('response', onResponse);
      page.off('requestfinished', onFinished);
      page.off('requestfailed', onFailed);
      page.off('framenavigated', onNavigation);
    }
  };
}

import {
  api,
  setUnauthorizedHandler,
  setEnrollmentHandler,
} from '../../../services/persistentApi.js';
export function createApiAuthService() {
  let user = { loading: true };
  const listeners = new Set();
  const emit = (value) => {
    user = value;
    listeners.forEach((fn) => fn());
  };
  setUnauthorizedHandler(() => emit(null));
  setEnrollmentHandler(() => {
    if (user) emit({ ...user, enrollmentRequired: true });
  });
  const service = {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getCurrentUser: () => user,
    async refresh() {
      emit({ loading: true });
      try {
        emit(await api('/auth/session'));
      } catch (e) {
        emit(e.status === 401 ? null : { sessionError: e.message });
      }
    },
    async signIn({ email, password, rememberMe }) {
      const result = await api('/auth/login', {
        method: 'POST',
        body: { email, password, rememberMe },
      });
      if (result.mfaRequired) {
        emit(null);
        return result;
      }
      emit(result);
      return user;
    },
    async completeMfa(challenge, code) {
      emit(
        await api('/auth/mfa/complete', {
          method: 'POST',
          body: { challenge, code },
        }),
      );
      return user;
    },
    signUp: ({ fullName, email, password, invitationCode }) =>
      api('/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          password,
          ...(invitationCode ? { invitationCode } : {}),
        },
      }),
    requestPasswordReset: (email) =>
      api('/auth/recovery', { method: 'POST', body: { email } }),
    async completeOnboarding({
      workspaceName,
      currency,
      timeZone,
      workspaceType,
      fullName,
      language,
      dateFormat,
    }) {
      await api('/onboarding', {
        method: 'POST',
        body: {
          workspaceName,
          currency,
          timeZone,
          workspaceType,
          fullName,
          language,
          dateFormat,
        },
      });
      await service.refresh();
      return user;
    },
    async signOut() {
      await api('/auth/logout', { method: 'POST', body: {} });
      emit(null);
    },
  };
  void service.refresh();
  return service;
}

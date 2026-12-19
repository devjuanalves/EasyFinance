import { mfaService } from '../services/mfa.js';
import { shape, password, text } from '../validation/contracts.js';
import { sessionCookie, clearSessionCookie } from '../security/http.js';
export function mfaControllers(db, config) {
  const service = mfaService(db),
    secure = config.nodeEnv === 'production';
  const proof = (req) => {
    shape(req.body, ['currentPassword', 'code'], ['currentPassword']);
    return {
      currentPassword: password(req.body.currentPassword),
      code: req.body.code === undefined ? undefined : text(req.body.code, 64),
    };
  };
  const send = (fn) => async (req, res) =>
    res.json({ data: await fn(req, res) });
  return {
    status: send((req) => service.status(req.auth)),
    begin: send((req) => service.begin(req.auth, proof(req))),
    cancel: send((req) => {
      shape(req.body, []);
      return service.cancel(req.auth);
    }),
    activate: send(async (req, res) => {
      const result = await service.activate(req.auth, proof(req));
      clearSessionCookie(res, secure);
      return result;
    }),
    recovery: send(async (req, res) => {
      const result = await service.rotateRecovery(req.auth, proof(req));
      clearSessionCookie(res, secure);
      return result;
    }),
    disable: send(async (req, res) => {
      const result = await service.disable(req.auth, proof(req));
      clearSessionCookie(res, secure);
      return result;
    }),
    complete: send(async (req, res) => {
      shape(req.body, ['challenge', 'code']);
      const result = await service.complete(
        text(req.body.challenge, 64),
        text(req.body.code, 64),
      );
      sessionCookie(res, result.token, secure, result.rememberMe);
      return result.user;
    }),
  };
}

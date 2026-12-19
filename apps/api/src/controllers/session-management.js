import { sessionManagement } from '../services/session-management.js';
import { shape, password, text, id, fail } from '../validation/contracts.js';
import { clearSessionCookie } from '../security/http.js';
export function sessionControllers(db, config) {
  const service = sessionManagement(db);
  return {
    list: async (req, res) => res.json({ data: await service.list(req.auth) }),
    revoke: async (req, res) => {
      shape(
        req.body,
        ['scope', 'sessionId', 'currentPassword', 'code'],
        ['scope', 'currentPassword'],
      );
      const scope = req.body.scope;
      if (
        !['selected', 'others', 'all'].includes(scope) ||
        (scope !== 'selected' && req.body.sessionId !== undefined)
      )
        fail();
      const data = await service.revoke(req.auth, {
        scope,
        ...(scope === 'selected' ? { sessionId: id(req.body.sessionId) } : {}),
        currentPassword: password(req.body.currentPassword),
        code: req.body.code === undefined ? undefined : text(req.body.code, 64),
      });
      if (data.signInAgain)
        clearSessionCookie(res, config.nodeEnv === 'production');
      res.json({ data });
    },
  };
}

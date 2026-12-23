import { mfaControllers } from '../controllers/mfa.js';
import { publicBetaPolicy } from '../security/beta-policy.js';
import { sessionControllers } from '../controllers/session-management.js';
import { identityControllers } from '../controllers/identity.js';
import { identityRate } from '../security/identity-rate.js';
import { dashboardControllers } from '../controllers/dashboard.js';
import { collaborationControllers } from '../controllers/collaboration.js';
import { investmentControllers } from '../controllers/investments.js';
import { importControllers } from '../controllers/imports.js';
import { invoiceControllers } from '../controllers/invoices.js';
import { Router } from 'express';
import { controllers } from '../controllers/v1.js';
import { authenticate } from '../middleware/authentication.js';
import { csrf, rateLimit } from '../security/http.js';
import { shape } from '../validation/contracts.js';
export function v1Router(db, config, transport) {
  const r = Router(),
    c = controllers(db, config);
  r.use(csrf(config.webOrigin));
  r.use((req, _res, next) => {
    if (req.method !== 'GET') shape(req.query, []);
    next();
  });
  r.use((req, _res, next) => {
    if (
      ![
        '/transactions',
        '/accounts',
        '/expenses/summary',
        '/dashboard',
        '/invoices',
        '/income/summary',
        '/clients',
      ].some((s) => req.path.endsWith(s))
    )
      shape(req.query, []);
    next();
  });
  const authRate = rateLimit(),
    emailRate = rateLimit({
      limit: 10,
      key: (req) =>
        String(req.body?.email || '')
          .trim()
          .toLowerCase(),
    });
  const identity = identityControllers(db, config, transport),
    sharedRate = identityRate(db, config);
  r.get('/auth/beta-policy', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ data: publicBetaPolicy() });
  });
  r.post('/auth/register', authRate, emailRate, sharedRate, c.register);
  r.post('/auth/login', authRate, emailRate, sharedRate, c.login);
  r.post('/auth/recovery', authRate, emailRate, sharedRate, identity.recovery);
  r.post('/auth/reset', authRate, sharedRate, identity.reset);
  r.post('/auth/verify', authRate, sharedRate, identity.verify);
  const mfa = mfaControllers(db, config);
  r.post('/auth/mfa/complete', authRate, sharedRate, mfa.complete);
  r.use(authenticate(db));
  const sessions = sessionControllers(db, config);
  r.get('/auth/sessions', sessions.list);
  r.post('/auth/sessions/revoke', authRate, sharedRate, sessions.revoke);
  r.get('/auth/mfa', mfa.status);
  r.post('/auth/mfa/enroll', authRate, sharedRate, mfa.begin);
  r.post('/auth/mfa/cancel', authRate, sharedRate, mfa.cancel);
  r.post('/auth/mfa/activate', authRate, sharedRate, mfa.activate);
  r.post('/auth/mfa/recovery-codes', authRate, sharedRate, mfa.recovery);
  r.post('/auth/mfa/disable', authRate, sharedRate, mfa.disable);
  r.get('/auth/session', c.session);
  r.post('/auth/logout', c.logout);
  r.post('/auth/password', authRate, sharedRate, c.password);
  r.get('/auth/identity', identity.status);
  r.get('/auth/events', identity.events);
  r.post('/auth/verification', authRate, sharedRate, identity.resend);
  r.post('/auth/email-change', authRate, sharedRate, identity.change);
  r.get('/workspaces', c.workspaces);
  r.post('/onboarding', c.onboarding);
  const p = '/workspaces/:wid';
  const report = dashboardControllers(db);
  r.get(p + '/dashboard', report.summary);
  r.post(p + '/categories', report.create);
  r.patch(p + '/categories/:id', report.edit);
  r.post(p + '/categories/:id/archive', report.archive);
  const co = collaborationControllers(db);
  r.get(p + '/settings', co.read);
  r.patch(p + '/settings/notifications', co.preferences);
  r.patch(p + '/settings/profile', co.profile);
  r.patch(p + '/settings/workspace', co.workspace);
  r.post(p + '/invitations', co.invite);
  r.post(p + '/invitations/:id/revoke', co.revoke);
  r.post('/invitations/accept', authRate, co.accept);
  r.post(p + '/automations', co.create);
  r.patch(p + '/automations/:id', co.edit);
  r.get(p + '/members', c.members);
  r.patch(p + '/members/:id', c.member);
  r.get(p + '/accounts', c.accounts);
  r.get(p + '/accounts/:id', c.account);
  r.get(p + '/categories', c.categories);
  r.get(p + '/transactions', c.transactions);
  r.post(p + '/transactions', c.create);
  r.get(p + '/transactions/:id', c.transaction);
  r.patch(p + '/transactions/:id', c.update);
  r.post(p + '/transactions/:id/exclusion', c.exclusion);
  r.get(p + '/expenses/summary', c.summary);
  const i = invoiceControllers(db);
  r.get(p + '/clients', i.clients);
  r.post(p + '/clients', i.clientCreate);
  r.patch(p + '/clients/:id', i.clientEdit);
  r.post(p + '/clients/:id/archive', i.archive);
  r.get(p + '/invoices', i.list);
  r.post(p + '/invoices', i.create);
  r.get(p + '/invoices/:id', i.read);
  r.patch(p + '/invoices/:id', i.edit);
  r.post(p + '/invoices/:id/issue', i.issue);
  r.post(p + '/invoices/:id/cancel', i.cancel);
  r.post(p + '/invoices/:id/duplicate', i.duplicate);
  r.post(p + '/invoices/:id/payments', i.payment);
  r.get(p + '/payments/:id', i.readPayment);
  r.get(p + '/income/summary', i.summary);
  const imp = importControllers(db);
  r.post(p + '/imports/preview', imp.preview);
  r.post(p + '/imports', imp.confirm);
  r.get(p + '/imports', imp.list);
  r.get(p + '/imports/:id', imp.read);
  r.patch(p + '/transactions/:id/category', c.categorize);
  const inv = investmentControllers(db);
  r.get(p + '/investments', inv.list);
  r.post(p + '/investments/commands', inv.command);
  return r;
}

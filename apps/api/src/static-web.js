import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../web/dist/', import.meta.url));
export function staticWeb(app, config) {
  if (!config.serveWeb) return;
  const manifest = JSON.parse(readFileSync(root + 'deployment.json', 'utf8'));
  if (manifest.authMode !== 'api')
    throw new Error('Refusing a demonstration frontend in hosted runtime');
  app.use((req, res, next) => {
    if (/^\/api(?:\/|$)/i.test(req.path)) return next();
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    res.set({
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    express.static(root, { index: false, dotfiles: 'deny', maxAge: 0 })(
      req,
      res,
      (err) => {
        if (err) return next(err);
        if (!req.accepts('html') || req.path.includes('.')) return next();
        res.sendFile(root + 'index.html');
      },
    );
  });
}

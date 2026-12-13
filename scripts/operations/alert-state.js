import { readFile, lstat, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { alertDispatcher } from './monitoring.js';
export async function dispatchLocal(
  store,
  alerts,
  { receiver, now = Date.now() } = {},
) {
  return store.locked(async () => {
    const file = join(store.root, '.alerts.json');
    let state = {};
    try {
      const s = await lstat(file);
      if (!s.isFile() || s.isSymbolicLink() || s.size > 16384 || s.mode & 0o077)
        throw new Error('Unsafe alert state');
      const data = JSON.parse(await readFile(file, 'utf8'));
      for (const [code, v] of Object.entries(data))
        if (
          /^[a-zA-Z0-9_]{1,40}$/.test(code) &&
          Number.isFinite(v.at) &&
          ['warning', 'critical'].includes(v.severity)
        )
          state[code] = { at: v.at, severity: v.severity };
    } catch (e) {
      // Filesystem/parser details may contain private paths or payloads.
      // eslint-disable-next-line preserve-caught-error
      if (e.code !== 'ENOENT') throw new Error('Alert state unavailable');
    }
    const dispatcher = alertDispatcher({ receiver, state });
    const result = await dispatcher.dispatch(alerts, now);
    // Keep only this finite set of active conditions; recovery clears suppression.
    const active = new Set(alerts.map((x) => x.code));
    state = Object.fromEntries(
      Object.entries(state).filter(([code]) => active.has(code)),
    );
    const temp = join(store.root, '.alerts-' + randomUUID());
    await writeFile(temp, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
    await rename(temp, file);
    return result;
  });
}

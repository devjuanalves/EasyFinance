import { it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { httpMetrics } from '../src/security/metrics.js';
it('emits bounded HTTP error counters without personal request labels', () => {
  let now = 0;
  const records = [];
  const middleware = httpMetrics({
    sink: (x) => records.push(JSON.parse(x)),
    now: () => now,
    windowMs: 100,
  });
  const send = (status) => {
    const response = new EventEmitter();
    response.statusCode = status;
    middleware({ url: '/private?token=secret' }, response, () => {});
    response.emit('finish');
  };
  send(200);
  now = 101;
  send(503);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    event: 'http_window',
    requests: 2,
    serverErrors: 1,
  });
  expect(JSON.stringify(records)).not.toContain('secret');
  now = 202;
  send(200);
  expect(records[1].requests).toBe(1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessmentTarget } from './target.js';
const env = {
  EASYFINANCE_ASSESSMENT: 'yes',
  EASYFINANCE_DISPOSABLE_DB: 'yes',
  EMAIL_PROVIDER: 'disabled',
  EMAIL_SENDING_ENABLED: 'false',
  DATABASE_URL:
    'postgresql://admin:fictional@127.0.0.1:55434/easyfinance_test_disposable_ci',
  API_DATABASE_URL:
    'postgresql://runtime:fictional@127.0.0.1:55434/easyfinance_test_disposable_ci',
};
test('assessment accepts only explicitly acknowledged isolated matching targets', () => {
  assert.equal(assessmentTarget(env).port, '55434');
  for (const change of [
    { EASYFINANCE_ASSESSMENT: '' },
    { NODE_ENV: 'production' },
    { EMAIL_PROVIDER: 'resend' },
    { EMAIL_SENDING_ENABLED: 'true' },
    {
      DATABASE_URL: env.DATABASE_URL.replace(
        'test_disposable_ci',
        'block8_test',
      ),
    },
    { API_DATABASE_URL: env.API_DATABASE_URL.replace('55434', '5432') },
    { DATABASE_URL: env.DATABASE_URL.replace('127.0.0.1', 'example.com') },
  ])
    assert.throws(() => assessmentTarget({ ...env, ...change }));
});

// Local/ephemeral runner only: build and inspect, never push or deploy.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const name = 'easyfinance-check-' + randomUUID(),
  image = name + ':local';
const docker = (...args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    timeout: 600000,
    maxBuffer: 16 * 1024 * 1024,
  });
try {
  docker('build', '--target', 'runtime', '-t', image, '.');
  docker('build', '--target', 'migration', '-t', name + ':migration', '.');
  docker(
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--entrypoint',
    'node',
    name + ':migration',
    '-e',
    `const fs=require('node:fs'),assert=require('node:assert/strict');
    assert.notEqual(process.getuid(),0);
    for(const f of ['/usr/local/lib/node_modules/npm','/usr/local/bin/npm','/usr/local/bin/npx','/usr/local/bin/yarn']) assert.equal(fs.existsSync(f),false,f);`,
  );
  const migrationVersion = docker(
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,nosuid,size=32m',
    name + ':migration',
    '--version',
  );
  assert.match(migrationVersion, /prisma\s*:\s*7\.10\.1/);
  docker(
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,nosuid,size=32m',
    name + ':migration',
    'validate',
  );
  const hygiene = `import fs from 'node:fs'; import assert from 'node:assert/strict';
    assert.notEqual(process.getuid(),0);
    await import('./apps/api/src/db/runtime.js');
    for(const f of ['.env','.git','.tmp','apps/web/src','node_modules/vite','node_modules/prisma','/usr/local/lib/node_modules/npm','/usr/local/bin/npm','/usr/local/bin/npx','/usr/local/bin/yarn']) assert.equal(fs.existsSync(f),false,f);
    assert.equal(JSON.parse(fs.readFileSync('apps/web/dist/deployment.json')).authMode,'api');
    const walk=p=>fs.readdirSync(p,{withFileTypes:true}).flatMap(f=>f.isDirectory()?walk(p+'/'+f.name):[p+'/'+f.name]);
    for(const f of walk('apps/web/dist')) if(/\\.(js|html)$/.test(f)) assert.ok(!fs.readFileSync(f,'utf8').includes('react-dom-client.development'));`;
  docker(
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    image,
    'node',
    '--input-type=module',
    '-e',
    hygiene,
  );
  const rejected = spawnSync(
    'docker',
    ['run', '--rm', '--network', 'none', image],
    { encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(rejected.error, undefined);
  assert.equal(rejected.signal, null);
  assert.equal(rejected.status, 1);
  assert.notEqual(
    rejected.status,
    0,
    'Missing production configuration must fail closed',
  );
  docker(
    'run',
    '-d',
    '--name',
    name,
    '--read-only',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=16m',
    '-p',
    '127.0.0.1::3001',
    '-e',
    'NODE_ENV=test',
    '-e',
    'APP_ENV=test',
    '-e',
    'API_MODE=demo',
    image,
  );
  const port = docker('port', name, '3001/tcp').trim().split(':').at(-1);
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.status === 200) {
        ready = true;
        break;
      }
    } catch {
      /* Await the owned container startup deadline. */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(ready, 'Container startup deadline');
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/ready`)).status, 503);
  const page = await fetch(`http://127.0.0.1:${port}/login`);
  assert.equal(page.status, 200);
  assert.match(
    page.headers.get('content-security-policy'),
    /frame-ancestors 'none'/,
  );
  docker('stop', '--time', '15', name);
  assert.equal(
    docker('inspect', '--format', '{{.State.ExitCode}}', name).trim(),
    '0',
  );
  console.log(
    'Runtime/migration builds, migration CLI/schema validation, non-root hygiene, static serving, health 200/readiness 503 without DB, fail-closed production config and graceful shutdown passed. No image published.',
  );
} finally {
  // Only this run's uniquely named test container; never other workloads.
  spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
}

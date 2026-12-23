import { checkRelease } from './release-check.js';
try {
  await checkRelease();
  console.log('Exact-commit CI release checks passed.');
} catch {
  console.error(
    'Release blocked: required exact-commit CI evidence unavailable or unsuccessful.',
  );
  process.exitCode = 1;
}

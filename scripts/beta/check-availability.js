import { betaAvailability } from './availability.js';
const result = await betaAvailability();
console.log(JSON.stringify(result));
if (!result.available) process.exitCode = 1;

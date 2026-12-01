import { createRuntimeClient } from '../db/runtime.js';
export const createWorkerClient = (source = process.env) =>
  createRuntimeClient({
    ...source,
    API_DATABASE_URL: source.NOTIFICATION_DATABASE_URL,
  });

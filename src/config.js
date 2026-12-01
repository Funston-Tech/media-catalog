import path from 'node:path';

const DEFAULT_MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function readConfig(environment = process.env) {
  const port = Number(environment.PORT ?? 3000);
  const maxUploadBytes = Number(
    environment.MAX_UPLOAD_BYTES ?? DEFAULT_MAX_UPLOAD_BYTES,
  );

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  if (!Number.isSafeInteger(maxUploadBytes) || maxUploadBytes < 1) {
    throw new Error('MAX_UPLOAD_BYTES must be a positive integer.');
  }

  return {
    dataDirectory: path.resolve(environment.DATA_DIR || 'var'),
    maxUploadBytes,
    port,
  };
}

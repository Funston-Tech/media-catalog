import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { JsonCatalog } from './catalog.js';
import { LocalMediaStore } from './local-media-store.js';
import {
  MEDIA_TYPES,
  MediaValidationError,
  validateMedia,
} from './media-types.js';

function displayName(originalName, extension) {
  const name = path
    .basename(originalName.replaceAll('\\', '/'))
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 120);

  return name && name !== '.' && name !== '..' ? name : `media.${extension}`;
}

export async function createApplication(options = {}) {
  const dataDirectory = path.resolve(options.dataDirectory ?? 'var');
  const storage =
    options.storage ?? new LocalMediaStore(path.join(dataDirectory, 'media'));
  const catalog =
    options.catalog ?? new JsonCatalog(path.join(dataDirectory, 'catalog.json'));
  const maxUploadBytes = options.maxUploadBytes ?? 25 * 1024 * 1024;
  const publicDirectory = path.resolve(options.publicDirectory ?? 'public');

  if (!Number.isSafeInteger(maxUploadBytes) || maxUploadBytes < 1) {
    throw new Error('maxUploadBytes must be a positive integer.');
  }

  await storage.init?.();
  await catalog.init();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxUploadBytes,
      files: 1,
      fields: 0,
    },
  });
  const app = express();

  app.disable('x-powered-by');
  app.use((request, response, next) => {
    response.set({
      'Content-Security-Policy': [
        "default-src 'self'",
        "img-src 'self' https: blob:",
        "media-src 'self' https: blob:",
        "script-src 'self'",
        "style-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
  app.use('/api', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  if (storage.directory) {
    app.use(
      '/media',
      express.static(storage.directory, {
        dotfiles: 'deny',
        index: false,
        setHeaders(response) {
          response.set('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
  }

  const present = (item) => {
    const { storageKey, ...details } = item;
    return { ...details, url: storage.url(storageKey) };
  };

  app.get('/api/config', (request, response) => {
    response.json({
      acceptedTypes: Object.keys(MEDIA_TYPES),
      maxUploadBytes,
    });
  });

  app.get('/api/media', (request, response) => {
    response.json({ items: catalog.list().map(present) });
  });

  app.post('/api/media', upload.single('media'), async (request, response) => {
    const mediaType = await validateMedia(request.file);
    const id = randomUUID();
    const storageKey = `${id}.${mediaType.extension}`;
    const item = {
      id,
      name: displayName(request.file.originalname, mediaType.extension),
      kind: mediaType.kind,
      mimeType: mediaType.mimeType,
      size: request.file.buffer.length,
      createdAt: new Date().toISOString(),
      storageKey,
    };

    try {
      await storage.save({
        key: storageKey,
        data: request.file.buffer,
        contentType: mediaType.mimeType,
      });
      await catalog.add(item);
    } catch (error) {
      await storage.remove(storageKey).catch(() => {});
      throw error;
    }

    response.status(201).location(`/api/media/${id}`).json(present(item));
  });

  app.delete('/api/media/:id', async (request, response) => {
    const item = await catalog.remove(request.params.id);
    if (!item) {
      response.status(404).json({ error: 'Media item not found.' });
      return;
    }

    try {
      await storage.remove(item.storageKey);
    } catch (error) {
      await catalog.add(item).catch(() => {});
      throw error;
    }

    response.status(204).end();
  });

  app.use('/api', (request, response) => {
    response.status(404).json({ error: 'API route not found.' });
  });

  app.use(express.static(publicDirectory, { index: 'index.html' }));
  app.use((request, response) => {
    response.status(404).type('text/plain').send('Not found');
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      response.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? `File is too large. The limit is ${maxUploadBytes} bytes.`
          : 'Upload one file using the media field.',
      });
      return;
    }

    if (error instanceof MediaValidationError) {
      response.status(error.statusCode).json({ error: error.message });
      return;
    }

    console.error(error);
    response.status(500).json({ error: 'The request could not be completed.' });
  });

  return { app, catalog, storage };
}

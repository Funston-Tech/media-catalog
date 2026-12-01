import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createApplication } from '../src/app.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const MP4 = Buffer.from(
  '00000018667479706d703432000000006d70343269736f6d',
  'hex',
);

async function responseJson(response) {
  const body = await response.json();
  return { response, body };
}

function upload(baseUrl, data, filename, contentType) {
  const form = new FormData();
  form.append('media', new Blob([data], { type: contentType }), filename);
  return fetch(`${baseUrl}/api/media`, { method: 'POST', body: form });
}

describe('media API', () => {
  let baseUrl;
  let dataDirectory;
  let temporaryDirectory;
  let server;

  beforeEach(async () => {
    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'media-catalog-'));
    dataDirectory = path.join(temporaryDirectory, 'data');
    const { app } = await createApplication({
      dataDirectory,
      maxUploadBytes: 128,
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  test('uploads, lists, serves, and deletes a photo', async () => {
    const emptyList = await responseJson(await fetch(`${baseUrl}/api/media`));
    assert.equal(emptyList.response.status, 200);
    assert.deepEqual(emptyList.body, { items: [] });

    const uploaded = await responseJson(
      await upload(baseUrl, PNG, 'pixel.png', 'image/png'),
    );
    assert.equal(uploaded.response.status, 201);
    assert.equal(uploaded.response.headers.get('location'), `/api/media/${uploaded.body.id}`);
    assert.equal(uploaded.body.name, 'pixel.png');
    assert.equal(uploaded.body.kind, 'photo');
    assert.equal(uploaded.body.mimeType, 'image/png');
    assert.equal(uploaded.body.size, PNG.length);
    assert.equal('storageKey' in uploaded.body, false);
    assert.match(uploaded.body.url, new RegExp(`^/media/${uploaded.body.id}\\.png$`));

    const key = new URL(uploaded.body.url, baseUrl).pathname.split('/').at(-1);
    const storedFile = path.join(dataDirectory, 'media', key);
    assert.deepEqual(await readFile(storedFile), PNG);

    const catalog = JSON.parse(
      await readFile(path.join(dataDirectory, 'catalog.json'), 'utf8'),
    );
    assert.equal(catalog.length, 1);
    assert.equal(catalog[0].storageKey, key);

    const listed = await responseJson(await fetch(`${baseUrl}/api/media`));
    assert.equal(listed.response.status, 200);
    assert.deepEqual(listed.body.items, [uploaded.body]);

    const preview = await fetch(new URL(uploaded.body.url, baseUrl));
    assert.equal(preview.status, 200);
    assert.match(preview.headers.get('content-type'), /^image\/png/);
    assert.equal(preview.headers.get('accept-ranges'), 'bytes');
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), PNG);

    const deleted = await fetch(`${baseUrl}/api/media/${uploaded.body.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleted.status, 204);
    await assert.rejects(stat(storedFile), { code: 'ENOENT' });

    const finalList = await responseJson(await fetch(`${baseUrl}/api/media`));
    assert.deepEqual(finalList.body, { items: [] });
    assert.deepEqual(
      JSON.parse(await readFile(path.join(dataDirectory, 'catalog.json'), 'utf8')),
      [],
    );

    const missingDelete = await responseJson(
      await fetch(`${baseUrl}/api/media/${uploaded.body.id}`, { method: 'DELETE' }),
    );
    assert.equal(missingDelete.response.status, 404);
    assert.equal(missingDelete.body.error, 'Media item not found.');
  });

  test('accepts MP4 video and supports byte-range previews', async () => {
    const uploaded = await responseJson(
      await upload(baseUrl, MP4, 'clip.mp4', 'video/mp4'),
    );
    assert.equal(uploaded.response.status, 201);
    assert.equal(uploaded.body.kind, 'video');
    assert.equal(uploaded.body.mimeType, 'video/mp4');
    assert.match(uploaded.body.url, /\.mp4$/);

    const preview = await fetch(new URL(uploaded.body.url, baseUrl), {
      headers: { Range: 'bytes=0-7' },
    });
    assert.equal(preview.status, 206);
    assert.match(preview.headers.get('content-type'), /^video\/mp4/);
    assert.equal(preview.headers.get('content-range'), `bytes 0-7/${MP4.length}`);
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), MP4.subarray(0, 8));

    const deleted = await fetch(`${baseUrl}/api/media/${uploaded.body.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleted.status, 204);
  });

  test('rejects unsupported content and mismatched declared types', async () => {
    const unsupported = await responseJson(
      await upload(baseUrl, Buffer.from('plain text'), 'notes.png', 'image/png'),
    );
    assert.equal(unsupported.response.status, 415);
    assert.match(unsupported.body.error, /JPEG, PNG, GIF, or WebP/);

    const mismatch = await responseJson(
      await upload(baseUrl, PNG, 'pretend.mp4', 'video/mp4'),
    );
    assert.equal(mismatch.response.status, 415);
    assert.equal(
      mismatch.body.error,
      'The file contents do not match the reported file type.',
    );

    const missing = await responseJson(
      await fetch(`${baseUrl}/api/media`, { method: 'POST' }),
    );
    assert.equal(missing.response.status, 400);
    assert.equal(missing.body.error, 'Choose a photo or video to upload.');

    const listed = await responseJson(await fetch(`${baseUrl}/api/media`));
    assert.deepEqual(listed.body.items, []);
    assert.deepEqual(await readdir(path.join(dataDirectory, 'media')), []);
  });

  test('returns 413 for files above the configured size limit', async () => {
    const result = await responseJson(
      await upload(baseUrl, Buffer.alloc(129), 'large.png', 'image/png'),
    );
    assert.equal(result.response.status, 413);
    assert.equal(result.body.error, 'File is too large. The limit is 128 bytes.');

    const listed = await responseJson(await fetch(`${baseUrl}/api/media`));
    assert.deepEqual(listed.body.items, []);
    assert.deepEqual(await readdir(path.join(dataDirectory, 'media')), []);
  });

  test('serves the upload UI and public configuration', async () => {
    const page = await fetch(baseUrl);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.match(await page.text(), /<title>Media catalog<\/title>/);

    const config = await responseJson(await fetch(`${baseUrl}/api/config`));
    assert.equal(config.response.status, 200);
    assert.equal(config.body.maxUploadBytes, 128);
    assert.ok(config.body.acceptedTypes.includes('image/png'));
    assert.ok(config.body.acceptedTypes.includes('video/webm'));
  });
});

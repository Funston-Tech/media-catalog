# Media catalog

A small photo and video catalog with a browser upload form, image previews, video playback, and deletion. Express serves the UI and JSON API. Media files and catalog metadata stay on the local filesystem; the browser UI has no build step.

## Run

Requirements: Node.js 22 or newer and npm.

```sh
npm ci
npm start
```

Open <http://localhost:3000>. Use `npm run dev` instead of `npm start` to restart the server when source files change.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./var` | Directory for media and catalog metadata |
| `MAX_UPLOAD_BYTES` | `26214400` | Maximum size of one upload, in bytes (25 MiB) |

For example:

```sh
PORT=8080 DATA_DIR=./catalog-data MAX_UPLOAD_BYTES=52428800 npm start
```

Relative data directories are resolved from the directory where the server is started.

## Uploads and storage

The form and API accept one file at a time using the multipart field `media`.

- Photos: JPEG, PNG, GIF, and WebP.
- Videos: MP4 and WebM.
- The declared MIME type and detected file contents must agree. A filename extension by itself is not accepted as proof of type.
- Files over `MAX_UPLOAD_BYTES` return `413`; unsupported or mismatched content returns `415`.

With the default configuration, the server creates:

```text
var/
├── catalog.json
└── media/
    └── <generated-id>.<extension>
```

Stored files receive generated names, while the cleaned original filename remains in the metadata. `catalog.json` is written atomically after each change. Keep the catalog file and media directory together when copying or backing up the library. Both are ignored by Git.

The UI uses the original file for previews. Video responses support byte ranges for seeking.

### Storage boundary

The API handlers use a small storage contract: `save({ key, data, contentType })`, `remove(key)`, and `url(key)`. `src/local-media-store.js` provides the filesystem implementation. `createApplication` in `src/app.js` also accepts storage and catalog instances, and the UI consumes the URL returned by the configured store rather than reading filesystem paths.

## API

### List media

```sh
curl http://localhost:3000/api/media
```

Returns the newest items first:

```json
{
  "items": [
    {
      "id": "2b56c536-e158-4f1c-91c8-df14394b22f8",
      "name": "photo.jpg",
      "kind": "photo",
      "mimeType": "image/jpeg",
      "size": 12345,
      "createdAt": "2026-01-15T12:00:00.000Z",
      "url": "/media/2b56c536-e158-4f1c-91c8-df14394b22f8.jpg"
    }
  ]
}
```

Use the returned `url` for the image or video file.

### Upload media

```sh
curl -F "media=@./photo.jpg;type=image/jpeg" http://localhost:3000/api/media
```

A successful upload returns `201 Created` and the new item as JSON. Replace the filename and declared type to match the actual file. A missing file or invalid multipart upload returns `400`.

### Delete media

Copy an `id` from the list response, then run:

```sh
curl -i -X DELETE "http://localhost:3000/api/media/PASTE_ID_HERE"
```

Deletion removes both the metadata entry and stored file. It returns `204 No Content`; an unknown ID returns `404`.

### Upload settings

```sh
curl http://localhost:3000/api/config
```

Returns `maxUploadBytes` and the `acceptedTypes` used by the upload form.

## Checks

The following checks were run successfully:

```sh
npm test
npm audit --audit-level=moderate
node --check server.js
node --check public/app.js
```

The test suite starts the app on an ephemeral port with a temporary data directory and makes real HTTP requests. It exercises photo upload, list, preview delivery, and delete; verifies the bytes and metadata on disk; checks MP4 upload and byte-range responses; and covers unsupported content, mismatched MIME types, missing files, size-limit responses, and the UI/configuration routes. Temporary files are removed after each test. The dependency audit reported no known vulnerabilities.

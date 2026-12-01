import { fileTypeFromBuffer } from 'file-type';

export const MEDIA_TYPES = Object.freeze({
  'image/jpeg': { extension: 'jpg', kind: 'photo' },
  'image/png': { extension: 'png', kind: 'photo' },
  'image/gif': { extension: 'gif', kind: 'photo' },
  'image/webp': { extension: 'webp', kind: 'photo' },
  'video/mp4': { extension: 'mp4', kind: 'video' },
  'video/webm': { extension: 'webm', kind: 'video' },
});

export class MediaValidationError extends Error {
  constructor(message, statusCode = 415) {
    super(message);
    this.name = 'MediaValidationError';
    this.statusCode = statusCode;
  }
}

export async function validateMedia(file) {
  if (!file) {
    throw new MediaValidationError('Choose a photo or video to upload.', 400);
  }

  const detected = await fileTypeFromBuffer(file.buffer);
  const mediaType = detected ? MEDIA_TYPES[detected.mime] : undefined;

  if (!mediaType) {
    throw new MediaValidationError(
      'Use a JPEG, PNG, GIF, or WebP image, or an MP4 or WebM video.',
    );
  }

  if (file.mimetype.toLowerCase() !== detected.mime) {
    throw new MediaValidationError(
      'The file contents do not match the reported file type.',
    );
  }

  return { mimeType: detected.mime, ...mediaType };
}

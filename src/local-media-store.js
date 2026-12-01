import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class LocalMediaStore {
  constructor(directory) {
    this.directory = path.resolve(directory);
  }

  async init() {
    await mkdir(this.directory, { recursive: true });
  }

  async save({ key, data }) {
    const destination = this.#pathFor(key);
    const temporaryPath = `${destination}.${process.pid}.${randomUUID()}.tmp`;

    try {
      await writeFile(temporaryPath, data, { flag: 'wx' });
      await rename(temporaryPath, destination);
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
  }

  async remove(key) {
    await unlink(this.#pathFor(key)).catch((error) => {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    });
  }

  url(key) {
    return `/media/${encodeURIComponent(key)}`;
  }

  #pathFor(key) {
    if (typeof key !== 'string' || path.basename(key) !== key || !key) {
      throw new Error('Invalid media key.');
    }
    return path.join(this.directory, key);
  }
}

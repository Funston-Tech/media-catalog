import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class JsonCatalog {
  #items = [];
  #queue = Promise.resolve();

  constructor(filePath) {
    this.filePath = filePath;
  }

  async init() {
    await mkdir(path.dirname(this.filePath), { recursive: true });

    try {
      const contents = await readFile(this.filePath, 'utf8');
      const items = JSON.parse(contents);
      if (!Array.isArray(items)) {
        throw new Error('The catalog file must contain a JSON array.');
      }
      this.#items = items;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  list() {
    return [...this.#items].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  add(item) {
    return this.#mutate((items) => ({
      items: [...items, item],
      result: item,
      persist: true,
    }));
  }

  remove(id) {
    return this.#mutate((items) => {
      const item = items.find((candidate) => candidate.id === id);
      if (!item) {
        return { items, result: null, persist: false };
      }

      return {
        items: items.filter((candidate) => candidate.id !== id),
        result: item,
        persist: true,
      };
    });
  }

  #mutate(mutation) {
    const operation = this.#queue.then(async () => {
      const { items, result, persist } = mutation(this.#items);
      if (!persist) {
        return result;
      }

      await this.#write(items);
      this.#items = items;
      return result;
    });

    this.#queue = operation.catch(() => {});
    return operation;
  }

  async #write(items) {
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;

    try {
      await writeFile(temporaryPath, `${JSON.stringify(items, null, 2)}\n`, {
        flag: 'wx',
      });
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
  }
}

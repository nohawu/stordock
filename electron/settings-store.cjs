const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
class JsonStore {
  constructor(directory, name) {
    this.file = path.join(directory, name);
    this.queue = Promise.resolve();
  }
  async read(fallback) {
    try {
      const stat = await fs.lstat(this.file);
      if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 4 * 1024 * 1024)
        throw new Error('配置文件无效或过大');
      return JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw new Error('配置文件无法读取，请检查本地设置文件');
    }
  }
  update(operation) {
    const job = this.queue.then(operation);
    this.queue = job.catch(() => {});
    return job;
  }
  async write(value) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
      for (let attempt = 0; ; attempt++) {
        try {
          await fs.rename(temporary, this.file);
          break;
        } catch (error) {
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 3) throw error;
          await delay(25 * 2 ** attempt);
        }
      }
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }
}
module.exports = { JsonStore };

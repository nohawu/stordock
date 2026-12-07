const fs = require('node:fs/promises');
const path = require('node:path');
const { publicConnection } = require('./core.cjs');

class ConnectionVault {
  constructor(directory, safeStorage) {
    this.file = path.join(directory, 'connections.json');
    this.storage = safeStorage;
    this.session = new Map();
    this._records = null;
    this._decrypted = new Map();
  }
  cloneConnection(connection) {
    return {
      ...connection,
      ...(connection.proxy ? { proxy: { ...connection.proxy } } : {}),
      ...(connection.bucketDomains ? { bucketDomains: { ...connection.bucketDomains } } : {}),
    };
  }
  clearCache() {
    this._records = null;
    this._decrypted.clear();
  }
  async records() {
    if (this._records) return this._records;
    try {
      this._records = JSON.parse(await fs.readFile(this.file, 'utf8'));
      return this._records;
    } catch (e) {
      if (e.code === 'ENOENT') {
        this._records = [];
        return this._records;
      }
      throw new Error('连接配置无法读取，请检查本地 connections.json');
    }
  }
  async write(records) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(`${this.file}.tmp`, JSON.stringify(records, null, 2), { mode: 0o600 });
    await fs.rename(`${this.file}.tmp`, this.file);
    this._records = records;
  }
  async list() {
    return [
      ...(await this.records())
        .filter((r) => !this.session.has(r.metadata.id))
        .map((r) => r.metadata),
      ...[...this.session.values()].map(publicConnection),
    ];
  }
  async get(id) {
    if (this.session.has(id)) return this.cloneConnection(this.session.get(id));
    if (this._decrypted.has(id)) return this.cloneConnection(this._decrypted.get(id));
    const record = (await this.records()).find((r) => r.metadata.id === id);
    if (!record) throw new Error('连接已不存在，请重新连接');
    try {
      const credentials = JSON.parse(
        (await this.storage.decryptStringAsync(Buffer.from(record.secret, 'base64'))).result,
      );
      const resolved = { ...record.metadata, ...credentials, remember: true };
      this._decrypted.set(id, resolved);
      return this.cloneConnection(resolved);
    } catch {
      throw new Error('无法解密连接凭据，请在原设备上使用或重新创建连接');
    }
  }
  async save(connection) {
    let records = (await this.records()).filter((r) => r.metadata.id !== connection.id);
    this._decrypted.delete(connection.id);
    if (connection.remember) {
      if (
        !(await this.storage.isAsyncEncryptionAvailable()) ||
        (process.platform === 'linux' && this.storage.getSelectedStorageBackend() === 'basic_text')
      )
        throw new Error('系统安全存储不可用，请取消“记住凭据”，使用本次会话连接');
      const secret = await this.storage.encryptStringAsync(
        JSON.stringify({
          accessKeyId: connection.accessKeyId,
          accessKeySecret: connection.accessKeySecret,
          stsToken: connection.stsToken,
          credentialRefreshToken: connection.credentialRefreshToken,
          proxyPassword: connection.proxyPassword || '',
        }),
      );
      records.push({ metadata: publicConnection(connection), secret: secret.toString('base64') });
      await this.write(records);
      this.session.delete(connection.id);
      this._decrypted.set(connection.id, {
        ...publicConnection(connection),
        ...connection,
        remember: true,
      });
    } else {
      await this.write(records);
      this.session.set(connection.id, this.cloneConnection(connection));
    }
    return publicConnection(connection);
  }
  async remove(id) {
    await this.write((await this.records()).filter((r) => r.metadata.id !== id));
    this.session.delete(id);
    this._decrypted.delete(id);
  }
  async importMany(connections) {
    if (
      !(await this.storage.isAsyncEncryptionAvailable()) ||
      (process.platform === 'linux' && this.storage.getSelectedStorageBackend() === 'basic_text')
    )
      throw new Error('系统安全存储不可用，无法导入带凭据的备份');
    const records = [...(await this.records())];
    for (const connection of connections) {
      const secret = await this.storage.encryptStringAsync(
        JSON.stringify({
          accessKeyId: connection.accessKeyId,
          accessKeySecret: connection.accessKeySecret,
          stsToken: connection.stsToken,
          credentialRefreshToken: connection.credentialRefreshToken,
          proxyPassword: connection.proxyPassword || '',
        }),
      );
      records.push({ metadata: publicConnection(connection), secret: secret.toString('base64') });
      this._decrypted.set(connection.id, {
        ...publicConnection(connection),
        ...connection,
        remember: true,
      });
    }
    await this.write(records);
    return connections.map(publicConnection);
  }
}
module.exports = { ConnectionVault };

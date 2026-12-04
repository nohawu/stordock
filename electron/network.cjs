const fs = require('node:fs/promises');
const path = require('node:path');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { Agent: HttpAgent } = require('node:http');
const { Agent: HttpsAgent } = require('node:https');
const { JsonStore } = require('./settings-store.cjs');
let current = {
  httpAgent: new HttpAgent({ keepAlive: true, maxSockets: 32 }),
  httpsAgent: new HttpsAgent({ keepAlive: true, maxSockets: 32 }),
};
const agents = () => current;
function systemProxy(value) {
  const first = String(value).split(';')[0].trim();
  if (first === 'DIRECT') return '';
  const match = /^(PROXY|HTTPS|SOCKS5|SOCKS4|SOCKS)\s+([^\s/@?#]+(?::\d+)?)$/i.exec(first);
  if (!match) throw new Error('系统代理返回了不支持的配置，请选择自定义代理或直连');
  const scheme = {
    PROXY: 'http',
    HTTPS: 'https',
    SOCKS: 'socks4a',
    SOCKS4: 'socks4a',
    SOCKS5: 'socks5h',
  }[match[1].toUpperCase()];
  return `${scheme}://${match[2]}`;
}
function validateNetwork(input) {
  if (!input || typeof input !== 'object' || !['system', 'custom', 'direct'].includes(input.mode))
    throw new Error('网络模式无效');
  const value = { mode: input.mode, proxyUrl: '', username: '', caPath: input.caPath || '' };
  for (const field of ['username', 'password'])
    if (
      input[field] !== undefined &&
      (typeof input[field] !== 'string' ||
        input[field].length > 1024 ||
        /[\x00-\x1f\x7f]/.test(input[field]))
    )
      throw new Error('代理凭据格式无效');
  if (input.mode === 'custom') {
    if (
      typeof input.proxyUrl !== 'string' ||
      input.proxyUrl.length > 2048 ||
      /[\s\x00-\x1f]/.test(input.proxyUrl)
    )
      throw new Error('代理地址无效');
    let url;
    try {
      url = new URL(input.proxyUrl);
    } catch {
      throw new Error('代理地址无效');
    }
    if (
      !['http:', 'https:', 'socks5:', 'socks5h:'].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !['', '/'].includes(url.pathname)
    )
      throw new Error('代理地址仅支持 HTTP(S)/SOCKS5，账号密码请填入独立字段');
    if (!url.port)
      url.port =
        url.protocol === 'socks5:' || url.protocol === 'socks5h:'
          ? '1080'
          : url.protocol === 'https:'
            ? '443'
            : '80';
    value.proxyUrl = url.href;
    value.username = input.username || '';
  }
  if (
    typeof value.caPath !== 'string' ||
    value.caPath.length > 4096 ||
    /[\x00-\x1f]/.test(value.caPath) ||
    (value.caPath && !path.isAbsolute(value.caPath))
  )
    throw new Error('CA 证书路径无效');
  return value;
}
async function readCa(file) {
  if (!file) return undefined;
  const stat = await fs.lstat(file);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 1048576)
    throw new Error('CA 文件须为 1 MB 以内的普通 PEM 文件');
  const data = await fs.readFile(file, 'utf8');
  if (data.includes('PRIVATE KEY')) throw new Error('CA 文件不能包含私钥');
  const blocks = data.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  if (
    !blocks?.length ||
    blocks.length > 100 ||
    data.replace(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g, '').trim()
  )
    throw new Error('CA 文件不是有效 PEM 证书集合');
  try {
    for (const block of blocks) new X509Certificate(block);
  } catch {
    throw new Error('CA 证书内容无效');
  }
  return [...tls.rootCertificates, ...blocks];
}
class NetworkSettings {
  constructor(directory, safeStorage, resolveProxy = async () => 'DIRECT') {
    this.store = new JsonStore(directory, 'network-settings.json');
    this.storage = safeStorage;
    this.resolveProxy = resolveProxy;
    this.value = { mode: 'direct', proxyUrl: '', username: '', caPath: '' };
    this.password = '';
    this.grants = new Set();
    this.retired = [];
  }
  grant(file) {
    this.grants.add(path.resolve(file));
  }
  public() {
    return { ...this.value, hasPassword: !!this.password, error: this.error || undefined };
  }
  async encrypt(value) {
    if (!value) return '';
    if (
      !(await this.storage.isAsyncEncryptionAvailable()) ||
      (process.platform === 'linux' && this.storage.getSelectedStorageBackend?.() === 'basic_text')
    )
      throw new Error('系统加密不可用，无法保存代理密码');
    return Buffer.from(await this.storage.encryptStringAsync(value)).toString('base64');
  }
  async load() {
    const saved = await this.store.read(null);
    if (saved) {
      this.value = validateNetwork(saved);
      if (saved.encryptedPassword) {
        try {
          this.password = (
            await this.storage.decryptStringAsync(Buffer.from(saved.encryptedPassword, 'base64'))
          ).result;
        } catch {
          throw new Error('代理密码无法解密，请重新配置网络');
        }
      }
    }
    await this.apply(this.value, this.password);
    return this.public();
  }
  async build(value, password) {
    const ca = await readCa(value.caPath),
      options = { keepAlive: true, maxSockets: 32, ca, rejectUnauthorized: true };
    const direct = { httpAgent: new HttpAgent(options), httpsAgent: new HttpsAgent(options) };
    if (value.mode === 'direct') return direct;
    const { ProxyAgent, proxies } = await import('stordock-proxy-agent');
    const custom = () => {
      const url = new URL(value.proxyUrl);
      url.username = value.username;
      url.password = password;
      return url.href;
    };
    if (value.mode === 'custom') {
      const url = custom(),
        protocol = new URL(url).protocol.slice(0, -1),
        constructors = await Promise.all(proxies[protocol].map((load) => load()));
      // Concrete agents apply authentication headers to every reused HTTP socket.
      // Async delegation can otherwise skip request setup when reusing a connection.
      direct.httpAgent.destroy();
      direct.httpsAgent.destroy();
      const result = {
        httpAgent: new constructors[0](url, options),
        httpsAgent: new constructors[1](url, options),
      };
      for (const agent of Object.values(result))
        Object.assign(agent.options, { ca, rejectUnauthorized: true });
      return result;
    }
    const agent = new ProxyAgent({
      ...options,
      keepAlive: false,
      ...direct,
      getProxyForUrl: async (url) => systemProxy(await this.resolveProxy(url)),
    });
    return { httpAgent: agent, httpsAgent: agent };
  }
  async apply(value, password) {
    const next = await this.build(value, password);
    this.retired.push(current);
    current = next;
  }
  async save(input) {
    return this.store.update(async () => {
      const value = validateNetwork(input);
      if (
        value.caPath &&
        value.caPath !== this.value.caPath &&
        !this.grants.has(path.resolve(value.caPath))
      )
        throw new Error('请通过文件选择器授权 CA 证书');
      const sameProxy =
        value.proxyUrl === this.value.proxyUrl && value.username === this.value.username;
      const password = input.clearPassword
        ? ''
        : input.password !== undefined && input.password !== ''
          ? input.password
          : input.keepPassword && sameProxy
            ? this.password
            : '';
      const encryptedPassword = await this.encrypt(password),
        next = await this.build(value, password);
      try {
        await this.store.write({ ...value, encryptedPassword });
      } catch (error) {
        next.httpAgent.destroy();
        if (next.httpsAgent !== next.httpAgent) next.httpsAgent.destroy();
        throw error;
      }
      this.retired.push(current);
      current = next;
      this.value = value;
      this.password = password;
      this.error = '';
      return this.public();
    });
  }
  close() {
    for (const value of [...this.retired, current]) {
      value.httpAgent.destroy();
      if (value.httpsAgent !== value.httpAgent) value.httpsAgent.destroy();
    }
    this.retired = [];
  }
  redact(message) {
    let result = String(message).replace(/([a-z][\w+.-]*:\/\/)[^/\s@]+@/gi, '$1[redacted]@');
    if (this.password) {
      result = result
        .replaceAll(this.password, '[redacted]')
        .replaceAll(encodeURIComponent(this.password), '[redacted]');
    }
    return result;
  }
  block() {
    this.error = '网络配置无法加载，请在偏好设置中重新保存网络设置';
    const blocked = { httpAgent: new HttpAgent(), httpsAgent: new HttpsAgent() };
    for (const agent of Object.values(blocked))
      agent.createConnection = (_options, callback) => {
        queueMicrotask(() =>
          callback(new Error('网络配置无法加载，请在偏好设置中重新保存网络设置')),
        );
        return undefined;
      };
    current = blocked;
  }
}
module.exports = { NetworkSettings, agents, validateNetwork, readCa, systemProxy };

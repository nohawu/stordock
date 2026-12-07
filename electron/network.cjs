const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');
const { randomUUID, X509Certificate } = require('node:crypto');
const { Agent: HttpAgent } = require('node:http');
const { Agent: HttpsAgent } = require('node:https');
const { JsonStore } = require('./settings-store.cjs');
let current = {
  httpAgent: new HttpAgent({ keepAlive: true, maxSockets: 32 }),
  httpsAgent: new HttpsAgent({ keepAlive: true, maxSockets: 32 }),
  id: 'global:0',
};
let generation = 0;
let activeSettings = null;
const connectionAgents = new Map();
const MAX_CONNECTION_AGENTS = 32;
let proxyAgentModulePromise = null;
function loadProxyAgentModule() {
  if (!proxyAgentModulePromise) proxyAgentModulePromise = import('stordock-proxy-agent');
  return proxyAgentModulePromise;
}
function profileToProxyUrl(profile) {
  const scheme = profile.type === 'socks5' ? 'socks5h' : profile.type;
  const host =
    profile.host.includes(':') && !profile.host.startsWith('[')
      ? `[${profile.host}]`
      : profile.host;
  return `${scheme}://${host}:${profile.port}/`;
}
function resolveConnectionProxyConfig(connection) {
  if (connection?.proxyProfileId) {
    const entry = activeSettings?.profiles?.get(connection.proxyProfileId);
    if (!entry)
      throw new Error('此连接引用的代理档案不存在或已删除，请在编辑连接中重新选择代理配置');
    return {
      mode: 'custom',
      proxyUrl: profileToProxyUrl(entry.profile),
      username: entry.profile.username || '',
      password: entry.password || '',
      profileId: entry.profile.id,
    };
  }
  const proxy = connection?.proxy;
  if (!proxy || proxy.mode === 'inherit') return null;
  return {
    mode: proxy.mode,
    proxyUrl: proxy.proxyUrl || '',
    username: proxy.username || '',
    password: connection.proxyPassword || '',
  };
}
function proxyCacheKey(resolved) {
  if (!resolved) return '';
  return `${generation}\0${resolved.profileId || ''}\0${resolved.mode}\0${resolved.proxyUrl || ''}\0${resolved.username || ''}\0${resolved.password || ''}`;
}
function agents(connection) {
  if (activeSettings?.error) return current;
  const resolved = resolveConnectionProxyConfig(connection);
  if (!resolved) return current;
  const key = proxyCacheKey(resolved);
  const cached = connectionAgents.get(key);
  if (cached) {
    connectionAgents.delete(key);
    connectionAgents.set(key, cached);
    return cached;
  }
  if (resolved.mode === 'direct') {
    const ca = activeSettings?.ca;
    const options = { keepAlive: true, maxSockets: 32, ca, rejectUnauthorized: true };
    const entry = {
      httpAgent: new HttpAgent(options),
      httpsAgent: new HttpsAgent(options),
      id: `conn:${key}`,
    };
    cacheConnectionAgent(key, entry);
    return entry;
  }
  return current;
}
function cacheConnectionAgent(key, entry) {
  if (connectionAgents.has(key)) connectionAgents.delete(key);
  connectionAgents.set(key, entry);
  while (connectionAgents.size > MAX_CONNECTION_AGENTS) {
    const oldestKey = connectionAgents.keys().next().value;
    const oldest = connectionAgents.get(oldestKey);
    connectionAgents.delete(oldestKey);
    if (oldest) activeSettings?.retired.push(oldest);
  }
}
async function prepareAgents(connection) {
  if (activeSettings?.error) return current;
  const resolved = resolveConnectionProxyConfig(connection);
  if (!resolved) return current;
  const key = proxyCacheKey(resolved);
  const cached = connectionAgents.get(key);
  if (cached) {
    connectionAgents.delete(key);
    connectionAgents.set(key, cached);
    return cached;
  }
  const password = resolved.password || '';
  if (password && activeSettings) activeSettings.connectionPasswords.add(password);
  const entry = activeSettings
    ? await activeSettings.buildWithCa(
        {
          mode: resolved.mode,
          proxyUrl: resolved.proxyUrl || '',
          username: resolved.username || '',
        },
        password,
        activeSettings.ca,
      )
    : await buildStandaloneAgents(resolved, password);
  entry.id = `conn:${key}`;
  cacheConnectionAgent(key, entry);
  return entry;
}
function validateProxyProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('代理档案参数无效');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name))
    throw new Error('请填写有效的档案名称（1–80 个字符）');
  const type = input.type;
  if (!['http', 'https', 'socks5'].includes(type))
    throw new Error('代理类型仅支持 HTTP、HTTPS 或 SOCKS5');
  const host = typeof input.host === 'string' ? input.host.trim() : '';
  if (!host || host.length > 255 || /[\s/@?#\x00-\x1f\x7f]/.test(host))
    throw new Error('代理主机地址无效');
  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('代理端口须为 1–65535 的整数');
  for (const field of ['username', 'password']) {
    if (
      input[field] !== undefined &&
      (typeof input[field] !== 'string' ||
        input[field].length > 1024 ||
        /[\x00-\x1f\x7f]/.test(input[field]))
    )
      throw new Error('代理凭据格式无效');
  }
  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : randomUUID();
  if (id.length > 100 || /[\x00-\x1f\x7f]/.test(id)) throw new Error('代理档案 ID 无效');
  const profile = {
    id,
    name,
    type,
    host,
    port,
    username: typeof input.username === 'string' ? input.username.trim() : '',
  };
  validateNetwork({
    mode: 'custom',
    proxyUrl: profileToProxyUrl(profile),
    username: profile.username,
    password: input.password || '',
    caPath: '',
  });
  return profile;
}
function testTcpEndpoint(host, port, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const socket = net.createConnection({ host, port });
    const done = (err) => {
      socket.removeAllListeners();
      socket.destroy();
      if (err) reject(err);
      else resolve({ ok: true, latencyMs: Math.max(1, Date.now() - start) });
    };
    socket.setTimeout(timeoutMs, () => done(new Error('连接代理服务器超时，请检查主机与端口')));
    socket.once('connect', () => done(null));
    socket.once('error', () =>
      done(new Error('无法连接到代理服务器，请检查主机、端口与代理服务状态')),
    );
  });
}
async function buildStandaloneAgents(
  proxy,
  password,
  ca = undefined,
  resolveProxy = async () => 'DIRECT',
) {
  const options = { keepAlive: true, maxSockets: 32, ca, rejectUnauthorized: true };
  const direct = { httpAgent: new HttpAgent(options), httpsAgent: new HttpsAgent(options) };
  if (proxy.mode === 'direct') return direct;
  const { ProxyAgent, proxies } = await loadProxyAgentModule();
  if (proxy.mode === 'custom') {
    const url = new URL(proxy.proxyUrl);
    url.username = proxy.username || '';
    url.password = password || '';
    const href = url.href;
    const protocol = url.protocol.slice(0, -1);
    const constructors = await Promise.all(proxies[protocol].map((load) => load()));
    direct.httpAgent.destroy();
    direct.httpsAgent.destroy();
    const result = {
      httpAgent: new constructors[0](href, options),
      httpsAgent: new constructors[1](href, options),
    };
    for (const agent of Object.values(result))
      Object.assign(agent.options, { ca, rejectUnauthorized: true });
    return result;
  }
  const agent = new ProxyAgent({
    ...options,
    keepAlive: false,
    ...direct,
    getProxyForUrl: async (url) => systemProxy(await resolveProxy(url)),
  });
  return { httpAgent: agent, httpsAgent: agent };
}
function validateConnectionProxy(input) {
  if (input === undefined || input === null) return { proxy: undefined, proxyPassword: '' };
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('代理配置无效');
  const mode = input.mode ?? 'inherit';
  if (!['inherit', 'direct', 'system', 'custom'].includes(mode)) throw new Error('代理模式无效');
  if (mode === 'inherit') return { proxy: undefined, proxyPassword: '' };
  const validated = validateNetwork({
    mode,
    proxyUrl: input.proxyUrl || '',
    username: input.username || '',
    password: input.password || '',
    caPath: '',
  });
  return {
    proxy: {
      mode: validated.mode,
      ...(validated.mode === 'custom'
        ? { proxyUrl: validated.proxyUrl, username: validated.username }
        : {}),
    },
    proxyPassword: validated.mode === 'custom' ? input.password || '' : '',
  };
}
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
    this.profileStore = new JsonStore(directory, 'proxy-profiles.json');
    this.storage = safeStorage;
    this.resolveProxy = resolveProxy;
    this.value = { mode: 'direct', proxyUrl: '', username: '', caPath: '' };
    this.password = '';
    this.ca = undefined;
    this.profiles = new Map();
    this.connectionPasswords = new Set();
    this.grants = new Set();
    this.retired = [];
    activeSettings = this;
  }
  listProfiles() {
    return [...this.profiles.values()].map(({ profile, password }) => ({
      ...profile,
      hasPassword: !!password,
    }));
  }
  async loadProfiles() {
    const saved = await this.profileStore.read([]);
    this.profiles.clear();
    if (!Array.isArray(saved)) return;
    for (const item of saved.slice(0, 50)) {
      try {
        const profile = validateProxyProfile(item);
        let password = '';
        if (item.encryptedPassword) {
          password = (
            await this.storage.decryptStringAsync(Buffer.from(item.encryptedPassword, 'base64'))
          ).result;
          if (password) this.connectionPasswords.add(password);
        }
        this.profiles.set(profile.id, { profile, password });
      } catch {
        /* Skip malformed profile entry without blocking startup. */
      }
    }
  }
  async saveProfile(input) {
    return this.profileStore.update(async () => {
      const profile = validateProxyProfile(input);
      const existing = this.profiles.get(profile.id);
      if (!existing && this.profiles.size >= 50) throw new Error('最多保存 50 个代理档案');
      const sameTarget =
        existing &&
        existing.profile.type === profile.type &&
        existing.profile.host === profile.host &&
        existing.profile.port === profile.port &&
        existing.profile.username === profile.username;
      const password = input.clearPassword
        ? ''
        : input.password !== undefined && input.password !== ''
          ? input.password
          : input.keepPassword && sameTarget
            ? existing.password
            : '';
      this.profiles.set(profile.id, { profile, password });
      if (password) this.connectionPasswords.add(password);
      const serialized = [];
      for (const entry of this.profiles.values()) {
        serialized.push({
          ...entry.profile,
          encryptedPassword: await this.encrypt(entry.password),
        });
      }
      await this.profileStore.write(serialized);
      generation++;
      this.retireConnectionAgents();
      return { profile: { ...profile, hasPassword: !!password }, profiles: this.listProfiles() };
    });
  }
  async deleteProfile(id) {
    return this.profileStore.update(async () => {
      if (typeof id !== 'string' || !this.profiles.has(id))
        return { profiles: this.listProfiles() };
      this.profiles.delete(id);
      const serialized = [];
      for (const entry of this.profiles.values()) {
        serialized.push({
          ...entry.profile,
          encryptedPassword: await this.encrypt(entry.password),
        });
      }
      await this.profileStore.write(serialized);
      generation++;
      this.retireConnectionAgents();
      return { profiles: this.listProfiles() };
    });
  }
  async testProfile(input) {
    const profile = validateProxyProfile({ ...input, name: input.name || 'test' });
    return testTcpEndpoint(profile.host, profile.port);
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
    await this.loadProfiles();
    await this.apply(this.value, this.password);
    return this.public();
  }
  async build(value, password) {
    const ca = await readCa(value.caPath);
    const built = await this.buildWithCa(value, password, ca);
    built.ca = ca;
    return built;
  }
  async buildWithCa(value, password, ca) {
    return buildStandaloneAgents(value, password, ca, this.resolveProxy);
  }
  retireConnectionAgents() {
    for (const entry of connectionAgents.values()) this.retired.push(entry);
    connectionAgents.clear();
  }
  async apply(value, password) {
    const next = await this.build(value, password);
    this.ca = next.ca;
    generation++;
    next.id = `global:${generation}`;
    this.retireConnectionAgents();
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
      this.ca = next.ca;
      generation++;
      next.id = `global:${generation}`;
      this.retireConnectionAgents();
      this.retired.push(current);
      current = next;
      this.value = value;
      this.password = password;
      this.error = '';
      return this.public();
    });
  }
  close() {
    this.retireConnectionAgents();
    for (const value of [...this.retired, current]) {
      value.httpAgent.destroy();
      if (value.httpsAgent !== value.httpAgent) value.httpsAgent.destroy();
    }
    this.retired = [];
    this.connectionPasswords.clear();
    if (activeSettings === this) activeSettings = null;
  }
  redact(message) {
    let result = String(message).replace(/([a-z][\w+.-]*:\/\/)[^/\s@]+@/gi, '$1[redacted]@');
    const secrets = this.password
      ? [this.password, ...this.connectionPasswords]
      : [...this.connectionPasswords];
    for (const secret of secrets) {
      if (!secret) continue;
      result = result
        .replaceAll(secret, '[redacted]')
        .replaceAll(encodeURIComponent(secret), '[redacted]');
    }
    return result;
  }
  block() {
    this.error = '网络配置无法加载，请在偏好设置中重新保存网络设置';
    generation++;
    this.retireConnectionAgents();
    const blocked = {
      httpAgent: new HttpAgent(),
      httpsAgent: new HttpsAgent(),
      id: `blocked:${generation}`,
    };
    for (const agent of [blocked.httpAgent, blocked.httpsAgent])
      agent.createConnection = (_options, callback) => {
        queueMicrotask(() =>
          callback(new Error('网络配置无法加载，请在偏好设置中重新保存网络设置')),
        );
        return undefined;
      };
    current = blocked;
  }
}
module.exports = {
  NetworkSettings,
  agents,
  prepareAgents,
  validateNetwork,
  validateConnectionProxy,
  validateProxyProfile,
  readCa,
  systemProxy,
};

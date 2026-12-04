const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { validateConnection } = require('./connection.cjs');
function parseIni(content) {
  const result = Object.create(null);
  let section;
  for (const line of content.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^[#;]/.test(trimmed)) continue;
    const heading = /^\[([^\]\x00-\x1f]{1,200})\]$/.exec(trimmed);
    if (heading) {
      section = heading[1].replace(/^profile\s+/, '');
      result[section] ||= Object.create(null);
      continue;
    }
    const field = /^([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(trimmed);
    if (section && field) result[section][field[1].toLowerCase()] = field[2].trim();
  }
  return result;
}
function configurations(sources) {
  const profiles = Object.create(null);
  for (const source of sources)
    for (const [name, fields] of Object.entries(parseIni(source.content)))
      profiles[name] = { ...profiles[name], ...fields };
  const connections = [];
  for (const [name, fields] of Object.entries(profiles)) {
    const isOss = !!(fields.accesskeyid || fields.accesskeysecret);
    const accessKeyId = fields.aws_access_key_id || fields.accesskeyid,
      accessKeySecret = fields.aws_secret_access_key || fields.accesskeysecret;
    if (!accessKeyId || !accessKeySecret) continue;
    let endpoint = fields.endpoint_url || fields.endpoint || '';
    if (isOss && endpoint && !/^https?:\/\//.test(endpoint)) endpoint = `https://${endpoint}`;
    const region =
      fields.region ||
      (isOss ? /oss-([a-z0-9-]+)\./.exec(endpoint)?.[1] || 'cn-hangzhou' : 'us-east-1');
    if (!isOss && !endpoint) endpoint = `https://s3.${region}.amazonaws.com`;
    connections.push(
      validateConnection({
        name: `${isOss ? 'OSS' : 'AWS'} · ${name}`,
        provider: isOss ? 'aliyun' : 's3',
        region,
        endpoint,
        accessKeyId,
        accessKeySecret,
        stsToken: fields.aws_session_token || fields.ststoken || fields.securitytoken || '',
        remember: true,
        forcePathStyle: false,
        allowInsecure: !isOss && /^http:/.test(endpoint),
      }),
    );
  }
  if (!connections.length || connections.length > 100)
    throw new Error(
      '未找到 1–100 个有效静态／临时凭据 Profile；不执行 credential_process 或角色登录命令',
    );
  return connections;
}
async function inspectFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 3)
    throw new Error('请选择 1–3 个 AWS / OSS CLI 配置文件');
  const sources = [];
  for (const file of files) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('CLI 配置路径无效');
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024)
      throw new Error('CLI 配置须为不超过 1 MB 的普通文件');
    const content = await fs.readFile(file, 'utf8');
    sources.push({ file, content, hash: createHash('sha256').update(content).digest('hex') });
  }
  return {
    connections: configurations(sources),
    fingerprints: sources.map(({ file, hash }) => ({ file, hash })),
  };
}
async function recheck(fingerprints) {
  const inspected = await inspectFiles(fingerprints.map((item) => item.file));
  if (inspected.fingerprints.some((item, index) => item.hash !== fingerprints[index].hash))
    throw new Error('CLI 配置已变化，请重新预览再导入');
}
module.exports = { parseIni, configurations, inspectFiles, recheck };

import type { Connection } from '../types';

// Encode each key segment once and keep its directory separators intact.
export function objectAddress(
  connection: Pick<
    Connection,
    | 'provider'
    | 'endpoint'
    | 'region'
    | 'forcePathStyle'
    | 'customDomain'
    | 'bucketDomains'
    | 'allowInsecure'
  >,
  bucket: string,
  key: string,
) {
  const endpoint = new URL(
    connection.endpoint || `https://oss-${connection.region.replace(/^oss-/, '')}.aliyuncs.com`,
  );
  const encodedKey = key
    .split('/')
    .map((part) =>
      encodeURIComponent(part).replace(
        /[!'()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join('/');
  const isIp =
    /^\[.*\]$/.test(endpoint.hostname) || /^(\d{1,3}\.){3}\d{1,3}$/.test(endpoint.hostname);
  // The S3 SDK uses path-style for IP endpoints and dotted buckets over TLS.
  const pathStyle =
    connection.provider === 's3' &&
    (connection.forcePathStyle !== false ||
      isIp ||
      (endpoint.protocol === 'https:' && bucket.includes('.')));
  const basePath = endpoint.pathname.replace(/\/$/, '');
  if (!pathStyle && !(connection.provider === 'aliyun' && isIp))
    endpoint.hostname = `${bucket}.${endpoint.hostname}`;
  // Concatenation preserves literal percent signs, leading slashes and repeated slashes in keys.
  const domain = connection.bucketDomains?.[bucket] || connection.customDomain;
  let customUrl: string | undefined;
  if (domain) {
    const custom = new URL(domain);
    if (
      (custom.protocol !== 'https:' &&
        !(connection.allowInsecure && custom.protocol === 'http:')) ||
      custom.username ||
      custom.password ||
      custom.search ||
      custom.hash
    )
      throw new Error('自定义域名无效');
    customUrl = `${custom.origin}${custom.pathname.replace(/\/$/, '')}/${encodedKey}`;
  }
  return {
    customUrl,
    httpUrl: `${endpoint.origin}${basePath}/${pathStyle ? `${encodeURIComponent(bucket)}/` : ''}${encodedKey}`,
    uri: `${connection.provider === 's3' ? 's3' : 'oss'}://${bucket}/${key}`,
    endpoint:
      connection.endpoint || `https://oss-${connection.region.replace(/^oss-/, '')}.aliyuncs.com`,
  };
}
export function markdownLink(name: string, url: string, image: boolean) {
  const label = name.replace(/[\\\[\]]/g, '\\$&').replace(/[\r\n]/g, ' ');
  const target = url.replace(/[()<>\s]/g, (character) =>
    encodeURIComponent(character).replace('(', '%28').replace(')', '%29'),
  );
  return `${image ? '!' : ''}[${label}](${target})`;
}
export function htmlImage(name: string, url: string) {
  const escape = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  return `<img src="${escape(url)}" alt="${escape(name)}" />`;
}

const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { ensureKey } = require('./core.cjs');
const { sameEtag } = require('./advanced.cjs');
const IMAGE = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
};
const STREAM = {
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
};
const TEXT = new Set(
  'txt md markdown json csv tsv log js ts tsx jsx html css xml yaml yml toml ini sql sh env py go rs java kt c cpp h vue svelte rb php swift scala dockerfile gitignore conf properties graphql proto tf hcl'.split(
    ' ',
  ),
);
const ext = (key) => key.split('/').pop().split('.').pop().toLowerCase();
function isText(key, mime) {
  return (
    TEXT.has(ext(key)) ||
    /^(text\/|application\/(json|xml|javascript|x-yaml|toml)(;|$))/i.test(mime || '')
  );
}
async function bytes(sdk, key, start, end, max, etag, signal, query) {
  const result = await sdk.getStream(key, {
    headers: { Range: `bytes=${start}-${end}`, ...(etag ? { 'If-Match': etag } : {}) },
    signal,
    ...(query ? { process: query } : {}),
  });
  const chunks = [];
  let received = 0;
  try {
    for await (const chunk of result.stream) {
      received += chunk.length;
      if (received > max) throw new Error('服务返回内容超出预览大小限制，已停止读取');
      chunks.push(chunk);
    }
  } finally {
    result.stream.destroy();
  }
  if (!query && received !== end - start + 1)
    throw new Error('服务未返回请求的完整范围，请刷新后重试');
  return Buffer.concat(chunks);
}
function decode(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new Error('内容不是有效 UTF-8 文本，请下载后使用对应编码查看');
  }
}
async function preview(provider, connection, bucket, object) {
  ensureKey(object.key, connection.provider === 's3' ? 1024 : 1023);
  const info = await provider.objectInfo(connection, bucket, object.key),
    size = info.size,
    extension = ext(object.key),
    mime = IMAGE[extension];
  if (!Number.isFinite(size) || size < 0) throw new Error('服务未返回有效文件大小');
  const textual = isText(object.key, info.contentType);
  if (STREAM[extension])
    return {
      kind: extension === 'pdf' ? 'pdf' : STREAM[extension].startsWith('audio') ? 'audio' : 'video',
      size,
      mime: STREAM[extension],
      etag: info.etag,
    };
  if (textual && size > 1024 * 1024)
    return { kind: 'large-text', size, mime: info.contentType, etag: info.etag };
  const limit = mime ? 10 * 1024 * 1024 : 1024 * 1024;
  if ((!mime && !textual) || size > limit) return { kind: 'unsupported', size };
  if (!size) return { kind: textual ? 'text' : 'unsupported', content: '', size, etag: info.etag };
  const buffer = await bytes(
    provider.client(connection, bucket),
    object.key,
    0,
    size - 1,
    limit,
    info.etag,
  );
  return mime
    ? {
        kind: 'image',
        content: `data:${mime};base64,${buffer.toString('base64')}`,
        mime,
        size,
        etag: info.etag,
      }
    : {
        kind: 'text',
        content: decode(buffer),
        mime: info.contentType || 'text/plain',
        size,
        etag: info.etag,
      };
}
async function range(provider, connection, bucket, key, position, expectedEtag) {
  if (!['head', 'tail'].includes(position)) throw new Error('请选择日志开头或末尾');
  const info = await provider.objectInfo(connection, bucket, key);
  if (!isText(key, info.contentType)) throw new Error('该对象不是可预览文本');
  if (expectedEtag && !sameEtag(info.etag, expectedEtag)) throw new Error('对象已变化，请刷新预览');
  if (!Number.isSafeInteger(info.size) || info.size < 0) throw new Error('服务未返回有效文件大小');
  if (!info.size) return { kind: 'text', content: '', size: 0 };
  const start = position === 'tail' ? Math.max(0, info.size - 65536) : 0,
    end = Math.min(info.size - 1, start + 65535);
  let buffer = await bytes(provider.client(connection, bucket), key, start, end, 65536, info.etag);
  // A range may split a UTF-8 character; discard only partial boundary bytes.
  if (start) {
    let offset = 0;
    while (offset < 3 && (buffer[offset] & 0xc0) === 0x80) offset++;
    buffer = buffer.subarray(offset);
  }
  if (end < info.size - 1) {
    for (let trim = 0; trim < 4; trim++) {
      try {
        decode(buffer);
        break;
      } catch {
        if (trim === 3) throw new Error('内容不是有效 UTF-8 文本');
        buffer = buffer.subarray(0, -1);
      }
    }
  }
  return {
    kind: 'text',
    content: decode(buffer),
    size: info.size,
    etag: info.etag,
    range: { start, end },
  };
}
class MediaBridge {
  constructor(connectionFor, providerFor) {
    this.connectionFor = connectionFor;
    this.providerFor = providerFor;
    this.grants = new Map();
    this.thumbnails = new Map();
    this.running = 0;
    this.waiters = [];
  }
  async issue(connection, bucket, key) {
    const info = await this.providerFor(connection).objectInfo(connection, bucket, key),
      mime = STREAM[ext(key)];
    if (!mime || !Number.isSafeInteger(info.size) || info.size < 0 || !info.etag)
      throw new Error('不支持此媒体对象或未返回大小／ETag');
    if (mime === 'application/pdf' && info.size > 50 * 1024 * 1024)
      throw new Error('PDF 在线预览上限 50 MB，请下载查看');
    for (const [id, grant] of this.grants) if (grant.expires < Date.now()) this.grants.delete(id);
    if (this.grants.size >= 100) this.grants.delete(this.grants.keys().next().value);
    const id = randomUUID(),
      expiresAt = Date.now() + 300000;
    this.grants.set(id, {
      connectionId: connection.id,
      bucket,
      key,
      size: info.size,
      etag: info.etag,
      mime,
      expires: expiresAt,
      identity: JSON.stringify([
        connection.provider,
        connection.endpoint,
        connection.bucket,
        connection.region,
        connection.forcePathStyle,
      ]),
    });
    return { url: `ossdesk-media://preview/${id}`, expiresAt, mime };
  }
  async handle(request) {
    const headers = {
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin':
        request.headers.get('origin') === 'http://127.0.0.1:5173'
          ? 'http://127.0.0.1:5173'
          : 'ossdesk://app',
      'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    };
    try {
      const url = new URL(request.url),
        grant = this.grants.get(url.pathname.slice(1));
      if (
        url.host !== 'preview' ||
        url.search ||
        !grant ||
        grant.expires < Date.now() ||
        !['GET', 'HEAD'].includes(request.method)
      )
        return new Response('预览授权已过期，请刷新预览', { status: 403, headers });
      const connection = await this.connectionFor(grant.connectionId, grant.bucket);
      if (
        grant.identity !==
        JSON.stringify([
          connection.provider,
          connection.endpoint,
          connection.bucket,
          connection.region,
          connection.forcePathStyle,
        ])
      )
        throw new Error('连接已改变');
      const provider = this.providerFor(connection),
        info = await provider.objectInfo(connection, grant.bucket, grant.key);
      if (!sameEtag(info.etag, grant.etag) || info.size !== grant.size)
        return new Response('对象已变化', { status: 412, headers });
      const rangeHeader = request.headers.get('range');
      let start = 0,
        end = grant.size - 1;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
        if (!match || (!match[1] && !match[2]))
          return new Response(null, {
            status: 416,
            headers: { ...headers, 'Content-Range': `bytes */${grant.size}` },
          });
        start = match[1] ? Number(match[1]) : Math.max(0, grant.size - Number(match[2]));
        end = match[1] && match[2] ? Number(match[2]) : grant.size - 1;
        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 0 ||
          end < start ||
          start >= grant.size
        )
          return new Response(null, {
            status: 416,
            headers: { ...headers, 'Content-Range': `bytes */${grant.size}` },
          });
        end = Math.min(end, grant.size - 1);
      }
      const responseHeaders = {
        ...headers,
        'Content-Type': grant.mime,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(Math.max(0, end - start + 1)),
        ...(rangeHeader ? { 'Content-Range': `bytes ${start}-${end}/${grant.size}` } : {}),
      };
      if (request.method === 'HEAD' || grant.size === 0)
        return new Response(null, { status: rangeHeader ? 206 : 200, headers: responseHeaders });
      const result = await provider.client(connection, grant.bucket).getStream(grant.key, {
        headers: { Range: `bytes=${start}-${end}`, 'If-Match': grant.etag },
        signal: request.signal,
      });
      const actualRange = result.res.headers['content-range'];
      if (
        Number(result.res.headers['content-length']) !== end - start + 1 ||
        (start > 0 && actualRange !== `bytes ${start}-${end}/${grant.size}`)
      ) {
        result.stream.destroy();
        throw new Error('服务未遵守媒体范围读取');
      }
      return new Response(Readable.toWeb(result.stream), {
        status: rangeHeader ? 206 : 200,
        headers: responseHeaders,
      });
    } catch {
      return new Response('媒体读取失败，请刷新预览或下载文件', { status: 502, headers });
    }
  }
  async thumbnail(connection, bucket, key) {
    if (this.running >= 4) await new Promise((resolve) => this.waiters.push(resolve));
    else this.running++;
    try {
      const provider = this.providerFor(connection),
        info = await provider.objectInfo(connection, bucket, key),
        mime = IMAGE[ext(key)];
      if (!mime) throw new Error('该对象不是支持的图片');
      const cacheKey = JSON.stringify([
        connection.id,
        connection.provider,
        connection.forcePathStyle,
        connection.accessKeyId,
        connection.endpoint,
        connection.region,
        bucket,
        key,
        info.etag,
        info.lastModified,
      ]);
      if (this.thumbnails.has(cacheKey)) {
        const value = this.thumbnails.get(cacheKey);
        this.thumbnails.delete(cacheKey);
        this.thumbnails.set(cacheKey, value);
        return value;
      }
      let buffer;
      if (connection.provider !== 's3' && mime !== 'image/svg+xml') {
        try {
          buffer = await bytes(
            provider.client(connection, bucket),
            key,
            0,
            2 * 1024 * 1024 - 1,
            2 * 1024 * 1024,
            info.etag,
            undefined,
            'image/resize,w_240,limit_1',
          );
        } catch {
          /* Fall back only to a bounded original image. */
        }
      }
      if (!buffer) {
        if (!Number.isSafeInteger(info.size) || info.size < 1 || info.size > 2 * 1024 * 1024)
          throw new Error('原图超过 2 MB，未加载缩略图');
        buffer = await bytes(
          provider.client(connection, bucket),
          key,
          0,
          info.size - 1,
          2 * 1024 * 1024,
          info.etag,
        );
      }
      const value = { content: `data:${mime};base64,${buffer.toString('base64')}`, mime };
      if (this.thumbnails.size >= 100) this.thumbnails.delete(this.thumbnails.keys().next().value);
      this.thumbnails.set(cacheKey, value);
      return value;
    } finally {
      const next = this.waiters.shift();
      if (next) next();
      else this.running--;
    }
  }
}
module.exports = { preview, range, MediaBridge, isText, bytes, decode };

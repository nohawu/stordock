const { ensureKey } = require('./core.cjs');

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const MAX_TAIL_BYTES = 65557;
const MAX_CD_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 2000;

async function readStreamRange(sdk, key, start, end, max, etag) {
  const result = await sdk.getStream(key, {
    headers: { Range: `bytes=${start}-${end}`, ...(etag ? { 'If-Match': etag } : {}) },
  });
  const chunks = [];
  let received = 0;
  try {
    for await (const chunk of result.stream) {
      received += chunk.length;
      if (received > max) throw new Error('压缩包目录过大，请下载后查看');
      chunks.push(chunk);
    }
  } finally {
    result.stream.destroy();
  }
  if (received !== end - start + 1) throw new Error('服务未返回完整的字节范围');
  return Buffer.concat(chunks);
}

async function parseZipCentralDirectory(tailBuffer, tailOffset, totalSize, readRange) {
  if (!Buffer.isBuffer(tailBuffer) || tailBuffer.length < 22)
    throw new Error('不是有效的 ZIP 压缩包');
  let eocdPos = -1;
  const minPos = Math.max(0, tailBuffer.length - MAX_TAIL_BYTES);
  for (let i = tailBuffer.length - 22; i >= minPos; i--) {
    if (tailBuffer.readUInt32LE(i) === EOCD_SIG) {
      const commentLen = tailBuffer.readUInt16LE(i + 20);
      if (i + 22 + commentLen === tailBuffer.length) {
        eocdPos = i;
        break;
      }
    }
  }
  if (eocdPos < 0) throw new Error('未找到 ZIP 目录索引，文件可能损坏或非标准 ZIP 格式');

  const totalEntries = tailBuffer.readUInt16LE(eocdPos + 10);
  const cdSize = tailBuffer.readUInt32LE(eocdPos + 12);
  const cdOffset = tailBuffer.readUInt32LE(eocdPos + 16);

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('暂不支持 ZIP64 超大压缩包在线目录预览');
  }
  if (cdSize > MAX_CD_BYTES) {
    throw new Error('压缩包目录索引超过 2 MB，请下载后查看');
  }
  if (cdOffset + cdSize > totalSize) {
    throw new Error('ZIP 目录索引范围无效');
  }

  let cdBuffer;
  if (cdSize === 0) {
    cdBuffer = Buffer.alloc(0);
  } else if (cdOffset >= tailOffset && cdOffset + cdSize <= tailOffset + tailBuffer.length) {
    const startInTail = cdOffset - tailOffset;
    cdBuffer = tailBuffer.subarray(startInTail, startInTail + cdSize);
  } else {
    cdBuffer = await readRange(cdOffset, cdOffset + cdSize - 1, MAX_CD_BYTES);
  }

  const entries = [];
  let offset = 0;
  let totalUncompressed = 0;
  let totalCompressed = 0;
  let parsed = 0;

  while (offset + 46 <= cdBuffer.length) {
    if (cdBuffer.readUInt32LE(offset) !== CD_SIG) break;
    const flags = cdBuffer.readUInt16LE(offset + 8);
    const method = cdBuffer.readUInt16LE(offset + 10);
    const compressedSize = cdBuffer.readUInt32LE(offset + 20);
    const uncompressedSize = cdBuffer.readUInt32LE(offset + 24);
    const nameLen = cdBuffer.readUInt16LE(offset + 28);
    const extraLen = cdBuffer.readUInt16LE(offset + 30);
    const commentLen = cdBuffer.readUInt16LE(offset + 32);
    const nextOffset = offset + 46 + nameLen + extraLen + commentLen;
    if (nextOffset > cdBuffer.length) break;

    const nameBuf = cdBuffer.subarray(offset + 46, offset + 46 + nameLen);
    const name = nameBuf.toString(flags & 0x0800 ? 'utf8' : 'utf8');
    const directory = name.endsWith('/');
    totalUncompressed += uncompressedSize;
    totalCompressed += compressedSize;
    parsed++;
    if (entries.length < MAX_ENTRIES) {
      entries.push({
        name,
        directory,
        compressedSize,
        uncompressedSize,
        method,
      });
    }
    offset = nextOffset;
  }

  return {
    entries,
    totalEntries: Math.max(totalEntries, parsed),
    totalUncompressed,
    totalCompressed,
    truncated: parsed > MAX_ENTRIES || totalEntries > MAX_ENTRIES,
  };
}

async function previewZip(provider, connection, bucket, key) {
  ensureKey(key, connection.provider === 's3' ? 1024 : 1023);
  const info = await provider.objectInfo(connection, bucket, key);
  const size = Number(info.size);
  if (!Number.isFinite(size) || size < 22) throw new Error('不是有效的 ZIP 压缩包');
  const sdk = provider.client(connection, bucket);
  const tailStart = Math.max(0, size - MAX_TAIL_BYTES);
  const tail = await readStreamRange(sdk, key, tailStart, size - 1, MAX_TAIL_BYTES, info.etag);
  return parseZipCentralDirectory(tail, tailStart, size, (start, end, max) =>
    readStreamRange(sdk, key, start, end, max, info.etag),
  );
}

module.exports = { previewZip, parseZipCentralDirectory };

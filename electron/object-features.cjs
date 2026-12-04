const s3 = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { ensureKey } = require('./core.cjs');
const { sameEtag } = require('./advanced.cjs');
const { acl, text } = require('./buckets.cjs');
function validateText(input) {
  if (typeof input.content !== 'string' || Buffer.byteLength(input.content, 'utf8') > 1024 * 1024)
    throw new Error('在线编辑只支持 1 MB 以内 UTF-8 文本');
  if (
    !input.etag ||
    typeof input.etag !== 'string' ||
    input.etag.length > 1024 ||
    /[\x00-\x1f]/.test(input.etag)
  )
    throw new Error('缺少有效原始 ETag，请刷新后编辑');
  return { content: input.content, etag: input.etag };
}
async function saveText(provider, connection, bucket, key, input) {
  const { content, etag } = validateText(input),
    info = await provider.objectInfo(connection, bucket, key);
  if (!sameEtag(info.etag, etag)) throw new Error('远端对象已被修改，已阻止覆盖；请刷新后重新编辑');
  if (
    !require('./media.cjs').isText(key, info.contentType) ||
    !Number.isSafeInteger(info.size) ||
    info.size < 0 ||
    info.size > 1024 * 1024
  )
    throw new Error('该对象不满足小文本在线编辑条件');
  const body = Buffer.from(content, 'utf8');
  const tags = await require('./advanced.cjs').tags(provider, connection, bucket, key);
  const permissions = await objectAcl(provider, connection, bucket, key);
  if (!sameEtag(permissions.etag, etag))
    throw new Error('远端对象已被修改，已阻止覆盖；请刷新后重新编辑');
  const tagging = new URLSearchParams(Object.entries(tags)).toString();
  if (connection.provider === 's3') {
    const grants = {};
    const rows = permissions.grants || [];
    if (rows.length > 100) throw new Error('对象授权过多，无法安全保留，请在服务端编辑');
    // The ordinary private owner grant is recreated by S3 itself, including ACL-disabled buckets.
    if (!(
      rows.length === 1 &&
      rows[0].Permission === 'FULL_CONTROL' &&
      rows[0].Grantee?.ID === permissions.ownerId
    )) {
      const fields = {
        READ: 'GrantRead',
        READ_ACP: 'GrantReadACP',
        WRITE_ACP: 'GrantWriteACP',
        FULL_CONTROL: 'GrantFullControl',
      };
      for (const grant of rows) {
        const field = fields[grant.Permission],
          grantee = grant.Grantee || {},
          kind = grantee.URI
            ? 'uri'
            : grantee.ID
              ? 'id'
              : grantee.EmailAddress
                ? 'emailAddress'
                : undefined,
          value = grantee.URI || grantee.ID || grantee.EmailAddress;
        if (
          typeof field !== 'string' ||
          !kind ||
          typeof value !== 'string' ||
          value.length > 2048 ||
          /["\x00-\x1f\x7f]/.test(value)
        )
          throw new Error('此对象包含无法安全保留的 ACL，请在服务端编辑');
        grants[field] = [...(grants[field] || []), `${kind}="${value}"`];
      }
    }
    await provider
      .s3Client(connection)
      .send(
        new s3.PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          IfMatch: etag,
          ContentType: info.contentType || 'text/plain; charset=utf-8',
          CacheControl: info.cacheControl,
          ContentDisposition: info.contentDisposition,
          ContentEncoding: info.contentEncoding,
          ContentLanguage: info.contentLanguage,
          Expires: info.expires ? new Date(info.expires) : undefined,
          Metadata: info.metadata,
          StorageClass: info.storageClass === 'Standard' ? 'STANDARD' : info.storageClass,
          Tagging: tagging || undefined,
          ...Object.fromEntries(
            Object.entries(grants).map(([key, value]) => [key, value.join(', ')]),
          ),
        }),
      )
      .catch((error) => {
        if (['PreconditionFailed', 'ConditionalRequestConflict'].includes(error.code || error.name))
          throw new Error('远端对象已被修改，已阻止覆盖；请刷新后重新编辑');
        throw error;
      });
  } else {
    const headers = { 'Content-Type': info.contentType || 'text/plain; charset=utf-8' };
    headers['x-oss-object-acl'] = permissions.acl;
    if (tagging) headers['x-oss-tagging'] = tagging;
    for (const [field, name] of Object.entries({
      cacheControl: 'Cache-Control',
      contentDisposition: 'Content-Disposition',
      contentEncoding: 'Content-Encoding',
      contentLanguage: 'Content-Language',
      expires: 'Expires',
      storageClass: 'x-oss-storage-class',
    }))
      if (info[field]) headers[name] = info[field];
    await provider.client(connection, bucket).put(key, body, { headers, meta: info.metadata });
  }
  return { saved: true, size: body.length };
}
async function objectAcl(provider, connection, bucket, key, values) {
  const info = await provider.objectInfo(connection, bucket, key);
  if (values) {
    acl(values.acl, connection.provider !== 's3');
    if (!values.etag || !sameEtag(info.etag, values.etag))
      throw new Error('对象已变化，请重新读取权限');
    if (connection.provider === 's3')
      await provider
        .s3Client(connection)
        .send(new s3.PutObjectAclCommand({ Bucket: bucket, Key: key, ACL: values.acl }));
    else await provider.client(connection, bucket).putACL(key, values.acl);
  }
  if (connection.provider !== 's3')
    return { acl: (await provider.client(connection, bucket).getACL(key)).acl, etag: info.etag };
  const result = await provider
    .s3Client(connection)
    .send(new s3.GetObjectAclCommand({ Bucket: bucket, Key: key }));
  const grants = result.Grants || [],
    publicly = grants.filter(
      (grant) => grant.Grantee?.URI === 'http://acs.amazonaws.com/groups/global/AllUsers',
    );
  return {
    acl: publicly.some((grant) => ['WRITE', 'FULL_CONTROL'].includes(grant.Permission))
      ? 'public-read-write'
      : publicly.length
        ? 'public-read'
        : 'private',
    grants,
    ownerId: result.Owner?.ID,
    etag: info.etag,
  };
}
async function signed(provider, connection, bucket, input) {
  const key = ensureKey(input.key, connection.provider === 's3' ? 1024 : 1023),
    expires = input.expires;
  if (!Number.isInteger(expires) || expires < 60 || expires > 604800 || key.endsWith('/'))
    throw new Error('链接有效期应为 60 秒至 7 天，目标须为文件');
  const method = input.method || 'GET';
  if (!['GET', 'PUT'].includes(method)) throw new Error('签名方法无效');
  const headers = {};
  let disposition;
  if (input.download) {
    const filename = text(input.filename || key.split('/').pop(), 255);
    disposition = `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`;
  }
  if (method === 'PUT' && input.contentType) {
    text(input.contentType, 256);
    if (/[^\x20-\x7e]/.test(input.contentType)) throw new Error('Content-Type 包含无效字符');
    headers['Content-Type'] = input.contentType;
  }
  let url;
  if (connection.provider === 's3') {
    if (method === 'PUT') headers['If-None-Match'] = '*';
    const command =
      method === 'GET'
        ? new s3.GetObjectCommand({
            Bucket: bucket,
            Key: key,
            ResponseContentDisposition: disposition,
          })
        : new s3.PutObjectCommand({
            Bucket: bucket,
            Key: key,
            IfNoneMatch: '*',
            ContentType: input.contentType || undefined,
          });
    url = await getSignedUrl(provider.s3Client(connection), command, {
      expiresIn: expires,
      ...(method === 'PUT'
        ? {
            signableHeaders: new Set([
              'if-none-match',
              ...(input.contentType ? ['content-type'] : []),
            ]),
          }
        : {}),
    });
  } else {
    const sdk = provider.client(connection, bucket);
    if (method === 'PUT') {
      await provider.assertNoOverwrite(connection, bucket, sdk);
      headers['x-oss-forbid-overwrite'] = 'true';
    }
    url = await sdk.signatureUrlV4(
      method,
      expires,
      { headers, queries: disposition ? { 'response-content-disposition': disposition } : {} },
      key,
      method === 'PUT' ? Object.keys(headers).map((name) => name.toLowerCase()) : undefined,
    );
  }
  return { url, expiresAt: Date.now() + expires * 1000, headers, method };
}
function grantHeaders(permissions) {
  const rows = permissions.grants || [];
  if (rows.length > 100) throw new Error('对象授权过多，无法安全保留');
  if (
    rows.length === 1 &&
    rows[0].Permission === 'FULL_CONTROL' &&
    rows[0].Grantee?.ID === permissions.ownerId
  )
    return {};
  const fields = {
      READ: 'GrantRead',
      READ_ACP: 'GrantReadACP',
      WRITE_ACP: 'GrantWriteACP',
      FULL_CONTROL: 'GrantFullControl',
    },
    grants = {};
  for (const row of rows) {
    const field = fields[row.Permission],
      grantee = row.Grantee || {},
      kind = grantee.URI
        ? 'uri'
        : grantee.ID
          ? 'id'
          : grantee.EmailAddress
            ? 'emailAddress'
            : undefined,
      value = grantee.URI || grantee.ID || grantee.EmailAddress;
    if (
      !field ||
      !kind ||
      typeof value !== 'string' ||
      value.length > 2048 ||
      /["\x00-\x1f\x7f]/.test(value)
    )
      throw new Error('对象 ACL 无法安全保留');
    (grants[field] ||= []).push(`${kind}="${value}"`);
  }
  return Object.fromEntries(Object.entries(grants).map(([key, value]) => [key, value.join(', ')]));
}
module.exports = { validateText, saveText, objectAcl, signed, grantHeaders };

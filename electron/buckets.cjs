const s3 = require('@aws-sdk/client-s3');
const path = require('node:path');
const { validateBucket, ensureKey } = require('./core.cjs');
const { taskManager } = require('./tasks.cjs');
const array = (value) =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
function text(value, max = 2048) {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x1f\x7f]/.test(value))
    throw new Error('存储桶参数包含无效字符或超出长度限制');
  return value;
}
function cursor(value) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('分片分页参数无效');
  return {
    keyMarker: value.keyMarker === undefined ? undefined : text(value.keyMarker, 1024),
    uploadIdMarker: value.uploadIdMarker === undefined ? undefined : text(value.uploadIdMarker),
  };
}
function acl(value, object = false) {
  if (
    ![...(object ? ['default'] : []), 'private', 'public-read', 'public-read-write'].includes(value)
  )
    throw new Error('ACL 权限无效');
  return value;
}
function cors(values) {
  if (!Array.isArray(values) || values.length > 10)
    throw new Error('CORS 规则须为最多 10 项的数组');
  return values.map((rule) => {
    if (!rule || typeof rule !== 'object') throw new Error('CORS 规则无效');
    const strings = (value, required = false) => {
      if (!Array.isArray(value) || value.length > 100 || (required && !value.length))
        throw new Error('CORS 字段须为字符串数组');
      return value.map((v) => {
        text(v);
        if (!v || /[<>&"']/.test(v)) throw new Error('CORS 字段包含无效 XML 字符');
        return v;
      });
    };
    const allowedOrigins = strings(rule.allowedOrigins, true),
      allowedMethods = strings(rule.allowedMethods, true);
    if (allowedOrigins.some((origin) => origin !== '*' && !/^https?:\/\/[^/\s]+$/.test(origin)))
      throw new Error('CORS Origin 应为 http(s)://域名 或 *');
    if (allowedMethods.some((method) => !['GET', 'HEAD', 'PUT', 'POST', 'DELETE'].includes(method)))
      throw new Error('CORS 请求方法无效');
    const maxAgeSeconds = rule.maxAgeSeconds ?? 0;
    if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 0 || maxAgeSeconds > 2147483647)
      throw new Error('CORS 缓存时间无效');
    return {
      allowedOrigins,
      allowedMethods,
      allowedHeaders: strings(rule.allowedHeaders || []),
      exposeHeaders: strings(rule.exposeHeaders || []),
      maxAgeSeconds,
    };
  });
}
function localUpload(connectionId, bucket, uploadId, key) {
  return [...taskManager.records.values()].some((task) => {
    if (
      task.metadata.connectionId !== connectionId ||
      task.metadata.bucket !== bucket ||
      !['running', 'queued', 'paused', 'cancelling'].includes(task.metadata.status)
    )
      return false;
    const descriptor = task.descriptor;
    const checkpointId = descriptor?.state?.checkpoint?.uploadId;
    if (checkpointId) return checkpointId === uploadId;
    if (descriptor?.type !== 'upload' || !key) return false;
    // The SDK can create a remote upload before reporting its first checkpoint.
    if (descriptor.state?.resolvedKey) return descriptor.state.resolvedKey === key;
    if (descriptor.conflict === 'rename') return true;
    const item = descriptor.item;
    const name = item?.relativePath || (item?.path ? path.basename(item.path) : '');
    return !!name && `${descriptor.prefix || ''}${name}` === key;
  });
}
async function send(provider, connection, name, input) {
  return provider.s3Client(connection).send(new s3[`${name}Command`](input));
}
function noConfiguration(error, kind) {
  return (
    {
      cors: ['NoSuchCORSConfiguration'],
      lifecycle: ['NoSuchLifecycleConfiguration'],
      referer: ['NoSuchRefererConfiguration'],
    }[kind] || []
  ).includes(error.code || error.name);
}
async function read(provider, connection, bucket, kind, input = {}) {
  validateBucket(bucket, connection.provider);
  const isS3 = connection.provider === 's3',
    sdk = provider.client(connection, bucket),
    Bucket = bucket;
  try {
    if (kind === 'info') {
      if (isS3) {
        await send(provider, connection, 'HeadBucket', { Bucket });
        const location = await send(provider, connection, 'GetBucketLocation', { Bucket });
        return {
          name: bucket,
          region: location.LocationConstraint || 'us-east-1',
          capacity: '此 S3 服务不提供统一的容量／对象数统计接口',
        };
      }
      const info = await sdk.getBucketInfo(bucket);
      let statistics, statisticsError;
      try {
        statistics = (await sdk.getBucketStat(bucket)).stat;
      } catch (error) {
        statisticsError = `容量统计读取失败：${error.code || error.name}`;
      }
      return { name: bucket, details: info.bucket, statistics, statisticsError };
    }
    if (kind === 'acl') {
      if (!isS3) return { acl: (await sdk.getBucketACL(bucket)).acl };
      const result = await send(provider, connection, 'GetBucketAcl', { Bucket });
      const publicGrants = (result.Grants || []).filter(
        (grant) => grant.Grantee?.URI === 'http://acs.amazonaws.com/groups/global/AllUsers',
      );
      return {
        acl: publicGrants.some((grant) => ['WRITE', 'FULL_CONTROL'].includes(grant.Permission))
          ? 'public-read-write'
          : publicGrants.length
            ? 'public-read'
            : 'private',
        grants: result.Grants || [],
      };
    }
    if (kind === 'cors') {
      const rules = isS3
        ? (await send(provider, connection, 'GetBucketCors', { Bucket })).CORSRules || []
        : (await sdk.getBucketCORS(bucket)).rules || [];
      return rules.map((rule) => ({
        allowedOrigins: array(rule.AllowedOrigins || rule.allowedOrigin),
        allowedMethods: array(rule.AllowedMethods || rule.allowedMethod),
        allowedHeaders: array(rule.AllowedHeaders || rule.allowedHeader),
        exposeHeaders: array(rule.ExposeHeaders || rule.exposeHeader),
        maxAgeSeconds: Number(rule.MaxAgeSeconds ?? rule.maxAgeSeconds ?? 0),
      }));
    }
    if (kind === 'versioning')
      return {
        status: isS3
          ? (await send(provider, connection, 'GetBucketVersioning', { Bucket })).Status ||
            'Disabled'
          : (await sdk.getBucketVersioning(bucket)).versionStatus || 'Disabled',
      };
    if (kind === 'lifecycle')
      return isS3
        ? (await send(provider, connection, 'GetBucketLifecycleConfiguration', { Bucket })).Rules ||
            []
        : (await sdk.getBucketLifecycle(bucket)).rules || [];
    if (kind === 'referer') {
      if (isS3) throw new Error('防盗链 Referer 仅阿里云 OSS 支持');
      const result = await sdk.getBucketReferer(bucket);
      return { allowEmpty: result.allowEmpty, referers: result.referers || [] };
    }
    if (kind === 'list-uploads') {
      const page = cursor(input.cursor);
      const result = isS3
        ? await send(provider, connection, 'ListMultipartUploads', {
            Bucket,
            MaxUploads: 200,
            KeyMarker: page.keyMarker,
            UploadIdMarker: page.uploadIdMarker,
          })
        : await sdk.listUploads({
            'max-uploads': 200,
            'key-marker': page.keyMarker,
            'upload-id-marker': page.uploadIdMarker,
          });
      return {
        uploads: (isS3 ? result.Uploads || [] : result.uploads || []).map((item) => {
          const uploadId = item.UploadId || item.uploadId;
          return {
            key: item.Key || item.name,
            uploadId,
            initiated:
              item.Initiated instanceof Date ? item.Initiated.toISOString() : item.initiated,
            activeLocal: localUpload(connection.id, bucket, uploadId, item.Key || item.name),
          };
        }),
        cursor: (isS3 ? result.IsTruncated : result.isTruncated)
          ? {
              keyMarker: result.NextKeyMarker || result.nextKeyMarker,
              uploadIdMarker: result.NextUploadIdMarker || result.nextUploadIdMarker,
            }
          : undefined,
      };
    }
    if (kind === 'delete') {
      const listed = await sdk.listV2({ 'max-keys': 1 });
      if ((listed.objects || []).length || (listed.prefixes || []).length)
        throw new Error('存储桶非空，不能删除；请先处理对象及历史版本');
      if ((await read(provider, connection, bucket, 'list-uploads')).uploads.length)
        throw new Error('存储桶含未完成分片，请先检查并清理后再删除');
      return { empty: true };
    }
    throw new Error('不支持的存储桶功能');
  } catch (error) {
    if (noConfiguration(error, kind)) return [];
    if (
      ['NotImplemented', 'UnsupportedOperation', 'MethodNotAllowed', 'InvalidRequest'].includes(
        error.code || error.name,
      )
    )
      throw new Error(`该服务不支持此存储桶功能（${kind}，${error.code || error.name}）`);
    throw error;
  }
}
function validateChange(kind, input, connection) {
  if (!input || typeof input !== 'object' || (kind !== 'cors' && Array.isArray(input)))
    throw new Error('存储桶修改参数无效');
  if (kind === 'acl') return { acl: acl(input.acl) };
  if (kind === 'cors') return cors(input);
  if (kind === 'versioning') {
    if (!['Enabled', 'Suspended'].includes(input.status))
      throw new Error('版本控制仅支持启用或暂停，已启用后无法回到未开启');
    return { status: input.status };
  }
  if (kind === 'referer') {
    if (connection.provider === 's3') throw new Error('防盗链 Referer 仅阿里云 OSS 支持');
    if (
      typeof input.allowEmpty !== 'boolean' ||
      !Array.isArray(input.referers) ||
      input.referers.length > 100
    )
      throw new Error('Referer 配置无效');
    return {
      allowEmpty: input.allowEmpty,
      referers: input.referers.map((value) => {
        text(value);
        if (/[<>&"']/.test(value)) throw new Error('Referer 包含无效 XML 字符');
        return value;
      }),
    };
  }
  if (kind === 'delete') return { delete: true };
  if (kind === 'create') {
    const storageClass =
      input.storageClass || (connection.provider === 's3' ? 'STANDARD' : 'Standard');
    if (connection.provider === 's3' && !['STANDARD', 'Standard'].includes(storageClass))
      throw new Error('S3 建桶不设置对象存储类型，请使用标准类型');
    if (
      connection.provider !== 's3' &&
      !['Standard', 'IA', 'Archive', 'ColdArchive', 'DeepColdArchive'].includes(storageClass)
    )
      throw new Error('存储类型无效');
    return { acl: acl(input.acl || 'private'), storageClass };
  }
  throw new Error('该配置目前仅支持读取');
}
async function write(provider, connection, bucket, kind, values) {
  const sdk = provider.client(connection, bucket),
    Bucket = bucket,
    isS3 = connection.provider === 's3';
  if (kind === 'create') {
    if (!isS3)
      return sdk.putBucket(bucket, {
        storageClass: values.storageClass,
        headers: { 'x-oss-acl': values.acl },
      });
    if (values.acl !== 'private')
      throw new Error('S3 新桶先以私有权限创建，创建后可单独预览修改 ACL');
    return send(provider, connection, 'CreateBucket', {
      Bucket,
      ...(connection.region && !['us-east-1', 'auto'].includes(connection.region)
        ? { CreateBucketConfiguration: { LocationConstraint: connection.region } }
        : {}),
    });
  }
  if (kind === 'delete') {
    await read(provider, connection, bucket, 'delete');
    return isS3 ? send(provider, connection, 'DeleteBucket', { Bucket }) : sdk.deleteBucket(bucket);
  }
  if (kind === 'acl')
    return isS3
      ? send(provider, connection, 'PutBucketAcl', { Bucket, ACL: values.acl })
      : sdk.putBucketACL(bucket, values.acl);
  if (kind === 'cors')
    return isS3
      ? send(provider, connection, values.length ? 'PutBucketCors' : 'DeleteBucketCors', {
          Bucket,
          ...(values.length
            ? {
                CORSConfiguration: {
                  CORSRules: values.map((rule) => ({
                    AllowedOrigins: rule.allowedOrigins,
                    AllowedMethods: rule.allowedMethods,
                    AllowedHeaders: rule.allowedHeaders,
                    ExposeHeaders: rule.exposeHeaders,
                    MaxAgeSeconds: rule.maxAgeSeconds,
                  })),
                },
              }
            : {}),
        })
      : values.length
        ? sdk.putBucketCORS(
            bucket,
            values.map((rule) => ({
              allowedOrigin: rule.allowedOrigins,
              allowedMethod: rule.allowedMethods,
              allowedHeader: rule.allowedHeaders,
              exposeHeader: rule.exposeHeaders,
              maxAgeSeconds: rule.maxAgeSeconds,
            })),
          )
        : sdk.deleteBucketCORS(bucket);
  if (kind === 'versioning')
    return isS3
      ? send(provider, connection, 'PutBucketVersioning', {
          Bucket,
          VersioningConfiguration: { Status: values.status },
        })
      : sdk.putBucketVersioning(bucket, values.status);
  if (kind === 'referer') return sdk.putBucketReferer(bucket, values.allowEmpty, values.referers);
  throw new Error('不支持的存储桶修改');
}
module.exports = { read, write, validateChange, acl, cors, text, localUpload };

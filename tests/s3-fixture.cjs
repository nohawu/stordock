const http = require('node:http');
const { createHash, randomUUID } = require('node:crypto');
const xml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const etag = (body) => '"' + createHash('md5').update(body).digest('hex') + '"';
async function createS3Fixture(options = {}) {
  const bucket = options.bucket || 'media.bucket';
  const objects = new Map([
    ['hello.json', Buffer.from('{"storage":"s3","message":"你好"}')],
    ['folder/nested.txt', Buffer.from('Nested S3 object')],
  ]);
  const attributes = new Map();
  const tagSets = new Map();
  const history = new Map();
  function capture(key, body, deleted = false) {
    if (!options.versioning) return;
    const entries = history.get(key) || [];
    entries.unshift({
      id: randomUUID(),
      body: Buffer.from(body || ''),
      deleted,
      modified: new Date().toISOString(),
      attributes: { ...(attributes.get(key) || {}) },
    });
    history.set(key, entries);
  }
  if (options.versioning) for (const [key, body] of objects) capture(key, body);
  const uploads = new Map();
  const bucketObjects = new Map([[bucket, objects]]),
    bucketCors = new Map(),
    bucketVersioning = new Map(),
    acls = new Map();
  const requests = [];
  const controls = {
    failCopyKey: options.failCopyKey,
    failDeleteKey: options.failDeleteKey,
    failPutKey: undefined,
  };
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://fixture');
      const fullPath = decodeURIComponent(url.pathname);
      const resource = fullPath.slice((options.basePath || '').length).replace(/^\//, '');
      const slash = resource.indexOf('/');
      const requestBucket = slash < 0 ? resource : resource.slice(0, slash);
      const key = slash < 0 ? '' : resource.slice(slash + 1);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      requests.push({
        method: request.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: request.headers,
        bytes: body.length,
        xml: request.method === 'POST' ? body.toString() : undefined,
      });
      const sendXml = (status, content) => {
        response.writeHead(status, { 'content-type': 'application/xml' });
        response.end(content);
      };
      const error = (status, code) =>
        sendXml(status, `<Error><Code>${code}</Code><Message>Fixture error</Message></Error>`);
      if (request.method === 'GET' && !requestBucket)
        return sendXml(
          200,
          `<ListAllMyBucketsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Owner><ID>fixture</ID><DisplayName>fixture</DisplayName></Owner><Buckets>${[...bucketObjects.keys()].map((name) => `<Bucket><Name>${name}</Name><CreationDate>2026-11-20T00:00:00Z</CreationDate></Bucket>`).join('')}</Buckets></ListAllMyBucketsResult>`,
        );
      if (request.method === 'PUT' && requestBucket && !key && !url.search) {
        if (bucketObjects.has(requestBucket)) return error(409, 'BucketAlreadyOwnedByYou');
        bucketObjects.set(requestBucket, new Map());
        response.writeHead(200);
        return response.end();
      }
      if (!bucketObjects.has(requestBucket)) return error(404, 'NoSuchBucket');
      const objects = bucketObjects.get(requestBucket);
      if (!key && request.method === 'DELETE' && !url.search) {
        if (objects.size) return error(409, 'BucketNotEmpty');
        bucketObjects.delete(requestBucket);
        response.writeHead(204);
        return response.end();
      }
      if (!key && request.method === 'HEAD') {
        response.writeHead(200, { 'x-amz-bucket-region': 'us-east-1' });
        return response.end();
      }
      if (!key && url.searchParams.has('location'))
        return sendXml(
          200,
          '<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">us-east-1</LocationConstraint>',
        );
      if (url.searchParams.has('acl')) {
        const identity = `${requestBucket}/${key}`;
        if (request.method === 'PUT') {
          acls.set(identity, request.headers['x-amz-acl']);
          response.writeHead(200);
          return response.end();
        }
        const acl = acls.get(identity) || 'private';
        return sendXml(
          200,
          `<AccessControlPolicy xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Owner><ID>fixture</ID><DisplayName>fixture</DisplayName></Owner><AccessControlList><Grant><Grantee xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="CanonicalUser"><ID>fixture</ID></Grantee><Permission>FULL_CONTROL</Permission></Grant>${acl !== 'private' ? `<Grant><Grantee xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="Group"><URI>http://acs.amazonaws.com/groups/global/AllUsers</URI></Grantee><Permission>${acl === 'public-read-write' ? 'FULL_CONTROL' : 'READ'}</Permission></Grant>` : ''}</AccessControlList></AccessControlPolicy>`,
        );
      }
      if (!key && url.searchParams.has('cors')) {
        if (request.method === 'GET')
          return bucketCors.has(requestBucket)
            ? sendXml(200, bucketCors.get(requestBucket))
            : error(404, 'NoSuchCORSConfiguration');
        if (request.method === 'PUT') bucketCors.set(requestBucket, body.toString());
        if (request.method === 'DELETE') bucketCors.delete(requestBucket);
        response.writeHead(request.method === 'DELETE' ? 204 : 200);
        return response.end();
      }
      if (!key && url.searchParams.has('versioning')) {
        if (request.method === 'PUT') {
          bucketVersioning.set(requestBucket, /<Status>(.*?)<\/Status>/.exec(body.toString())?.[1]);
          response.writeHead(200);
          return response.end();
        }
        return sendXml(
          200,
          `<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${bucketVersioning.has(requestBucket) ? `<Status>${bucketVersioning.get(requestBucket)}</Status>` : options.versioning ? '<Status>Enabled</Status>' : ''}</VersioningConfiguration>`,
        );
      }
      if (!key && url.searchParams.has('lifecycle'))
        return error(404, 'NoSuchLifecycleConfiguration');
      if (!key && request.method === 'GET' && url.searchParams.has('uploads')) {
        const sorted = [...uploads].sort(
          ([aId, a], [bId, b]) => a.key.localeCompare(b.key) || aId.localeCompare(bId),
        );
        const marker = url.searchParams.get('upload-id-marker'),
          offset = marker ? Math.max(0, sorted.findIndex(([id]) => id === marker) + 1) : 0,
          limit = Number(url.searchParams.get('max-uploads') || 200),
          page = sorted.slice(offset, offset + limit),
          more = offset + limit < sorted.length,
          last = page.at(-1);
        return sendXml(
          200,
          `<ListMultipartUploadsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Bucket>${requestBucket}</Bucket><IsTruncated>${more}</IsTruncated>${more ? `<NextKeyMarker>${xml(last[1].key)}</NextKeyMarker><NextUploadIdMarker>${xml(last[0])}</NextUploadIdMarker>` : ''}${page.map(([id, item]) => `<Upload><Key>${xml(item.key)}</Key><UploadId>${xml(id)}</UploadId><Initiated>2026-12-03T01:00:00Z</Initiated></Upload>`).join('')}</ListMultipartUploadsResult>`,
        );
      }
      if (request.method === 'GET' && url.searchParams.has('versions')) {
        const prefix = url.searchParams.get('prefix') || '';
        const rows = [...history]
          .filter(([name]) => name.startsWith(prefix))
          .flatMap(([name, versions]) =>
            versions.map(
              (item, index) =>
                `<${item.deleted ? 'DeleteMarker' : 'Version'}><Key>${xml(name)}</Key><VersionId>${item.id}</VersionId><IsLatest>${index === 0}</IsLatest><LastModified>${item.modified}</LastModified><Size>${item.body.length}</Size><ETag>${xml(etag(item.body))}</ETag><StorageClass>STANDARD</StorageClass><Owner><ID>fixture</ID><DisplayName>fixture</DisplayName></Owner></${item.deleted ? 'DeleteMarker' : 'Version'}>`,
            ),
          )
          .join('');
        return sendXml(
          200,
          `<ListVersionsResult><Name>${bucket}</Name><IsTruncated>false</IsTruncated>${rows}</ListVersionsResult>`,
        );
      }
      if (url.searchParams.has('tagging')) {
        if (request.method === 'GET')
          return sendXml(
            200,
            `<Tagging><TagSet>${Object.entries(tagSets.get(key) || {})
              .map(([k, v]) => `<Tag><Key>${xml(k)}</Key><Value>${xml(v)}</Value></Tag>`)
              .join('')}</TagSet></Tagging>`,
          );
        if (request.method === 'PUT')
          tagSets.set(
            key,
            Object.fromEntries(
              [
                ...body.toString().matchAll(/<Tag><Key>(.*?)<\/Key><Value>(.*?)<\/Value><\/Tag>/g),
              ].map((item) => [item[1], item[2]]),
            ),
          );
        if (request.method === 'DELETE') tagSets.delete(key);
        response.writeHead(request.method === 'DELETE' ? 204 : 200);
        return response.end();
      }
      if (request.method === 'POST' && url.searchParams.has('restore')) {
        attributes.set(key, {
          ...(attributes.get(key) || {}),
          'x-amz-restore': 'ongoing-request="true"',
        });
        response.writeHead(202);
        return response.end();
      }
      if (request.method === 'GET' && url.searchParams.get('list-type') === '2') {
        const prefix = url.searchParams.get('prefix') || '';
        const delimiter = url.searchParams.get('delimiter');
        const entries = new Map();
        for (const [name, value] of [...objects].sort(([a], [b]) => a.localeCompare(b))) {
          if (!name.startsWith(prefix)) continue;
          const suffix = name.slice(prefix.length);
          if (delimiter && suffix.includes(delimiter)) {
            const folder = prefix + suffix.slice(0, suffix.indexOf(delimiter) + delimiter.length);
            entries.set(folder, { folder });
          } else entries.set(name, { key: name, value });
        }
        const start = Number(
          (url.searchParams.get('continuation-token') || 'offset:0').split(':')[1],
        );
        const limit = Math.min(
          Number(url.searchParams.get('max-keys') || 1000),
          options.pageSize || 1000,
        );
        const page = [...entries.values()].slice(start, start + limit);
        const more = start + limit < entries.size;
        const contents = page
          .map((o) =>
            o.folder
              ? `<CommonPrefixes><Prefix>${xml(o.folder)}</Prefix></CommonPrefixes>`
              : `<Contents><Key>${xml(o.key)}</Key><LastModified>2026-11-20T00:00:00Z</LastModified><ETag>${xml(etag(o.value))}</ETag><Size>${o.value.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`,
          )
          .join('');
        return sendXml(
          200,
          `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${bucket}</Name><Prefix>${xml(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>${limit}</MaxKeys><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>offset:${start + limit}</NextContinuationToken>` : ''}${contents}</ListBucketResult>`,
        );
      }
      if (request.method === 'POST' && url.searchParams.has('uploads')) {
        const id = randomUUID();
        uploads.set(id, { key, parts: new Map() });
        return sendXml(
          200,
          `<InitiateMultipartUploadResult><Bucket>${bucket}</Bucket><Key>${xml(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
        );
      }
      const id = url.searchParams.get('uploadId');
      if (request.method === 'PUT' && id) {
        const part = Number(url.searchParams.get('partNumber'));
        if (!uploads.has(id)) return error(404, 'NoSuchUpload');
        if (options.failPart === part) return error(400, 'InvalidPart');
        uploads.get(id).parts.set(part, body);
        response.writeHead(200, { ETag: etag(body) });
        return response.end();
      }
      if (request.method === 'DELETE' && id) {
        uploads.delete(id);
        response.writeHead(204);
        return response.end();
      }
      if (request.method === 'POST' && id) {
        const upload = uploads.get(id);
        if (!upload) return error(404, 'NoSuchUpload');
        if (options.failComplete || (request.headers['if-none-match'] === '*' && objects.has(key)))
          return error(412, 'PreconditionFailed');
        const numbers = [...body.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map((m) =>
          Number(m[1]),
        );
        if (!numbers.length || numbers.some((n, i) => n !== i + 1))
          return error(400, 'InvalidPartOrder');
        objects.set(key, Buffer.concat(numbers.map((n) => upload.parts.get(n))));
        uploads.delete(id);
        return sendXml(
          200,
          `<CompleteMultipartUploadResult><Location>fixture</Location><Bucket>${bucket}</Bucket><Key>${xml(key)}</Key><ETag>${xml(etag(objects.get(key)))}</ETag></CompleteMultipartUploadResult>`,
        );
      }
      if (request.method === 'PUT') {
        if (controls.failPutKey === key) return error(403, 'AccessDenied');
        if (
          request.headers['if-match'] &&
          (!objects.has(key) || request.headers['if-match'] !== etag(objects.get(key)))
        )
          return error(412, 'PreconditionFailed');
        if (request.headers['x-amz-copy-source']) {
          if (controls.failCopyKey === key) return error(403, 'AccessDenied');
          const [encodedSource, sourceVersion] =
            request.headers['x-amz-copy-source'].split('?versionId=');
          const sourceKey = decodeURIComponent(encodedSource)
            .replace(/^\//, '')
            .slice(bucket.length + 1);
          const source = sourceVersion
            ? history.get(sourceKey)?.find((item) => item.id === decodeURIComponent(sourceVersion))
                ?.body
            : objects.get(sourceKey);
          if (!source) return error(404, 'NoSuchKey');
          if (request.headers['if-none-match'] === '*' && objects.has(key))
            return error(412, 'PreconditionFailed');
          if (
            request.headers['x-amz-copy-source-if-match'] &&
            request.headers['x-amz-copy-source-if-match'] !== etag(source)
          )
            return error(412, 'PreconditionFailed');
          objects.set(key, Buffer.from(source));
          if (request.headers['x-amz-metadata-directive'] === 'REPLACE')
            attributes.set(
              key,
              Object.fromEntries(
                Object.entries(request.headers).filter(
                  ([name]) =>
                    [
                      'content-type',
                      'cache-control',
                      'content-disposition',
                      'content-language',
                      'content-encoding',
                      'expires',
                      'x-amz-storage-class',
                    ].includes(name) || name.startsWith('x-amz-meta-'),
                ),
              ),
            );
          else if (attributes.has(sourceKey)) attributes.set(key, { ...attributes.get(sourceKey) });
          acls.set(
            `${requestBucket}/${key}`,
            request.headers['x-amz-grant-read']?.includes('global/AllUsers')
              ? 'public-read'
              : request.headers['x-amz-acl'] || 'private',
          );
          capture(key, source);
          return sendXml(
            200,
            `<CopyObjectResult><LastModified>2026-11-20T00:00:00Z</LastModified><ETag>${xml(etag(source))}</ETag></CopyObjectResult>`,
          );
        }
        if (request.headers['if-none-match'] === '*' && objects.has(key))
          return error(412, 'PreconditionFailed');
        objects.set(key, body);
        if (request.headers['x-amz-tagging'])
          tagSets.set(
            key,
            Object.fromEntries(new URLSearchParams(request.headers['x-amz-tagging'])),
          );
        else tagSets.delete(key);
        if (request.headers['x-amz-grant-read']?.includes('global/AllUsers'))
          acls.set(`${requestBucket}/${key}`, 'public-read');
        attributes.set(
          key,
          Object.fromEntries(
            Object.entries(request.headers).filter(
              ([name]) =>
                [
                  'content-type',
                  'cache-control',
                  'content-disposition',
                  'content-encoding',
                  'content-language',
                  'expires',
                  'x-amz-storage-class',
                ].includes(name) || name.startsWith('x-amz-meta-'),
            ),
          ),
        );
        capture(key, body);
        response.writeHead(200, { ETag: etag(body) });
        return response.end();
      }
      if (request.method === 'DELETE') {
        if (controls.failDeleteKey === key) return error(403, 'AccessDenied');
        if (
          request.headers['if-match'] &&
          objects.has(key) &&
          request.headers['if-match'] !== etag(objects.get(key))
        )
          return error(412, 'PreconditionFailed');
        capture(key, undefined, true);
        objects.delete(key);
        response.writeHead(204);
        return response.end();
      }
      if (request.method === 'HEAD' || request.method === 'GET') {
        const version = url.searchParams.get('versionId');
        const storedVersion = version
          ? history.get(key)?.find((item) => item.id === version && !item.deleted)
          : undefined;
        const value = version ? storedVersion?.body : objects.get(key);
        if (!value) return error(404, 'NoSuchKey');
        if (request.headers['if-match'] && request.headers['if-match'] !== etag(value))
          return error(412, 'PreconditionFailed');
        const range = request.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
        const output = range ? value.subarray(Number(range[1]), Number(range[2]) + 1) : value;
        response.writeHead(range ? 206 : 200, {
          'Content-Length': output.length,
          'content-type': 'application/octet-stream',
          ETag: etag(value),
          'Last-Modified': 'Thu, 19 Nov 2026 02:30:00 GMT',
          'cache-control': 'public, max-age=3600',
          'content-disposition': 'inline',
          'x-amz-meta-project': 'fixture-project',
          ...(storedVersion?.attributes || attributes.get(key) || {}),
          ...(storedVersion ? { 'x-amz-version-id': storedVersion.id } : {}),
          ...(range
            ? {
                'Content-Range': `bytes ${range[1]}-${Math.min(value.length - 1, Number(range[2]))}/${value.length}`,
              }
            : {}),
        });
        if (request.method === 'GET' && !range && controls.slowDownloadKey === key) {
          response.write(output.subarray(0, 16 * 1024));
          const timer = setTimeout(() => response.end(output.subarray(16 * 1024)), 30000);
          response.once('close', () => clearTimeout(timer));
          return;
        }
        return response.end(request.method === 'HEAD' ? undefined : output);
      }
      return error(501, 'NotImplemented');
    } catch {
      response.writeHead(500);
      response.end('Fixture failure');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    endpoint: `http://127.0.0.1:${server.address().port}${options.basePath || ''}`,
    bucket,
    objects,
    uploads,
    requests,
    controls,
    attributes,
    tagSets,
    history,
    bucketObjects,
    bucketCors,
    bucketVersioning,
    acls,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
module.exports = { createS3Fixture };

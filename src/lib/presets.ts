export const s3Presets = [
  {
    id: 'aws',
    name: 'AWS S3',
    region: 'us-east-1',
    endpoint: 'https://s3.{region}.amazonaws.com',
    path: false,
  },
  {
    id: 'r2',
    name: 'Cloudflare R2',
    region: 'auto',
    endpoint: 'https://{account}.r2.cloudflarestorage.com',
    path: true,
  },
  {
    id: 'minio',
    name: 'MinIO / RustFS',
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:9000',
    path: true,
  },
  {
    id: 'cos',
    name: '腾讯云 COS',
    region: 'ap-guangzhou',
    endpoint: 'https://cos.{region}.myqcloud.com',
    path: false,
  },
  {
    id: 'obs',
    name: '华为云 OBS',
    region: 'cn-north-4',
    endpoint: 'https://obs.{region}.myhuaweicloud.com',
    path: false,
  },
  {
    id: 'kodo',
    name: '七牛云 Kodo',
    region: 'cn-east-1',
    endpoint: 'https://s3.{region}.qiniucs.com',
    path: true,
  },
  {
    id: 'b2',
    name: 'Backblaze B2',
    region: 'us-west-004',
    endpoint: 'https://s3.{region}.backblazeb2.com',
    path: true,
  },
] as const;
export function presetEndpoint(preset: (typeof s3Presets)[number], region: string, account = '') {
  return preset.endpoint
    .replace('{region}', region)
    .replace('{account}', account || '<account_id>');
}

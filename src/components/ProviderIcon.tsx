import type { Connection } from '../types';

export type ProviderBrand =
  'aliyun' | 'aws' | 'r2' | 'minio' | 'cos' | 'obs' | 'kodo' | 'b2' | 's3';

export function detectConnectionBrand(
  connection?: Pick<Connection, 'provider' | 'endpoint'>,
): ProviderBrand {
  if (!connection || connection.provider === 'aliyun') return 'aliyun';
  const ep = (connection.endpoint || '').toLowerCase();
  if (ep.includes('amazonaws.com')) return 'aws';
  if (ep.includes('r2.cloudflarestorage.com')) return 'r2';
  if (ep.includes('myqcloud.com')) return 'cos';
  if (ep.includes('myhuaweicloud.com')) return 'obs';
  if (ep.includes('qiniucs.com')) return 'kodo';
  if (ep.includes('backblazeb2.com')) return 'b2';
  if (ep.includes(':9000') || ep.includes('minio') || ep.includes('rustfs')) return 'minio';
  return 's3';
}

export function ProviderIcon({ brand, size = 18 }: { brand: ProviderBrand; size?: number }) {
  switch (brand) {
    case 'aliyun':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-aliyun"
        >
          <path
            d="M7.2 7.5H5.5A3.5 3.5 0 0 0 2 11v2a3.5 3.5 0 0 0 3.5 3.5h1.7v-2H5.5A1.5 1.5 0 0 1 4 13v-2a1.5 1.5 0 0 1 1.5-1.5h1.7v-2Zm9.6 0h1.7A3.5 3.5 0 0 1 22 11v2a3.5 3.5 0 0 1-3.5 3.5h-1.7v-2h1.7A1.5 1.5 0 0 0 20 13v-2a1.5 1.5 0 0 0-1.5-1.5h-1.7v-2ZM8.5 11h7v2h-7v-2Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'aws':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-aws"
        >
          <path
            d="M6 5.5c0-1.1 2.7-2 6-2s6 .9 6 2v9.5c0 1.1-2.7 2-6 2s-6-.9-6-2V5.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path d="M6 5.5c0 1.1 2.7 2 6 2s6-.9 6-2" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M4.5 18.8c4.4 2.5 10.6 2.5 15 0m0 0-2.1-.6m2.1.6-.9 2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'r2':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-r2"
        >
          <path
            d="M17.6 17.5H6.8a3.8 3.8 0 0 1-.4-7.58A5.4 5.4 0 0 1 16.9 8.7a4.2 4.2 0 0 1 .7 8.8Z"
            fill="currentColor"
            fillOpacity="0.18"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M10.5 14.5h3.2m-3.2-2.6h4.2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'minio':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-minio"
        >
          <path
            d="M4 18V6.5l5 6 5-6V18m4.5-10.5v10"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="18.5" cy="5.5" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'cos':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-cos"
        >
          <path
            d="M7.2 17.5h9.8a3.8 3.8 0 0 0 .7-7.53 5.2 5.2 0 0 0-9.95-1.4A4.2 4.2 0 0 0 7.2 17.5Z"
            fill="currentColor"
            fillOpacity="0.18"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M9 14.2c1.4-2.1 4.6-2.1 6 0"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'obs':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-obs"
        >
          <path
            d="M12 16.5 9.2 6.8a1.4 1.4 0 0 1 2.5-.9L12 16.5Zm0 0 2.8-9.7a1.4 1.4 0 0 0-2.5-.9L12 16.5Zm0 0L6.3 9.2a1.3 1.3 0 0 0-2.1 1.4L12 16.5Zm0 0 5.7-7.3a1.3 1.3 0 0 1 2.1 1.4L12 16.5Zm0 0-7.5-2.6a1.2 1.2 0 0 0-.6 2.3L12 16.5Zm0 0 7.5-2.6a1.2 1.2 0 0 1 .6 2.3L12 16.5Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'kodo':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-kodo"
        >
          <path
            d="M5.5 14.5a3.5 3.5 0 0 1 .6-6.95A5.4 5.4 0 0 1 16.4 6.8a4 4 0 0 1 2.1 7.7H5.5Z"
            fill="currentColor"
            fillOpacity="0.18"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 17.5h7m-5 2.5h3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'b2':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-b2"
        >
          <path
            d="M12.6 3.5c.6 3.1-1.9 4.7-1.9 7.2 0 1.2.8 2 1.8 2 1.3 0 2.2-1.1 2.3-2.6 2.1 1.5 3.2 3.7 3.2 5.9A6 6 0 0 1 6 16c0-3.7 2.8-6.4 4.4-8.4.8-1 1.5-2.4 2.2-4.1Z"
            fill="currentColor"
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="provider-brand-svg brand-s3"
        >
          <path
            d="M12 3 4.5 7.3v9.4L12 21l7.5-4.3V7.3L12 3Z"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M4.5 7.3 12 11.6l7.5-4.3M12 11.6V21"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

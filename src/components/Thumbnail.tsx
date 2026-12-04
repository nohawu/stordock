import { t as i18nText } from '../i18n/index';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { storage } from '../lib/storage';
import type { Connection, StorageObject } from '../types';
const cache = new Map<string, string>(),
  pending = new Map<string, Promise<string>>();
let running = 0;
const waiters: (() => void)[] = [];
async function thumbnail(connection: Connection, bucket: string, object: StorageObject) {
  const key = JSON.stringify([
    connection.id,
    connection.provider,
    connection.forcePathStyle,
    connection.accessKeyId,
    connection.endpoint,
    connection.region,
    bucket,
    object.key,
    object.etag,
    object.lastModified,
  ]);
  if (cache.has(key)) {
    const value = cache.get(key)!;
    cache.delete(key);
    cache.set(key, value);
    return value;
  }
  if (pending.has(key)) return pending.get(key)!;
  const job = (async () => {
    if (running >= 4) await new Promise<void>((resolve) => waiters.push(resolve));
    else running++;
    try {
      const result = await storage.feature<{
        content: string;
      }>('object:thumbnail', {
        connectionId: connection.id,
        bucket,
        key: object.key,
      });
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, result.content);
      return result.content;
    } finally {
      const next = waiters.shift();
      if (next) next();
      else running--;
      pending.delete(key);
    }
  })();
  pending.set(key, job);
  return job;
}
export function Thumbnail({
  connection,
  bucket,
  object,
  children,
}: {
  connection: Connection;
  bucket: string;
  object: StorageObject;
  children: ReactNode;
}) {
  const element = useRef<HTMLSpanElement>(null),
    [source, setSource] = useState<string>();
  useEffect(() => {
    setSource(undefined);
    let alive = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void thumbnail(connection, bucket, object)
            .then((value) => {
              if (alive) setSource(value);
            })
            .catch(() => {});
        }
      },
      {
        rootMargin: '160px',
      },
    );
    if (element.current) observer.observe(element.current);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [
    connection.id,
    connection.provider,
    connection.endpoint,
    connection.region,
    connection.forcePathStyle,
    connection.accessKeyId,
    bucket,
    object.key,
    object.etag,
    object.lastModified,
  ]);
  return (
    <span ref={element} className="thumbnail">
      {source ? <img src={source} alt={object.name} loading="lazy" /> : children}
    </span>
  );
}

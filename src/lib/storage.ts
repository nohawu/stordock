import type { StorageBridge } from '../types';

function native() {
  if (!window.ossDesk) throw new Error('请使用 StorDock 桌面客户端连接对象存储服务。');
  return window.ossDesk;
}

export const storage: StorageBridge = {
  onFeatureProgress: (listener) => window.ossDesk?.onFeatureProgress?.(listener) || (() => {}),
  feature: (action, input) => native().feature(action, input),
  connections: () => (window.ossDesk ? window.ossDesk.connections() : Promise.resolve([])),
  saveConnection: (input) => native().saveConnection(input),
  testConnection: (input) => native().testConnection(input),
  removeConnection: (id) => native().removeConnection(id),
  buckets: (id) => native().buckets(id),
  list: (request) => native().list(request),
  preview: (id, bucket, object) => native().preview(id, bucket, object),
  objectInfo: (id, bucket, key) => native().objectInfo(id, bucket, key),
  signedUrl: (id, bucket, key, expires) => native().signedUrl(id, bucket, key, expires),
  pickUpload: (mode) => native().pickUpload(mode),
  upload: (id, bucket, prefix, items, conflict, defaults) =>
    native().upload(id, bucket, prefix, items, conflict, defaults),
  download: (id, bucket, objects) => native().download(id, bucket, objects),
  createFolder: (id, bucket, prefix, name) => native().createFolder(id, bucket, prefix, name),
  prepareOperation: (id, bucket, objects, operation, target) =>
    native().prepareOperation(id, bucket, objects, operation, target),
  executeOperation: (planId) =>
    planId.startsWith('migration-')
      ? native().feature('migration:execute', { planId })
      : native().executeOperation(planId),
  cancelTransfer: (id) => native().cancelTransfer(id),
  pauseTransfer: (id) => native().pauseTransfer(id),
  listTransfers: () => (window.ossDesk ? window.ossDesk.listTransfers() : Promise.resolve([])),
  getTransferConcurrency: () =>
    window.ossDesk ? window.ossDesk.getTransferConcurrency() : Promise.resolve(3),
  setTransferConcurrency: (value) => native().setTransferConcurrency(value),
  revealTransfer: (id) => native().revealTransfer(id),
  retryTransfer: (id) => native().retryTransfer(id),
  clearTransfers: () => (window.ossDesk ? window.ossDesk.clearTransfers() : Promise.resolve()),
  onTransfer: (listener) => window.ossDesk?.onTransfer?.(listener) || (() => {}),
};

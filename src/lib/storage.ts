import type { StorageBridge } from '../types';
import { demo, demoConnection, DEMO_ID, demoFeature } from './demo';
function native() {
  if (!window.ossDesk)
    throw new Error(
      '真实存储连接需要桌面客户端，请运行 npm run desktop。浏览器模式可体验完整演示空间。',
    );
  return window.ossDesk;
}
const isDemo = (id: string) => id === DEMO_ID;
export const storage: StorageBridge = {
  onFeatureProgress: (listener) => window.ossDesk?.onFeatureProgress?.(listener) || (() => {}),
  feature: (action, input) =>
    input?.connectionId === DEMO_ID ||
    (typeof input?.planId === 'string' && input.planId.startsWith('demo-'))
      ? demoFeature(action, input)
      : native().feature(action, input),
  async connections() {
    return [demoConnection, ...(window.ossDesk ? await window.ossDesk.connections() : [])];
  },
  saveConnection: (input) => native().saveConnection(input),
  testConnection: (input) => native().testConnection(input),
  removeConnection: (id) => native().removeConnection(id),
  buckets: (id) => (isDemo(id) ? demo.buckets(id) : native().buckets(id)),
  list: (request) => (isDemo(request.connectionId) ? demo.list(request) : native().list(request)),
  preview: (id, bucket, object) =>
    isDemo(id) ? demo.preview(id, bucket, object) : native().preview(id, bucket, object),
  objectInfo: (id, bucket, key) =>
    isDemo(id) ? demo.objectInfo(id, bucket, key) : native().objectInfo(id, bucket, key),
  signedUrl: (id, bucket, key, expires) => native().signedUrl(id, bucket, key, expires),
  pickUpload: (mode) => native().pickUpload(mode),
  upload: (id, bucket, prefix, items, conflict, defaults) =>
    isDemo(id)
      ? demo.upload(id, bucket, prefix, items, conflict, defaults)
      : native().upload(id, bucket, prefix, items, conflict, defaults),
  download: (id, bucket, objects) =>
    isDemo(id) ? demo.download(id, bucket, objects) : native().download(id, bucket, objects),
  createFolder: (id, bucket, prefix, name) =>
    isDemo(id)
      ? demo.createFolder(id, bucket, prefix, name)
      : native().createFolder(id, bucket, prefix, name),
  prepareOperation: (id, bucket, objects, operation, target) =>
    isDemo(id)
      ? demo.prepareOperation(id, bucket, objects, operation, target)
      : native().prepareOperation(id, bucket, objects, operation, target),
  executeOperation: (planId) =>
    planId.startsWith('demo-')
      ? demo.executeOperation(planId)
      : planId.startsWith('migration-')
        ? native().feature('migration:execute', { planId })
        : native().executeOperation(planId),
  cancelTransfer: (id) =>
    id.startsWith('demo-') ? demo.cancelTransfer(id) : native().cancelTransfer(id),
  pauseTransfer: (id) => native().pauseTransfer(id),
  listTransfers: () => (window.ossDesk ? window.ossDesk.listTransfers() : Promise.resolve([])),
  getTransferConcurrency: () =>
    window.ossDesk ? window.ossDesk.getTransferConcurrency() : Promise.resolve(3),
  setTransferConcurrency: (value) => native().setTransferConcurrency(value),
  revealTransfer: (id) => native().revealTransfer(id),
  retryTransfer: (id) =>
    id.startsWith('demo-') ? demo.retryTransfer(id) : native().retryTransfer(id),
  clearTransfers: async () => {
    await demo.clearTransfers();
    await window.ossDesk?.clearTransfers();
  },
  onTransfer(listener) {
    const offDemo = demo.onTransfer(listener);
    const offNative = window.ossDesk?.onTransfer(listener);
    return () => {
      offDemo();
      offNative?.();
    };
  },
};

const { JsonStore } = require('./settings-store.cjs');
class BatchNotifications {
  constructor(directory, { supported = () => true, focused = () => true, show = () => {} } = {}) {
    this.store = new JsonStore(directory, 'preferences.json');
    this.value = { notifications: true, locale: 'zh-CN', minimizeToTray: false };
    this.supported = supported;
    this.focused = focused;
    this.show = show;
  }
  async load() {
    const saved = await this.store.read({});
    this.value = {
      notifications: saved.notifications !== false,
      locale: saved.locale === 'en-US' ? 'en-US' : 'zh-CN',
      minimizeToTray: saved.minimizeToTray === true,
    };
    return this.public();
  }
  public() {
    return { ...this.value, notificationsSupported: this.supported() };
  }
  async save(input) {
    return this.store.update(async () => {
      if (input.notifications !== undefined && typeof input.notifications !== 'boolean')
        throw new Error('通知设置无效');
      if (input.locale !== undefined && !['zh-CN', 'en-US'].includes(input.locale))
        throw new Error('语言设置无效');
      if (input.minimizeToTray !== undefined && typeof input.minimizeToTray !== 'boolean')
        throw new Error('托盘设置无效');
      const next = {
        ...this.value,
        ...(input.notifications === undefined ? {} : { notifications: input.notifications }),
        ...(input.locale === undefined ? {} : { locale: input.locale }),
        ...(input.minimizeToTray === undefined ? {} : { minimizeToTray: input.minimizeToTray }),
      };
      await this.store.write(next);
      this.value = next;
      return this.public();
    });
  }
  async run(kind, operation) {
    const latest = new Map();
    let failed = false;
    try {
      return await operation((task) => latest.set(task.id, task));
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      const rows = [...latest.values()],
        failures = Math.max(rows.filter((item) => item.status === 'failed').length, failed ? 1 : 0),
        complete = rows.filter((item) => item.status === 'completed').length;
      if (
        this.value.notifications &&
        this.supported() &&
        !this.focused() &&
        (failures ||
          (rows.length &&
            rows.every((item) =>
              ['completed', 'failed', 'cancelled', 'skipped'].includes(item.status),
            )))
      ) {
        const en = this.value.locale === 'en-US',
          label = en
            ? {
                upload: 'Upload',
                download: 'Download',
                sync: 'Sync',
                migration: 'Migration',
                operation: 'Object operation',
                edit: 'Batch edit',
              }[kind]
            : {
                upload: '上传',
                download: '下载',
                sync: '同步',
                migration: '迁移',
                operation: '对象操作',
                edit: '批量修改',
              }[kind];
        try {
          this.show({
            title: en
              ? `${label}${failures ? ' needs attention' : ' finished'}`
              : `${label}${failures ? '存在失败任务' : '已结束'}`,
            body: en
              ? `${complete} completed, ${failures} failed. Open StorDock for details.`
              : `${complete} 项完成，${failures} 项失败。打开 StorDock 查看详情。`,
          });
        } catch {
          /* OS notifications are optional and never change transfer results. */
        }
      }
    }
  }
}
module.exports = { BatchNotifications };

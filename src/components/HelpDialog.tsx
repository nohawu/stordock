import { ShieldCheck } from 'lucide-react';
import { t as i18nText } from '../i18n/index';
import { Modal } from './Modal';

export function HelpDialog({ onClose }: { onClose(): void }) {
  return (
    <Modal
      title={i18nText('帮助与快捷键')}
      subtitle={i18nText('常用操作与键盘快捷键')}
      onClose={onClose}
    >
      <div className="help-list">
        {[
          ['折叠 / 展开侧栏', 'Ctrl / ⌘ B'],
          ['重命名所选对象', 'F2'],
          ['确认删除范围', 'Delete'],
          ['打开右键菜单', 'Shift F10'],
          ['复制 / 剪切对象', 'Ctrl / ⌘ C / X'],
          ['粘贴对象 / 上传剪贴板文件', 'Ctrl / ⌘ V'],
        ].map(([label, key]) => (
          <div key={label}>
            <span>{i18nText(label)}</span>
            <kbd>{key}</kbd>
          </div>
        ))}
        <div>
          <span>{i18nText('快速跳转存储桶')}</span>
          <kbd>Ctrl / ⌘ K</kbd>
        </div>
        <div>
          <span>{i18nText('聚焦文件搜索')}</span>
          <kbd>/</kbd>
        </div>
        <div>
          <span>{i18nText('取消文件选择')}</span>
          <kbd>Esc</kbd>
        </div>
        <div>
          <span>{i18nText('进入文件夹')}</span>
          <span>{i18nText('双击或选中后 Enter')}</span>
        </div>
        <div>
          <span>{i18nText('预览文件')}</span>
          <span>{i18nText('双击文件；Space 切换详情栏')}</span>
        </div>
        <div>
          <span>{i18nText('加选 / 连续选择')}</span>
          <kbd>{i18nText('Ctrl / ⌘ 点击 · Shift 点击')}</kbd>
        </div>
        <div>
          <span>{i18nText('全选已加载项目')}</span>
          <kbd>Ctrl / ⌘ A</kbd>
        </div>
        <div>
          <span>{i18nText('编辑目录路径')}</span>
          <kbd>Ctrl / ⌘ L</kbd>
        </div>
        <div>
          <span>{i18nText('上一级 / 后退 / 前进')}</span>
          <kbd>Alt ↑ / ← / →</kbd>
        </div>
        <div>
          <span>{i18nText('上传文件')}</span>
          <span>{i18nText('拖入列表或点击上传')}</span>
        </div>
      </div>
      <div className="help-note">
        <ShieldCheck size={18} />
        <p>
          {i18nText(
            '真实存储连接请使用桌面客户端。请使用对应服务的受限账号；指定 Bucket 可避免申请列举全部存储桶权限。当前列表筛选仅匹配已加载项目；搜索子目录会按页扫描当前路径下的对象，产生正常的 OSS 请求费用。',
          )}
        </p>
      </div>
      <div className="modal-footer right">
        <button className="button primary" onClick={onClose}>
          {i18nText('知道了')}
        </button>
      </div>
    </Modal>
  );
}

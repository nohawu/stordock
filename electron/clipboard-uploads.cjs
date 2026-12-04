const fs = require('node:fs/promises');
const path = require('node:path');
class ClipboardUploads {
  constructor(temp, grants) {
    this.temp = temp;
    this.grants = grants;
    this.files = new Set();
  }
  async stage(input) {
    if (
      !(input?.content instanceof ArrayBuffer) ||
      !input.content.byteLength ||
      input.content.byteLength > 20 * 1024 * 1024
    )
      throw new Error('剪贴板图片须为 1 字节至 20 MB');
    const data = Buffer.from(input.content);
    const formats = {
      'image/png': ['png', data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
      'image/jpeg': ['jpg', data[0] === 255 && data[1] === 216 && data[2] === 255],
      'image/webp': [
        'webp',
        data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
      ],
      'image/gif': ['gif', /^GIF8[79]a$/.test(data.toString('ascii', 0, 6))],
    };
    const format = formats[input.mime];
    if (!format?.[1]) throw new Error('仅支持 PNG、JPEG、WebP 或 GIF 剪贴板图片');
    if (this.files.size >= 100) throw new Error('待处理剪贴板图片过多，请先上传或取消');
    const directory = await fs.mkdtemp(path.join(this.temp, 'stordock-clipboard-'));
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const name = `clipboard-${stamp}.${format[0]}`;
    const file = path.join(directory, name);
    try {
      await fs.writeFile(file, data, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      await fs.rmdir(directory).catch(() => {});
      throw error;
    }
    this.files.add(file);
    this.grants.add(file);
    return { name, path: file };
  }
  restore(file) {
    // Only the main process calls this for persisted transfer descriptors.
    if (
      typeof file === 'string' &&
      path.dirname(path.dirname(file)) === this.temp &&
      /^stordock-clipboard-[A-Za-z0-9]+$/.test(path.basename(path.dirname(file))) &&
      /^clipboard-\d{8}-\d{6}\.(png|jpg|webp|gif)$/.test(path.basename(file))
    )
      this.files.add(file);
  }
  async remove(file) {
    if (!this.files.has(file)) return;
    const directory = path.dirname(file);
    const stat = await fs.lstat(directory).catch(() => undefined);
    if (stat?.isSymbolicLink()) throw new Error('剪贴板临时目录不能为符号链接');
    await fs.unlink(file).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    await fs.rmdir(directory).catch(() => {});
    this.files.delete(file);
    this.grants.delete(file);
  }
  async discard(paths) {
    if (!Array.isArray(paths) || paths.length > 100) throw new Error('剪贴板清理参数无效');
    for (const file of paths) if (this.grants.has(file)) await this.remove(file);
  }
}
module.exports = { ClipboardUploads };

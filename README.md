# StorDock

一个简洁、高效、安全优先的跨平台对象存储桌面客户端（Windows / macOS / Linux），帮助开发者与运维团队在同一工作区高效管理 **阿里云 OSS** 与 **S3 兼容对象存储**。

凭据由操作系统原生安全存储加密保护，所有存储请求在桌面主进程隔离执行，无需为 Bucket 配置浏览器 CORS。

![StorDock 浅色工作区](docs/workspace.png)

![StorDock 深色工作区](docs/workspace-dark.png)

## 核心特性

- **多云统一接入**：提供「云厂商」与「自定义」双模式接入，内置 **阿里云 OSS、AWS S3、Cloudflare R2、腾讯云 COS、华为云 OBS、七牛云 Kodo、Backblaze B2、MinIO / RustFS** 品牌预设，支持 STS 临时凭据及自动刷新、AWS CLI / `ossutil` 配置一键导入、连接环境色与加密备份导入导出。
- **可复用代理档案与企业网络**：在「设置 → 网络设置」中维护可复用的 HTTP / HTTPS / SOCKS5 代理档案（支持连通性测试），新建连接默认直连，按需为单个连接选用代理档案；支持全局系统代理与自定义 PEM CA 证书。
- **高效桌面工作区**：多标签独立状态管理、可拖拽双栏分屏（支持跨桶拖放复制/移动）、万级大目录虚拟滚动、收藏路径与 `Ctrl / Cmd + K` 快速跳转、列表/网格切换与自定义显示列。
- **精准搜索与筛选**：支持当前列表即时筛选、按前缀快速定位、子目录与全 Bucket 递归搜索，以及文件大小、修改时间、存储类型与扩展名多维高级筛选。
- **富媒体预览与在线编辑**：内置图片灯箱（缩放、旋转、缩略图）、零依赖多语言语法高亮与阅读器内 `Ctrl / Cmd + F` 查找、Markdown 安全渲染、CSV 表格、JSON 格式化、UTF-8 文本在线编辑、大日志头尾分段预览、远端 ZIP 压缩包在线目录预览、本地 PDF 渲染及音视频流式播放。
- **可靠传输与目录同步**：并发传输队列（1–8 路可调）、分片断点续传与重启恢复、同名冲突保护、剪贴板文件/截图直传、本地与远端双向增量同步（支持保存常用同步方案）、系统托盘驻留、活跃传输关闭防误关与后台通知。
- **对象与存储桶管理**：跨桶/跨连接批量复制与移动、批量修改 HTTP 属性/元数据/标签/存储类型、历史版本恢复、归档解冻、限时签名下载/上传链接与本地二维码；支持存储桶新建、概览、ACL、CORS、版本控制、防盗链、生命周期查看与未完成分片清理。
- **跨平台原生体验**：单实例锁防多开、窗口位置与尺寸记忆、简体中文 / English 双语及浅色、深色、跟随系统主题。

## 支持的对象存储

| 类型               | 支持服务                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| 云厂商（内置预设） | 阿里云 OSS、AWS S3、Cloudflare R2、腾讯云 COS、华为云 OBS、七牛云 Kodo、Backblaze B2、MinIO / RustFS |
| 自定义             | 任意 S3 兼容对象存储服务（支持自定义端口、反向代理路径、Path-style / 虚拟主机）                      |

## 下载安装

前往 [GitHub Releases](https://github.com/nohawu/stordock/releases) 下载对应平台最新安装包：

- **Windows (x64)**：`StorDock-Setup-<version>-x64.exe`（安装版，支持应用内检查更新）或 `StorDock-Portable-<version>-x64.exe`（便携版）
- **macOS**：`StorDock-<version>-arm64.dmg` / `.zip`
- **Linux**：`StorDock-<version>-x86_64.AppImage` / `.deb`

## 本地开发与构建

环境要求：Node.js **22.13+**（推荐 24 LTS）与 npm。

```bash
npm install
npm run desktop       # 启动桌面客户端开发环境
```

### 常用快捷键

| 快捷键                   | 功能                                           |
| ------------------------ | ---------------------------------------------- |
| `Ctrl / Cmd + K`         | 快速跳转连接、存储桶、收藏路径与全局命令       |
| `Ctrl / Cmd + B`         | 折叠 / 展开左侧连接栏                          |
| `Ctrl / Cmd + L`         | 编辑当前目录路径                               |
| `/`                      | 聚焦文件搜索框（按 `Enter` 执行全桶/范围搜索） |
| `Alt + ↑ / ← / →`        | 返回上一级 / 后退 / 前进                       |
| `Ctrl / Cmd + C / X / V` | 复制 / 剪切对象，或粘贴本地文件与截图上传      |
| `Space` / `Enter`        | 切换详情面板 / 打开文件或文件夹                |
| `F2` / `Delete`          | 重命名 / 删除（带范围确认）                    |

### 本地打包与测试

```bash
npm run pack                      # 构建本机免安装运行目录至 release/
npm run dist -- --publish never   # 构建当前平台分发包至 release/
npm run build                     # TypeScript 检查与前端生产构建
npm test                          # 单元测试
npm run test:e2e                  # Playwright 端到端测试
npm run test:desktop              # Electron 桌面端集成冒烟测试
```

### 自动化发布与分发

仓库已配置 GitHub Actions 三端自动发布流水线（[release.yml](.github/workflows/release.yml)）：

1. 更新 `package.json` 版本号并提交推送至 `main`。
2. 创建并推送版本标签（例如 `git tag -a v1.0.0 -m "Release v1.0.0" && git push origin v1.0.0`）。
3. GitHub Actions 自动并行构建 Windows、macOS、Linux 安装包与更新清单（`latest*.yml`、`.blockmap`、`SHA256SUMS.txt`），并自动创建 GitHub Release 供用户下载与应用内更新。

## 技术栈

Electron · React 19 · TypeScript · Vite · `@aws-sdk/client-s3` · `ali-oss`

# StorDock UI 与功能演进细化方案

本文档基于 StorDock `v0.2.0` 现有代码基线，面向 **阿里云 OSS** 与 **S3 兼容服务** 的高频桌面使用场景，给出分阶段、可落地的 UI 交互改进与功能扩展技术方案。

实施进度（2026-12-03）：**Phase 0 / v0.3.0**、**Phase 1 / v0.4.0**、**Phase 2 P1 / v0.5.0** 与 **Phase 2 P2 / v0.6.0（不含限速）**已实现。P2 完成同步方案持久化、共享队列并发同步、可选单分片 MD5 比较、HTTP(S)/SOCKS5 与系统代理、自定义 PEM CA、后台批量任务通知和中英文切换。按用户要求取消传输限速；可选镜像删除仍未实现。原有全桶目录／文件搜索保留，生命周期仍只读。使用、权限及限制见 [README](../README.md#060-phase-2-p2同步方案企业网络通知与中英文)。

---

## 1. 设计原则与架构约束

所有新增与改造必须延续项目既有工程纪律：

1. **安全边界不可破坏**
   - 所有云端凭据、Token、代理密码均保留在 Electron 主进程，通过 `safeStorage` 异步加密持久化，渲染进程仅接收 `publicConnection` 脱敏字段（[electron/core.cjs](../electron/core.cjs)）。
   - 渲染进程保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，所有主进程能力通过白名单 IPC（[electron/preload.cjs](../electron/preload.cjs)）与 `trusted(event)` 来源校验暴露（[electron/main.cjs](../electron/main.cjs)）。
   - 破坏性操作（删除 Bucket、清理未完成分片、镜像同步删除、覆盖写入、批量修改属性）必须采用「先统计/预览计划（Plan）→ 明确确认 → 带条件校验执行」两段式流程。
2. **双提供方契约一致**
   - 新能力尽量在 `AliyunProvider`（[electron/oss.cjs](../electron/oss.cjs)）与 `S3Provider`（[electron/s3.cjs](../electron/s3.cjs)）及 [electron/advanced.cjs](../electron/advanced.cjs) 保持统一语义；若某个 S3 兼容服务不支持特定 API，应返回清晰的中文友好提示（`friendlyError`），不做静默降级。
3. **扩展入口收口**
   - 优先通过现有 `feature:invoke` 通道（[electron/features.cjs](../electron/features.cjs)）扩展新动作，保持 `window.ossDesk` 接口简洁。
4. **视觉与演示模式兼容**
   - 保持 DBX 风格的克制黑白灰工作区密度与高信息效率；不引入破坏主题一致性的重型 UI 框架。
   - 浏览器演示模式（[src/lib/demo.ts](../src/lib/demo.ts)）对纯前端 UI 能力完整支持，对依赖真实云端或本机系统的能力给出清晰降级提示。

---

## 2. 迭代规划总览

| 阶段        | 目标版本 | 核心定位                  | 关键交付                                                                                                                                      |
| ----------- | -------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 0** | `v0.3.0` | **体验修补与高频效率**    | 审阅缺陷修复、可拖拽三栏、收藏状态、KV 属性编辑、剪贴板粘贴上传、传输批量控制、CDN 域名与快捷复制、跟随系统主题                               |
| **Phase 1** | `v0.4.0` | **核心 OSS 管理与富预览** | Bucket 级管理（建/删/CORS/ACL/版本/生命周期）、未完成分片清理、主流云厂商预设、图片灯箱/缩略图、PDF/音视频/大日志预览、文本在线编辑、分享增强 |
| **Phase 2** | `v0.5.0` | **重度生产力与企业场景**  | 同桶多标签与双栏分屏、虚拟滚动、批量改属性/存储类型、文件夹大小统计、Prefix 快搜与高级筛选、同步方案持久化与并发同步、代理/CA/限速/i18n       |

---

## 3. Phase 0（v0.3.0）：体验修补与高频效率

### 3.1 现有审阅缺陷修复（P0）

| 编号     | 问题现状                                                                                              | 改造方案                                                                                                                                                                                                                     | 涉及文件                                                                                                                                            |
| -------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FIX-01` | `objectType()` 将所有未识别后缀默认返回 `'text'`，导致 `.exe/.dmg/.bin/.mp3` 出现在「文档」筛选结果中 | 细分类型：`image` / `video` / `audio` / `archive` / `pdf` / `code` / `text`（显式白名单）/ `other`；「文档」筛选仅匹配 `['text', 'code', 'pdf']`，图标映射新增 `FileAudio` 与默认 `File`                                     | [src/lib/objects.ts](../src/lib/objects.ts), [src/components/ObjectIcon.tsx](../src/components/ObjectIcon.tsx), [src/App.tsx](../src/App.tsx)       |
| `FIX-02` | 快速跳转（`Ctrl/⌘ + K`）仅遍历 `bucketMap[c.id]`，未在侧栏展开过的连接搜不到桶，且搜不到收藏路径      | 打开命令面板时触发已保存但未加载 Bucket 的连接按需拉取（带加载态），并合并检索 `bookmarks` 与常用快捷命令（新建连接、切换主题、打开传输中心）                                                                                | [src/App.tsx](../src/App.tsx)                                                                                                                       |
| `FIX-03` | 路径工具栏「新建文件夹」与「上传文件夹」共用 `FolderPlus` 图标，易误触                                | 「上传文件夹」换用 `FolderUp` 图标（或将「上传文件/上传文件夹」整合为带下拉菜单的组合上传按钮）                                                                                                                              | [src/App.tsx](../src/App.tsx)                                                                                                                       |
| `FIX-04` | 存储类型中文映射不全，S3 类型与阿里云 `DeepColdArchive` 直接显示英文                                  | 抽取统一 `storageClassLabel()` 工具函数，完整覆盖 OSS（`Standard`/`IA`/`Archive`/`ColdArchive`/`DeepColdArchive`）与 S3（`STANDARD`/`STANDARD_IA`/`ONEZONE_IA`/`INTELLIGENT_TIERING`/`GLACIER`/`GLACIER_IR`/`DEEP_ARCHIVE`） | [src/lib/objects.ts](../src/lib/objects.ts), [src/App.tsx](../src/App.tsx), [src/components/ObjectDetails.tsx](../src/components/ObjectDetails.tsx) |
| `FIX-05` | 帮助弹窗漏写已实现的 `F2`、`Delete`、`Shift + F10` 快捷键                                             | 补全快捷键列表，并随新快捷键（如 `Ctrl/⌘ + B`、`Ctrl/⌘ + V`）同步维护                                                                                                                                                        | [src/App.tsx](../src/App.tsx)                                                                                                                       |

### 3.2 三栏可拖拽调宽 & 侧栏折叠（P0）

- **交互设计**
  - 在 `.sidebar` 右边缘和 `.inspector` 左边缘增加 4px 宽透明热区（hover 高亮 2px 主题色分割线），支持 Pointer Capture 拖拽调宽。
  - 宽度约束：左侧栏 `180px – 420px`（默认 `248px`），右侧详情栏 `260px – 560px`（默认 `300px`）；双击分割线恢复默认宽度。
  - 顶栏增加「折叠/展开侧栏」图标按钮，支持快捷键 `Ctrl/⌘ + B`。
- **持久化**
  - 存入 `localStorage`（如 `stordock-layout-prefs-v1`：`{ sidebarWidth, inspectorWidth, sidebarCollapsed }`），窗口缩放时保证主文件区域最小宽度不小于 `420px`。
- **涉及文件**：[src/App.tsx](../src/App.tsx)、[src/styles.css](../src/styles.css)。

### 3.3 收藏星标双向切换 & 传输中心批量控制（P0）

- **收藏星标**
  - 计算 `isCurrentBookmarked`；已收藏时 `<Star fill="currentColor" />` 高亮，title 显示「取消收藏当前路径」，再次点击直接移除收藏并弹出提示。
- **传输中心增强**
  - 顶部操作区新增：**全部暂停**、**全部继续**、**重试所有失败项**，以及按文件名/Bucket 关键字过滤任务的搜索框。
  - 顶部主导航「传输中心」在 `failed > 0` 时展示红色错误计数徽标（与运行中计数并列或区分样式），避免后台失败被忽略。
  - 后端 [electron/tasks.cjs](../electron/tasks.cjs) 与 [electron/features.cjs](../electron/features.cjs) 新增批量动作：`transfers:pause-all`、`transfers:resume-all`、`transfers:retry-failed`，避免前端循环发几十次 IPC。
- **涉及文件**：[src/App.tsx](../src/App.tsx)、[src/components/Transfers.tsx](../src/components/Transfers.tsx)、[electron/tasks.cjs](../electron/tasks.cjs)、[electron/features.cjs](../electron/features.cjs)。

### 3.4 元数据与标签可视化 KV 编辑器（P0）

- **改造目标**：替换 [src/components/ObjectToolsDialog.tsx](../src/components/ObjectToolsDialog.tsx) 中纯 JSON 文本框的默认交互。
- **UI 设计**
  - 抽离通用组件 `src/components/KeyValueEditor.tsx`：支持行级新增、删除、实时字符校验（对齐 [electron/advanced.cjs](../electron/advanced.cjs#L40-L50) 的 ASCII/键名/数量限制）与重复键高亮提醒。
  - 右上角提供「表单模式 / JSON 模式」切换，满足批量粘贴 JSON 的进阶用户。
  - `Content-Type` 与 `Cache-Control` 字段通过 `<datalist>` 提供常用预设（如 `public, max-age=31536000, immutable`、`no-cache`、`application/json; charset=utf-8`）。

### 3.5 剪贴板粘贴上传 & 客户端内复制/剪切/粘贴（P1）

- **剪贴板粘贴上传（`Ctrl/⌘ + V`）**
  - 当焦点位于文件列表工作区且不在输入框内时，监听 `paste` 事件。
  - 若剪贴板包含本地文件（`clipboardData.files`），复用现有 `stageUpload()` 弹出 [UploadDialog.tsx](../src/components/UploadDialog.tsx)。
  - 若剪贴板为纯截图位图（`image/png` 等无磁盘路径的 `File`）：
    - 演示模式直接走浏览器 `File` 上传。
    - 桌面端新增 `feature:invoke` 动作 `files:stage-clipboard`（限制单次 <= 20 MB，按 `clipboard-YYYYMMDD-HHmmss.png` 写入 `app.getPath('temp')` 临时文件并登记 `uploadGrants`，上传结束或取消后清理临时文件），从而复用完整的分片上传、队列与冲突策略。
- **对象内复制 / 剪切 / 粘贴**
  - 在工作区内存中维护 `objectClipboard: { mode: 'copy' | 'move', connectionId, bucket, objects }`。
  - 列表内按 `Ctrl/⌘ + C` / `Ctrl/⌘ + X` 记录源对象并 Toast 提示，导航到目标目录（支持同桶或跨桶/跨连接）按 `Ctrl/⌘ + V`，自动预填目标路径并打开 [OperationDialog.tsx](../src/components/OperationDialog.tsx) 走「统计范围 → 确认执行」，保证安全性不打折。

### 3.6 连接环境标识 & 自定义访问域名（CNAME / CDN）（P1）

- **数据模型扩展**
  - `Connection` 新增可选非敏感元数据字段：
    - `color?: 'default' | 'red' | 'amber' | 'green' | 'blue' | 'purple'`（或 `environment?: 'prod' | 'staging' | 'dev'`）
    - `customDomain?: string`（仅允许合法 `https://` 或显式 `allowInsecure` 下的 `http://` 域名，支持自定义基础路径）
    - `bucketDomains?: Record<string, string>`（按 Bucket 绑定的自定义域名，优先级高于连接级 `customDomain`）
  - 以上字段无密钥，存入 `connections.json` 的 `metadata` 并在 `publicConnection` 中透传，连接导入导出同步兼容。
- **UI 与地址生成**
  - [src/lib/addresses.ts](../src/lib/addresses.ts) 增加 `customUrl` 计算（自动拼接并编码 Key）；[ObjectDetails.tsx](../src/components/ObjectDetails.tsx) 展示「CDN / 自定义链接」并提供一键复制：
    - 原始链接 / 自定义域名链接
    - Markdown 图片/文件语法：`![name](url)` 或 `[name](url)`
    - HTML `<img src="url" alt="name" />`
  - 多选对象右键菜单新增「批量复制链接（HTTP / 自定义域名 / OSS·S3 URI / Markdown）」。
  - 侧栏连接项、标签页与路径栏根据环境色显示 6px 色点或细微环境徽标（如 `生产`）。

### 3.7 跟随系统外观主题（P1）

- 主题状态由 `'light' | 'dark'` 扩展为 `'light' | 'dark' | 'system'`。
- `'system'` 时监听 `window.matchMedia('(prefers-color-scheme: dark)')`，同步更新 `document.documentElement.dataset.theme` 并调用 `window.ossDesk.setAppearance('system' | 'light' | 'dark')`（同步 `nativeTheme.themeSource` 与 Windows TitleBarOverlay 颜色）。

---

## 4. Phase 1（v0.4.0）：核心 OSS 管理能力与富预览

### 4.1 Bucket 级管理（P0）

新增组件 `src/components/BucketDialog.tsx`（新建 Bucket）与 `src/components/BucketSettingsDialog.tsx`（管理 Bucket），入口位于侧栏连接右键/更多菜单（新建存储桶）与 Bucket 节点更多菜单（存储桶设置 / 删除存储桶）。

- **功能清单与双提供方映射**

| 能力                          | 阿里云 OSS (`ali-oss`)                                                            | S3 兼容 (`@aws-sdk/client-s3`)                              | IPC Action (`feature:invoke`) |
| ----------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------- |
| 新建 Bucket                   | `putBucket(name, { storageClass, acl })`                                          | `CreateBucketCommand` + `PutBucketAclCommand`（可选）       | `bucket:create`               |
| 删除 Bucket                   | `deleteBucket(name)`（先检查是否为空，需输入 Bucket 名确认）                      | `DeleteBucketCommand`                                       | `bucket:delete`               |
| Bucket 概览                   | `getBucketInfo(name)` + `getBucketStat(name)`（容量、对象数、创建时间、冗余类型） | `HeadBucketCommand` + 位置/版本信息（不支持容量接口时提示） | `bucket:info`                 |
| 读写权限 ACL                  | `getBucketACL` / `putBucketACL`                                                   | `GetBucketAcl` / `PutBucketAcl`                             | `bucket:acl`                  |
| CORS 跨域规则                 | `getBucketCORS` / `putBucketCORS` / `deleteBucketCORS`                            | `GetBucketCors` / `PutBucketCors` / `DeleteBucketCors`      | `bucket:cors`                 |
| 版本控制状态                  | `getBucketVersioning` / `putBucketVersioning`                                     | `GetBucketVersioning` / `PutBucketVersioning`               | `bucket:versioning`           |
| 生命周期规则（只读/基础编辑） | `getBucketLifecycle` / `putBucketLifecycle`                                       | `GetBucketLifecycleConfiguration`                           | `bucket:lifecycle`            |
| 防盗链 Referer（OSS 专属）    | `getBucketReferer` / `putBucketReferer`                                           | 提示仅阿里云 OSS 支持                                       | `bucket:referer`              |

- **安全确认**：删除 Bucket 必须二次校验用户输入完整 Bucket 名称；修改 ACL 为公共读/公共读写时展示醒目安全提示。

### 4.2 未完成分片上传（Multipart Uploads）管理（P0）

- **场景痛点**：异常断网、外部客户端中断或服务端残留的未完成分片会持续产生存储费用。
- **实现方案**
  - 入口：Bucket 设置弹窗新增「未完成分片」标签页，或路径工具栏更多菜单进入。
  - 后端动作：
    - `bucket:list-uploads`：OSS 调用 `listUploads`；S3 调用 `ListMultipartUploadsCommand`（分页加载，每页 200 条，展示 Key、UploadId、发起时间）。
    - `bucket:abort-uploads`：批量调用 `abortMultipartUpload` / `AbortMultipartUploadCommand`，执行前弹出确认框（提示避免清理正在进行的上传任务），结果汇总反馈。
  - 与本地 `taskManager` 联动：若某 `uploadId` 正被本地「传输中」或「已暂停」任务持有，UI 标记「本地任务使用中」并默认取消勾选，防止误中止自己的断点续传任务。

### 4.3 主流 S3 兼容服务商预设 & 本机配置导入（P0）

- **服务商预设模板**
  - 在 `src/lib/presets.ts` 维护预设配置表，[ConnectionDialog.tsx](../src/components/ConnectionDialog.tsx) 在选择「S3 兼容」后展示快捷芯片（Preset Chips）：
    - **AWS S3**（虚拟主机、`https://s3.{region}.amazonaws.com`、常用 Region 列表）
    - **Cloudflare R2**（Path-style、`https://<account_id>.r2.cloudflarestorage.com`、Region `auto`）
    - **MinIO / RustFS（自建）**（Path-style、`http://127.0.0.1:9000`、Region `us-east-1`）
    - **腾讯云 COS（S3 兼容）**（虚拟主机、`https://cos.{region}.myqcloud.com`）
    - **华为云 OBS（S3 兼容）**（虚拟主机、`https://obs.{region}.myhuaweicloud.com`）
    - **七牛云 Kodo（S3 兼容）**（Path-style、`https://s3.{region}.qiniucs.com`）
    - **Backblaze B2**（Path-style、`https://s3.{region}.backblazeb2.com`）
  - 选中预设仅自动填充默认值与占位提示，所有字段仍可自由修改。
- **本机 CLI 配置导入**
  - 在 [ConnectionToolsDialog.tsx](../src/components/ConnectionToolsDialog.tsx) 增加「从本机 CLI 配置导入」（桌面端专属）：
  - 主进程新增 `connections:detect-cli`（只读用户显式选择或确认的 `~/.aws/credentials` + `~/.aws/config`、`~/.ossutilconfig`），仅向渲染进程返回 Profile 名称、Region、Endpoint 等脱敏预览；用户勾选确认后由主进程直接读取密钥并调用 `vault.save` 加密入库，密钥全程不经过渲染进程。

### 4.4 富媒体预览、大日志预览与文本在线编辑（P1）

- **图片预览增强**
  - 预览容器添加 CSS 棋盘格背景（亮/暗主题自适应），展示自然宽高 `naturalWidth × naturalHeight`。
  - 新增 `src/components/Lightbox.tsx`：点击预览图弹出全屏灯箱，支持滚轮缩放、1:1 / 适应窗口切换、旋转、下载以及 `← / →` 切换当前列表中的上下张图片。
  - **网格视图真实缩略图**：新增受限 IPC `storage:thumbnail`（仅桌面真实连接，限制并发 4 路、单张上限 2 MB、主进程/渲染进程 LRU 缓存 100 张；阿里云 OSS 优先附加 `x-oss-process=image/resize,w_240,limit_1` 失败时回退原图小文件拉取），配合 `IntersectionObserver` 懒加载。
- **PDF / 音频 / 视频流式预览**
  - 新增 IPC `storage:preview-url`（生成短期 5 分钟只读签名 URL，或针对需要代理/自定义头的情况通过主进程本地受限 `ossdesk-media://` 流式桥接），用于：
    - `<video controls preload="metadata">`（`.mp4/.webm/.mov`）
    - `<audio controls preload="metadata">`（`.mp3/.wav/.ogg/.flac/.m4a`）
    - PDF 预览（受限 `<iframe sandbox>` 或轻量化 PDF 渲染，禁止脚本执行与导航逃逸）。
- **文本识别与大日志 Head / Tail 预览**
  - 扩展 [electron/oss.cjs](../electron/oss.cjs#L22-L42) `TEXT_EXT` 白名单（补全 `.py/.go/.rs/.java/.kt/.c/.cpp/.h/.vue/.svelte/.rb/.php/.swift/.scala/.dockerfile/.gitignore/.conf/.properties/.graphql/.proto/.tf/.hcl`），并对无后缀或未知后缀但 `head` 的 `Content-Type` 匹配 `^text/|application/(json|xml|javascript|x-yaml|toml)` 的对象允许预览。
  - 当文本文件超过 1 MB 时，返回 `kind: 'large-text'`，前端提供「预览开头 64 KB」与「预览末尾 64 KB（Tail）」按钮，主进程通过 `Range: bytes=0-65535` 与 `Range: bytes=${size - 65536}-${size - 1}` 读取，极速排查线上大日志。
- **Markdown / CSV 视图与在线文本编辑**
  - `.md` 支持「源码 / 渲染」切换（严格使用无 XSS 的白名单渲染器，禁用原始 HTML 与 `javascript:` 链接）；`.csv` 支持表格化预览（前 200 行）。
  - 小文本文件（<= 1 MB，UTF-8）在放大预览弹窗中提供「编辑」模式：保存时通过 `feature:invoke` 的 `object:save-text` 执行带原 `ETag` 校验的条件写入（S3 使用 `If-Match`，OSS 先比对 `head().etag` 再 `put` 并保留原 `Content-Type` 与元数据），若远端已被他人修改则阻止覆盖并提示刷新。

### 4.5 分享与对象 ACL 增强（P1）

- **分享弹窗（[ShareDialog.tsx](../src/components/ShareDialog.tsx)）升级**
  - 有效期支持自定义数值 + 单位（分钟/小时/天，校验在 60 秒 ~ 7 天内）。
  - 可选参数：「强制浏览器下载（`response-content-disposition=attachment`）」、自定义下载文件名。
  - 生成链接后内联渲染 **SVG 二维码**（纯本地轻量生成，无外网请求）。
  - 新增「临时上传链接（PUT 预签名）」模式：允许指定目标路径与可选 `Content-Type`，生成一次性/短期上传 URL 及 `curl -X PUT` 示例命令。
- **对象 ACL 管理**
  - 在 [ObjectToolsDialog.tsx](../src/components/ObjectToolsDialog.tsx) 的「属性」页或独立「权限」页增加对象 ACL 读取与设置（OSS：`getACL`/`putACL`；S3：`GetObjectAcl`/`PutObjectAcl`），显示当前继承/私有/公共读状态。

---

## 5. Phase 2（v0.5.0）：重度生产力与企业级场景

### 5.1 多标签解耦与双栏分屏工作区（P1）

- **多标签升级**
  - `WorkspaceTab.id` 改为 `crypto.randomUUID()`，允许同一连接同一 Bucket 打开多个独立目录标签；[src/lib/workspace.ts](../src/lib/workspace.ts) 做 `v1 -> v2` 向前兼容迁移。
  - 标签显示格式：根目录显示 `bucket`，子目录显示 `bucket / 末级目录`，tooltip 展示完整 `连接名 · bucket/prefix`。
  - 支持标签右键菜单（复制标签、关闭其他标签、关闭右侧标签）以及标签栏 `+` 按钮快速选择 Bucket 新开标签。
- **双栏分屏（Split View）**
  - 顶栏增加「分屏视图」开关，将主工作区拆分为左/右两个独立面板（各自持有独立的 `activeTabId`、导航与选中态）。
  - 支持从一个面板拖拽选中对象直接投放至另一个面板的目录区域，自动弹出确认框触发同桶或跨连接复制/移动（按住 `Shift` 切换移动）。

### 5.2 虚拟滚动、触底加载与自定义列（P1）

- 引入 `@tanstack/react-virtual` 改造列表视图与网格视图，支持单目录 10,000+ 已加载对象流畅滚动（60fps），并保持键盘方向键滚动跟随、多选框与 Shift 连选行为不变。
- 增加「滚动到底部自动加载下一页」开关（偏好设置可配置，递归搜索模式默认保持手动点击以控费）。
- 表格表头支持列宽拖拽，并提供列显隐配置（默认：名称/大小/存储类型/修改时间；可选：ETag、完整相对路径）。

### 5.3 批量对象管理与文件夹统计（P1）

- **批量修改属性 / 存储类型 / 标签**
  - 多选对象（含文件夹递归展开）后，右键或选区操作栏提供「批量修改属性 / 存储类型 / 标签」。
  - 复用现有两段式 `Plan -> Execute` 流程：先统计受影响对象数，再进入传输任务队列按并发度逐项执行并实时汇报进度（支持取消与重试未完成项）。
- **按需统计文件夹大小**
  - 在文件夹详情面板（[PreviewPanel.tsx](../src/components/PreviewPanel.tsx#L92-L114)）提供「计算文件夹大小」按钮。
  - 主进程新增 `object:folder-stats`（支持 `AbortController` 取消、流式推送已扫描对象数与累计字节数，上限 100,000 对象），结果在本次会话内按 `(connectionId, bucket, prefix, revision)` 短缓存。
- **在线新建空白文本文件**
  - 工具栏与右键空白处新增「新建文件」，输入文件名（可选直接填写初始文本），按禁止覆盖模式创建。
- **上传前可选默认属性**
  - [UploadDialog.tsx](../src/components/UploadDialog.tsx) 增加折叠区「高级上传选项」：可选设置本次上传的存储类型、`Cache-Control`、自定义元数据或 ACL，透传至 `put` / `multipartUpload`。

### 5.4 搜索与高级筛选增强（P1）

- **原生 Prefix 快搜模式**
  - 搜索范围下拉由 2 项扩展为 3 项：`当前列表` / `按前缀定位（快）` / `搜索子目录（扫描）`。
  - 「按前缀定位」直接将输入拼接到 `listV2({ prefix: current.prefix + query, delimiter: '/' })`，毫秒级响应且仅消耗一次列表请求费用。
- **高级筛选条**
  - 在筛选栏右侧增加可展开的筛选弹层：
    - 文件大小区间（如 `> 10 MB`、`> 100 MB`、自定义范围）
    - 修改时间范围（近 24 小时 / 近 7 天 / 近 30 天 / 自定义）
    - 存储类型筛选（标准 / 低频 / 归档 / 冷归档）
    - 扩展名筛选（如 `.log, .gz`）

### 5.5 同步引擎升级（P2）

- **同步方案持久化（Sync Profiles）**
  - 在 `userData/sync-profiles.json` 保存常用同步配置（名称、connectionId、bucket、prefix、localRoot、direction、rules），[SyncDialog.tsx](../src/components/SyncDialog.tsx) 支持一键选择历史方案比较执行。
- **并发同步执行**
  - 改造 [electron/sync.cjs](../electron/sync.cjs#L112-L205) 中的串行 `for` 循环，改为受限并发池并统一纳入 `taskManager` 并发额度，大幅提升多小文件同步速度。
- **校验策略与镜像模式（可选）**
  - 比对策略可选：「大小 + 修改时间（默认，零额外请求）」或「校验 ETag/MD5（单分片对象精确对比）」。
  - 镜像删除模式默认关闭；开启时在差异预览清单中以红色独立区块列出「将删除的文件」，要求用户输入「镜像删除」二次确认，且保留 ETag 前置校验。

### 5.6 企业网络、系统通知与国际化（P2，限速排除）

- **网络代理与自定义 CA**
  - 偏好设置新增「网络设置」：支持系统代理 / 自定义 HTTP(S) / SOCKS5 代理（代理凭据走 `safeStorage` 加密）；支持指定自定义 PEM CA 证书路径（解决企业内网自签名 MinIO/Ceph HTTPS 证书问题，避免粗暴关闭 TLS 校验）。
- **传输带宽限速：已按用户要求排除**，不新增限速器、设置或 IPC。
- **系统桌面通知**
  - 批量上传/下载/同步/迁移任务全部结束或发生失败且窗口处于后台时，发送 Electron `Notification`（可在偏好设置关闭）。
- **国际化（i18n）**
  - 抽取 `src/i18n/` 文案字典（简体中文 `zh-CN` / English `en-US`），支持偏好设置切换语言并持久化。

---

## 6. 核心数据结构与 IPC 契约变更汇总

### 6.1 `src/types.ts` 关键扩展

```ts
// Connection 元数据扩展（Phase 0）
export type ConnectionColor = 'default' | 'red' | 'amber' | 'green' | 'blue' | 'purple';

export type Connection = {
  // ...现有字段
  color?: ConnectionColor;
  customDomain?: string;
  bucketDomains?: Record<string, string>;
};

// Preview 扩展（Phase 1）
export type Preview = {
  kind: 'image' | 'text' | 'large-text' | 'pdf' | 'audio' | 'video' | 'unsupported';
  content?: string;
  url?: string;
  mime?: string;
  size: number;
  range?: { start: number; end: number };
};

// Bucket 管理类型（Phase 1）
export type BucketCorsRule = {
  allowedOrigins: string[];
  allowedMethods: string[];
  allowedHeaders?: string[];
  exposeHeaders?: string[];
  maxAgeSeconds?: number;
};

export type MultipartUploadItem = {
  key: string;
  uploadId: string;
  initiated?: string;
  activeLocal?: boolean;
};
```

### 6.2 `feature:invoke` 新增动作清单

| 阶段       | Action 名称                                                                                | 用途                                                                         |
| ---------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Phase 0    | `transfers:pause-all` / `transfers:resume-all` / `transfers:retry-failed`                  | 传输中心批量控制                                                             |
| Phase 0    | `files:stage-clipboard`                                                                    | 剪贴板图片落地临时文件并授权上传                                             |
| Phase 1    | `bucket:create` / `bucket:delete` / `bucket:info`                                          | Bucket 生命周期与概览                                                        |
| Phase 1    | `bucket:acl` / `bucket:cors` / `bucket:versioning` / `bucket:lifecycle` / `bucket:referer` | Bucket 配置读取与写入                                                        |
| Phase 1    | `bucket:list-uploads` / `bucket:abort-uploads`                                             | 未完成分片查询与清理                                                         |
| Phase 1    | `connections:detect-cli` / `connections:import-cli`                                        | 本机 AWS/OSS CLI 配置安全导入                                                |
| Phase 1    | `object:preview-range` / `object:preview-url` / `object:thumbnail`                         | 大文件分段预览、音视频/PDF 流式预览、缩略图                                  |
| Phase 1    | `object:save-text` / `object:acl` / `object:signed-put-url`                                | 文本在线编辑、对象 ACL、临时上传链接                                         |
| Phase 1    | `bucket:prepare` / `bucket:execute`                                                        | 桶配置及分片清理的预览、条件检查与执行；原动作可携带匹配的 planId 执行       |
| Phase 1    | `object:prepare-text` / `object:prepare-acl` / `object:save-acl`                           | 文本及权限修改的两阶段确认                                                   |
| Phase 1    | `object:signed-url` / `links:open`                                                         | 下载参数签名与受限外部链接打开                                               |
| Phase 2    | `object:folder-stats` / `object:batch-edit`                                                | 文件夹大小统计、批量属性/存储类型/标签修改                                   |
| Phase 2 P1 | `object:prepare-batch` / `object:cancel-batch` / `object:cancel-stats` / `object:new-text` | 主进程保存预览、取消任务、条件新建文本；进度通过受限 `feature:progress` 推送 |
| Phase 2    | `sync:profiles-list` / `sync:profiles-save` / `sync:profiles-delete`                       | 同步方案持久化管理                                                           |
| Phase 2    | `settings:network`                                                                         | 代理/CA 配置（限速已排除）                                                   |

---

## 7. 安全与质量验收清单

每个阶段合入主干前需满足以下验收标准：

1. **安全检查**
   - 所有新增输入参数在主进程做类型、长度、字符集与路径边界校验（`ensureKey`、`validateBucket`、无符号链接穿越）。
   - 自定义域名与预设 Endpoint 严格校验 URL 协议与无注入字符；Markdown 预览禁止执行内联 HTML/脚本；PDF/音视频预览受 CSP 与 sandbox 限制。
   - 本机 CLI 配置导入与代理凭据绝不向渲染进程回传明文 Secret。
2. **自动化测试覆盖**
   - **单元测试（`npm test`）**：覆盖 `objectType` 分类、`storageClassLabel`、自定义域名地址编码、`KeyValueEditor` 校验逻辑、Bucket/Multipart/ACL/TextEdit/BatchEdit 的 S3 本地 HTTP 夹具测试（[tests/s3-fixture.cjs](../tests/s3-fixture.cjs)）与 OSS 模拟测试。
   - **E2E 测试（`npm run test:e2e`）**：覆盖三栏拖拽与折叠、收藏双向切换、KV 编辑器、灯箱预览、同桶多标签、命令面板检索与筛选。
   - **桌面冒烟（`npm run test:desktop`）**：验证真实 Electron IPC、剪贴板上传授权、Bucket/分片管理与同步并发队列。
   - **构建与格式**：`npm run build`、`npm run format:check` 全部通过。
     | Phase 2 P2 | `sync:pick-root` / `sync:cancel` / `settings:pick-ca` / `settings:preferences` | 目录与证书授权、取消剩余同步、语言及通知开关；进度复用 `feature:progress` |

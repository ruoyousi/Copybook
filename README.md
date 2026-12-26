# 字帖生成器 / Copybook

本地优先的汉字练习字帖生成桌面工具，面向小学生、家长、语文老师和书法练习者。
基于 **Tauri 2 + Vue 3 + TypeScript + Tailwind CSS（shadcn 风格组件）+ Rust** 构建，完全离线可用。

在线版（网页）：<https://copy-book.cd-ii.com>

![预览](docs/preview.png)

## 功能

### 两种生成模式

| 模式 | 说明 |
| --- | --- |
| **汉字贴** | 每字重复展示：首格黑色示范字 + 描红格，支持拼音标注，适合日常抄写练习 |
| **汉字笔顺贴** | 按笔顺逐步分解展示，支持笔画序号、笔画名称，单字多页（分解页 → 描红页 → 临摹页 → 空白页） |

### 样式配置

- 格子类型：田字格 / 米字格 / 方格 / 空白格
- 字体大小（50%–95%）、格子大小（10–20mm）、格线颜色、描红颜色与浓度、笔顺颜色
- 每行字数、每页行数、页边距均可自定义；默认 A4 版面（毫米级精确布局）
- 拼音显示（pinyin-pro 离线注音）、笔画序号、笔画名称可独立开关
- 最多一次生成 50 字，自动过滤非汉字字符、去重

### 预览与导出

- **实时预览**：SVG 矢量渲染，所见即打印所得
- **导出 PDF**：Rust 端自研矢量 PDF 生成器 —— 楷体字形轮廓直接转为 PDF 矢量路径（不嵌入字体、文件小、任意缩放不模糊），描红半透明、虚线格线完整还原
- **直接打印**：webview 原生打印（A4 无边距 CSS）

### 本地优先

- 不依赖任何云端服务与联网 API
- 用户配置保存在 localStorage，下次打开自动恢复
- 笔顺数据（9574 字）与笔画名称标注全部内置在应用资源中

## 技术架构

```
┌────────────── 前端 (Vue 3 + Vite) ──────────────┐
│  配置面板（shadcn 风格组件）                       │
│  布局引擎 layout.ts ─→ SVG 渲染 render.ts（预览） │
│  布局引擎 ─→ 绘图指令 export.ts（导出）            │
└──────────────────┬───────────────────────────┘
                   │ Tauri IPC
┌──────────────────▼───────────────────────────┐
│                Rust 后端                       │
│  stroke_data.rs  笔顺/名称数据（内置资源，离线）  │
│  pdf.rs          矢量 PDF 生成器                │
│    · ttf-parser 提取本机楷体字形轮廓              │
│    · 二次曲线 → 三次贝塞尔，字形即 PDF 路径        │
│    · ExtGState 透明度（描红）                    │
└──────────────────────────────────────────────┘
```

## 数据来源与许可

| 数据 | 来源 | 许可 |
| --- | --- | --- |
| 笔顺（笔画轮廓 + 中线，9574 字） | [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data)（源自 Make Me a Hanzi 项目） | ARPHIC 公开许可（见 `src-tauri/resources/HANZI-DATA-LICENSE.txt`） |
| 笔画名称标注（20902 字） | [cnchar / cnchar-order](https://github.com/theajack/cnchar)（MIT，构建期使用） | MIT |

**笔画名称生成管线**：cnchar 权威标注 + 几何消歧（歧义笔画如「横撇/横钩」「卧钩/斜钩」按中线几何特征裁决）+ 生僻字几何启发式兜底。50 个常用字 172 笔的 QA 样本上准确率 100%（见 `scripts/qa-stroke-names.ts`）。

## 开发

```bash
# 安装依赖（Windows 需补装平台原生包）
npm install --registry=https://registry.npmmirror.com
npm install -D @rollup/rollup-win32-x64-msvc @esbuild/win32-x64

# 浏览器调试（笔顺数据使用 54 字精简包，无需 Tauri）
npm run dev

# 桌面应用开发（需 Rust 工具链）
npm run tauri dev

# 构建发布版
npm run tauri build
```

### 数据/QA 脚本

```bash
npm run data:names   # 重新生成笔画名称（需 devDeps 中的 cnchar）
npm run qa:names     # 校验笔画名称准确率
node scripts/gen-dev-fallback.cjs   # 重新生成浏览器调试数据
```

### URL 调试参数

`?mode=strokes&chars=春天&grid=mi` 可直接指定模式、内容与格子类型，便于调试与分享。

## 目录结构

```
src/                  前端（Vue 3）
  lib/layout.ts       布局引擎（A4 分页）
  lib/render.ts       SVG 渲染（预览）
  lib/export.ts       PDF 绘图指令构建
  lib/strokeNames.ts  笔画名称几何识别/消歧
  lib/strokes.ts      笔顺数据加载
  components/ui/      shadcn 风格基础组件
src-tauri/
  src/pdf.rs          矢量 PDF 生成器
  src/stroke_data.rs  笔顺数据命令
  resources/hanzi-data.json  内置数据（轮廓+中线+名称）
scripts/              数据构建与 QA 脚本
```

## 在线部署（Cloudflare Workers）

线上地址：<https://copy-book.cd-ii.com>（备用 <https://copybook.yxming99.workers.dev>）

网页版发布 `pnpm build`（或 `npm run build`）产出的 `dist/`，以 Cloudflare Workers「静态资源」托管，自定义域由 Workers 自动创建 DNS 记录并签发证书。**不要用 Cloudflare Pages 的自定义域**：Pages 需要 Zone.DNS 编辑权限（普通 wrangler OAuth 令牌没有），且同一域名若已挂在 Pages 项目上，Worker 侧不会再生成 DNS。

### 部署配置

项目根目录 `wrangler.toml`：

```toml
name = "copybook"
compatibility_date = "2025-12-01"
workers_dev = true

routes = [
  { pattern = "copy-book.cd-ii.com", custom_domain = true }
]

[assets]
directory = "./dist"
```

两个注意点：

- `routes` 必须写在 `[assets]` 之前，否则会被 TOML 归入 assets 字段并报 `Unexpected fields`；
- 纯静态资源 Worker 不要再写 `main` 入口，只声明 `[assets]`。

### 部署步骤

```bash
# 1. 构建前端产物（网页版不需要 Tauri 打包）
npm install          # 本仓库固定的包管理器见 package-lock.json
npm run build        # 产物输出到 dist/

# 2. 认证（二选一）
npx wrangler login   # 浏览器 OAuth 授权
```

```powershell
# 或者用环境变量（PowerShell）
$env:CLOUDFLARE_API_TOKEN  = "<Cloudflare API token>"
$env:CLOUDFLARE_ACCOUNT_ID = "<account id>"
```

```bash
# 3. 部署（在项目根目录执行）
npx wrangler deploy
```

部署成功会输出 `https://copybook.yxming99.workers.dev` 与 `copy-book.cd-ii.com (custom domain)`。

### 部署后核对

```powershell
Resolve-DnsName copy-book.cd-ii.com -Server 1.1.1.1    # 返回 Cloudflare 代理 A 记录
curl.exe -I https://copy-book.cd-ii.com/                # 200 text/html
curl.exe -I https://copy-book.cd-ii.com/assets/index-<hash>.js  # 200 text/javascript
```

- `/index.html` 会 307 跳转到 `/`，属 Workers 静态资源的正常行为；
- 自定义域刚生效时首次访问可能返回 500，重试即 200（证书 / DNS 传播的瞬时状态）；
- 构建产物文件名带内容 hash，每次重新构建后文件名会变化，属正常；
- 网页版与桌面端共用同一套前端代码，笔顺与字形预览可直接在浏览器渲染；**依赖 Tauri 后端的部分（PDF 导出走 Rust `src/pdf.rs`、字体列表读取系统字体）在网页版不可用**，网页版请用「打印」经由浏览器打印生成 PDF。

## 已知限制

- 笔画名称依赖内置标注 + 几何消歧，生僻字（2761 字）为启发式结果，个别名称可能不精确
- 笔顺数据覆盖 9574 个常用字（hanzi-writer 数据集范围），数据集外的字自动退化为描红样式
- PDF 导出使用 Windows 系统字体（楷体优先），仅支持 Windows

## 许可证

本项目代码采用 [MIT](./LICENSE) 许可证。

内置笔顺数据来自 hanzi-writer-data（源自 Make Me a Hanzi 项目），遵循 ARPHIC 公开许可，许可全文见 [src-tauri/resources/HANZI-DATA-LICENSE.txt](./src-tauri/resources/HANZI-DATA-LICENSE.txt)。


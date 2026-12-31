# 星布谷地工具箱
<img width="3104" height="1344" alt="工具箱标头海报" src="https://github.com/user-attachments/assets/5e5eaa81-b19a-4fec-9219-c8cf985ff3bb" />

《星布谷地》Windows 电脑端与 Android 端只读攻略查询工具：快速搜索攻略、按物品类型聚合格连商店星空码、内置星布谷地 BWiki 图鉴（含可点击筛选的图鉴页）、可置顶的游戏悬浮窗，以及基于 GitHub Releases 的手动确认更新。
<img width="2560" height="1263" alt="悬浮窗效果" src="https://github.com/user-attachments/assets/bfc709ed-f368-4f5d-99be-43d2ea026cef" />

项目仓库：[https://github.com/cookiess214/xbgd-toolbox](https://github.com/cookiess214/xbgd-toolbox)
最新版本下载：[https://github.com/cookiess214/xbgd-toolbox/releases/latest](https://github.com/cookiess214/xbgd-toolbox/releases/latest)

> 本仓库为只读用户端公开发行版，仅面向使用者；随版本发布 Windows x64 桌面安装包（EXE）与 Android 安装包（APK）。

## 一、功能一览

| 功能 | 说明 |
| --- | --- |
| 全站即时搜索 | 按 `/` 聚焦，联合检索攻略、商店条目、星空码、图片、公告与外部站点并高亮命中 |
| 格连商店 | 按物品名聚合同类物品：上方物品类型列表，下方星空码小窗口；点击类型即列出该物品全部店铺星空码，点击星空码一键复制 |
| 星空码显示设置 | 右下角悬浮「筛选」按钮：可设置小窗口默认显示数量（8 / 12 / 20 / 40 / 60 或自定义 1–200）、一键展开/收起当前物品全部星空码、切换类型排序；偏好自动保存 |
| BWiki 图鉴（只读 Wiki 页面系统） | 内嵌式 Wiki 阅读体验：门户分类入口、站内搜索、文章页（目录、信息框、表格、图鉴与图片灯箱、原站内联样式保留）均实时读取自 [星布谷地 BWiki](https://wiki.biligame.com/xbgd/首页) 公开接口，仅只读浏览（无登录、注册、编辑）；无法直接转换的交互式页面可通过「原站窗口」在工具箱内加载 BWiki 原始网页；桌面端与移动端均可正常浏览 |
| 置顶悬浮窗 | `Ctrl+Alt+G` 或顶栏按钮切换；悬浮窗固定在普通窗口与窗口化全屏游戏之上，无边框可拖动、八向调整大小（最小 300×240px）、透明度 40%–100%、记忆位置与尺寸 |
| 攻略库与图集 | 按分类浏览攻略卡片与图文详情；图片图集展示配图与说明 |
| 外部站点 | 按分组直达星光小站等常用工具与社区页面 |
| 站点公告 | 展示来自星光小站的公开公告摘要 |
| 手动确认更新 | 启动后检查 GitHub Releases 新版本并展示更新内容，点击「下载更新」后才下载，下载完成后由你决定是否立即安装并重启 |

## 二、当前版本资源说明

### 2.1 版本 v1.4.4

每次更新都会递增版本号并发布新的 GitHub Release 版本包。

| 资源 | 内容 |
| --- | --- |
| 版本号 | `1.4.4` |
| 发布标签 | `v1.4.4` |
| 安装包 | `xbgd-toolbox-setup-1.4.4.exe` |
| 更新元数据 | `latest.yml`（版本号、安装包文件名、SHA-512、文件大小、发布时间） |
| 安装包大小 | 122,049,149 字节（约 116.40 MiB） |
| 安装包 SHA-512 | `lEYaGV318tVv2oPoYaXAfqSxF3FmcGwT560h1N8wlrC64u8nExgJmo9h0XvBHN00LVGvFdh0XJzLp8eEY4FRsA==` |
| 差量更新索引 | `xbgd-toolbox-setup-1.4.4.exe.blockmap`（129,302 字节） |
| 安卓安装包 | `xbgd-toolbox-android-v1.4.4.apk`（2,024,715 字节，约 1.93 MiB；SHA-256：`cf08e7c1be8654c5fdf5d1dac98cfc88c9241cbfde523b5eb599c2566b423c68`） |
| 适用系统 | Windows 10 / 11 64 位（x64）；Android 7.0（API 24）及以上 |
| 安装方式 | Windows：NSIS 安装程序，可选择安装目录、创建桌面与开始菜单快捷方式；无代码签名，首次运行可能弹出 SmartScreen，选择「更多信息 → 仍要运行」。Android：直接安装 APK |
| 直接下载 | [Windows 安装包](https://github.com/cookiess214/xbgd-toolbox/releases/download/v1.4.4/xbgd-toolbox-setup-1.4.4.exe) · [Android 安装包](https://github.com/cookiess214/xbgd-toolbox/releases/download/v1.4.4/xbgd-toolbox-android-v1.4.4.apk) |

校验安装包（PowerShell）：

```powershell
Get-FileHash -Algorithm SHA512 '.\xbgd-toolbox-setup-1.4.4.exe'
# 输出应与上表 SHA-512 一致
```

`latest.yml` 中的 `url` 与实际上传安装包名一致（均为 ASCII 文件名 `xbgd-toolbox-setup-1.4.4.exe`，避免更新通道编码问题）；Windows 应用显示名与快捷方式名仍为「星布谷地工具箱」。

### 2.2 版本历史

| 版本 | 主要变化 |
| --- | --- |
| `v1.4.4`（当前） | 去除 Windows 原生边框，改用自绘窗口控制（最小化 / 最大化 / 关闭，顶部可拖动与双击最大化）；更新检测改为手动确认：先展示更新内容，点击「下载更新」后才下载，下载完成再由用户决定安装；修复夜间模式问题；将植物 / 生物 / 菜肴 / 家具 / 服饰 / 杂物等交互图鉴及友邻图鉴转为可点击筛选的只读视图，并将友邻档案 / 万象馆 / 万象收藏 / 创想卡集等图标页转为可搜索/按稀有度筛选的图标网格；新增 Android 端 APK 与电脑端同版本发布；Android 适配状态栏安全区|
| `v1.4.0` | 参考 BWiki 原站重绘 UI：BWiki 棕金奶油主题、Wiki 返回按钮、物品图鉴卡片模板（`.xbgd-it` 等）完整样式；门户 / 搜索 / 文章 / 原站窗口统一视觉并适配移动端 |
| `v1.3.0` | 新增只读 Wiki 页面系统：门户、搜索、文章页（目录、图片灯箱、原站内联样式保留）与「原站窗口」回退；桌面端与移动端响应式适配 |
| `v1.2.3` | 完善发布前 / 发布后自动化验证流程并修复 CI 发布顺序：草稿上传完成后再发布、`--publish never` 构建、真实程序启动冒烟与静默安装验证 |
| `v1.2.2` | 首次加入发布自动化验证脚本（`verify-release.mjs`）与 `--smoke-test` 启动冒烟自检，导入发布前后验证工作流 |
| `v1.2.1` | 整理公开发行内容，仅保留用户端功能与面向使用者的文档；修复自动更新运行时依赖打包，确保安装版可正常启动与自动更新 |
| `v1.2.0` | 新增「BWiki 图鉴」分区：内嵌星布谷地 BWiki 原站，完整加载按钮功能、攻略、图鉴与图片资源；默认导航与外部站点新增 BWiki 入口 |
| `v1.1.0` | 取消手机端，仅保留电脑端；新增 GitHub Releases 自动更新；商店界面升级为「同类物品聚合 + 星空码小窗口 + 悬浮筛选按钮」 |
| `v1.0.0` | 初版：攻略库、格连商店静态快照与星空码、置顶悬浮窗、外部站点 |

### 2.3 版本发布规则

- 每次更新都会递增版本号（修复或小改动递增 patch，如 `1.2.0 → 1.2.1`；新功能递增 minor，如 `1.2.0 → 1.3.0`）并发布新的 GitHub Release，不修改已发布的旧版本安装包。
- 推送 `v*` 标签后，`.github/workflows/release.yml` 自动在 `windows-latest` 上构建并发布新的安装包、`latest.yml` 与 blockmap。
- 已安装旧版本的用户启动时读取最新 Release 的 `latest.yml`，比对版本号后自动下载并校验 SHA-512，完成更新。

## 三、安装与使用

1. 从 [Releases](https://github.com/cookiess214/xbgd-toolbox/releases/latest) 下载 `xbgd-toolbox-setup-1.4.4.exe` 并运行安装。
2. 启动「星布谷地工具箱」。顶栏右侧提供：悬浮窗切换、置顶开关、透明度、版本更新、最小化、关闭。
3. **游戏中查攻略**：点击悬浮窗按钮或按 `Ctrl+Alt+G` 切到悬浮窗；按住顶栏拖动，拖到四边或四角调整大小；开启置顶后固定在普通窗口与窗口化全屏游戏之上。系统托盘也可随时切换模式、置顶、透明度或检查更新。
4. **查星空码**：进入「格连商店」，上方选中物品类型，下方小窗口显示该类型全部店铺星空码；点击任意星空码复制。右下角「筛选」按钮可调整默认显示数量或一键展开当前物品全部星空码。
5. **BWiki 图鉴（只读 Wiki 页面系统）**：进入「BWiki 图鉴」进入只读 Wiki 门户，可按分类进入植物、生物、菜肴、家具、服饰、友邻等页面并站内搜索；界面参考原站采用 BWiki 棕金奶油主题（深棕标题栏、奶油纸面、金色徽章与圆角资料卡片），文章页保留原 Wiki 的白纸内容区、蓝色链接、目录盒、信息框与物品图鉴模板，顶部提供「返回」按钮，点击图片可放大查看。页面仅只读浏览，不含登录、注册或编辑；遇到筛选器等无法直接转换的交互内容时，点击「原站窗口」即可在绘制好的窗口内加载 BWiki 原始页面。桌面端与移动端（含网页端窄屏浏览器）均采用响应式布局。
6. **搜索**：在顶栏搜索框输入关键词，使用上下方向键选择结果，回车打开。

> 说明：Windows 下极少数采用「独占全屏」模式的游戏会接管显示层级，任何常规窗口都无法叠加；把游戏切换为「无边框窗口 / 窗口化全屏」即可正常置顶。

## 四、内置自动更新机制

更新由 `electron-updater` 实现，配置源为 `publish: [{ provider: "github", owner: "cookiess214", repo: "xbgd-toolbox" }]`。

- **自动检测**：已打包安装的程序在启动约 3 秒后检查一次 GitHub Releases，此后每 6 小时检查一次；也可点击顶栏「版本更新」或托盘「检查版本更新」手动触发。检测到新版本时**不会自动下载**，更新面板会展示本次更新内容与「在 GitHub 查看完整发布说明」。
- **手动下载**：点击「下载更新」后才开始下载并显示百分比与已下载/总大小；下载完成后校验 `latest.yml` 提供的 SHA-512。
- **安装方式**：下载完成时弹出提示与「立即安装并重启」/「稍后安装」按钮，由你决定安装时机；点击后静默安装（NSIS `/S`）并自动重启到新版本。
- **状态提示**：顶栏更新按钮在新版本可用/下载中/已就绪时显示圆点，托盘菜单同步提示「新版本已就绪 · 点击安装」；网络异常时面板显示错误原因，不影响工具箱正常使用。
- **开发模式**：直接运行源码（`npm start`）时不执行更新检查，面板显示「开发模式：打包安装后启用自动更新」。

## 五、本地开发、构建与测试

网页资源使用原生 ES Modules 与 `fetch`，需经 HTTP 打开，不能直接双击 `file://`：

```bash
python -m http.server 8000
# http://localhost:8000/index.html
```

电脑端开发（首次需在 `desktop/` 执行 `npm ci`）：

```bash
npm run package         # 将 assets/ 与 data/ 同步到 desktop/app/ 并生成图标
npm run desktop         # 同步后启动 Electron 电脑端
npm run desktop:dist    # 同步后构建 Windows 安装包、latest.yml 与 blockmap
npm run verify:release  # 发布前验证：校验 latest.yml/SHA-512、app.asar 依赖、启动冒烟
npm test                # 构建与功能回归检查
npm run fetch:shop      # 刷新格连商店公开数据快照
```

### 自动化发布验证

每次发布新版本都会经过两道自动验证，确保安装包能正常打开并使用：

1. **发布前验证（`release.yml`）**：在 Windows Runner 上构建安装包后执行 `node scripts/verify-release.mjs --dist desktop/dist --smoke`，校验 `latest.yml` 与安装包大小/SHA-512 一致、`app.asar` 包含主进程所需运行时依赖（如 `electron-updater`）、并启动打包后的程序完成自检（窗口加载、桌面桥、导航分区、BWiki 容器、版本号），通过后才上传 Release。
2. **发布后验证（`verify-release.yml`）**：Release 发布后自动从 GitHub 下载公开安装包，校验 SHA-512，静默安装到临时目录，再启动已安装程序执行 `--smoke-test` 冒烟自检，并输出通过/失败报告。

手动验证任意已发布版本：

```bash
node scripts/verify-release.mjs --tag v1.4.4 --download --install-smoke
```

若 `npm run dist` 下载 Electron 或构建辅助包超时，可设置国内镜像：

```powershell
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
npm run desktop:dist
```

### 发版步骤

```bash
# 1. 按语义化版本更新 package.json 与 desktop/package.json 的 version
# 2. 本地验证并构建
npm test
npm run fetch:shop
# 3. 提交并打新标签推送，Actions 自动构建并发布新 Release
git add .
git commit -m "release: v1.4.4"
git tag v1.4.4
git push origin main --tags
```

GitHub Actions 工作流：

- `.github/workflows/release.yml`：推送 `v*` 标签时构建、执行发布前自动化验证并发布新版本 Release（安装包、`latest.yml` 与 blockmap）。
- `.github/workflows/verify-release.yml`：Release 发布后自动从 GitHub 下载安装包，验证 SHA-512、静默安装并启动已安装程序冒烟自检。
- `.github/workflows/refresh-shop.yml`：每 6 小时低频采集公开商店快照并同步 `desktop/app/`；无变化时不提交。
- `.github/workflows/deploy.yml`：可选，将用户端构建发布到 GitHub Pages。

## 六、数据说明与使用边界

### 6.1 格连商店数据

- 数据来源：[星光小站 · 格连商店](https://xbgd.sanha2333.cn/trade/shop)（玩家自建的信息聚合站，非游戏官方）。
- 源站公开 JSON 接口未返回 `Access-Control-Allow-Origin`，且页面设置 `X-Frame-Options: SAMEORIGIN`，浏览器不能直接跨域请求或 iframe 嵌入，因此采用 **静态快照 + 定时刷新 + 电脑端在线检索**：
  - `scripts/fetch-shop.mjs` 先请求 `/shop/shop/items/export?format=json` 获取 5000 条「物品名 | 星空码」索引，再串行分页采集详情（默认 50 页 × 100 条，间隔 300ms）并合并补全星空码，生成约 1.7 MB 的 `data/shop-snapshot.json`；可用 `SHOP_PAGES=100 node scripts/fetch-shop.mjs` 扩大覆盖范围。
  - 手机端与网页端已取消，当前仅保留电脑端；**电脑端 Electron** 搜索时通过主进程按需直连公开搜索接口 `?search=<关键词>`（单次请求 + 10 分钟缓存），可查到快照之外的物品与星空码，结果带「在线」标记。
  - 不访问任何后台接口、登录态或私有数据，也不保存 `author_uid` 等个人标识字段。
- 公开内容仅用于《星布谷地》相关查询与个人工具开发，不涉及账号凭证、现金交易或账号买卖；批量获取需控制频率。

### 6.2 BWiki 只读 Wiki 页面系统

- 门户、搜索、文章页与图片均通过 BWiki 公开 MediaWiki 接口（`https://wiki.biligame.com/xbgd/api.php`，`origin=*` 跨域只读）实时读取，页面 HTML 在影子 DOM 中净化渲染并保留原站内联样式；仅提供只读浏览，不包含登录、注册、编辑、历史或评论功能。
- 对于依赖页面脚本的筛选器、轮播、选项卡等无法直接转换的交互内容，点击「原站窗口」会在独立窗口内加载 BWiki 原始页面；原站页面内容、按钮与图片资源版权归原站及作者所有。
- 工具箱不在本地镜像或改写 BWiki 内容；图片来自 `patchwiki.biligame.com` 等原站域名，需要网络可访问 `wiki.biligame.com`。

## 七、目录结构

```text
.
├── index.html                 # 用户端入口（只读）
├── package.json               # 脚本与版本
├── README.md                  # 面向使用者的项目与版本说明
├── assets/
│   ├── user/user.js           # 用户端交互与路由（含 wiki 路由分发）
│   ├── user/wiki.js           # 只读 Wiki 页面系统（BWiki API、净化、影子 DOM、原站窗口）
│   ├── store.js               # 配置读写、跨窗口实时同步
│   ├── data.js                # 快照加载、索引与在线补查
│   ├── client.js              # 悬浮窗控制与自动更新界面
│   ├── styles.css             # 设计令牌、桌面与悬浮窗样式
│   ├── wiki.css               # Wiki 门户/文章/搜索/原站窗口/移动端响应式样式
│   ├── icons.js               # 1.5px 线性 SVG 图标集
│   └── img/                   # 默认攻略配图（SVG）
├── data/
│   ├── config.json            # 默认展示配置
│   └── shop-snapshot.json     # 格连商店公开数据快照
├── desktop/
│   ├── main.cjs / preload.cjs # Electron 主进程与安全 IPC 桥
│   ├── package.json           # Electron 打包与发布配置
│   ├── icons/                 # 托盘与 512px 应用图标
│   ├── app/                   # 生成物：用户端静态资源
│   └── dist/                  # 生成物：安装包、latest.yml、blockmap（gitignore）
├── scripts/
│   ├── package.mjs            # 用户端资源与图标同步
│   ├── verify.mjs             # 构建与功能回归检查
│   ├── verify-release.mjs     # 发布自动化验证（依赖打包 / SHA-512 / 安装与启动冒烟）
│   └── fetch-shop.mjs         # 低频快照采集脚本（Node 18+）
└── .github/workflows/
    ├── release.yml            # 标签触发：构建、发布前验证并发布 GitHub Release
    ├── verify-release.yml     # 发布后：下载 Release 安装包并端到端验证
    ├── refresh-shop.yml       # 快照定时刷新
    └── deploy.yml             # 可选：发布到 GitHub Pages
```

## 八、视觉规范

界面遵循 [de-ai-ui（去 AI 味 UI 四步精修 Skill）](https://github.com/tinydesign-wq/chris-skills)：8px 间距栅格、纯中性灰阶表面配单一暖棕主色、同心圆角阶梯、1.5px 线性图标（零装饰 Emoji）、克制业务文案与 `tabular-nums` 等宽数字；明暗两套主题保持同一视觉秩序。

## 九、常见问题

- **从 GitHub 下载安装包很慢 / 自动更新下载慢**：GitHub Release 资源由海外 CDN 分发，国内网络直连可能受国际出口拥塞、丢包或单 IP 限速影响，多线程也未必改善。可尝试：切换网络（手机热点 / 其他运营商 / 有线）、改用 IPv4（`curl -4`）或更换 DNS 获取更近节点、在 Releases 页复制下载链接后使用可靠的反向代理镜像（如 ghproxy 类服务，务必核对页面 SHA-512）、使用支持断点续传的工具并限制 4–8 个连接（连接过多可能触发 GitHub 限流）。安装版内置的自动更新在安装过旧版本时会利用 blockmap 做差量下载，通常比首次完整下载更快。下载完成后请用 `Get-FileHash -Algorithm SHA512` 核对上表 SHA-512。
- **自动更新检查失败**：确认网络可访问 `github.com`；企业网络或代理环境可能拦截 GitHub Release 下载。工具箱仍可离线使用内置快照，也可手动从 Releases 页下载最新安装包覆盖安装。
- **更新完成后游戏被切到前台**：安装完成会重启程序；若正在游戏，可关闭「下载完成后自动安装并重启」，改在退出程序时自动安装，或点击「立即更新并安装」自行选择时机。
- **BWiki 图鉴空白或加载较慢**：只读 Wiki 页面通过 BWiki 公开接口（`api.php`，`origin=*`）实时读取内容，需要网络可访问 `wiki.biligame.com` 与图片域名 `patchwiki.biligame.com`。加载失败时页面会提供「重试」「在原站窗口打开」「在浏览器打开」；交互式筛选器、轮播等原站小工具无法在只读页面中运行，请点击「原站窗口」加载 BWiki 原始页面。
- **BWiki 只读页面可以编辑/登录吗**：不可以。本页面系统为只读浏览，已移除编辑、历史、讨论、登录注册等入口；如需这些原站功能请前往 BWiki 官网。
- **某个物品在商店里搜不到**：静态快照收录最近约 5000 条公开记录；电脑端搜索会自动在线补查源站公开接口，或点击页面底部「星光小站」直达完整实时列表。
- **悬浮窗无法盖住游戏**：请将游戏切换为「无边框窗口 / 窗口化全屏」模式；独占全屏会接管显示层级。

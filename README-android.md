# EasyTile Android（Capacitor 版）

> 把 EasyTile 易贴——室内排砖算量与施工图工作站，打包成原生 Android 应用。
> 同一份前端代码既可以在浏览器里运行，也可以构建成 APK 安装到手机 / 平板上。

---

## 一、能力总览

| 能力 | 浏览器版 | Android 版 |
| --- | --- | --- |
| 户型绘制 / 排砖 / AI 优排 | ✅ | ✅ |
| 端侧 OCR 识图（ONNX Runtime） | ✅ WebGPU / WASM | ✅ WASM（WebGPU 视机型而定） |
| 自定义花色库（IndexedDB） | ✅ | ✅ |
| 导出 JPG / PDF / DXF / DWG / XLSX | 浏览器下载 | **保存到「下载/EasyTile」并调起系统「打开方式」** |
| 工程文件保存 / 打开 `.tcalc` | 浏览器下载 / 文件选择 | 原生目录 + 系统文件选择器 |
| 单指平移、双指缩放、长按改尺寸 | 鼠标 | **触屏手势** |
| 侧边面板 | 常驻左右栏 | **抽屉式（底部 Tab 切换）** |
| Android 返回键 | — | 逐级关闭弹窗 → 抽屉 → 工具，最后才退出 |

---

## 一点五、直接下载 APK（最快）

不想自己构建？到 Release 页面直接下载安装包：

**<https://github.com/jingguanzhang/EasyTile/releases>**

| 文件 | 说明 |
| --- | --- |
| `EasyTile-1.0.0-release.apk` | **装这个**。可直接安装（未配置正式签名时用 debug 签名） |
| `app-release.aab` | Google Play 上架包，普通用户用不到 |

安装步骤：
1. 手机上打开上面的链接，点 `EasyTile-1.0.0-release.apk`；
2. 浏览器提示「可能有害」时选**仍要下载**（这是 Android 对非商店 APK 的常规提示）；
3. 下载完成后点打开，系统提示「未知来源」→ 允许该浏览器安装；
4. 安装完成，桌面出现 EasyTile 图标。

支持 **Android 7.0（API 24）及以上**。

> **两种下载方式的区别**
> - **Release**（推荐）：公开可见，无需登录，手机浏览器直接下，链接固定；
> - **Actions artifact**：需登录 GitHub，且要滚到运行详情页最底部，
>   仓库私有或未登录时看不到。Release 就是从同样的构建产物自动发布出来的。

---

## 二、快速开始

> 需要 Node.js ≥ 22 与 npm 10+。

### 1. 安装依赖

```bash
npm install
```

### 2. 生成原生工程（首次）

```bash
npm run www          # 把根目录站点打包到 www/（注入原生适配层）
npx cap add android  # 生成 android/ 工程
npm run icons        # 生成 App 图标与启动图
npx cap sync android # 同步 www/ 到 android/app/src/main/assets/public
```

### 3. 本地构建 APK

需要 **JDK 21** 与 **Android SDK（platform 36 / build-tools 36.0.0）**。

```bash
npm run android:debug     # → android/app/build/outputs/apk/debug/EasyTile-1.0.0-debug.apk
npm run android:release   # → android/app/build/outputs/apk/release/EasyTile-1.0.0-release.apk
```

或用 Android Studio 打开 `android/` 目录直接运行。

### 4. 用 GitHub Actions 构建（推荐，无需本地环境）

推送代码即可自动出包，详见 [`README-android.md`](README-android.md) 与
[`.github/workflows/README.md`](.github/workflows/README.md)。

---

## 三、目录说明

```
├── capacitor.config.json   Capacitor 配置（appId / webDir / 插件参数）
├── package.json            npm 脚本与 Capacitor 依赖
├── src/native/             移动端适配源码（构建时注入 www/）
│   ├── capacitor-bootstrap.js  Capacitor 运行时引导（补齐 nativePromise 等）
│   ├── native-host.js          原生能力探测（isNative / 状态栏 / 键盘 / 屏幕方向）
│   ├── native-export.js        文件导出适配（原生导出 → Filesystem → 浏览器下载）
│   ├── touch-gestures.js       画布触屏手势（单指平移 / 双指缩放 / 长按）
│   ├── mobile-shell.js         移动端外壳（底部 Tab / 抽屉 / 返回键）
│   └── native-bridge.js        注入 app.js 的 EasyTileBridge（工具切换 / 交互状态）
├── assets/css/mobile.css   移动端布局（抽屉、触控热区、安全区）
├── scripts/
│   ├── build-www.mjs       构建 www/（复制站点 + 注入适配层）
│   └── gen-icons.mjs       纯 Node 生成图标与启动图（无需 ImageMagick）
├── mobile-config/icons/    图标源文件与生成中间产物（SVG）
├── android/                Capacitor 生成的原生工程（已提交，含定制代码）
└── .github/workflows/      GitHub Actions 打包工作流
```

---

## 四、原生适配实现要点

### 4.1 为什么桌面 UI 不能直接搬到手机

原工作站是桌面软件级布局：左侧 **286px** 参数栏 + 中间画布 + 右侧 **324px** 3D/用量栏，
中间工具栏有 13 个按钮。在 412px 宽的手机上，画布会被两侧面板挤到不可用。

**解决**：`assets/css/mobile.css` 在 `max-width: 900px` 时把两侧面板改为**覆盖式抽屉**，
并新增底部 5 个 Tab：

| Tab | 作用 |
| --- | --- |
| 参数 | 打开左侧抽屉（墙体、规格、铺法、起铺点…） |
| 画布 | 关闭抽屉，回到最大画布 |
| 用量 | 打开右侧抽屉（3D 轴测预览 + 用量汇总） |
| 工具 | 展开顶部 Ribbon 工具面板 |
| 导出 | 展开导出菜单（图片 / PDF / DXF / DWG / Excel） |
| 更多 | 上滑面板：9 个显示开关 + 生成报价 + **画布全屏** |

顶部 Ribbon 改为单行横向滚动，按钮改为「图标上 / 文字下」的拇指友好尺寸（≥ 38×42px）。

#### 竖屏（Portrait）专项适配

竖屏不是"把桌面版压窄"就能用，必须重新设计布局。核心矛盾是**垂直空间被切碎**：
桌面版顶栏 46px + 模式栏 36px + 底部状态栏 38px + 导航栏 48px，在 844px 高的手机上
画布只剩 66%，且状态栏与导航栏功能重复。

**改造措施**：

| 项目 | 改造前 | 改造后 |
| --- | --- | --- |
| 屏幕方向 | `userLandscape` 强制横屏 | `unspecified` 跟随系统，竖屏可用 |
| 底部区域 | footer(38px) + tabbar(48px) = 86px | 合并为单条底栏 52px（**省 34px**） |
| 顶栏 | 46px + 品牌区 | 40px，隐藏品牌区 |
| 模式栏 | 36px | 32px |
| **画布占比** | **56–69%** | **68–78%**（全屏模式 **100%**） |

实测各机型画布高度（含安全区）：

| 设备 | 改造前 | 改造后 | 腾出 |
| --- | --- | --- | --- |
| iPhone SE 375×667 | 384px (58%) | 462px (69%) | +78px |
| iPhone 13/14 390×844 | 561px (66%) | 639px (76%) | +78px |
| Pixel 7 412×915 | 632px (69%) | 710px (78%) | +78px |
| 主流安卓 360×800 | 517px (65%) | 595px (74%) | +78px |
| 小屏安卓 360×640 | 357px (56%) | 435px (68%) | +78px |

**竖屏专属能力**：

1. **「更多」上滑面板** —— 把原底部状态栏的 9 个显示开关（铺贴预览 / 砖号 / 门扇 /
   空间名称 / 起铺点 / 尺寸标注 / 方位针 / 背景网格 / 网格吸附）搬进来，
   再补「生成报价单」与「画布全屏」两个主操作。开关与原 DOM 双向联动。
2. **画布全屏模式** —— 隐藏顶栏、模式栏、底栏，画布铺满整屏，右上角留退出按钮。
   适合专心画墙与校对排砖。
3. **抽屉滑动关闭** —— 左抽屉左滑、右抽屉右滑即可关闭（与系统侧滑返回一致）；
   纵向位移超过 14px 判定为滚动，不会误关。
4. **抽屉空间暗示** —— 抽屉不再占满 100%，右/左留 22px 露出画布并加投影，
   画布同时轻微缩放变暗，明确"这是浮层"。
5. **数字步进按钮** —— 每个 `input[type=number]` 右侧补一对 `−/+`，
   步长取 `step` 属性并对齐 `min/max`。触屏没有键盘上下键、原生步进器也不显示，
   墙厚 240→250 点两下即可。
6. **键盘避让** —— 用 `visualViewport` 算出键盘高度写入 `--keyboard-height`，
   并给 `<html>` 加 `keyboard-open`：底栏自动隐藏、弹窗高度收缩、
   聚焦输入框滚到可视区中部。单行数字输入回车即收起键盘。
7. **弹窗全屏化** —— `tc-modal-panel` / `sp-window` / `sa-window` / `ws-window`
   等统一铺满（用 `100dvh` 而非 `vh`，避免 WebView 地址栏导致的高度抖动），
   头部固定、内容独立滚动，底部按钮区 `sticky` 常驻可点。
8. **表单纵排** —— 抽屉内 30 处 `form-row` 改为"标签在上、输入在下"，
   输入框热区 44px、字号 16px（防聚焦自动放大）。
9. **首次竖屏提示** —— 一次性提示「更多 → 画布全屏」与横屏建议，不重复打扰。

**其他页面**：

- `quote.html`：表头字段单列、明细表格横向滚动（容器滚动 + 最小宽度 640px）、
  底部操作区固定、输入框 44px / 16px。
- `tukuan.html`：顶栏压缩、右侧面板占满宽度、画布工具栏浮动、
  弹窗全屏、模板网格单列。
- `help.html`：表格与代码块横向滚动、标题层级缩小。
- 三个子页面**不注入**工作站底栏（`MobileShell.init()` 会先判定页面结构）。

### 4.2 触屏手势（`touch-gestures.js`）

桌面画布完全基于鼠标事件，而 Android WebView 触屏不会产生 `mousedown` / `wheel` / `dblclick`。
本模块在**不修改原有事件逻辑**的前提下，把指针事件翻译成鼠标语义：

| 手势 | 等价鼠标操作 | 效果 |
| --- | --- | --- |
| 单指点按 | `mousedown` + `mouseup` | 选中墙体 / 空间、放置门窗、画墙落点 |
| 单指拖动 | 中键按下 + 移动 | 平移画布 |
| 双指捏合 | `wheel` | 以两指中点为中心缩放 |
| 长按 480ms | `dblclick` | 呼出尺寸改长 / 墙体属性弹窗 |

竖屏下长按呼出的尺寸浮层会浮在画布上方并用 CSS 夹在屏幕内
（`#dim-input-popover` 最大宽度 `100vw - 20px`），键盘弹起时自动上移。

### 4.3 文件导出（`native-export.js` + `ExportPlugin.java`）

浏览器里 `DesktopHost.saveBlob()` 用 `<a download>` 下载文件，在 WebView 中通常**静默失败**。
适配后按优先级降级：

1. **应用自带原生插件 `Export`**（`ExportPlugin.java`）
   - Android 10+：写入 `MediaStore.Downloads/EasyTile`，**无需任何存储权限**；
   - Android 7–9：写入公共 `下载/EasyTile`；
   - 保存后调起系统「打开方式」，可直接用 WPS / CAD 阅读器 / 微信打开。
2. **`@capacitor/filesystem`** 写入 App 文档目录，再用 `@capacitor/share` 调起分享面板。
3. 以上都不可用时，回退到浏览器 `<a download>`。

对上层完全透明：`DesktopHost.saveBlob()` 的返回值结构保持不变，
所以 `index.html` / `quote.html` / `tukuan.html` 里的所有导出功能**无需改一行调用代码**。

### 4.4 Capacitor 运行时的可靠性

Capacitor 原生壳会在页面注入 `window.Capacitor` 与 `native-bridge.js`。
为避免「桥未注入 / 注入顺序异常」导致插件不可用，
`capacitor-bootstrap.js` 在缺失时用 `window.androidBridge` 补一套
`nativePromise` / `nativeCallback` / `fromNative` 的最小实现，
并补齐 `PluginHeaders` 静态清单。已注入时完全让行，不做任何覆盖。

### 4.5 系统级适配

- **返回键**：弹窗 → 抽屉 → 下拉菜单 → 当前工具/选中 → 二次确认退出；
- **安全区**：`MainActivity` 把系统栏 insets 写入 CSS 变量 `--sat/--sab/--sal/--sar`，
  页面用 `env(safe-area-inset-*)` 兜底，避免刘海屏与手势条遮挡；
- **状态栏**：浅色背景 + 深色图标，与应用白色工具栏一致；
- **屏幕常亮**：施工现场常把手机当电子图纸，`FLAG_KEEP_SCREEN_ON`；
- **键盘**：`adjustResize`，输入框聚焦时自动滚动到可视区域，回车收起键盘；
- **屏幕方向**：`userLandscape` + `configChanges` 覆盖旋转，避免 WebView 重建丢状态。

---

## 五、修改前端代码后

`www/` 是构建产物（已在 `.gitignore` 中忽略），**请只修改仓库根目录的源文件**，
然后重新执行：

```bash
npm run cap:sync        # = build-www + cap sync android
```

---

## 六、已知限制

- **WebGPU**：OCR 推理优先 WebGPU，但多数 Android WebView 目前走 WASM 回退，
  速度稍慢但功能一致；
- **首次识图**：`.onnx` 模型共约 21 MB，打包在 APK 内，无需联网下载；
- **横屏**：默认锁定横屏以获得最大画布；如需竖屏，改
  `android/app/src/main/AndroidManifest.xml` 的 `android:screenOrientation`；
- **上架**：未配置签名 Secrets 时 `release` APK 使用 debug 签名，可直接安装但不可上架，
  签名配置见 [`.github/workflows/README.md`](.github/workflows/README.md)。

---

## 七、常见问题

**Q：`npm run www` 报错找不到 `node_modules/@capacitor/core`？**
先执行 `npm install`。

**Q：构建时提示缺少 `platforms;android-36`？**
在 Android SDK Manager 安装 Android 16 (API 36) 平台与 Build-Tools 36.0.0，
或在 GitHub Actions 中构建（工作流已自动安装）。

**Q：APK 装到手机后图标是默认安卓机器人？**
执行 `npm run icons` 重新生成图标，再 `npx cap sync android` 后重新打包。

**Q：导出文件在哪里？**
文件管理器 →「下载 / EasyTile」。Android 10+ 也可在系统「文件」App 的“下载”里看到。


---

## 八、构建排错

### GitHub Actions 构建失败怎么看日志

1. 打开 Actions → 选择失败的运行；
2. 左侧点「构建 APK」；
3. 若页面提示 `Sign in to view logs`（仓库为私有 / 未登录），
   直接看 **Summary** 页的「构建环境自检」表格，或下载 `gradle-logs` artifact。

### 常见失败原因

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `gradlew: Permission denied` | 执行位丢失 | `git update-index --chmod=+x android/gradlew` |
| 找不到 `capacitor.settings.gradle` | 未执行 `cap sync` | 工作流已包含同步步骤；本地执行 `npm run cap:sync` |
| `noCompress` 配置报错 | Groovy 对只读集合赋值 | 已改用 `noCompress.addAll([...])` |
| `debug.keystore` 不存在 | 全新 runner 无默认签名 | 构建脚本会自动用 keytool 生成 |
| 编译报 `cannot find symbol` | `@capacitor/*` 版本与原生代码不匹配 | 确认 `npm ci` 使用了 `package-lock.json` |
| `Unsupported class file major version` | JDK 版本过低 | 工作流使用 JDK 21，本地亦需 21 |

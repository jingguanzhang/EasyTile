<p align="center">
  <img src="assets/images/app.png" alt="EasyTile Logo" width="72" height="72" />
</p>

<h1 align="center">EasyTile 易贴 — 室内排砖算量与施工图工作站</h1>

<p align="center">
  纯前端无后端依赖的一体化户型建图、地面/立面精准排砖、AI 起铺点优化、材料算量报价与 CAD 施工图导出工具。
</p>

---

## 📱 Android 版（Capacitor）

本仓库同时提供 **Android 原生封装**：基于 [Capacitor](https://capacitorjs.com/)，把同一套前端代码打包成 APK，
在手机 / 平板上以原生 App 方式运行（离线可用，无需浏览器）。

- **直接下载 APK**：[Releases 页面](https://github.com/jingguanzhang/EasyTile/releases)
  （选 `EasyTile-1.0.0-release.apk`，Android 7.0+）
- 源码与构建说明：[`README-android.md`](README-android.md)
- 自动打包：GitHub Actions（[`.github/workflows/android.yml`](.github/workflows/android.yml)）
  - 推送到 `main` 分支即自动产出 Debug / Release APK
  - 在 Actions 页面手动运行可自选构建类型
  - 发布 Release（打 tag）时自动附加 APK 与 AAB

```bash
npm install
npm run cap:sync      # 生成 www/ 并同步到 android/
npm run android:debug # 本地出包（需 JDK 21 + Android SDK 36）
```

Android 端针对触屏做了专门适配：**底部 Tab + 抽屉式面板**、**单指平移 / 双指缩放 / 长按改尺寸**、
**系统返回键逐级返回**、**导出文件写入「下载/EasyTile」并调起系统「打开方式」**。

---

## 项目简介

**EasyTile（易贴）** 是一款专为建材门店、铺贴师傅与室内设计师打造的纯前端 Web 工作站。项目基于原生 HTML5 Canvas + JavaScript 构建，所有户型识别（ONNX Runtime Web / PP-OCRv5）、几何排砖计算、花色贴图管理（IndexedDB）以及 DXF / DWG / PDF / Excel 图纸导出均在浏览器本地完成，无需后端服务器即可开箱运行。

## 核心功能

### 1. 户型绘制与识图建图
- **交互式画墙与定长**：支持正交/角度吸附、画墙过程直接输入毫米数值回车定长；墙体闭合后自动拓扑识别房间闭合区域。
- **精准改长与比例校准**：双击任意墙体尺寸标注可按“固定起点 / 固定终点 / 两端对称”伸缩墙体，或输入实测长度一键标定全屋比例。
- **户型图自动识别（端侧 OCR + 矢量化）**：内置 ONNX Runtime Web（WASM / WebGPU）与 PP-OCRv5 模型，上传户型图即可在浏览器本地提取墙体、门窗洞口、房间名称及尺寸文字；也支持导入参考底图描图。
- **门窗与过门衔接**：支持单开门、双开门、推拉门、门洞及窗户；门洞支持 **通铺**（跨空间共用起铺网格不断缝）、**过门石**、**压边条** 及 **入户门标记**。
- **多楼层与镜像管理**：支持新建/复制/切换多楼层、透显下层墙体轮廓对齐结构，以及一键左右/上下镜像全屋户型。

### 2. 地面与墙面立面排砖
- **多材质与多铺法**：涵盖 **瓷砖、木地板、墙板、吊顶** 等材质品类，支持 **正铺、工字铺、369 错位铺、45° 斜铺** 及留缝宽度调节。
- **交互式起铺点与 AI 全屋优排**：支持九宫格快捷定起铺点、画布直接拾取起铺点（`O`），以及 **AI 全屋优排**（自动搜索减少碎砖与小角裁切的最优起铺偏移）。
- **墙面立面与 3D 轴测联动**：右侧实时渲染 **3D 轴测预览**，点击任意墙面即可进入立面模式，配置墙砖铺贴高度（离地/离顶）、起铺点与瓷砖/木质踢脚线，自动扣减门窗洞口面积。

### 3. 自定义花色库与统一砖号
- **本地自定义花色库**：支持上传原图并按砖材长宽比例交互式裁剪（基于 Cropper.js），保留原始大图以便二次重新裁剪；支持为花色预设默认尺寸、品类与编号前缀/后缀。
- **自动编号与余料复用**：按 `前缀 + 规格号 + 分隔符 + 序号`（如 `CT1-1`）跨房间自动顺延编号，精确统计整砖、裁切砖、余料复用与损耗采购量。

### 4. 报价单与施工图纸导出
- **实时用量与独立报价工作台**：实时汇总各空间主材、踢脚线、过门石、压边条、美缝剂与粘结辅料，内置独立报价单页面（[`quote.html`](./quote.html)）支持单价编辑及导出 Excel / PDF 报价单。
- **多格式施工图纸输出**：
  - **高清铺贴彩图（JPG）**：支持全屋总平、单空间排砖、空间展开立面及单墙面高清彩图（含双层尺寸标注与图例表）。
  - **A4 施工图册（PDF）**：含封面/总平、分空间地面排砖图、墙面立面图与材料汇总清单。
  - **AutoCAD 施工图（DXF / DWG）**：纯前端矢量生成（内置 `acadrust-wasm` 离线转换 DWG），支持通过图框编辑器（[`tukuan.html`](./tukuan.html)）自定义企业图签。
  - **Excel 用量明细表（`.xlsx`）**：基于 ExcelJS 导出分空间、分花色采购算量表。

---

## 目录结构

```text
├── index.html                  # 主工作站页面（户型绘制、平面/立面排砖、3D 轴测与算量面板）
├── quote.html                  # 材料算量与报价单编辑/导出页面
├── tukuan.html                 # CAD / PDF 施工图自定义图框与图签设计器
├── help.html                   # 操作指南、快捷键速查与关于页面
├── weight/                     # 端侧 OCR 模型权重目录
│   ├── det.onnx                # 文本检测模型
│   └── rec.onnx                # 文本识别模型
└── assets/
    ├── css/                    # 样式表（设计 Token、组件样式、主界面与 Tailwind 样式）
    ├── js/
    │   ├── app.js              # 核心画布引擎、墙体拓扑、排砖算法、OCR 识图与 UI 控制
    │   ├── elevation.js        # 墙面立面模式与 3D 轴测图渲染
    │   ├── dxf-pdf.js          # DXF / DWG / PDF / JPG / Excel 施工图与报表导出
    │   ├── material-lib.js     # 内置与自定义花色库管理（IndexedDB 持久化）
    │   ├── style-picker.js     # 花色选择器与原图比例裁剪弹窗
    │   ├── image-cropper.js    # 底图与贴图裁剪辅助组件
    │   ├── storage.js          # 工程文件 (.tcalc / .json) 序列化、自动草稿与导入导出
    │   ├── side-panel.js       # 侧边栏折叠与布局管理
    │   ├── cad-shared.js       # 图框模板与 CAD 共享绘制逻辑
    │   ├── ui-dialogs.js       # 统一弹窗与提示组件
    │   └── units.js            # 长度/面积单位换算工具
    ├── data/                   # 默认材质库、预设户型与图框模板数据
    ├── examples/               # 示例工程文件（standard-house.tcalc）
    ├── fonts/                  # 图标字体与 PDF 导出的中文字体
    ├── images/                 # 应用图标与内置砖材/木纹/墙板贴图纹理
    ├── vendor/                 # 第三方纯前端依赖（Cropper.js、ExcelJS、acadrust-wasm）
    ├── ort.webgpu.min.js       # ONNX Runtime Web 运行时
    ├── ort-wasm-simd-threaded.jsep.* # ONNX Runtime WebAssembly 模块
    └── ppocrv5_dict.txt        # OCR 字符字典
```

---

## 本地运行

由于项目加载了 WebAssembly（`.wasm`）、ONNX 权重（`weight/*.onnx`）以及本地 JSON 数据，请通过任意静态 HTTP 服务器启动（不要直接双击 `file://` 打开）：

### 方式一：使用 Node.js

```bash
npx serve . -l 8080
```

### 方式二：使用 Python

```bash
python -m http.server 8080
```

### 方式三：使用 VS Code Live Server
在 VS Code 中安装 **Live Server** 插件，右键 [`index.html`](./index.html) 选择 **Open with Live Server** 即可在浏览器中访问 `http://localhost:8080`。

> **提示**：若仅部署基础画图、排砖与 CAD/PDF 导出功能而无需“识图建图（OCR）”，可按需裁剪 `weight/` 目录；如需使用识图建图，请确保 `weight/det.onnx` 与 `weight/rec.onnx` 保持在站点根路径下的 `weight/` 目录中。

---

## 常用快捷键

| 功能分类 | 快捷键 | 说明 |
| --- | --- | --- |
| **工具切换** | `V` | 选择与编辑工具 |
| | `H` / 按住 `Space` | 平移拖动画布 |
| | `W` | 绘制墙体（绘制时直接输入毫米数字 + `Enter` 定长） |
| | `D` / `F` | 放置门洞 / 窗洞 |
| | `O` | 在画布中拾取起铺点 |
| | `M` | 两点测距工具 |
| **视图控制** | `+` / `-` / `滚轮` | 以光标为中心放大 / 缩小画布 |
| | `0` / `Home` | 适应视图并居中复位 |
| | `←` / `→` | 立面模式下快速切换相邻墙面 |
| | `F1` / `?` | 打开操作指南与快捷键面板 |
| **工程与编辑** | `Ctrl + S` | 保存工程文件（`.tcalc`） |
| | `Ctrl + O` | 打开本地工程文件（`.tcalc` / `.json`，也支持直接拖入窗口） |
| | `Ctrl + Z` / `Ctrl + Y` | 撤销 / 重做 |
| | `Delete` | 删除选中的墙体、门窗或空间 |
| | `Esc` | 取消当前绘制操作或关闭弹窗 |

---

## 工程文件格式（`.tcalc`）

EasyTile 使用 `.tcalc`（基于 JSON 的开放结构化工程文件）保存完整项目状态，包括：
- 多楼层墙体节点、墙厚、门窗洞口与过门衔接配置；
- 各空间地面与各墙面立面的铺贴材质、规格、铺法、留缝、起铺点及踢脚线参数；
- 用户上传的自定义花色原图与裁剪参数（自动内嵌序列化，跨设备打开不丢失贴图）；
- 施工图图框参数与报价单配置。

可直接在工作站顶部「工程 → 打开工程」中选择 `.tcalc` 文件，或将 `.tcalc` 文件直接拖入浏览器画布窗口打开。

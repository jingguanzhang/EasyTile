#!/usr/bin/env node
/**
 * EasyTile → Capacitor www 构建脚本
 * =========================================================================
 * 把仓库根目录的静态站点复制为 Capacitor 的 webDir（www/），同时注入：
 *   1. assets/js/native-host.js + mobile-shell.js（移动端原生能力与交互壳）
 *   2. assets/css/mobile.css（窄屏 / 触屏布局）
 *   3. @capacitor/core 运行时（本地注入，避免 WebView 中联网加载 ESM 模块）
 *   4. app.js 中的移动端桥接（EasyTileBridge）
 *
 * 设计原则：不改动仓库中的原始站点文件，所有改动只发生在生成物 www/ 中，
 * 因此同一份源码既能作为桌面 Web 版继续使用，也能被 Capacitor 打包。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'www');

const COPY_FILES = [
    'index.html',
    'quote.html',
    'tukuan.html',
    'help.html',
    'assets',
    'weight'
];

const EXCLUDE_DIRS = new Set(['.git', 'node_modules', 'www', 'android', 'ios', 'scripts', 'src', 'android-icons', 'mobile-config']);

function log(...args) {
    console.log('[build-www]', ...args);
}

function rmrf(target) {
    fs.rmSync(target, { recursive: true, force: true });
}

function copyRecursive(src, dest) {
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        for (const entry of fs.readdirSync(src)) {
            if (EXCLUDE_DIRS.has(entry)) continue;
            copyRecursive(path.join(src, entry), path.join(dest, entry));
        }
    } else if (stat.isFile()) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
    }
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
}

/** 注入移动端脚本与样式：所有页面共用 */
function injectShell(html, { isMain }) {
    let out = html;

    // 1) 视口：加入 viewport-fit=cover，配合安全区变量
    out = out.replace(
        /<meta name="viewport" content="([^"]*)"\s*\/?>/i,
        (m, content) => {
            if (/viewport-fit/.test(content)) return m;
            return `<meta name="viewport" content="${content}, viewport-fit=cover" />`;
        }
    );

    // 2) 移动端样式：插在 </head> 前，保证覆盖原有样式
    if (!out.includes('assets/css/mobile.css')) {
        out = out.replace(
            /<\/head>/i,
            `    <link rel="stylesheet" href="assets/css/mobile.css" />\n</head>`
        );
    }

    // 3) Capacitor 运行时（全局 window.Capacitor）+ 原生能力 + 移动交互壳
    //    注意顺序：capacitor.js → native-host.js → native-export.js → desktop-host.js
    //    其中 desktop-host.js 会把保存动作转交给 NativeExport（原生壳内）。
    if (!out.includes('assets/js/capacitor.js')) {
        const runtime =
`    <!-- Capacitor 运行时与原生适配（由 scripts/build-www.mjs 注入；桌面浏览器中静默降级） -->
    <script src="assets/js/capacitor.js"></script>
    <script src="assets/js/capacitor-bootstrap.js"></script>
    <script src="assets/js/native-host.js"></script>
    <script src="assets/js/native-export.js"></script>
`;
        const shell = isMain
            ? `    <script src="assets/js/touch-gestures.js"></script>
    <script src="assets/js/mobile-shell.js"></script>
`
            : `    <script src="assets/js/mobile-shell.js"></script>
`;
        if (isMain) {
            // 主页面：runtime 必须在 desktop-host.js 之前，shell 在 app.js 之后
            out = out.replace(
                /(\s*<script src="assets\/js\/desktop-host\.js"><\/script>)/i,
                `\n${runtime}$1`
            );
            out = out.replace(
                /(\s*<script src="assets\/js\/style-picker\.js"><\/script>)/i,
                `$1\n${shell}`
            );
        } else {
            out = out.replace(/<\/body>/i, `${runtime}${shell}</body>`);
        }
    }

    // 4) 移动端启动：DOMContentLoaded 后初始化外壳
    if (isMain && !out.includes('MobileShell.init()')) {
        out = out.replace(
            /<\/body>/i,
            `    <script>
      document.addEventListener('DOMContentLoaded', function () {
        try {
          if (window.NativeHost) window.NativeHost.syncViewportInsets();
          if (window.MobileShell) window.MobileShell.init();
        } catch (e) { console.warn('[EasyTile mobile init]', e); }
      });
      // 原生端：键盘弹出时视口高度变化，通知画布重新布局
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', function () {
          window.dispatchEvent(new Event('resize'));
        });
      }
    </script>
</body>`
        );
    }

    return out;
}

/** 把桥接代码插入 app.js 的 IIFE 末尾（在 window.addEventListener('DOMContentLoaded') 之前） */
function injectBridge(appJs, bridgeCode) {
    const marker = 'window.addEventListener(\'DOMContentLoaded\'';
    const idx = appJs.indexOf(marker);
    if (idx < 0) throw new Error('app.js 未找到 DOMContentLoaded 锚点，无法注入移动端桥接');
    return appJs.slice(0, idx) + bridgeCode + '\n\n        ' + appJs.slice(idx);
}

/** 复制 Capacitor 核心运行时为普通 <script> 可用文件 */
function copyCapacitorRuntime(wwwDir) {
    const candidates = [
        path.join(ROOT, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js')
    ];
    const src = candidates.find((p) => fs.existsSync(p));
    if (!src) {
        log('警告：未找到 node_modules/@capacitor/core/dist/capacitor.js，将跳过运行时注入');
        return false;
    }
    const target = path.join(wwwDir, 'assets', 'js', 'capacitor.js');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // 该文件是 UMD 片段，补一行挂载到 window，保证 <script> 引入后 window.Capacitor 存在
    const code = fs.readFileSync(src, 'utf8');
    const wrapped = code + '\n;(function(){ if (typeof capacitorExports === "function" && !window.Capacitor) { window.Capacitor = capacitorExports; } if (window.Capacitor && window.Capacitor.registerPlugin) { window.Capacitor.registerPlugin("Filesystem", {}); window.Capacitor.registerPlugin("Share", {}); window.Capacitor.registerPlugin("App", {}); window.Capacitor.registerPlugin("StatusBar", {}); window.Capacitor.registerPlugin("Keyboard", {}); window.Capacitor.registerPlugin("SplashScreen", {}); } })();\n';
    fs.writeFileSync(target, wrapped);
    return true;
}

function main() {
    log('清理输出目录…');
    rmrf(OUT);

    log('复制站点文件…');
    let totalBytes = 0;
    for (const rel of COPY_FILES) {
        const src = path.join(ROOT, rel);
        if (!fs.existsSync(src)) {
            log(`跳过不存在的路径：${rel}`);
            continue;
        }
        const dest = path.join(OUT, rel);
        copyRecursive(src, dest);
    }

    // 统计体积（便于在 CI 日志中排查）
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, d) => {
        const p = path.join(dir, d.name);
        return sum + (d.isDirectory() ? walk(p) : fs.statSync(p).size);
    }, 0);
    totalBytes = walk(OUT);
    log(`站点体积：${(totalBytes / 1024 / 1024).toFixed(1)} MB`);

    log('注入原生运行时与移动端适配…');
    copyCapacitorRuntime(OUT);
    for (const file of ['capacitor-bootstrap.js', 'native-host.js', 'native-export.js', 'touch-gestures.js', 'mobile-shell.js']) {
        fs.copyFileSync(path.join(ROOT, 'src', 'native', file), path.join(OUT, 'assets', 'js', file));
    }
    fs.copyFileSync(path.join(ROOT, 'assets', 'css', 'mobile.css'), path.join(OUT, 'assets', 'css', 'mobile.css'));
    fs.copyFileSync(path.join(ROOT, 'src', 'native', 'root-redirect.html'), path.join(OUT, 'index-root.html'));

    const bridgeCode = read(path.join(ROOT, 'src', 'native', 'native-bridge.js'));
    const appPath = path.join(OUT, 'assets', 'js', 'app.js');
    const appJs = read(appPath);
    if (!appJs.includes('EasyTileBridge:start')) {
        write(appPath, injectBridge(appJs, bridgeCode));
    }

    for (const page of ['index.html', 'quote.html', 'tukuan.html', 'help.html']) {
        const p = path.join(OUT, page);
        if (!fs.existsSync(p)) continue;
        write(p, injectShell(read(p), { isMain: page === 'index.html' }));
    }

    // Capacitor 的 webDir 需要一个可用的根页面；index.html 已存在，无需额外处理。
    fs.rmSync(path.join(OUT, 'index-root.html'), { force: true });

    log('完成。生成目录：www/');
}

main();

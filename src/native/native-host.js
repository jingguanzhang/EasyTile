/**
 * EasyTile Android 原生能力适配层（Capacitor Bridge 封装）
 * =========================================================================
 * 目标：
 *   1. 在 Capacitor Android WebView 中检测原生能力（window.Capacitor.Plugins）；
 *   2. 文件保存：桌面模式保持“下载目录”，移动端写入 App 外部文档目录
 *      Android/data/<package>/files/Documents/EasyTile，并可调起系统“打开方式/分享”；
 *   3. 文件打开：<input type="file"> 在 Android WebView 中原生可用，无需额外适配；
 *   4. 状态栏 / 键盘 / 返回键 / 横竖屏 的系统级适配。
 * 设计原则：
 *   - 纯浏览器与 WebView2 桌面宿主下本文件完全静默（不改变原有行为）；
 *   - 只依赖 @capacitor/core 注入的 window.Capacitor，不打包任何 node 模块；
 *   - 所有 API 均返回 Promise，失败时静默回退到浏览器默认实现。
 */
const NativeHost = (() => {
    const cap = (typeof window !== 'undefined' && window.Capacitor) ? window.Capacitor : null;

    /** 是否运行在 Capacitor 原生壳（Android / iOS）中 */
    function isNative() {
        try {
            return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
        } catch (e) {
            return false;
        }
    }

    function platform() {
        try {
            return (cap && typeof cap.getPlatform === 'function') ? cap.getPlatform() : 'web';
        } catch (e) {
            return 'web';
        }
    }

    function plugin(name) {
        if (!isNative()) return null;
        try {
            return (cap.Plugins && cap.Plugins[name]) ? cap.Plugins[name] : null;
        } catch (e) {
            return null;
        }
    }

    /** 统一的提示入口：优先使用页面已有的 showToast */
    function toast(msg) {
        try {
            if (typeof window.showToast === 'function') {
                window.showToast(msg);
                return;
            }
            const el = document.getElementById('toast-msg');
            if (el) {
                el.textContent = msg;
                const box = document.getElementById('toast-container');
                if (box) {
                    box.classList.remove('opacity-0', 'translate-y-2');
                    box.classList.add('opacity-100', 'translate-y-0');
                    setTimeout(() => {
                        box.classList.add('opacity-0', 'translate-y-2');
                        box.classList.remove('opacity-100', 'translate-y-0');
                    }, 2600);
                    return;
                }
            }
            console.log('[NativeHost]', msg);
        } catch (e) { /* 忽略 */ }
    }

    /* ----------------------------- 屏幕 / 视图 ----------------------------- */

    /** 是否处于手机竖屏（宽度小于 900 且高度大于宽度） */
    function isPortraitPhone() {
        if (typeof window === 'undefined') return false;
        const w = window.innerWidth || document.documentElement.clientWidth || 0;
        const h = window.innerHeight || document.documentElement.clientHeight || 0;
        return w < 900 && h > w;
    }

    /**
     * 进入横屏画布：手机竖屏时，横屏才有足够画布面积。
     * 使用 Screen Orientation API（Android WebView 支持）；失败时静默。
     */
    async function lockLandscape() {
        try {
            if (screen.orientation && typeof screen.orientation.lock === 'function') {
                await screen.orientation.lock('landscape');
                return true;
            }
        } catch (e) { /* 需要全屏或用户手势，失败可忽略 */ }
        return false;
    }

    async function unlockOrientation() {
        try {
            if (screen.orientation && typeof screen.orientation.unlock === 'function') {
                screen.orientation.unlock();
            }
        } catch (e) { /* 忽略 */ }
    }

    /** 状态栏：使用浅色背景 + 深色图标，与工具栏一致 */
    function styleStatusBar() {
        const sb = plugin('StatusBar');
        if (!sb) return;
        try {
            sb.setStyle({ style: 'LIGHT' }).catch(() => {});
            if (typeof sb.setBackgroundColor === 'function') {
                sb.setBackgroundColor({ color: '#FFFFFF' }).catch(() => {});
            }
            sb.setOverlaysWebView({ overlay: false }).catch(() => {});
        } catch (e) { /* 忽略 */ }
    }

    function hideSplash(delayMs) {
        const sp = plugin('SplashScreen');
        if (!sp) return;
        const run = () => { try { sp.hide().catch(() => {}); } catch (e) { /* 忽略 */ } };
        if (delayMs > 0) setTimeout(run, delayMs); else run();
    }

    function hideKeyboardOnEnter(root) {
        // Android 默认“回车即完成”，仅在键盘可见时收起，避免遮挡画布
        try {
            const kb = plugin('Keyboard');
            if (!kb) return;
            (root || document).addEventListener('keydown', (e) => {
                // 只处理“输入数字/文字后回车”，不吞掉 Ctrl 组合键与文本域换行
                if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
                const t = e.target;
                if (!t || t.tagName === 'TEXTAREA') return;
                kb.hide().catch(() => {});
            }, true);
        } catch (e) { /* 忽略 */ }
    }

    /** 主题色 / 安全区：写入 CSS 变量，供页面布局使用 */
    function syncViewportInsets() {
        try {
            const root = document.documentElement;
            const probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;top:0;left:0;height:env(safe-area-inset-top);width:env(safe-area-inset-left);pointer-events:none;visibility:hidden;';
            document.body.appendChild(probe);
            const top = probe.getBoundingClientRect().height || 0;
            probe.remove();
            root.style.setProperty('--sat', top + 'px');
            root.classList.toggle('is-native', isNative());
            root.classList.toggle('is-phone-portrait', isPortraitPhone());
        } catch (e) { /* 忽略 */ }
    }

    return {
        isNative,
        isPortraitPhone,
        platform,
        plugin,
        toast,
        lockLandscape,
        unlockOrientation,
        styleStatusBar,
        hideSplash,
        hideKeyboardOnEnter,
        syncViewportInsets
    };
})();

if (typeof window !== 'undefined') window.NativeHost = NativeHost;

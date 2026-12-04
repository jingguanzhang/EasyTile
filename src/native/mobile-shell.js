/**
 * EasyTile 移动端交互壳（MobileShell）
 * =========================================================================
 * 仅在窄屏 / 触屏设备上启用，桌面浏览器不产生任何 DOM 变化。
 *
 * 解决的 4 个核心问题：
 *   1. 布局：桌面版 286px + 324px 双栏在手机上把画布挤没了
 *      → 左右侧栏改为抽屉，底部新增“左侧 / 画布 / 右侧”核心 Tab 栏；
 *   2. 操作：鼠标 hover / 右键 / 滚轮 / 双击在触屏上不可用
 *      → 画布支持单指平移、双指捏合缩放、长按呼出尺寸改长；
 *   3. 系统：Android 返回键默认直接退出
 *      → 依次关闭抽屉 / 弹窗 / 取消当前工具，都没有时才允许退出；
 *   4. 输入：软键盘遮挡画布与弹窗
 *      → 输入完成回车即收起键盘，键盘弹出时自动滚动到输入框。
 *
 * 依赖：native-host.js（NativeHost）、Capacitor 插件（可选）
 *       以及 app.js 暴露的 window.EasyTileBridge（可选，用于切换工具）。
 */
const MobileShell = (() => {
    const MOBILE_MQ = '(max-width: 900px)';
    const TOUCH_CLASS = 'is-touch';
    let initialized = false;
    let mql = null;
    let tabbar = null;
    let scrim = null;

    function isMobileViewport() {
        return !!(mql && mql.matches);
    }

    function isEnabled() {
        // 触屏设备或原生壳：启用移动交互；桌面窄窗口也启用（抽屉比挤压更合理）
        return isMobileViewport();
    }

    function q(id) {
        return document.getElementById(id);
    }

    /* --------------------------- 桥接：与 app.js 通信 --------------------------- */

    function bridge() {
        return (typeof window !== 'undefined' && window.EasyTileBridge) ? window.EasyTileBridge : null;
    }

    function notifyBridge(event, detail) {
        try {
            const b = bridge();
            if (b && typeof b[event] === 'function') b[event](detail);
        } catch (e) { /* 忽略 */ }
        try {
            window.dispatchEvent(new CustomEvent('easytile:' + event, { detail }));
        } catch (e) { /* 忽略 */ }
    }

    /* ------------------------------ 抽屉控制 ------------------------------ */

    function hasOpenDrawer() {
        return document.body.classList.contains('mobile-left-open') ||
            document.body.classList.contains('mobile-right-open');
    }

    function closeDrawers() {
        document.body.classList.remove('mobile-left-open', 'mobile-right-open', 'mobile-drawer-open');
        syncTabs();
    }

    function openDrawer(side) {
        document.body.classList.remove('mobile-left-open', 'mobile-right-open');
        document.body.classList.add(side === 'left' ? 'mobile-left-open' : 'mobile-right-open', 'mobile-drawer-open');
        syncTabs();
        // 抽屉打开后滚动到顶部，便于看到第一个分组
        const panel = side === 'left' ? document.querySelector('.workstation-sidebar-left') : document.querySelector('.workstation-sidebar-right');
        if (panel) panel.scrollTop = 0;
    }

    function toggleDrawer(side) {
        const cls = side === 'left' ? 'mobile-left-open' : 'mobile-right-open';
        if (document.body.classList.contains(cls)) closeDrawers();
        else openDrawer(side);
    }

    /* ------------------------------ 底部 Tab 栏 ------------------------------ */

    function buildTabbar() {
        if (tabbar) return tabbar;
        tabbar = document.createElement('nav');
        tabbar.className = 'mobile-tabbar';
        tabbar.setAttribute('aria-label', '移动端工具栏');
        tabbar.innerHTML = `
            <button type="button" class="mobile-tab" data-mobile-action="left" title="墙体与空间设置">
                <i class="ph ph-sliders-horizontal"></i>
                <span>参数</span>
            </button>
            <button type="button" class="mobile-tab is-active" data-mobile-action="canvas" title="返回画布">
                <i class="ph ph-polygon"></i>
                <span>画布</span>
            </button>
            <button type="button" class="mobile-tab" data-mobile-action="right" title="3D 预览与用量汇总">
                <i class="ph ph-cube"></i>
                <span>用量</span>
            </button>
            <button type="button" class="mobile-tab" data-mobile-action="tools" title="更多工具（与顶部工具栏相同）">
                <i class="ph ph-squares-four"></i>
                <span>工具</span>
            </button>
            <button type="button" class="mobile-tab" data-mobile-action="export" title="导出图纸与算量表">
                <i class="ph ph-download-simple"></i>
                <span>导出</span>
            </button>
        `;
        tabbar.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-mobile-action]');
            if (!btn) return;
            const action = btn.dataset.mobileAction;
            if (action === 'left') toggleDrawer('left');
            else if (action === 'right') toggleDrawer('right');
            else if (action === 'canvas') closeDrawers();
            else if (action === 'tools') openRibbonTools();
            else if (action === 'export') openRibbonMenu('btn-export-menu');
        });
        // 放在底部状态栏之后、页面最末
        document.body.appendChild(tabbar);
        return tabbar;
    }

    function syncTabs() {
        if (!tabbar) return;
        const left = document.body.classList.contains('mobile-left-open');
        const right = document.body.classList.contains('mobile-right-open');
        tabbar.querySelectorAll('.mobile-tab').forEach((b) => {
            const a = b.dataset.mobileAction;
            b.classList.toggle('is-active', (a === 'left' && left) || (a === 'right' && right) || (a === 'canvas' && !left && !right));
        });
    }

    /** 打开顶部 Ribbon 的“工具”折叠面板（复用桌面已有的折叠逻辑） */
    function openRibbonTools() {
        closeDrawers();
        const center = q('ribbon-center');
        const toggle = q('btn-ribbon-tools-toggle');
        if (!center || !toggle) return;
        if (!center.classList.contains('is-collapsed')) {
            // 宽屏下工具栏本就展开：滚动到起始位置即可
            center.scrollTo({ left: 0, behavior: 'smooth' });
            return;
        }
        const isOpen = center.classList.contains('is-open');
        if (!isOpen) toggle.click();
    }

    /** 打开顶部 Ribbon 的某个下拉菜单（导出 / 工程） */
    function openRibbonMenu(triggerId) {
        closeDrawers();
        const trigger = q(triggerId);
        if (!trigger) return;
        const dropdown = trigger.closest('.ribbon-dropdown');
        if (!dropdown) return;
        // 桌面端靠 hover 展开；移动端点击时切换 .open 类（配合 mobile.css 中的规则）
        document.querySelectorAll('.ribbon-dropdown.open').forEach((d) => { if (d !== dropdown) d.classList.remove('open'); });
        dropdown.classList.add('open');
        // 若桌面逻辑绑定了点击展开，这里不重复触发；确保滚动时菜单可见
        triggerBlurAfterOpen();
    }

    function triggerBlurAfterOpen() {
        setTimeout(() => {
            document.querySelectorAll('.ribbon-dropdown.open').forEach((d) => {
                // 点击菜单项或点击外部后关闭
                const onDocClick = (ev) => {
                    if (!d.contains(ev.target)) {
                        d.classList.remove('open');
                        document.removeEventListener('pointerdown', onDocClick, true);
                    }
                };
                setTimeout(() => document.addEventListener('pointerdown', onDocClick, true), 0);
            });
        }, 0);
    }

    /* --------------------------- 安全区与尺寸同步 --------------------------- */

    function syncViewportClass() {
        const root = document.documentElement;
        const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
        root.classList.toggle(TOUCH_CLASS, !!isTouch);
        root.classList.toggle('is-mobile', isMobileViewport());
        if (tabbar) tabbar.style.display = isMobileViewport() ? '' : 'none';
        if (!isMobileViewport()) closeDrawers();
    }

    /* ------------------------------ 返回键处理 ------------------------------ */

    /**
     * 拦截 Android 返回键：按“弹窗 → 抽屉 → 工具 / 选中 → 退出”的优先级处理。
     * 返回 true 表示已消费（阻止默认退出）。
     */
    function handleBackButton() {
        // 1) 任何可见弹窗（Tailwind 的 hidden 类或 .is-open 弹层）
        const overlays = Array.from(document.querySelectorAll('.tc-modal-mask, [role="dialog"], .ws-window'))
            .filter((el) => el && !el.classList.contains('hidden') && el.offsetParent !== null);
        if (overlays.length) {
            // 优先点击弹窗内的关闭按钮，复用原有清理逻辑
            const top = overlays[overlays.length - 1];
            const closeBtn = top.querySelector('[id^="btn-close"], .ws-close, [title^="关闭"]');
            if (closeBtn) { closeBtn.click(); return true; }
        }
        // 2) 抽屉
        if (hasOpenDrawer()) { closeDrawers(); return true; }
        // 3) 顶部下拉 / 浮层
        const openDropdown = document.querySelector('.ribbon-dropdown.open');
        if (openDropdown) { openDropdown.classList.remove('open'); return true; }
        // 4) 当前工具 / 选中态：交给 app.js 处理（Esc 同义）
        const b = bridge();
        if (b && typeof b.hasActiveInteraction === 'function' && b.hasActiveInteraction()) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            return true;
        }
        return false;
    }

    function bindBackButton() {
        const app = (typeof NativeHost !== 'undefined' && NativeHost.plugin) ? NativeHost.plugin('App') : null;
        if (!app || typeof app.addListener !== 'function') return;
        app.addListener('backButton', () => {
            if (handleBackButton()) return;
            try {
                const exit = window.confirm('退出 EasyTile？未保存的工程草稿会自动保存在本机。');
                if (exit) app.exitApp();
            } catch (e) {
                app.exitApp();
            }
        }).catch(() => {});
    }

    /* ------------------------------ 输入与键盘 ------------------------------ */

    function bindKeyboardAdjust() {
        // 键盘弹出时，把获得焦点的输入框滚动到可视区域
        if (!window.visualViewport) return;
        const vv = window.visualViewport;
        const onResize = () => {
            const el = document.activeElement;
            if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
            setTimeout(() => {
                try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* 忽略 */ }
            }, 60);
        };
        vv.addEventListener('resize', onResize);
        if (typeof NativeHost !== 'undefined') NativeHost.hideKeyboardOnEnter(document);
    }

    /* ------------------------------ 移动端适配的桌面交互替代 ------------------------------ */

    function patchDesktopInteractions() {
        // 1) 双击改长在触屏不可用 → 已在手势中通过长按补足
        // 2) 右键取消绘制 → 触屏无右键，返回键 / Esc 已覆盖
        // 3) 悬停下拉菜单在触屏不可用 → ribbon-dropdown 点击切换
        document.addEventListener('click', (e) => {
            if (!isMobileViewport()) return;
            const trigger = e.target.closest('.ribbon-dropdown-trigger');
            if (!trigger) return;
            const dropdown = trigger.closest('.ribbon-dropdown');
            if (!dropdown) return;
            // 只处理尚未展开的情况；展开时允许原有逻辑或外部点击关闭
            if (!dropdown.classList.contains('open')) {
                document.querySelectorAll('.ribbon-dropdown.open').forEach((d) => { if (d !== dropdown) d.classList.remove('open'); });
                dropdown.classList.add('open');
                e.stopPropagation();
                triggerBlurAfterOpen();
            } else {
                dropdown.classList.remove('open');
                e.stopPropagation();
            }
        }, true);
    }

    /* ------------------------------ 启动 / 停止 ------------------------------ */

    function mountScrim() {
        if (scrim) return;
        scrim = document.createElement('div');
        scrim.className = 'mobile-scrim';
        scrim.addEventListener('click', closeDrawers);
        document.body.appendChild(scrim);
    }

    function mountDrawerCloseButtons() {
        [['.workstation-sidebar-left', '参数设置'], ['.workstation-sidebar-right', '3D 与用量']].forEach(([sel, label]) => {
            const panel = document.querySelector(sel);
            if (!panel || panel.querySelector('.mobile-drawer-close')) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'mobile-drawer-close';
            btn.innerHTML = `<i class="ph ph-caret-down"></i><span>收起${label}</span>`;
            btn.addEventListener('click', closeDrawers);
            panel.insertBefore(btn, panel.firstChild);
        });
    }

    /* ---------------------- 图标字体可用性检测（LFS 缺失兜底） ---------------------- */

    /**
     * assets/fonts/tilecalc-icons.woff 走 Git LFS。若未拉取，4 个铺法图标会是空白。
     * 用 FontFaceSet.check() 检测字形是否可用；不可用时给 <html> 打标记，
     * 由 mobile.css 用 ▤▥▨▧ 等几何字符替代，按钮仍可辨认。
     */
    function detectIconFont() {
        const root = document.documentElement;
        const FONT = 'TileCalcIcons';
        // 私有区码位 \e916 属于该字体；若字体未加载，check 返回 false
        const glyph = '\ue916';
        let ok = true;
        try {
            if (document.fonts && typeof document.fonts.check === 'function') {
                ok = document.fonts.check(`16px "${FONT}"`, glyph);
            }
        } catch (e) {
            ok = true; // 检测不可用时不下结论，避免误伤
        }
        root.classList.toggle('icon-font-missing', !ok);
        return ok;
    }

    function init() {
        if (initialized) return;
        initialized = true;
        mql = window.matchMedia(MOBILE_MQ);
        detectIconFont();
        // 字体可能异步加载完成，加载后再检测一次
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(detectIconFont).catch(() => {});
            if (document.fonts.addEventListener) {
                document.fonts.addEventListener('loadingdone', detectIconFont);
            }
        }
        buildTabbar();
        mountScrim();
        mountDrawerCloseButtons();
        if (typeof TouchGestures !== 'undefined') TouchGestures.bindAll();
        bindBackButton();
        bindKeyboardAdjust();
        patchDesktopInteractions();
        syncViewportClass();

        mql.addEventListener('change', () => {
            syncViewportClass();
            if (typeof NativeHost !== 'undefined') NativeHost.syncViewportInsets();
            // 画布尺寸随视口变化重新计算（app.js 已监听 resize，这里只补一次）
            window.dispatchEvent(new Event('resize'));
        });

        // 原生端：状态栏 / 启动图 / 首次进入横屏提示
        if (typeof NativeHost !== 'undefined' && NativeHost.isNative()) {
            NativeHost.syncViewportInsets();
            NativeHost.styleStatusBar();
            NativeHost.hideSplash(900);
            notifyBridge('onNativeReady', { platform: NativeHost.platform() });
        }
    }

    return {
        init,
        detectIconFont,
        isEnabled,
        isMobileViewport,
        openDrawer,
        closeDrawers,
        toggleDrawer,
        handleBackButton,
        openRibbonTools,
        openRibbonMenu,
        syncTabs
    };
})();

if (typeof window !== 'undefined') window.MobileShell = MobileShell;

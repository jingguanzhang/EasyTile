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

    /** 是否为工作站主页面（有侧栏 + 画布的工作区结构） */
    function isWorkstationPage() {
        return !!(document.querySelector('.workstation-sidebar-left')
            || document.querySelector('#main-canvas')
            || document.querySelector('.workstation-footer'));
    }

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

    /**
     * 竖屏底栏：导航 Tab + 「更多」面板
     * ---------------------------------------------------------------------
     * 桌面版底部有一条状态栏（8 个显示开关 + 生成报价）。手机竖屏若同时保留
     * 状态栏和导航栏，会吃掉 ~152px（约 19% 屏高），画布只剩一半。
     *
     * 这里把两者合并为一条 56px 底栏：
     *   - 5 个导航 Tab（参数 / 画布 / 用量 / 工具 / 导出）
     *   - 「更多」按钮上滑面板，装状态栏的全部开关（从原 footer 搬运）
     * 原 footer 在竖屏下隐藏（见 mobile.css），横屏/平板仍保留。
     */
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
            <button type="button" class="mobile-tab mobile-tab-more" data-mobile-action="more" title="显示开关与报价">
                <i class="ph ph-dots-three-circle"></i>
                <span>更多</span>
            </button>
        `;
        tabbar.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-mobile-action]');
            if (!btn) return;
            const action = btn.dataset.mobileAction;
            if (action === 'left') toggleDrawer('left');
            else if (action === 'right') toggleDrawer('right');
            else if (action === 'canvas') { closeDrawers(); closeMoreSheet(); }
            else if (action === 'tools') openRibbonTools();
            else if (action === 'export') openRibbonMenu('btn-export-menu');
            else if (action === 'more') toggleMoreSheet();
        });
        document.body.appendChild(tabbar);
        buildMoreSheet();
        return tabbar;
    }

    /* --------------------------- 「更多」上滑面板 --------------------------- */

    let moreSheet = null;

    /** 从页面原有的底部状态栏搬运开关（保持勾选状态与事件绑定） */
    function buildMoreSheet() {
        if (moreSheet) return moreSheet;
        moreSheet = document.createElement('div');
        moreSheet.className = 'mobile-more-sheet';
        moreSheet.setAttribute('role', 'dialog');
        moreSheet.setAttribute('aria-label', '显示开关与报价');

        const head = document.createElement('div');
        head.className = 'mobile-more-head';
        head.innerHTML = '<span>显示与操作</span><button type="button" class="mobile-more-close" aria-label="关闭">'
            + '<i class="ph ph-x"></i></button>';
        head.querySelector('.mobile-more-close').addEventListener('click', closeMoreSheet);

        const body = document.createElement('div');
        body.className = 'mobile-more-body';

        // 1) 把桌面 footer 里的开关组整体移过来（DOM 搬移，事件与状态自然保留）
        const footer = document.querySelector('.workstation-footer');
        if (footer) {
            const groups = footer.querySelectorAll(':scope > div');
            const swtichGroup = groups[groups.length - 1];
            if (swtichGroup) {
                const cloned = swtichGroup.cloneNode(true);
                cloned.className = 'mobile-more-switches';
                // 克隆无法带事件：改为同步 checkbox 状态到原元素
                body.appendChild(cloned);
                syncSwitchClones(cloned, swtichGroup);
            }
        }

        // 2) 报价按钮（从右侧栏搬运一份入口，竖屏下不用打开抽屉就能生成）
        const quoteBtn = document.querySelector('#btn-open-quote');
        if (quoteBtn) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'mobile-more-quote';
            b.innerHTML = '<i class="ph ph-receipt"></i><span>生成报价单</span>';
            b.addEventListener('click', () => {
                closeMoreSheet();
                document.getElementById('btn-open-quote')?.click();
            });
            body.appendChild(b);
        }

        // 3) 画布全屏切换（竖屏专用：隐藏所有栏，一屏专心画图）
        const fsBtn = document.createElement('button');
        fsBtn.type = 'button';
        fsBtn.className = 'mobile-more-quote mobile-more-fullscreen';
        fsBtn.innerHTML = '<i class="ph ph-arrows-out"></i><span>画布全屏</span>';
        fsBtn.addEventListener('click', () => {
            closeMoreSheet();
            toggleCanvasFullscreen();
        });
        body.appendChild(fsBtn);

        moreSheet.appendChild(head);
        moreSheet.appendChild(body);
        document.body.appendChild(moreSheet);

        // 点击面板外关闭
        document.addEventListener('pointerdown', (e) => {
            if (!moreSheet || !moreSheet.classList.contains('is-open')) return;
            if (!moreSheet.contains(e.target) && !e.target.closest('[data-mobile-action="more"]')) {
                closeMoreSheet();
            }
        }, true);
        return moreSheet;
    }

    /** 克隆的开关：点击时转投原元素，并保持勾选态同步 */
    function syncSwitchClones(cloneRoot, sourceRoot) {
        const clones = cloneRoot.querySelectorAll('label');
        const sources = sourceRoot.querySelectorAll('label');
        clones.forEach((label, i) => {
            const src = sources[i];
            if (!src) return;
            const srcInput = src.querySelector('input[type=checkbox]');
            const dstInput = label.querySelector('input[type=checkbox]');
            if (dstInput && srcInput) dstInput.checked = srcInput.checked;
            label.addEventListener('click', (ev) => {
                ev.preventDefault();
                const si = src.querySelector('input[type=checkbox]');
                if (!si) return;
                si.click(); // 触发原绑定的 change 逻辑
                if (dstInput && si) {
                    dstInput.checked = si.checked;
                    label.classList.toggle('active', si.checked);
                }
            });
        });
    }

    function toggleMoreSheet() {
        if (!moreSheet) return;
        if (moreSheet.classList.contains('is-open')) closeMoreSheet();
        else openMoreSheet();
    }

    function openMoreSheet() {
        closeDrawers();
        if (!moreSheet) return;
        moreSheet.classList.add('is-open');
        document.body.classList.add('mobile-more-open');
        syncMoreSheetState();
    }

    function closeMoreSheet() {
        if (!moreSheet) return;
        moreSheet.classList.remove('is-open');
        document.body.classList.remove('mobile-more-open');
    }

    function isMoreSheetOpen() {
        return !!(moreSheet && moreSheet.classList.contains('is-open'));
    }

    /** 打开面板时把原 footer 的最新勾选状态同步到克隆控件 */
    function syncMoreSheetState() {
        const footer = document.querySelector('.workstation-footer');
        if (!footer || !moreSheet) return;
        const groups = footer.querySelectorAll(':scope > div');
        const srcGroup = groups[groups.length - 1];
        const dstGroup = moreSheet.querySelector('.mobile-more-switches');
        if (!srcGroup || !dstGroup) return;
        const srcs = srcGroup.querySelectorAll('label');
        dstGroup.querySelectorAll('label').forEach((label, i) => {
            const si = srcs[i]?.querySelector('input[type=checkbox]');
            const di = label.querySelector('input[type=checkbox]');
            if (si && di) { di.checked = si.checked; label.classList.toggle('active', si.checked); }
        });
    }

    /* --------------------- 竖屏首次使用提示（一次性） --------------------- */

    /**
     * 竖屏第一次进入画布时给一条 3 秒提示，告诉用户：
     *   · 「更多 → 画布全屏」可让画布铺满屏幕
     *   · 横屏能获得更宽的绘图区
     * 只提示一次（localStorage 记住），不打扰老用户。
     */
    function maybeShowPortraitTip() {
        if (!isMobileViewport() || !isPortrait()) return;
        let seen = false;
        try { seen = localStorage.getItem('easytile.portraitTip') === '1'; } catch (e) { /* 忽略 */ }
        if (seen) return;
        try { localStorage.setItem('easytile.portraitTip', '1'); } catch (e) { /* 忽略 */ }

        const tip = document.createElement('div');
        tip.className = 'mobile-portrait-tip';
        tip.innerHTML = '<span>提示：点「更多 → 画布全屏」可让画布铺满屏幕；横屏能获得更宽的绘图区</span>'
            + '<button type="button" aria-label="知道了"><i class="ph ph-x"></i></button>';
        const dismiss = () => {
            tip.classList.add('is-hiding');
            setTimeout(() => tip.remove(), 260);
        };
        tip.querySelector('button').addEventListener('click', dismiss);
        document.body.appendChild(tip);
        setTimeout(dismiss, 3600);
    }

    function isPortrait() {
        return window.innerHeight > window.innerWidth;
    }

    /* ---------------------------- 画布全屏模式 ---------------------------- */

    let canvasFullscreen = false;

    function toggleCanvasFullscreen() {
        canvasFullscreen = !canvasFullscreen;
        document.documentElement.classList.toggle('mobile-canvas-fullscreen', canvasFullscreen);
        // 画布尺寸变化，通知渲染层重算
        window.dispatchEvent(new Event('resize'));
        if (canvasFullscreen) {
            notifyBridge('onCanvasFullscreen', { on: true });
            // 全屏时给一个显眼的退出入口
            ensureFullscreenExit();
        } else {
            document.querySelector('.mobile-fs-exit')?.remove();
        }
    }

    function ensureFullscreenExit() {
        if (document.querySelector('.mobile-fs-exit')) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mobile-fs-exit';
        b.innerHTML = '<i class="ph ph-arrows-in"></i><span>退出全屏</span>';
        b.addEventListener('click', () => {
            if (canvasFullscreen) toggleCanvasFullscreen();
        });
        document.body.appendChild(b);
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
        if (!isMobileViewport()) {
            closeDrawers();
            closeMoreSheet();
            if (canvasFullscreen) toggleCanvasFullscreen();
        }
    }

    /* ---------------------------- 数字输入增强 ---------------------------- */

    /**
     * 触屏上没有键盘上下键，`type=number` 的原生步进器也不显示。
     * 这里给数字输入框补一对 ± 按钮，步长取 input 的 step 属性，
     * 并对齐 min/max 边界。只处理带 step 的输入，避免误伤自由文本。
     */
    function enhanceNumberInputs() {
        const enhanced = new WeakSet();

        function decorate(input) {
            if (enhanced.has(input)) return;
            if (input.type !== 'number') return;
            const step = parseFloat(input.getAttribute('step')) || 1;
            // 已经是 combo-input 一员的，按钮挂在组合框内，避免破坏布局
            const host = input.closest('.combo-input');
            const parent = host || input.parentElement;
            if (!parent) return;
            enhanced.add(input);
            parent.classList.add('has-number-stepper');

            const wrap = document.createElement('span');
            wrap.className = 'num-stepper';
            wrap.innerHTML = '<button type="button" class="num-step num-step-down" tabindex="-1" aria-label="减少">'
                + '<i class="ph ph-minus"></i></button>'
                + '<button type="button" class="num-step num-step-up" tabindex="-1" aria-label="增加">'
                + '<i class="ph ph-plus"></i></button>';

            const bump = (dir) => {
                const min = input.min !== '' ? parseFloat(input.min) : -Infinity;
                const max = input.max !== '' ? parseFloat(input.max) : Infinity;
                let v = parseFloat(input.value);
                if (!isFinite(v)) v = isFinite(min) ? min : 0;
                v = Math.min(max, Math.max(min, v + dir * step));
                // 按 step 对齐，避免浮点误差堆积
                const base = isFinite(min) ? min : 0;
                v = base + Math.round((v - base) / step) * step;
                v = Math.min(max, Math.max(min, v));
                input.value = String(Number(v.toFixed(6)));
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
            };

            wrap.querySelector('.num-step-up').addEventListener('click', (e) => { e.preventDefault(); bump(+1); });
            wrap.querySelector('.num-step-down').addEventListener('click', (e) => { e.preventDefault(); bump(-1); });

            if (host) {
                // combo-input 内部：绝对定位在右侧（单位标签之前）
                host.appendChild(wrap);
            } else {
                // 普通输入：包一层相对定位容器
                const box = document.createElement('span');
                box.className = 'num-stepper-host';
                input.parentNode.insertBefore(box, input);
                box.appendChild(input);
                box.appendChild(wrap);
            }
        }

        function scan(root) {
            (root || document).querySelectorAll('input[type=number]').forEach(decorate);
        }

        scan(document);
        // 面板是动态渲染的，监听新增节点
        if (window.MutationObserver) {
            const mo = new MutationObserver((records) => {
                for (const r of records) {
                    r.addedNodes && r.addedNodes.forEach((n) => {
                        if (n.nodeType !== 1) return;
                        if (n.matches && n.matches('input[type=number]')) decorate(n);
                        if (n.querySelectorAll) n.querySelectorAll('input[type=number]').forEach(decorate);
                    });
                }
            });
            mo.observe(document.body, { childList: true, subtree: true });
        }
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
        // 2) 「更多」上滑面板
        if (isMoreSheetOpen()) { closeMoreSheet(); return true; }
        // 3) 画布全屏
        if (canvasFullscreen) { toggleCanvasFullscreen(); return true; }
        // 4) 抽屉
        if (hasOpenDrawer()) { closeDrawers(); return true; }
        // 5) 顶部下拉 / 浮层
        const openDropdown = document.querySelector('.ribbon-dropdown.open');
        if (openDropdown) { openDropdown.classList.remove('open'); return true; }
        // 6) 当前工具 / 选中态：交给 app.js 处理（Esc 同义）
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

    /**
     * 键盘避让（竖屏输入的核心）
     * ---------------------------------------------------------------------
     * 竖屏下输入框集中在抽屉/弹窗里，键盘弹起会遮住下半屏。这里：
     *   1. 用 visualViewport 算出键盘占用高度，写入 --keyboard-height；
     *   2. 给 <html> 加 keyboard-open 标记，CSS 据此收起底栏、缩短弹窗；
     *   3. 把聚焦的输入框滚动到可见区中部（留出键盘高度余量）；
     * `adjustResize` 在 Android 上会改变 innerHeight，但 iOS/部分 ROM 不会，
     * 所以两条路径都要覆盖。
     */
    function bindKeyboardAdjust() {
        const root = document.documentElement;
        const INPUT_SEL = /^(INPUT|TEXTAREA|SELECT)$/;

        function applyKeyboardState() {
            const vv = window.visualViewport;
            let kb = 0;
            if (vv) {
                // visualViewport 的高度差即键盘（含浏览器 UI）占用
                kb = Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
            }
            // 小于 120px 视为浏览器地址栏抖动，不算键盘
            const open = kb > 120;
            root.style.setProperty('--keyboard-height', open ? kb + 'px' : '0px');
            root.classList.toggle('keyboard-open', open);
            return open;
        }

        function scrollFocusedIntoView(open) {
            const el = document.activeElement;
            if (!el || !INPUT_SEL.test(el.tagName)) return;
            setTimeout(() => {
                try {
                    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
                } catch (e) { /* 忽略 */ }
            }, open ? 120 : 60);
        }

        if (window.visualViewport) {
            const vv = window.visualViewport;
            const onVV = () => { const open = applyKeyboardState(); if (open) scrollFocusedIntoView(true); };
            vv.addEventListener('resize', onVV);
            vv.addEventListener('scroll', onVV);
        } else {
            // 没有 visualViewport：退化为 focus 状态判断
            document.addEventListener('focusin', (e) => {
                if (INPUT_SEL.test(e.target.tagName)) {
                    root.classList.add('keyboard-open');
                    root.style.setProperty('--keyboard-height', '280px');
                    scrollFocusedIntoView(true);
                }
            });
            document.addEventListener('focusout', () => {
                setTimeout(() => {
                    if (!INPUT_SEL.test(document.activeElement?.tagName || '')) {
                        root.classList.remove('keyboard-open');
                        root.style.setProperty('--keyboard-height', '0px');
                    }
                }, 80);
            });
        }

        // 失焦时重置（部分机型不触发 visualViewport change）
        document.addEventListener('focusout', () => {
            setTimeout(() => {
                if (!INPUT_SEL.test(document.activeElement?.tagName || '')) {
                    applyKeyboardState();
                }
            }, 120);
        });

        // 回车收起键盘（单行输入）
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            const t = e.target;
            if (!t || t.tagName !== 'INPUT') return;
            if (t.type === 'number' || t.inputMode === 'numeric') {
                e.preventDefault();
                t.blur();
            }
        });

        applyKeyboardState();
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

    /**
     * 抽屉横滑关闭
     * ---------------------------------------------------------------------
     * 竖屏下抽屉占满大部分宽度，右上角的关闭按钮对左手用户不友好。
     * 支持：左抽屉左滑关闭、右抽屉右滑关闭（与系统侧滑返回手势一致）。
     * 只在抽屉内部的「非滚动区」起手时生效，避免干扰面板内的列表滚动。
     */
    function bindDrawerSwipe() {
        const THRESHOLD = 64;   // 位移阈值（px）
        const SLOP = 14;        // 纵向容差：超过则判定为滚动，不拦截
        let tracking = null;

        function attach(panel, side) {
            if (!panel || panel.dataset.swipeBound === '1') return;
            panel.dataset.swipeBound = '1';

            panel.addEventListener('pointerdown', (e) => {
                if (e.pointerType === 'mouse') return;
                if (!isMobileViewport()) return;
                if (!document.body.classList.contains(`mobile-${side}-open`)) return;
                tracking = { id: e.pointerId, x: e.clientX, y: e.clientY, side, panel };
            }, { passive: true });

            panel.addEventListener('pointermove', (e) => {
                if (!tracking || e.pointerId !== tracking.id) return;
                const dx = e.clientX - tracking.x;
                const dy = Math.abs(e.clientY - tracking.y);
                // 纵向位移明显 → 视为滚动，放弃本次判定
                if (dy > SLOP) { tracking = null; return; }
                // 方向不对（左抽屉右滑 / 右抽屉左滑）→ 放弃
                if (tracking.side === 'left' && dx > 0) return;
                if (tracking.side === 'right' && dx < 0) return;
                // 达到阈值即关闭
                if (Math.abs(dx) >= THRESHOLD) {
                    closeDrawers();
                    tracking = null;
                }
            }, { passive: true });

            const reset = () => { tracking = null; };
            panel.addEventListener('pointerup', reset, { passive: true });
            panel.addEventListener('pointercancel', reset, { passive: true });
        }

        // 抽屉可能是延迟渲染的，用 MutationObserver 兜底
        const bindAll = () => {
            attach(document.querySelector('.workstation-sidebar-left'), 'left');
            attach(document.querySelector('.workstation-sidebar-right'), 'right');
        };
        bindAll();
        if (window.MutationObserver) {
            new MutationObserver(bindAll).observe(document.body, { childList: true, subtree: false });
        }
    }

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
        // 只在工作站主页面（index.html）初始化移动壳。
        // quote/tukuan/help 等页面同样会加载本脚本（构建时统一注入），
        // 但它们没有侧栏 / 画布 / 底部状态栏，注入导航底栏只会碍事。
        if (!isWorkstationPage()) return;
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
        bindDrawerSwipe();
        if (typeof TouchGestures !== 'undefined') TouchGestures.bindAll();
        bindBackButton();
        bindKeyboardAdjust();
        enhanceNumberInputs();
        patchDesktopInteractions();
        syncViewportClass();

        mql.addEventListener('change', () => {
            syncViewportClass();
            if (typeof NativeHost !== 'undefined') NativeHost.syncViewportInsets();
            // 画布尺寸随视口变化重新计算（app.js 已监听 resize，这里只补一次）
            window.dispatchEvent(new Event('resize'));
        });

        // 原生端：状态栏 / 启动图 / 首次竖屏使用提示
        if (typeof NativeHost !== 'undefined' && NativeHost.isNative()) {
            NativeHost.syncViewportInsets();
            NativeHost.styleStatusBar();
            NativeHost.hideSplash(900);
            notifyBridge('onNativeReady', { platform: NativeHost.platform() });
        }
        maybeShowPortraitTip();
    }

    return {
        init,
        detectIconFont,
        openMoreSheet,
        closeMoreSheet,
        isMoreSheetOpen,
        toggleCanvasFullscreen,
        isCanvasFullscreen: () => canvasFullscreen,
        toggleMoreSheet,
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

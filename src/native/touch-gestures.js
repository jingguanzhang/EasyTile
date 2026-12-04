/**
 * EasyTile 画布触摸手势层（TouchGestures）
 * =========================================================================
 * 为什么需要：桌面版画布完全基于鼠标事件（mousedown / mousemove / wheel /
 * dblclick / contextmenu），Android WebView 在触屏上不会产生这些事件，
 * 导致手机端无法平移、无法缩放、无法双击改尺寸。
 *
 * 做法：在画布上叠加一层“指针事件 → 鼠标语义”的转换器：
 *   单指点按   → mousedown + mouseup（选择 / 放置门窗 / 画墙落点）
 *   单指拖动   → 中键按下 + mousemove + mouseup（平移画布，与按住空格拖动一致）
 *   双指捏合   → wheel 事件（以两指中点为缩放中心，复用原有缩放逻辑）
 *   长按 480ms → dblclick（调用原有“双击尺寸改长 / 墙体属性”逻辑）
 *
 * 关键：只监听 pointerType === 'touch' 的指针，鼠标事件不受影响；
 *       不阻止 app.js 自己的监听，只是额外派发合成事件。
 */
const TouchGestures = (() => {
    let bound = false;

    const LONG_PRESS_MS = 480;
    const TAP_SLOP_PX = 8;
    const DRAG_START_PX = 6;

    function makeMouse(type, x, y, extra) {
        return new MouseEvent(type, Object.assign({
            clientX: x,
            clientY: y,
            screenX: x,
            screenY: y,
            bubbles: true,
            cancelable: true,
            view: window,
            button: 0,
            buttons: 0
        }, extra || {}));
    }

    function makeWheel(x, y, deltaY) {
        return new WheelEvent('wheel', {
            clientX: x,
            clientY: y,
            deltaY: deltaY,
            deltaMode: 0,
            bubbles: true,
            cancelable: true,
            view: window
        });
    }

    /**
     * 给一个 canvas 绑手势。
     * @param {HTMLCanvasElement} canvas
     * @param {{onTap?:Function}} [opts]
     */
    function attach(canvas, opts = {}) {
        if (!canvas || canvas.dataset.touchBound === '1') return;
        canvas.dataset.touchBound = '1';

        const pointers = new Map();
        let mode = 'idle';            // idle | tap | drag | pinch | longpress
        let startX = 0, startY = 0;
        let lastX = 0, lastY = 0;
        let pinchBase = 0;
        let longPressTimer = null;
        let suppressTap = false;

        function clearLongPress() {
            if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        }

        function fireTap(x, y) {
            canvas.dispatchEvent(makeMouse('mousedown', x, y, { button: 0, buttons: 1 }));
            // 让 app.js 的 drag 逻辑先建立，再松开
            setTimeout(() => {
                canvas.dispatchEvent(makeMouse('mouseup', x, y, { button: 0, buttons: 0 }));
                window.dispatchEvent(makeMouse('mouseup', x, y, { button: 0, buttons: 0 }));
                try { opts.onTap && opts.onTap(x, y); } catch (e) { /* 忽略 */ }
            }, 30);
        }

        function fireDragStart(x, y) {
            // 中键语义 = 平移（app.js: e.button === 1 进入 isPanning）
            canvas.dispatchEvent(makeMouse('mousedown', x, y, { button: 1, buttons: 4 }));
        }

        function fireDragMove(x, y) {
            canvas.dispatchEvent(makeMouse('mousemove', x, y, { button: 1, buttons: 4 }));
        }

        function fireDragEnd(x, y) {
            canvas.dispatchEvent(makeMouse('mouseup', x, y, { button: 1, buttons: 0 }));
            window.dispatchEvent(makeMouse('mouseup', x, y, { button: 1, buttons: 0 }));
        }

        function fireLongPress(x, y) {
            // 先取消可能存在的选中拖动，再派发双击
            canvas.dispatchEvent(makeMouse('mousedown', x, y, { button: 0, buttons: 1 }));
            canvas.dispatchEvent(makeMouse('mouseup', x, y, { button: 0, buttons: 0 }));
            canvas.dispatchEvent(makeMouse('dblclick', x, y, { button: 0, buttons: 0 }));
            if (navigator.vibrate) { try { navigator.vibrate(14); } catch (e) { /* 忽略 */ } }
        }

        canvas.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse') return;
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const count = pointers.size;

            if (count === 1) {
                mode = 'tap';
                suppressTap = false;
                startX = lastX = e.clientX;
                startY = lastY = e.clientY;
                clearLongPress();
                longPressTimer = setTimeout(() => {
                    longPressTimer = null;
                    if (mode === 'tap') {
                        mode = 'longpress';
                        suppressTap = true;
                        fireLongPress(startX, startY);
                    }
                }, LONG_PRESS_MS);
            } else if (count === 2) {
                clearLongPress();
                suppressTap = true;
                // 若已进入拖动，先结束平移，避免捏合与平移交织
                if (mode === 'drag') fireDragEnd(lastX, lastY);
                const pts = Array.from(pointers.values());
                pinchBase = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
                mode = 'pinch';
            }
            try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        }, { passive: true });

        canvas.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'mouse') return;
            if (!pointers.has(e.pointerId)) return;
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (mode === 'pinch' && pointers.size >= 2) {
                const pts = Array.from(pointers.values()).slice(0, 2);
                const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
                const cx = (pts[0].x + pts[1].x) / 2;
                const cy = (pts[0].y + pts[1].y) / 2;
                const ratio = dist / pinchBase;
                if (Math.abs(ratio - 1) > 0.015) {
                    // 每次滚轮步长约 1.12 倍：把总比例换算成离散的滚轮事件
                    const steps = Math.max(-3, Math.min(3, Math.log(ratio) / Math.log(1.12)));
                    if (Math.abs(steps) > 0.25) {
                        canvas.dispatchEvent(makeWheel(cx, cy, steps > 0 ? -100 : 100));
                        pinchBase = dist;
                    }
                }
                return;
            }

            if (mode === 'tap') {
                const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
                if (moved > TAP_SLOP_PX) {
                    clearLongPress();
                    // 判定为拖动：延迟到超过阈值后再进入，避免误触平移
                    if (moved > DRAG_START_PX) {
                        mode = 'drag';
                        fireDragStart(startX, startY);
                        fireDragMove(e.clientX, e.clientY);
                    }
                }
                return;
            }

            if (mode === 'drag') {
                fireDragMove(e.clientX, e.clientY);
                lastX = e.clientX;
                lastY = e.clientY;
            }
        }, { passive: true });

        function endPointer(e) {
            if (e.pointerType === 'mouse') return;
            const wasMode = mode;
            pointers.delete(e.pointerId);
            clearLongPress();

            if (pointers.size === 0) {
                if (wasMode === 'drag') {
                    fireDragEnd(e.clientX, e.clientY);
                } else if (wasMode === 'tap' && !suppressTap) {
                    fireTap(e.clientX, e.clientY);
                }
                mode = 'idle';
                suppressTap = false;
            } else if (pointers.size === 1 && wasMode === 'pinch') {
                // 捏合中途抬起一指：回到待定状态，避免直接触发点击
                mode = 'tap';
                suppressTap = true;
                const p = Array.from(pointers.values())[0];
                startX = lastX = p.x;
                startY = lastY = p.y;
            }
            try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        }

        canvas.addEventListener('pointerup', endPointer, { passive: true });
        canvas.addEventListener('pointercancel', (e) => {
            if (e.pointerType === 'mouse') return;
            if (mode === 'drag') fireDragEnd(e.clientX, e.clientY);
            pointers.delete(e.pointerId);
            clearLongPress();
            mode = 'idle';
            suppressTap = false;
        }, { passive: true });

        // 触屏长按会弹出系统菜单，这里统一屏蔽（鼠标右键逻辑不受影响）
        canvas.addEventListener('contextmenu', (e) => {
            if (e.pointerType === 'touch' || e.sourceCapabilities) e.preventDefault();
        });
    }

    /** 页面启动后自动绑定主画布与立面画布 */
    function bindAll() {
        if (bound) return;
        bound = true;
        const main = document.getElementById('main-canvas');
        if (main) attach(main);
        const elev = document.getElementById('elev-canvas');
        if (elev) attach(elev);
        // 立面画布在进入立面模式后才创建：用 MutationObserver 兜底
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(() => {
                const c = document.getElementById('elev-canvas');
                if (c) attach(c);
            }).observe(document.body, { childList: true, subtree: true });
        }
    }

    return { attach, bindAll };
})();

if (typeof window !== 'undefined') window.TouchGestures = TouchGestures;

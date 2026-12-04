/**
 * app.js 与移动端外壳之间的桥接（在 app.js 内以 <script> 方式使用）
 * =========================================================================
 * 用途：
 *   1. 让 MobileShell 能够查询“当前是否有进行中的交互”（返回键 / Esc 使用）；
 *   2. 允许移动端外壳主动切换工具、打开面板、缩放画布；
 *   3. 把 showToast 暴露到 window，供原生适配层复用。
 *
 * 注意：本段代码不依赖任何 DOM，仅操作 app.js 内部的 STATE 与函数，
 *       因此必须放在 app.js 的 IIFE 内部（构建脚本会把它插入到指定锚点）。
 */
/* ==== EasyTileBridge:start ==== */
window.EasyTileBridge = {
    /** 当前是否有未完成的交互（绘制中 / 选中 / 删除确认等），用于返回键拦截 */
    hasActiveInteraction() {
        if (STATE.wallStartVertex) return true;
        if (STATE.tool && STATE.tool !== 'select') return true;
        if (STATE.selected || STATE.selectedWallIds.size) return true;
        if (STATE.isDragging || STATE.isPanning) return true;
        if (STATE.measurePoints && STATE.measurePoints.length) return true;
        return false;
    },
    /** 切换工具（供底部工具栏使用） */
    setTool(name) {
        try { setTool(name); render(); } catch (e) { /* 忽略 */ }
    },
    /** 以画布中心缩放 */
    zoom(factor) {
        try { zoomBy(factor); } catch (e) { /* 忽略 */ }
    },
    /** 适应视图 */
    fit() {
        try {
            if (typeof Elevation !== 'undefined' && Elevation.isActive()) Elevation.fit();
            else { fitCanvasToContent(); render(); }
        } catch (e) { /* 忽略 */ }
    },
    /** 保存当前工程（触发原有保存流程） */
    save() {
        try { document.getElementById('btn-save-json')?.click(); } catch (e) { /* 忽略 */ }
    },
    /** 撤销 / 重做 */
    undo() { try { undo(); } catch (e) { /* 忽略 */ } },
    redo() { try { redo(); } catch (e) { /* 忽略 */ } },
    toast(msg) { try { showToast(msg); } catch (e) { /* 忽略 */ } },
    /** 当前工具名（移动端工具栏高亮用） */
    currentTool() { return STATE.tool; },
    /** 进入 / 退出立面 */
    isElevation() {
        try { return typeof Elevation !== 'undefined' && Elevation.isActive(); } catch (e) { return false; }
    }
};

// 让 HTML 内联事件与原生适配层也能直接调用提示
window.showToast = window.showToast || ((msg) => { try { showToast(msg); } catch (e) { /* 忽略 */ } });
/* ==== EasyTileBridge:end ==== */

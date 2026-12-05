/**
 * Capacitor 运行时引导（在 Capacitor 核心之后、业务脚本之前加载）
 * =========================================================================
 * Capacitor 原生壳会在页面里注入：
 *   window.Capacitor = { DEBUG, isLoggingEnabled, Plugins: {…}, PluginHeaders: […] }
 * 以及一份 native-bridge.js，提供 nativePromise / nativeCallback / fromNative 等方法。
 *
 * 本文件负责补全“即使 native-bridge 未注入”也能工作所需的最小能力：
 *   1. 若 nativeBridge 已存在（正常原生启动），不重复实现；
 *   2. 否则基于 window.androidBridge（Android WebView 提供的 JS 接口）建立
 *      postMessage → callbackId → Promise 的调用链；
 *   3. 补齐 getPlatform / isNativePlatform / convertFileSrc 等常用方法。
 *
 * 这样做的收益：网页里所有 Capacitor 插件调用都走同一套可靠通道，
 * 且可在无原生壳时安全降级（window.Capacitor 存在但 isNativePlatform() === false）。
 */
(function () {
    'use strict';
    var win = (typeof window !== 'undefined') ? window : globalThis;
    var cap = win.Capacitor;
    if (!cap) return;

    var isAndroid = !!(win.androidBridge && typeof win.androidBridge.postMessage === 'function');
    var isIOS = !!(win.webkit && win.webkit.messageHandlers && win.webkit.messageHandlers.bridge);

    // 已由 Capacitor 原生壳初始化过：只补齐缺失字段，保持其实现
    if (typeof cap.nativePromise === 'function') {
        cap.getPlatform = cap.getPlatform || function () { return isAndroid ? 'android' : (isIOS ? 'ios' : 'web'); };
        cap.isNativePlatform = cap.isNativePlatform || function () { return isAndroid || isIOS; };
        return;
    }

    var callbacks = new Map();
    var callbackIdCount = Math.floor(Math.random() * 134217728);

    function postToNative(data) {
        try {
            if (isAndroid) {
                win.androidBridge.postMessage(JSON.stringify(data));
                return true;
            }
            if (isIOS) {
                win.webkit.messageHandlers.bridge.postMessage(data);
                return true;
            }
        } catch (e) {
            if (win.console) win.console.error('[CapacitorBootstrap] postMessage 失败', e);
        }
        return false;
    }

    function returnResult(result) {
        if (!result) return;
        try {
            var stored = callbacks.get(result.callbackId);
            if (stored) {
                if (result.error) {
                    var err = new Error((result.error && (result.error.message || result.error)) || '原生调用失败');
                    Object.keys(result.error || {}).forEach(function (k) { err[k] = result.error[k]; });
                    if (typeof stored.reject === 'function') stored.reject(err);
                } else if (typeof stored.resolve === 'function') {
                    stored.resolve(result.data);
                } else if (typeof stored.callback === 'function') {
                    stored.callback(result.data);
                }
                callbacks.delete(result.callbackId);
            }
        } catch (e) {
            if (win.console) win.console.error('[CapacitorBootstrap] 处理原生回调失败', e);
        }
    }

    cap.toNative = function (pluginName, methodName, options, storedCallback) {
        var callbackId = '-1';
        if (storedCallback && (typeof storedCallback.resolve === 'function' || typeof storedCallback.callback === 'function')) {
            callbackId = String(++callbackIdCount);
            callbacks.set(callbackId, storedCallback);
        }
        var ok = postToNative({
            callbackId: callbackId,
            pluginId: pluginName,
            methodName: methodName,
            options: options || {}
        });
        if (!ok && callbackId !== '-1') {
            callbacks.delete(callbackId);
            if (storedCallback && typeof storedCallback.reject === 'function') {
                storedCallback.reject(new Error('原生桥不可用'));
            }
        }
        return callbackId;
    };

    cap.fromNative = returnResult;

    cap.nativeCallback = function (pluginName, methodName, options, callback) {
        if (typeof options === 'function') { callback = options; options = null; }
        return cap.toNative(pluginName, methodName, options, { callback: callback });
    };

    cap.nativePromise = function (pluginName, methodName, options) {
        return new Promise(function (resolve, reject) {
            cap.toNative(pluginName, methodName, options, { resolve: resolve, reject: reject });
        });
    };

    cap.getPlatform = cap.getPlatform || function () { return isAndroid ? 'android' : (isIOS ? 'ios' : 'web'); };
    cap.isNativePlatform = function () { return isAndroid || isIOS; };
    cap.isPluginAvailable = function (name) {
        return !!(cap.Plugins && cap.Plugins[name]) ||
            !!(cap.PluginHeaders && cap.PluginHeaders.some(function (p) { return p.name === name; }));
    };
    cap.convertFileSrc = cap.convertFileSrc || function (p) { return p; };

    // Android WebView：native-bridge 通过 androidBridge.onmessage 接收回调
    if (isAndroid && typeof win.androidBridge.onmessage !== 'function') {
        win.androidBridge.onmessage = function (event) {
            try { returnResult(JSON.parse(event.data)); } catch (e) { /* 忽略 */ }
        };
    }

    // 原生壳未注入 PluginHeaders 时，用静态插件清单兜底（与 capacitor.plugins.json 对应）
    if (!cap.PluginHeaders || !cap.PluginHeaders.length) {
        cap.PluginHeaders = [
            { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }, { name: 'exitApp', rtype: 'none' }] },
            { name: 'Filesystem', methods: [{ name: 'readFile', rtype: 'promise' }, { name: 'writeFile', rtype: 'promise' }, { name: 'appendFile', rtype: 'promise' }, { name: 'deleteFile', rtype: 'promise' }, { name: 'mkdir', rtype: 'promise' }, { name: 'readdir', rtype: 'promise' }, { name: 'getUri', rtype: 'promise' }, { name: 'stat', rtype: 'promise' }] },
            { name: 'Share', methods: [{ name: 'share', rtype: 'promise' }, { name: 'canShare', rtype: 'promise' }] },
            { name: 'StatusBar', methods: [{ name: 'setStyle', rtype: 'promise' }, { name: 'setBackgroundColor', rtype: 'promise' }, { name: 'setOverlaysWebView', rtype: 'promise' }, { name: 'show', rtype: 'promise' }, { name: 'hide', rtype: 'promise' }] },
            { name: 'Keyboard', methods: [{ name: 'show', rtype: 'promise' }, { name: 'hide', rtype: 'promise' }] },
            { name: 'SplashScreen', methods: [{ name: 'show', rtype: 'promise' }, { name: 'hide', rtype: 'promise' }] },
            { name: 'Export', methods: [{ name: 'saveAndOpen', rtype: 'promise' }, { name: 'save', rtype: 'promise' }] }
        ];
    }

    // 确保各插件代理可用（registerPlugin 是幂等的：重复注册会返回同一代理）
    if (typeof cap.registerPlugin === 'function') {
        ['App', 'Filesystem', 'Share', 'StatusBar', 'Keyboard', 'SplashScreen', 'Export'].forEach(function (name) {
            try { cap.registerPlugin(name); } catch (e) { /* 忽略 */ }
        });
    }
})();

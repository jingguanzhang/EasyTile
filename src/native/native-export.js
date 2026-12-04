/**
 * EasyTile 移动端 / 原生导出适配
 * =========================================================================
 * 目标：让所有“导出”路径在 Android WebView 中真正可用。
 *
 * 现状问题：
 *   1. WebView 中 <a download> 的 Blob 下载通常被忽略（不弹保存、也不落盘）；
 *   2. 用户需要把 .xlsx / .pdf / .dxf 发给微信、QQ、WPS，浏览器下载体验缺失；
 *   3. 桌面模式下导出到“下载”目录，移动端需要到 App 专属目录且能直接打开。
 *
 * 解决方式：
 *   - 优先调用本应用自带的原生插件 Export.saveAndOpen（写入“下载/EasyTile”，
 *     可免权限，保存后调起系统“打开方式”）；
 *   - 其次调用 @capacitor/filesystem 写文件，并通过 @capacitor/share 分享；
 *   - 都没有时（桌面浏览器 / WebView2）原样走 DesktopHost.saveBlob 的降级逻辑。
 *
 * 对外暴露与 DesktopHost.saveBlob 完全一致的返回结构：
 *   { saved, cancelled, path, name, revision }
 */
const NativeExport = (() => {
    const SAVE_DIR = 'EasyTile';
    let sharePluginWarned = false;

    function plugin(name) {
        return (typeof NativeHost !== 'undefined' && NativeHost.plugin) ? NativeHost.plugin(name) : null;
    }

    function isNative() {
        return typeof NativeHost !== 'undefined' && NativeHost.isNative && NativeHost.isNative();
    }

    function extOf(name) {
        const m = /\.([^.\\/]+)$/.exec(String(name || ''));
        return m ? m[1].toLowerCase() : '';
    }

    function mimeOf(name) {
        switch (extOf(name)) {
            case 'pdf': return 'application/pdf';
            case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            case 'dxf': return 'image/vnd.dxf';
            case 'dwg': return 'application/acad';
            case 'jpg':
            case 'jpeg': return 'image/jpeg';
            case 'png': return 'image/png';
            case 'json':
            case 'tcalc': return 'application/json';
            default: return 'application/octet-stream';
        }
    }

    /** Blob / Uint8Array / 字符串统一转 base64（原生插件按 base64 写入） */
    async function toBase64(blobOrData) {
        if (typeof blobOrData === 'string') {
            return { base64: btoa(unescape(encodeURIComponent(blobOrData))), encoding: 'base64' };
        }
        if (blobOrData instanceof Uint8Array || blobOrData instanceof ArrayBuffer) {
            const u8 = blobOrData instanceof Uint8Array ? blobOrData : new Uint8Array(blobOrData);
            let bin = '';
            const CHUNK = 0x8000;
            for (let i = 0; i < u8.length; i += CHUNK) {
                bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
            }
            return { base64: btoa(bin), encoding: 'base64' };
        }
        if (blobOrData instanceof Blob) {
            return { blob: blobOrData, encoding: 'base64' };
        }
        return { base64: btoa(unescape(encodeURIComponent(String(blobOrData)))), encoding: 'base64' };
    }

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const s = String(reader.result || '');
                const idx = s.indexOf(',');
                resolve(idx >= 0 ? s.slice(idx + 1) : s);
            };
            reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
            reader.readAsDataURL(blob);
        });
    }

    /**
     * 保存文件（主入口）。返回值与 DesktopHost.saveBlob 一致。
     * @param {Blob|Uint8Array|string} data 文件内容
     * @param {string} filename 文件名（含扩展名）
     * @param {{mime?:string, encoding?:string, open?:boolean}} opts
     */
    async function saveBlob(data, filename, opts = {}) {
        const name = String(filename || 'EasyTile-export');
        const mime = opts.mime || mimeOf(name);

        // 非原生环境：交回原有浏览器 / 桌面实现
        if (!isNative()) {
            if (typeof DesktopHost !== 'undefined' && DesktopHost.saveBlob) {
                return DesktopHost.saveBlob(data, name, opts);
            }
            return browserDownload(data, name, mime);
        }

        // 1) 首选应用自带原生插件（免权限 + 保存后可打开）
        const exporter = plugin('Export');
        if (exporter && typeof exporter.saveAndOpen === 'function') {
            try {
                let payload;
                if (data instanceof Blob) {
                    payload = { data: await blobToBase64(data), encoding: 'base64' };
                } else if (typeof data === 'string' && opts.encoding === 'base64') {
                    payload = { data, encoding: 'base64' };
                } else if (typeof data === 'string') {
                    payload = { data, encoding: 'utf8' };
                } else {
                    const conv = await toBase64(data);
                    payload = { data: conv.base64, encoding: 'base64' };
                }

                const res = await exporter.saveAndOpen({
                    filename: name,
                    mime,
                    encoding: payload.encoding,
                    data: payload.data,
                    open: opts.open !== false
                });

                if (res && res.saved) {
                    notifySaved(name, res.location || ('下载/' + SAVE_DIR + '/' + name), opts);
                    return {
                        saved: true,
                        cancelled: false,
                        path: res.uri || res.location || name,
                        name,
                        revision: null
                    };
                }
            } catch (err) {
                console.warn('[NativeExport] Export 插件保存失败，回退 Filesystem：', err);
            }
        }

        // 2) 回退：Capacitor Filesystem + Share
        const fs = plugin('Filesystem');
        if (fs && typeof fs.writeFile === 'function') {
            try {
                let b64;
                if (data instanceof Blob) b64 = await blobToBase64(data);
                else if (typeof data === 'string' && opts.encoding !== 'base64') {
                    b64 = btoa(unescape(encodeURIComponent(data)));
                } else if (typeof data === 'string') b64 = data;
                else {
                    const conv = await toBase64(data);
                    b64 = conv.base64;
                }

                const written = await fs.writeFile({
                    path: `${SAVE_DIR}/${name}`,
                    data: b64,
                    directory: 'DOCUMENTS',
                    encoding: 'base64',
                    recursive: true
                });

                notifySaved(name, written && written.uri ? written.uri : ('文档/' + SAVE_DIR + '/' + name), opts);

                // 保存后调起分享面板：用户可选择 WPS / 微信 等直接发送
                if (opts.open !== false) {
                    const share = plugin('Share');
                    if (share && typeof share.share === 'function') {
                        try {
                            const uriRes = await fs.getUri({ path: `${SAVE_DIR}/${name}`, directory: 'DOCUMENTS' });
                            const fileUri = (uriRes && uriRes.uri) ? uriRes.uri : written.uri;
                            if (fileUri) {
                                await share.share({
                                    title: name,
                                    text: 'EasyTile 导出文件',
                                    url: fileUri,
                                    dialogTitle: '打开或分享 ' + name
                                });
                            }
                        } catch (e) {
                            if (!sharePluginWarned) {
                                sharePluginWarned = true;
                                console.warn('[NativeExport] 分享面板调用失败：', e);
                            }
                        }
                    }
                }

                return {
                    saved: true,
                    cancelled: false,
                    path: (written && written.uri) || name,
                    name,
                    revision: null
                };
            } catch (err) {
                console.warn('[NativeExport] Filesystem 保存失败：', err);
            }
        }

        // 3) 最后兜底：浏览器下载（部分 WebView 支持）
        const res = browserDownload(data, name, mime);
        if (!res.saved) {
            NativeHost.toast('文件保存失败，请检查存储空间或权限');
        }
        return res;
    }

    function browserDownload(data, name, mime) {
        try {
            const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = name;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
            NativeHost.toast(`已导出：${name}`);
            return { saved: true, cancelled: false, path: null, name, revision: null };
        } catch (e) {
            return { saved: false, cancelled: false, path: null, name, revision: null, error: e };
        }
    }

    function notifySaved(name, location, opts) {
        if (opts && opts.silent) return;
        NativeHost.toast(`已保存到 ${location}`);
        // 通知页面其余模块（例如刷新“最近工程”）
        try {
            window.dispatchEvent(new CustomEvent('easytile:file-saved', { detail: { name, location } }));
        } catch (e) { /* 忽略 */ }
    }

    return {
        isNative,
        saveBlob,
        mimeOf,
        toBase64
    };
})();

if (typeof window !== 'undefined') window.NativeExport = NativeExport;

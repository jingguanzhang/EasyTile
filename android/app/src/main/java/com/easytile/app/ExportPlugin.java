package com.easytile.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * EasyTile 原生导出插件。
 *
 * 网页通过 window.Capacitor.Plugins.Export.saveAndOpen({...}) 调用（Promise 返回）。
 * 保存策略（按 Android 版本自动选择）：
 *   - Android 10+（API 29+）：写入 MediaStore.Downloads/EasyTile，无需任何存储权限，
 *     文件出现在系统“文件/下载”应用中，可以直接分享给微信/QQ；
 *   - Android 7–9：写入公共“下载/EasyTile”目录，并触发媒体扫描；
 *   - 兜底：写入 App 私有外部目录 Android/data/<package>/files/EasyTile。
 *
 * 保存成功后默认调起系统“打开方式”选择器（open=true），
 * 用户可直接用 WPS / CAD 阅读器 / 图片查看器打开，或选择微信发送。
 */
@CapacitorPlugin(name = "Export")
public class ExportPlugin extends Plugin {

    private static final String SUB_DIR = "EasyTile";

    @PluginMethod
    public void saveAndOpen(PluginCall call) {
        handleSave(call, true);
    }

    /**
     * 保存实现（save 与 saveAndOpen 共用）。
     * openAfterSave 默认值来自调用方，但允许调用参数 open=false 覆盖。
     */
    private void handleSave(PluginCall call, boolean defaultOpen) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        if (filename == null || filename.isEmpty()) {
            call.reject("filename 不能为空");
            return;
        }
        if (data == null) {
            call.reject("data 不能为空");
            return;
        }

        // 编码默认 utf8：与 native-export.js 的传参保持一致。
        // 只有显式声明 base64（如 JPG/PDF/DXF 等二进制）时才做 Base64 解码。
        String encoding = call.getString("encoding", "utf8");
        boolean isBase64 = "base64".equalsIgnoreCase(encoding);
        String mime = call.getString("mime", guessMime(filename));
        Boolean openParam = call.getBoolean("open");
        boolean openAfterSave = openParam != null ? openParam : defaultOpen;

        byte[] bytes;
        try {
            bytes = isBase64
                ? Base64.decode(stripDataUrl(data), Base64.DEFAULT)
                : data.getBytes(StandardCharsets.UTF_8);
        } catch (Exception e) {
            call.reject("文件数据解码失败：" + e.getMessage());
            return;
        }

        try {
            SavedFile saved = saveToDownloads(filename, mime, bytes);
            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("name", filename);
            result.put("uri", saved.uri != null ? saved.uri.toString() : "");
            result.put("location", saved.location);
            result.put("shareable", saved.contentUri != null);
            call.resolve(result);

            if (openAfterSave) {
                openExternally(saved, mime, filename);
            }
        } catch (Exception e) {
            call.reject("保存失败：" + e.getMessage(), e);
        }
    }

    /** 仅保存，不打开 */
    @PluginMethod
    public void save(PluginCall call) {
        handleSave(call, false);
    }

    private static class SavedFile {
        Uri uri;            // MediaStore 或 file://
        Uri contentUri;     // 用于 ACTION_VIEW / ACTION_SEND 的 content://
        String location;    // 展示给用户的路径描述
    }

    private SavedFile saveToDownloads(String filename, String mime, byte[] bytes) throws Exception {
        SavedFile out = new SavedFile();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Android 10+：MediaStore，免权限
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + File.separator + SUB_DIR);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            ContentResolver resolver = getContext().getContentResolver();
            Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            Uri item = resolver.insert(collection, values);
            if (item == null) throw new Exception("无法创建下载目录文件");

            try (OutputStream os = resolver.openOutputStream(item)) {
                if (os == null) throw new Exception("无法写入下载目录");
                os.write(bytes);
                os.flush();
            }

            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(item, values, null, null);

            out.uri = item;
            out.contentUri = item;
            out.location = "下载/EasyTile/" + filename;
            return out;
        }

        // Android 7–9：公共下载目录
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), SUB_DIR);
        File file = writeToDir(dir, filename, bytes);
        MediaScannerConnection.scanFile(getContext(), new String[]{file.getAbsolutePath()}, new String[]{mime}, null);
        out.uri = Uri.fromFile(file);
        out.contentUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        out.location = "下载/EasyTile/" + filename;
        return out;
    }

    private File writeToDir(File dir, String filename, byte[] bytes) throws Exception {
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("无法创建目录：" + dir.getAbsolutePath());
        }
        File file = new File(dir, filename);
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(bytes);
        }
        return file;
    }

    private void openExternally(SavedFile saved, String mime, String filename) {
        try {
            Uri target = saved.contentUri;
            if (target == null) return;
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(target, mime);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(Intent.createChooser(intent, "打开 " + filename).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception ignored) {
            // 没有可用的查看器时不打扰用户，文件已保存成功
        }
    }

    private static String stripDataUrl(String data) {
        int idx = data.indexOf(',');
        return (idx >= 0 && data.startsWith("data:")) ? data.substring(idx + 1) : data;
    }

    private static String guessMime(String filename) {
        int dot = filename.lastIndexOf('.');
        if (dot >= 0) {
            String ext = filename.substring(dot + 1).toLowerCase();
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (mime != null) return mime;
            switch (ext) {
                case "tcalc": return "application/json";
                case "dwg": return "application/acad";
                case "dxf": return "image/vnd.dxf";
                case "xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
                default: break;
            }
        }
        return "application/octet-stream";
    }
}

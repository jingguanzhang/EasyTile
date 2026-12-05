package com.easytile.app;

import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

/**
 * EasyTile Android 主界面。
 *
 * 与默认 BridgeActivity 的差异：
 *   1. 注册原生导出插件 {@link ExportPlugin}（保存到“下载/EasyTile”并调起系统“打开方式”）；
 *   2. 全面屏：让 WebView 内容延伸到系统栏之下，由网页中的 safe-area 变量自行留白；
 *   3. 状态栏使用浅色背景 + 深色图标，与工作站顶部工具栏一致；
 *   4. 保持屏幕常亮（施工现场长时间查看排砖图），通过 configChanges 避免旋转重建。
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ExportPlugin.class);
        super.onCreate(savedInstanceState);

        // 屏幕常亮：施工现场平板/手机常被用作电子图纸
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
            getBridge().getWebView().setVerticalScrollBarEnabled(false);
            getBridge().getWebView().setHorizontalScrollBarEnabled(false);
        }

        setupSystemBars();
    }

    /**
     * 返回键兜底：网页层（mobile-shell.js）会通过 backButton 事件消费返回键，
     * 但当 WebView 尚未就绪或页面未加载完成时，交由系统默认行为（退出），
     * 避免出现“按键无响应”。
     *
     * 注意：Capacitor 的 App 插件已监听 onBackPressed；这里只做安全网，
     * 不重复消费事件。
     */
    @Override
    public void onBackPressed() {
        try {
            super.onBackPressed();
        } catch (Exception ignored) {
            // 极端情况下（WebView 未初始化）直接结束，避免卡死
            finish();
        }
    }

    /** 状态栏：浅色背景、深色图标；导航栏同样处理，避免底部黑条 */
    private void setupSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View decor = getWindow().getDecorView();
        // getInsetsController 在部分 ROM 上可能返回 null，需判空
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decor);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        // 把安全区内边距交给网页：CSS 使用 env(safe-area-inset-*) 无法在部分
        // Android WebView 中取得系统栏高度，因此这里注入自定义 CSS 变量。
        ViewCompat.setOnApplyWindowInsetsListener(decor, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            final String js = String.format(
                "(function(){var r=document.documentElement;if(!r)return;" +
                    "r.style.setProperty('--sat','%dpx');r.style.setProperty('--sab','%dpx');" +
                    "r.style.setProperty('--sal','%dpx');r.style.setProperty('--sar','%dpx');})();",
                bars.top, bars.bottom, bars.left, bars.right
            );
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
            }
            return insets;
        });
    }
}

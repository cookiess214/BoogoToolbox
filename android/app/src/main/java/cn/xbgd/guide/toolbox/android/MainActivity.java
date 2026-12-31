package cn.xbgd.guide.toolbox.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {

    public static final String ASSET_HOST = "appassets.androidplatform.net";
    public static final String ENTRY_URL = "https://" + ASSET_HOST + "/assets/web/index.html";
    // 允许经原生代理访问的站点（JSON / 图片等跨域资源）：星光小站 + 布谷终端
    private static final String[] PROXY_HOST_SUFFIXES = {"xbgd.sanha2333.cn", "xbgdtool.com"};
    // 允许在 WebView 内以 iframe 内嵌的站点：剥离 X-Frame-Options / CSP 后返回给 WebView
    private static final String[] EMBED_HOST_SUFFIXES = {"xbgdtool.com", "dongwanzhi.com"};
    private static final String DEFAULT_UA = "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 BoogoToolbox";

    private static boolean hostMatches(String host, String[] suffixes) {
        if (host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        for (String s : suffixes) {
            if (h.equals(s) || h.endsWith("." + s)) return true;
        }
        return false;
    }

    private static String charsetOf(String contentType) {
        if (contentType == null) return null;
        int i = contentType.toLowerCase(java.util.Locale.ROOT).indexOf("charset=");
        if (i < 0) return null;
        String cs = contentType.substring(i + 8).trim();
        int semi = cs.indexOf(';');
        if (semi >= 0) cs = cs.substring(0, semi);
        cs = cs.replace("\"", "").trim();
        return cs.isEmpty() ? null : cs;
    }

    private static String mimeOf(String contentType) {
        if (contentType == null || contentType.isEmpty()) return "application/octet-stream";
        int semi = contentType.indexOf(';');
        String m = (semi >= 0 ? contentType.substring(0, semi) : contentType).trim();
        return m.isEmpty() ? "application/octet-stream" : m;
    }

    // 星光小站 / 布谷终端实时数据代理：WebView 内 https 页面直连外部 API 会受 CORS 与 Origin 头限制，
    // 前端请求 appassets.androidplatform.net/api/proxy?url=... 时由原生侧代为请求（仅白名单主机，GET）
    public static android.webkit.WebResourceResponse proxyIfNeeded(Uri uri) {
        if (uri == null || !ASSET_HOST.equals(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null || !path.startsWith("/api/proxy")) return null;
        String target = uri.getQueryParameter("url");
        if (target == null) return null;
        Uri tu;
        try { tu = Uri.parse(target); } catch (Throwable t) { return null; }
        if (!"https".equalsIgnoreCase(tu.getScheme()) || !hostMatches(tu.getHost(), PROXY_HOST_SUFFIXES)) return null;
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) new java.net.URL(target).openConnection();
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("User-Agent", DEFAULT_UA);
            int code = conn.getResponseCode();
            String ct = conn.getContentType();
            InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            if (stream == null) stream = new java.io.ByteArrayInputStream(new byte[0]);
            java.util.Map<String, String> headers = new java.util.HashMap<>();
            headers.put("Cache-Control", "no-store");
            return new android.webkit.WebResourceResponse(
                    mimeOf(ct), charsetOf(ct), code, conn.getResponseMessage(), headers, stream);
        } catch (Throwable t) {
            if (conn != null) conn.disconnect();
            return null;
        }
    }

    // 内嵌网页代理：布谷终端（禁止 iframe）与东挽枝工具站请求经原生补发并剥离 X-Frame-Options / CSP 头
    public static android.webkit.WebResourceResponse embedIfNeeded(Uri uri) {
        if (uri == null) return null;
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return null;
        if (!hostMatches(uri.getHost(), EMBED_HOST_SUFFIXES)) return null;
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) new java.net.URL(uri.toString()).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8");
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
            conn.setRequestProperty("User-Agent", DEFAULT_UA);
            int code = conn.getResponseCode();
            String ct = conn.getContentType();
            InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            if (stream == null) stream = new java.io.ByteArrayInputStream(new byte[0]);
            java.util.Map<String, String> headers = new java.util.HashMap<>();
            java.util.Map<String, java.util.List<String>> raw = conn.getHeaderFields();
            if (raw != null) {
                for (java.util.Map.Entry<String, java.util.List<String>> e : raw.entrySet()) {
                    String k = e.getKey();
                    if (k == null || e.getValue() == null) continue;
                    String lk = k.toLowerCase(java.util.Locale.ROOT);
                    if (lk.equals("x-frame-options") || lk.startsWith("content-security-policy")
                            || lk.equals("content-encoding") || lk.equals("content-length") || lk.equals("transfer-encoding")) continue;
                    StringBuilder sb = new StringBuilder();
                    for (String v : e.getValue()) {
                        if (sb.length() > 0) sb.append(", ");
                        sb.append(v);
                    }
                    headers.put(k, sb.toString());
                }
            }
            return new android.webkit.WebResourceResponse(mimeOf(ct), charsetOf(ct), code, conn.getResponseMessage(), headers, stream);
        } catch (Throwable t) {
            if (conn != null) conn.disconnect();
            return null;
        }
    }

    // WebView 统一拦截：内嵌站点 / 数据代理 / 本地 assets
    public static android.webkit.WebResourceResponse intercept(WebViewAssetLoader loader, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (request.getMethod() == null || "GET".equalsIgnoreCase(request.getMethod())) {
            android.webkit.WebResourceResponse embed = embedIfNeeded(url);
            if (embed != null) return embed;
        }
        android.webkit.WebResourceResponse proxy = proxyIfNeeded(url);
        if (proxy != null) return proxy;
        return loader.shouldInterceptRequest(url);
    }

    private WebView webView;
    private FrameLayout webContainer;
    private ProgressBar progress;
    private FrameLayout root;
    private UpdateManager.DownloadReceiver downloadReceiver;
    private boolean autoUpdateChecked;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CrashReporter.install(this);
        String lastCrash = CrashReporter.readLast(this);
        if (!lastCrash.isEmpty()) {
            CrashReporter.clear(this);
            showCrashReport(lastCrash);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        applyStatusBarTheme();

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setVisibility(View.GONE);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#C98A25")));

        webView = new WebView(this);
        // WebView 由渲染器自行合成内容，setPadding 对其不生效，
        // 必须把状态栏/导航栏安全区 padding 加在外层容器上
        webContainer = new FrameLayout(this);
        webContainer.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        root = new FrameLayout(this);
        root.addView(webContainer, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(progress, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, 6, Gravity.TOP));
        setContentView(root);

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.statusBars());
            Insets nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
            Insets cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout());
            int top = Math.max(bars.top, cutout.top);
            int bottom = Math.max(nav.bottom, cutout.bottom);
            int left = Math.max(bars.left, cutout.left);
            int right = Math.max(bars.right, cutout.right);
            webContainer.setPadding(left, top, right, bottom);
            FrameLayout.LayoutParams pp = (FrameLayout.LayoutParams) progress.getLayoutParams();
            pp.topMargin = top;
            progress.setLayoutParams(pp);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setUserAgentString(settings.getUserAgentString() + " XbgdAndroid/2.0.0");
        webView.addJavascriptInterface(new AndroidBridge(), "XbgdAndroid");

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(ASSET_HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return intercept(loader, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // iframe 内部页面（内嵌网页）与子框架导航留在 WebView 内加载
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if (ASSET_HOST.equals(uri.getHost())) return false;
                if ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                applyStatusBarTheme();
            }
        });

        webView.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                if (newProgress >= 100) progress.setVisibility(View.GONE);
                else progress.setVisibility(View.VISIBLE);
            }
        });

        downloadReceiver = new UpdateManager.DownloadReceiver();
        try {
            // Android 14+ 要求运行时注册的接收器显式声明是否可被导出，
            // 部分 ROM 对未标记的接收器直接抛 SecurityException 导致启动闪退。
            ContextCompat.registerReceiver(this, downloadReceiver,
                    new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                    ContextCompat.RECEIVER_NOT_EXPORTED);
        } catch (Throwable t) {
            downloadReceiver = null;
        }

        if (savedInstanceState != null) webView.restoreState(savedInstanceState);
        else webView.loadUrl(ENTRY_URL);
    }

    private class AndroidBridge {
        @JavascriptInterface
        public void checkUpdate() {
            runOnUiThread(() -> UpdateManager.check(MainActivity.this, true));
        }

        @JavascriptInterface
        public void toggleFloating() {
            runOnUiThread(() -> {
                try {
                    if (FloatingWindowService.isRunning()) {
                        stopService(new Intent(MainActivity.this, FloatingWindowService.class));
                        Toast.makeText(MainActivity.this, "悬浮窗已关闭", Toast.LENGTH_SHORT).show();
                    } else if (android.provider.Settings.canDrawOverlays(MainActivity.this)) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(new Intent(MainActivity.this, FloatingWindowService.class));
                        } else {
                            startService(new Intent(MainActivity.this, FloatingWindowService.class));
                        }
                        Toast.makeText(MainActivity.this, "悬浮窗已开启", Toast.LENGTH_SHORT).show();
                    } else {
                        Toast.makeText(MainActivity.this, "需要悬浮窗权限，请在设置中允许", Toast.LENGTH_LONG).show();
                        openOverlaySettings();
                    }
                } catch (Throwable t) {
                    Toast.makeText(MainActivity.this, "悬浮窗开启失败：" + t.getClass().getSimpleName(), Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void openFloatSettings() {
            runOnUiThread(MainActivity.this::openOverlaySettings);
        }

        @JavascriptInterface
        public boolean isFloating() {
            return FloatingWindowService.isRunning();
        }

        @JavascriptInterface
        public int getBallSize() {
            return FloatingWindowService.getBallSizeDp(MainActivity.this);
        }

        @JavascriptInterface
        public int getBallOpacity() {
            return FloatingWindowService.getBallOpacity(MainActivity.this);
        }

        @JavascriptInterface
        public void setBallSize(final int size) {
            runOnUiThread(() -> FloatingWindowService.setBallSizeDp(MainActivity.this, size));
        }

        @JavascriptInterface
        public void setBallOpacity(final int percent) {
            runOnUiThread(() -> FloatingWindowService.setBallOpacity(MainActivity.this, percent));
        }

        @JavascriptInterface
        public int getOverlayOpacity() {
            return FloatingWindowService.getOverlayOpacity(MainActivity.this);
        }

        @JavascriptInterface
        public void setOverlayOpacity(final int percent) {
            runOnUiThread(() -> FloatingWindowService.setOverlayOpacity(MainActivity.this, percent));
        }

        @JavascriptInterface
        public int getSearchOpacity() {
            return FloatingWindowService.getSearchOpacity(MainActivity.this);
        }

        @JavascriptInterface
        public void setSearchOpacity(final int percent) {
            runOnUiThread(() -> FloatingWindowService.setSearchOpacity(MainActivity.this, percent));
        }

        @JavascriptInterface
        public int getResultsTier() {
            return FloatingWindowService.getResultsTier(MainActivity.this);
        }

        @JavascriptInterface
        public void setResultsTier(final int tier) {
            runOnUiThread(() -> FloatingWindowService.setResultsTier(MainActivity.this, tier));
        }
    }

    private void openOverlaySettings() {
        try {
            startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Throwable ignored) {
        }
    }

    private void applyStatusBarTheme() {
        boolean dark = false;
        try (InputStream in = getAssets().open("web/data/config.json")) {
            StringBuilder sb = new StringBuilder();
            BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            String line;
            while ((line = reader.readLine()) != null) sb.append(line);
            String theme = new JSONObject(sb.toString()).optString("theme", "light");
            dark = "dark".equals(theme) || ("auto".equals(theme)
                    && (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                    == android.content.res.Configuration.UI_MODE_NIGHT_YES);
        } catch (Exception ignored) {
        }
        int bg = dark ? Color.parseColor("#17110B") : Color.parseColor("#F5ECD9");
        if (root != null) root.setBackgroundColor(bg);
        if (webView != null) webView.setBackgroundColor(bg);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int flags = WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS;
            if (!dark) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !dark) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            getWindow().getDecorView().setSystemUiVisibility(flags);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyStatusBarTheme();
        // 自动检查更新放在首帧渲染之后执行，避免阻塞/影响 onCreate
        if (!autoUpdateChecked) {
            autoUpdateChecked = true;
            try {
                UpdateManager.check(this, false);
            } catch (Throwable ignored) {
            }
        }
    }

    private void showCrashReport(String log) {
        try {
            new AlertDialog.Builder(this)
                    .setTitle("检测到上次启动异常")
                    .setMessage(log)
                    .setPositiveButton("复制日志", (d, w) -> {
                        try {
                            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("crash", log));
                            Toast.makeText(this, "已复制，请粘贴发给开发者", Toast.LENGTH_LONG).show();
                        } catch (Throwable ignored) {
                        }
                    })
                    .setNegativeButton("忽略", null)
                    .show();
        } catch (Throwable ignored) {
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        try {
            if (downloadReceiver != null) unregisterReceiver(downloadReceiver);
        } catch (Exception ignored) {
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}

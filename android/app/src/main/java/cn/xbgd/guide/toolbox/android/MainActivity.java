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
import android.content.pm.ActivityInfo;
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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {

    public static final String ASSET_HOST = "appassets.androidplatform.net";
    public static final String ENTRY_URL = "https://" + ASSET_HOST + "/assets/web/index.html";
    // 允许经原生代理访问的站点（JSON / 图片等跨域资源）：星光小站 + 星布终端
    private static final String[] PROXY_HOST_SUFFIXES = {"xbgd.sanha2333.cn", "xbgdtool.com", "starnook.ccslemon.com"};
    // 允许在 WebView 内以 iframe 内嵌的站点：剥离 X-Frame-Options / CSP 后返回给 WebView
    private static final String[] EMBED_HOST_SUFFIXES = {"xbgdtool.com", "dongwanzhi.com", "starnook.ccslemon.com"};
    // 内嵌 3D 试穿页：仅隐藏原站右侧控件面板，保留原站 WebGL 角色与自带视角/操作胶囊
    private static final String FITTING_EMBED_HEAD = "<style>"
            + "html,body,#root{width:100%;height:100%;margin:0;padding:0;overflow:hidden}"
            + ".fit{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important;width:100%;height:100%!important}"
            + ".fit-stage{height:100%!important}"
            + ".fit-panel{display:none!important}"
            + ".fit-bar .side-logo{display:none!important}"
            + "</style><script>(function(){"
            + "function findTab(l){if(!l)return null;var b=document.querySelectorAll('.fit-tabs button');"
            + "for(var i=0;i<b.length;i++){var t=(b[i].textContent||'').trim();if(t===l||t.indexOf(l)>=0)return b[i]}return null}"
            + "function selectItem(id,l){var tab=findTab(l);var go=function(){var e=document.querySelector('.fit-tile[data-id=\"'+String(id).replace(/[^0-9a-zA-Z_-]/g,'')+'\"]');if(e&&!e.classList.contains('on'))e.click()};"
            + "if(tab&&!tab.classList.contains('on')){tab.click();setTimeout(go,60)}else go()}"
            + "window.addEventListener('message',function(e){var d=e&&e.data;if(!d||d.type!=='xbgd-fitting')return;"
            + "if(d.action==='select')selectItem(d.id,d.tab);"
            + "else if(d.action==='clear')document.querySelectorAll('.fit-tile.on').forEach(function(b){b.click()})};"
            + "window.parent&&window.parent.postMessage({type:'xbgd-fitting-ready'},'*')})();</script>";
    private static final String DEFAULT_UA = "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 BoogoToolbox";
    // 视频区播放页使用的电脑端 UA：让 B 站官方播放器以桌面界面加载（支持拖动进度条）
    private static final String DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 BoogoToolbox";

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

    // 星光小站 / 星布终端实时数据代理：WebView 内 https 页面直连外部 API 会受 CORS 与 Origin 头限制，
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

    // 内嵌网页代理：星布终端（禁止 iframe）与东挽枝工具站请求经原生补发并剥离 X-Frame-Options / CSP 头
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
            InputStream out = stream;
            if (hostMatches(uri.getHost(), new String[]{"starnook.ccslemon.com"})
                    && uri.getPath() != null && uri.getPath().startsWith("/fitting")
                    && ct != null && ct.toLowerCase(java.util.Locale.ROOT).contains("text/html")) {
                try {
                    java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = stream.read(buf)) >= 0) bos.write(buf, 0, n);
                    String html = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                    int hi = html.toLowerCase(java.util.Locale.ROOT).indexOf("</head>");
                    if (hi >= 0) html = html.substring(0, hi) + FITTING_EMBED_HEAD + html.substring(hi);
                    else html = FITTING_EMBED_HEAD + html;
                    out = new java.io.ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8));
                    headers.put("Content-Type", "text/html; charset=utf-8");
                } catch (Throwable ignored) { out = stream; }
            }
            return new android.webkit.WebResourceResponse(mimeOf(ct), charsetOf(ct), code, conn.getResponseMessage(), headers, out);
        } catch (Throwable t) {
            if (conn != null) conn.disconnect();
            return null;
        }
    }

    // WebView 统一拦截：内嵌站点 / 数据代理 / B 站视频检索 / 本地 assets
    public static android.webkit.WebResourceResponse intercept(WebViewAssetLoader loader, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (request.getMethod() == null || "GET".equalsIgnoreCase(request.getMethod())) {
            android.webkit.WebResourceResponse embed = embedIfNeeded(url);
            if (embed != null) return embed;
        }
        android.webkit.WebResourceResponse bili = biliApiIfNeeded(url);
        if (bili != null) return bili;
        android.webkit.WebResourceResponse proxy = proxyIfNeeded(url);
        if (proxy != null) return proxy;
        return loader.shouldInterceptRequest(url);
    }

    // ===== 视频区：B 站公开视频元数据检索（合规范围） =====
    // 仅检索星布谷地相关公开元数据；播放走 B 站官方授权嵌入播放器；不下载不存储视频内容。
    private static final Object BILI_LOCK = new Object();
    private static String biliCookie = "";
    private static String biliMixin = "";
    private static long biliReadyAt = 0L;
    private static final int[] BILI_KEY_TABLE = {46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52};

    private static String md5Hex(String s) {
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    private static String biliGet(String url) throws Exception {
        return biliGet(url, "https://www.bilibili.com/");
    }

    private static String biliGet(String url, String referer) throws Exception {
        java.net.HttpURLConnection conn = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
        try {
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", DEFAULT_UA);
            conn.setRequestProperty("Referer", referer);
            synchronized (BILI_LOCK) {
                if (!biliCookie.isEmpty()) conn.setRequestProperty("Cookie", biliCookie);
            }
            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            if (stream != null) {
                while ((n = stream.read(buf)) >= 0) bos.write(buf, 0, n);
                stream.close();
            }
            if (code < 200 || code >= 400) throw new Exception("HTTP " + code);
            return bos.toString("UTF-8");
        } finally {
            conn.disconnect();
        }
    }

    private static String keyPart(String url) {
        if (url == null) return "";
        String f = url.substring(url.lastIndexOf('/') + 1);
        int dot = f.indexOf('.');
        return dot >= 0 ? f.substring(0, dot) : f;
    }

    private static void ensureBiliCookie() throws Exception {
        synchronized (BILI_LOCK) {
            if (!biliCookie.isEmpty() && !biliMixin.isEmpty()
                    && System.currentTimeMillis() - biliReadyAt < 6 * 3600 * 1000L) return;
            JSONObject spi = new JSONObject(biliGet("https://api.bilibili.com/x/frontend/finger/spi"));
            biliCookie = "buvid3=" + spi.getJSONObject("data").getString("b_3")
                    + "; buvid4=" + spi.getJSONObject("data").getString("b_4");
            JSONObject nav = new JSONObject(biliGet("https://api.bilibili.com/x/web-interface/nav"));
            JSONObject w = nav.getJSONObject("data").getJSONObject("wbi_img");
            String raw = keyPart(w.getString("img_url")) + keyPart(w.getString("sub_url"));
            if (raw.length() < 64) throw new Exception("wbi key 获取失败");
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 32; i++) sb.append(raw.charAt(BILI_KEY_TABLE[i]));
            biliMixin = sb.toString();
            biliReadyAt = System.currentTimeMillis();
        }
    }

    // 官方账号投稿列表：/api/bili/space?mid=..&page=..，原生代签 wbi 请求 B 站空间接口。
    // 空间接口被风控（-352/412）时：先清空会话换新 buvid 重试一次，仍失败则退化为
    // 搜索接口按官方账号昵称「星布谷地」精确过滤（该昵称经 x/web-interface/card 核实为企业认证账号）。
    private static android.webkit.WebResourceResponse biliSpaceRequest(String mid, String page, String upName) {
        if (mid == null || mid.trim().isEmpty()) return biliJsonResponse("{\"code\":-1,\"message\":\"empty mid\"}");
        boolean isOfficial = "3546622923377024".equals(mid.trim());
        String filterName = (upName == null || upName.trim().isEmpty()) ? "星布谷地" : upName.trim();
        try {
            ensureBiliCookie();
        } catch (Throwable t) {
            String msg = String.valueOf(t.getMessage()).replace("\"", "").replace("\n", " ");
            return biliJsonResponse("{\"code\":-1,\"message\":\"prepare failed: " + msg + "\"}");
        }
        String referer = "https://space.bilibili.com/" + mid.trim() + "/";
        for (int attempt = 0; attempt < 2; attempt++) {
            long wts = System.currentTimeMillis() / 1000L;
            // dm_* 反风控参数：B 站要求这些参数一并参与 wbi 签名
            String dmStr = "V2ViR0wgMS4wIChPcGVuR0wgRXMgMy4wIHNpbXBsZSBkZWJ1ZyBzaGFkZXJzKQo=";
            String dmInter = "{\"ds\":[],\"wh\":0,\"ofst\":0,\"hit\":0,\"gd\":\"\"}";
            String qs = "dm_cover_img_str=" + biliEnc(dmStr)
                    + "&dm_img_inter=" + biliEnc(dmInter)
                    + "&dm_img_list=%5B%5D"
                    + "&dm_img_str=" + biliEnc(dmStr)
                    + "&mid=" + biliEnc(mid.trim()) + "&order=pubdate&pn=" + biliEnc(page == null ? "1" : page)
                    + "&ps=30&tid=0&wts=" + wts;
            String wrid = md5Hex(qs + biliMixin);
            String url = "https://api.bilibili.com/x/space/wbi/arc/search?" + qs + "&w_rid=" + wrid;
            try {
                String body = biliGet(url, referer);
                JSONObject j = new JSONObject(body);
                if (j.optInt("code", -1) == 0) return biliJsonResponse(body);
                throw new Exception(j.optString("message", "code " + j.optInt("code")));
            } catch (Throwable t) {
                if (attempt == 0) {
                    // 当前 buvid 可能被空间接口风控标记：清空会话换新 buvid 后重试一次
                    synchronized (BILI_LOCK) {
                        biliCookie = "";
                        biliMixin = "";
                        biliReadyAt = 0L;
                    }
                    try {
                        ensureBiliCookie();
                    } catch (Throwable ignored) {
                        return biliJsonResponse("{\"code\":-1,\"message\":\"re-cookie failed\"}");
                    }
                }
            }
        }
        // 搜索兜底：按 UP 主昵称精确过滤，输出与空间接口相同的 vlist 结构
        try {
            String searchJson = biliSearchRequest(filterName, "1", "pubdate", "", 0L, 0L);
            JSONObject j = new JSONObject(searchJson);
            if (j.optInt("code", -1) == 0) {
                JSONArray result = j.getJSONObject("data").getJSONArray("result");
                JSONArray keep = new JSONArray();
                for (int i = 0; i < result.length(); i++) {
                    JSONObject v = result.getJSONObject(i);
                    if (filterName.equals(v.optString("author"))) keep.put(v);
                }
                JSONObject list = new JSONObject();
                list.put("vlist", keep);
                JSONObject data = new JSONObject();
                data.put("list", list);
                JSONObject out = new JSONObject();
                out.put("code", 0);
                out.put("data", data);
                return biliJsonResponse(out.toString());
            }
        } catch (Throwable ignored) {
        }
        return biliJsonResponse("{\"code\":-1,\"message\":\"space blocked and search fallback failed\"}");
    }

    private static String biliEnc(String s) {
        try {
            return java.net.URLEncoder.encode(s, "UTF-8")
                    .replace("+", "%20").replace("%21", "!")
                    .replace("%28", "(").replace("%29", ")");
        } catch (Throwable t) {
            return "";
        }
    }

    private static android.webkit.WebResourceResponse biliJsonResponse(String body) {
        java.util.Map<String, String> headers = new java.util.HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new android.webkit.WebResourceResponse("application/json", "utf-8", 200, "OK",
                headers, new java.io.ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
    }

    // 前端 /api/bili/search?q=..&page=..&order=..&duration=..&pubtime_begin_s=..&pubtime_end_s=..：
    // 原生代签 wbi 并携带匿名 buvid 请求 B 站公开搜索接口（排序/时长/日期筛选与 B 站搜索一致）
    public static android.webkit.WebResourceResponse biliApiIfNeeded(Uri uri) {
        if (uri == null || !ASSET_HOST.equals(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null) return null;
        if (path.startsWith("/api/bili/space")) {
            return biliSpaceRequest(uri.getQueryParameter("mid"), uri.getQueryParameter("page"),
                    uri.getQueryParameter("name"));
        }
        if (!path.startsWith("/api/bili/search")) return null;
        String q = uri.getQueryParameter("q");
        if (q == null || q.trim().isEmpty()) return biliJsonResponse("{\"code\":-1,\"message\":\"empty q\"}");
        String page = uri.getQueryParameter("page");
        String order = uri.getQueryParameter("order");
        String duration = uri.getQueryParameter("duration");
        String beginStr = uri.getQueryParameter("pubtime_begin_s");
        String endStr = uri.getQueryParameter("pubtime_end_s");
        long begin = 0L;
        long end = 0L;
        try { begin = Long.parseLong(beginStr == null ? "0" : beginStr.trim()); } catch (Throwable ignored) { }
        try { end = Long.parseLong(endStr == null ? "0" : endStr.trim()); } catch (Throwable ignored) { }
        // 合规约束：关键词强制限定星布谷地，不允许检索其他游戏或无关内容
        String userQ = q.trim();
        String keyword = userQ.contains("星布谷地") ? userQ : "星布谷地 " + userQ;
        try {
            ensureBiliCookie();
        } catch (Throwable t) {
            String msg = String.valueOf(t.getMessage()).replace("\"", "").replace("\n", " ");
            return biliJsonResponse("{\"code\":-1,\"message\":\"prepare failed: " + msg + "\"}");
        }
        try {
            return biliJsonResponse(biliSearchRequest(keyword, page == null ? "1" : page,
                    order == null ? "" : order.trim(), duration == null ? "" : duration.trim(), begin, end));
        } catch (Throwable t) {
            String msg = String.valueOf(t.getMessage()).replace("\"", "").replace("\n", " ");
            return biliJsonResponse("{\"code\":-1,\"message\":\"" + msg + "\"}");
        }
    }

    // wbi 签名的视频检索（排序/时长/日期范围参与签名，参数名按字母序拼入）
    private static String biliSearchRequest(String keyword, String page, String order, String duration,
                                            long pubtimeBegin, long pubtimeEnd) throws Exception {
        java.util.ArrayList<String> parts = new java.util.ArrayList<>();
        if (duration != null && !duration.isEmpty() && !"0".equals(duration)) parts.add("duration=" + biliEnc(duration));
        parts.add("keyword=" + biliEnc(keyword));
        if (order != null && !order.isEmpty() && !"totalrank".equals(order)) parts.add("order=" + biliEnc(order));
        parts.add("page=" + biliEnc(page == null ? "1" : page));
        if (pubtimeBegin > 0) parts.add("pubtime_begin_s=" + pubtimeBegin);
        if (pubtimeEnd > 0) parts.add("pubtime_end_s=" + pubtimeEnd);
        parts.add("search_type=video");
        parts.add("wts=" + System.currentTimeMillis() / 1000L);
        java.util.Collections.sort(parts);
        String qs = String.join("&", parts);
        String wrid = md5Hex(qs + biliMixin);
        String url = "https://api.bilibili.com/x/web-interface/search/type?" + qs + "&w_rid=" + wrid;
        return biliGet(url);
    }

    private WebView webView;
    private FrameLayout webContainer;
    private ProgressBar progress;
    private FrameLayout root;
    private UpdateManager.DownloadReceiver downloadReceiver;
    private boolean autoUpdateChecked;
    private View biliFullView;
    private FrameLayout biliFullContainer;
    private android.webkit.WebChromeClient biliChromeClient;
    // 视频区软件内全屏（forceLandscape 覆盖层）状态：返回键据此退出并恢复竖屏
    private volatile boolean jsVideoFs = false;
    private String baseUa;

    private void enterImmersive() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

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
        settings.setUserAgentString(settings.getUserAgentString() + " XbgdAndroid/3.0.3");
        baseUa = settings.getUserAgentString();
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

        biliChromeClient = new android.webkit.WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                if (newProgress >= 100) progress.setVisibility(View.GONE);
                else progress.setVisibility(View.VISIBLE);
            }

            // 视频区全屏：B 站官方播放器进入全屏时接管整个窗口，并自动切横屏
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (biliFullView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                biliFullView = view;
                biliFullContainer = new FrameLayout(MainActivity.this);
                biliFullContainer.addView(view, new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
                biliFullContainer.setBackgroundColor(Color.BLACK);
                webView.setVisibility(View.GONE);
                root.addView(biliFullContainer, new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                enterImmersive();
            }

            @Override
            public void onHideCustomView() {
                if (biliFullView == null) return;
                root.removeView(biliFullContainer);
                biliFullContainer = null;
                biliFullView = null;
                webView.setVisibility(View.VISIBLE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                applyStatusBarTheme();
            }
        };
        webView.setWebChromeClient(biliChromeClient);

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
        public void setDesktopUa(final boolean on) {
            runOnUiThread(() -> {
                try {
                    if (webView == null) return;
                    if (on) {
                        webView.getSettings().setUserAgentString(DESKTOP_UA);
                    } else {
                        webView.getSettings().setUserAgentString(baseUa);
                    }
                } catch (Throwable ignored) {
                }
            });
        }

        // 视频区软件内全屏：原生强制横屏（sensor landscape）+ 沉浸式；渲染层退出时调 restoreOrientation
        @JavascriptInterface
        public void forceLandscape() {
            jsVideoFs = true;
            runOnUiThread(() -> {
                try {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    enterImmersive();
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void restoreOrientation() {
            jsVideoFs = false;
            runOnUiThread(() -> {
                try {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    applyStatusBarTheme();
                } catch (Throwable ignored) {
                }
            });
        }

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
        if (keyCode == KeyEvent.KEYCODE_BACK && biliFullView != null) {
            // 全屏播放中：返回键先退出全屏
            if (biliChromeClient != null) biliChromeClient.onHideCustomView();
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_BACK && jsVideoFs && webView != null) {
            // 视频区软件内全屏覆盖层：返回键通知渲染层退出并恢复竖屏
            jsVideoFs = false;
            webView.evaluateJavascript("window.exitVideoFullscreen&&window.exitVideoFullscreen()", null);
            try {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                applyStatusBarTheme();
            } catch (Throwable ignored) {
            }
            return true;
        }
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

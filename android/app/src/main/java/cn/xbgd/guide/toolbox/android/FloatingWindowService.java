package cn.xbgd.guide.toolbox.android;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.Nullable;
import androidx.webkit.WebViewAssetLoader;

import java.net.URLEncoder;

public class FloatingWindowService extends Service {

    private static final String CHANNEL_ID = "xbgd-floating-window";
    private static final String PREFS = "xbgd-floating";
    private static final int NOTIFY_ID = 1001;
    private static final int DEFAULT_BALL_SIZE_DP = 48;
    private static final int DEFAULT_BALL_OPACITY = 100;
    private static final int DEFAULT_OVERLAY_OPACITY = 100;
    private static final int DEFAULT_SEARCH_OPACITY = 100;
    private static final int DEFAULT_RESULTS_TIER = 4;
    private static volatile boolean running = false;
    private static volatile FloatingWindowService current;

    private int ballSizeDp = DEFAULT_BALL_SIZE_DP;
    private int ballOpacity = DEFAULT_BALL_OPACITY;
    private int overlayOpacity = DEFAULT_OVERLAY_OPACITY;
    private int searchOpacity = DEFAULT_SEARCH_OPACITY;
    private int resultsTier = DEFAULT_RESULTS_TIER;

    private WindowManager wm;
    private FrameLayout overlay;
    private WebView webView;
    private WindowManager.LayoutParams params;
    private int statusBarHeight = 0;

    // 最小化态：悬浮球 + 可展开的搜索条
    private View ball;
    private WindowManager.LayoutParams ballParams;
    private FrameLayout searchBar;
    private WebView searchWebView;
    private WindowManager.LayoutParams barParams;
    private boolean minimized = false;
    private String lastHash = "#home";

    // 自定义矢量图标类型：双箭头外展（对尾）/ 双箭头内收（对头）/ 关闭
    private static final int ICON_EXPAND = 1;
    private static final int ICON_COLLAPSE = 2;
    private static final int ICON_CLOSE = 3;

    public static boolean isRunning() {
        return running;
    }

    // ---- 悬浮球大小与透明度配置（设置界面可调，持久化到 xbgd-floating）----
    public static int getBallSizeDp(Context ctx) {
        int v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("ball_size", DEFAULT_BALL_SIZE_DP);
        return Math.max(36, Math.min(80, v));
    }

    public static int getBallOpacity(Context ctx) {
        int v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("ball_opacity", DEFAULT_BALL_OPACITY);
        return Math.max(20, Math.min(100, v));
    }

    public static void setBallSizeDp(Context ctx, int size) {
        int v = Math.max(36, Math.min(80, size));
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("ball_size", v).apply();
        FloatingWindowService s = current;
        if (s != null) s.applyBallConfig();
    }

    public static void setBallOpacity(Context ctx, int percent) {
        int v = Math.max(20, Math.min(100, percent));
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("ball_opacity", v).apply();
        FloatingWindowService s = current;
        if (s != null) s.applyBallConfig();
    }

    // ---- 大悬浮窗 / 悬浮搜索框透明度 与 搜索结果默认展开档位（分开设置） ----
    public static int getOverlayOpacity(Context ctx) {
        int v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("overlay_opacity", DEFAULT_OVERLAY_OPACITY);
        return Math.max(20, Math.min(100, v));
    }

    public static void setOverlayOpacity(Context ctx, int percent) {
        int v = Math.max(20, Math.min(100, percent));
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("overlay_opacity", v).apply();
        FloatingWindowService s = current;
        if (s != null) s.applyOverlayOpacity();
    }

    public static int getSearchOpacity(Context ctx) {
        int v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("search_opacity", DEFAULT_SEARCH_OPACITY);
        return Math.max(20, Math.min(100, v));
    }

    public static void setSearchOpacity(Context ctx, int percent) {
        int v = Math.max(20, Math.min(100, percent));
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("search_opacity", v).apply();
        FloatingWindowService s = current;
        if (s != null) s.applySearchOpacity();
    }

    public static int getResultsTier(Context ctx) {
        int v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("results_tier", DEFAULT_RESULTS_TIER);
        return (v == 2 || v == 6) ? v : 4;
    }

    public static void setResultsTier(Context ctx, int tier) {
        int v = (tier == 2 || tier == 6) ? tier : 4;
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("results_tier", v).apply();
        FloatingWindowService s = current;
        if (s != null) s.resultsTier = v;
    }

    private void applyOverlayOpacity() {
        overlayOpacity = getOverlayOpacity(this);
        if (params != null) {
            params.alpha = Math.max(0.2f, Math.min(1f, overlayOpacity / 100f));
            if (overlay != null) {
                try {
                    wm.updateViewLayout(overlay, params);
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void applySearchOpacity() {
        searchOpacity = getSearchOpacity(this);
        if (barParams != null) {
            barParams.alpha = Math.max(0.2f, Math.min(1f, searchOpacity / 100f));
            if (searchBar != null) {
                try {
                    wm.updateViewLayout(searchBar, barParams);
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void applyBallConfig() {
        ballSizeDp = getBallSizeDp(this);
        ballOpacity = getBallOpacity(this);
        if (ballParams != null) {
            int px = dp(ballSizeDp);
            int screenW = getResources().getDisplayMetrics().widthPixels;
            int screenH = getResources().getDisplayMetrics().heightPixels;
            ballParams.width = px;
            ballParams.height = px;
            ballParams.alpha = Math.max(0.2f, Math.min(1f, ballOpacity / 100f));
            ballParams.x = Math.max(0, Math.min(ballParams.x, Math.max(0, screenW - px)));
            ballParams.y = Math.max(statusBarHeight, Math.min(ballParams.y, Math.max(statusBarHeight, screenH - px - dp(24))));
            if (ball != null) {
                try {
                    wm.updateViewLayout(ball, ballParams);
                } catch (Exception ignored) {
                }
            }
        }
        if (ball != null) ball.invalidate();
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }

    private float dpf(float value) {
        return getResources().getDisplayMetrics().density * value;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        current = this;
        ballSizeDp = getBallSizeDp(this);
        ballOpacity = getBallOpacity(this);
        overlayOpacity = getOverlayOpacity(this);
        searchOpacity = getSearchOpacity(this);
        resultsTier = getResultsTier(this);
        wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        statusBarHeight = getResources().getDimensionPixelSize(
                getResources().getIdentifier("status_bar_height", "dimen", "android"));
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFY_ID, buildNotification(),
                        android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIFY_ID, buildNotification());
            }
        } catch (Throwable t) {
            running = false;
            stopSelf();
            return;
        }
        try {
            // 悬浮窗默认以小球启动：点小球弹出搜索框，搜索后展开大悬浮窗
            minimized = true;
            showBall();
        } catch (Throwable t) {
            running = false;
            stopSelf();
        }
    }

    private void showBall() {
        ballSizeDp = getBallSizeDp(this);
        ballOpacity = getBallOpacity(this);
        if (ball == null) ball = buildBall();
        if (ballParams == null) ballParams = buildBallParams();
        else applyBallConfig();
        try {
            wm.addView(ball, ballParams);
        } catch (Exception ignored) {
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, flags);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "布谷工具箱悬浮窗",
                    NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("系统悬浮窗保活通知");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        return builder.setContentTitle("布谷工具箱 · 悬浮窗")
                .setContentText("点击圆球搜索 · 可拖动、可调整大小")
                .setSmallIcon(android.R.drawable.ic_menu_view)
                .setContentIntent(pi)
                .setOngoing(true)
                .build();
    }

    private void saveBounds() {
        if (params == null) return;
        try {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                    .putInt("x", params.x).putInt("y", params.y)
                    .putInt("w", params.width).putInt("h", params.height).apply();
        } catch (Exception ignored) {
        }
    }

    @SuppressLint({"InflateParams", "SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void buildOverlay(String startHash) {
        minimized = false;
        if (startHash != null && !startHash.isEmpty()) lastHash = startHash;
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        int width = Math.min(dp(300), screenW - dp(24));
        int height = Math.min(dp(420), screenH - statusBarHeight - dp(24));
        int posX = dp(12);
        int posY = statusBarHeight + dp(12);
        // 注意：窗口初始 alpha 必须为不透明，避免某些 ROM 默认叠加半透明效果
        try {
            android.content.SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
            int savedW = sp.getInt("w", 0);
            int savedH = sp.getInt("h", 0);
            if (savedW >= dp(180)) width = Math.min(savedW, screenW - dp(12));
            if (savedH >= dp(220)) height = Math.min(savedH, screenH - statusBarHeight - dp(12));
            if (sp.contains("x")) posX = Math.max(0, Math.min(sp.getInt("x", posX), Math.max(0, screenW - width)));
            if (sp.contains("y")) posY = Math.max(statusBarHeight, Math.min(sp.getInt("y", posY), Math.max(statusBarHeight, screenH - height - dp(8))));
        } catch (Exception ignored) {
        }
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        // 悬浮窗需要聚焦 WebView 输入框调起系统输入法：不能使用 FLAG_NOT_FOCUSABLE，
        // 同时保留 FLAG_NOT_TOUCH_MODAL 让窗口外的触摸照常传给下层应用
        params = new WindowManager.LayoutParams(width, height, type,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        // Service 添加的窗口默认无硬件加速，Android 9+ 的 WebView 在
                        // 非硬件加速窗口中渲染为空白，必须显式开启
                        | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                PixelFormat.TRANSLUCENT);
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED;
        params.gravity = Gravity.TOP | Gravity.START;
        params.alpha = Math.max(0.2f, Math.min(1f, getOverlayOpacity(this) / 100f));
        params.x = posX;
        params.y = posY;

        overlay = new FrameLayout(this);
        // 小圆角矩形背景：通过 ViewOutlineProvider 裁剪，让内部 WebView 同步圆角
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#FFF8EC"));
        bg.setCornerRadius(dp(14));
        overlay.setBackground(bg);
        overlay.setClipToOutline(true);
        overlay.setElevation(dp(6));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setBackgroundColor(Color.parseColor("#7A4A22"));
        header.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(40)));

        TextView handle = new TextView(this);
        handle.setText("☰ 布谷速查");
        handle.setTextColor(Color.parseColor("#FFF8EC"));
        handle.setTextSize(13);
        handle.setPadding(dp(10), 0, dp(4), 0);
        handle.setLayoutParams(new LinearLayout.LayoutParams(0, dp(40), 1));
        handle.setOnTouchListener(new DragTouch());

        View mainBtn = makeHeaderIcon(ICON_EXPAND, "切换到完整应用", () -> {
            Intent i = new Intent(this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        });
        View ballBtn = makeHeaderIcon(ICON_COLLAPSE, "缩小为悬浮球", () -> minimizeToBall());
        View closeBtn = makeHeaderIcon(ICON_CLOSE, "关闭悬浮窗", () -> stopSelf());

        header.addView(handle);
        header.addView(mainBtn);
        header.addView(ballBtn);
        header.addView(closeBtn);
        content.addView(header);

        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        // 关键：WebView 需要非零高度（权重 1），且底色与面板一致避免加载瞬间闪白
        webView.setBackgroundColor(Color.parseColor("#FFF8EC"));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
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
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(MainActivity.ASSET_HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return MainActivity.intercept(loader, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if (MainActivity.ASSET_HOST.equals(uri.getHost())) return false;
                if ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                return false;
            }
        });
        // 注入与主界面一致的 XbgdAndroid 桥，让悬浮窗 WebView 识别为安卓端并启用紧凑自适应 UI
        try {
            webView.addJavascriptInterface(new FloatBridge(), "XbgdAndroid");
        } catch (Throwable ignored) {
        }
        content.addView(webView);
        overlay.addView(content);

        // 边缘拖拽缩放：左 / 右 / 下 / 上（标题左侧边缘）四条透明热区 + 左下/右下角 + 右下角可见手柄
        addResizeHandle(Gravity.START, dp(14), FrameLayout.LayoutParams.MATCH_PARENT, 0, 0, 0, "left");
        addResizeHandle(Gravity.END, dp(14), FrameLayout.LayoutParams.MATCH_PARENT, 0, 0, 0, "right");
        addResizeHandle(Gravity.BOTTOM, FrameLayout.LayoutParams.MATCH_PARENT, dp(14), 0, 0, 0, "bottom");
        addResizeHandle(Gravity.TOP, FrameLayout.LayoutParams.MATCH_PARENT, dp(8), 0, dp(14), dp(112), "top");

        FrameLayout.LayoutParams swLp = new FrameLayout.LayoutParams(dp(24), dp(24));
        swLp.gravity = Gravity.BOTTOM | Gravity.START;
        View swGrip = new View(this);
        swGrip.setLayoutParams(swLp);
        swGrip.setOnTouchListener(new EdgeResizeTouch("sw"));
        overlay.addView(swGrip);

        TextView grip = new TextView(this);
        grip.setText("◢");
        grip.setTextColor(Color.parseColor("#8A5728"));
        grip.setTextSize(14);
        grip.setGravity(Gravity.CENTER);
        GradientDrawable gripBg = new GradientDrawable();
        gripBg.setColor(Color.parseColor("#EAD4AF"));
        gripBg.setCornerRadius(dp(10));
        grip.setBackground(gripBg);
        FrameLayout.LayoutParams gripLp = new FrameLayout.LayoutParams(dp(28), dp(24));
        gripLp.gravity = Gravity.BOTTOM | Gravity.END;
        gripLp.rightMargin = dp(4);
        gripLp.bottomMargin = dp(4);
        grip.setLayoutParams(gripLp);
        grip.setContentDescription("拖动右下角或任意边缘调整大小");
        grip.setOnTouchListener(new EdgeResizeTouch("se"));
        overlay.addView(grip);

        wm.addView(overlay, params);
        // ?float=1 让前端隐藏顶栏并紧凑化底部胶囊导航
        webView.loadUrl(MainActivity.ENTRY_URL + "?float=1" + startHash);
    }

    // 在 FrameLayout 根容器上叠加一条边缘拖拽热区（透明，不遮挡中心区域）
    private void addResizeHandle(int gravity, int width, int height, int leftMargin, int rightMargin, int bottomMargin, String edge) {
        View v = new View(this);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(width, height);
        lp.gravity = gravity;
        lp.leftMargin = leftMargin;
        lp.rightMargin = rightMargin;
        lp.bottomMargin = bottomMargin;
        v.setLayoutParams(lp);
        v.setOnTouchListener(new EdgeResizeTouch(edge));
        overlay.addView(v);
    }

    private View makeHeaderIcon(int type, String desc, Runnable action) {
        IconView v = new IconView(type, Color.parseColor("#FFF8EC"), desc);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(40), dp(40)));
        v.setOnClickListener(view -> action.run());
        return v;
    }

    // 自定义加粗矢量图标：双箭头外展 / 双箭头内收 / 关闭
    private class IconView extends View {
        private final int type;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        IconView(int type, int color, String desc) {
            super(FloatingWindowService.this);
            this.type = type;
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dpf(2.6f));
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
            setContentDescription(desc);
            setClickable(true);
        }

        @Override
        protected void onDraw(Canvas c) {
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float s = Math.min(getWidth(), getHeight()) * 0.24f;
            float a = s * 0.62f;
            if (type == ICON_EXPAND) {
                // 双箭头向外（尾对尾 ←→）：用于转到 app / 展开
                c.drawLine(cx - s, cy, cx + s, cy, paint);
                c.drawLine(cx - s, cy, cx - s + a, cy - a, paint);
                c.drawLine(cx - s, cy, cx - s + a, cy + a, paint);
                c.drawLine(cx + s, cy, cx + s - a, cy - a, paint);
                c.drawLine(cx + s, cy, cx + s - a, cy + a, paint);
            } else if (type == ICON_COLLAPSE) {
                // 双箭头向内（头对头 →←）：用于缩小为悬浮球
                float gap = s * 0.16f;
                float tail = s * 1.15f;
                c.drawLine(cx - tail, cy, cx - gap, cy, paint);
                c.drawLine(cx - gap, cy, cx - gap - a, cy - a, paint);
                c.drawLine(cx - gap, cy, cx - gap - a, cy + a, paint);
                c.drawLine(cx + tail, cy, cx + gap, cy, paint);
                c.drawLine(cx + gap, cy, cx + gap + a, cy - a, paint);
                c.drawLine(cx + gap, cy, cx + gap + a, cy + a, paint);
            } else {
                float k = s * 0.74f;
                c.drawLine(cx - k, cy - k, cx + k, cy + k, paint);
                c.drawLine(cx + k, cy - k, cx - k, cy + k, paint);
            }
        }
    }

    // 悬浮窗 WebView 的安卓桥（与主界面 XbgdAndroid 保持接口一致）
    private class FloatBridge {
        @JavascriptInterface
        public boolean isFloating() {
            return true;
        }

        @JavascriptInterface
        public void toggleFloating() {
            new android.os.Handler(getMainLooper()).post(() -> stopSelf());
        }

        @JavascriptInterface
        public void openFloatSettings() {
            new android.os.Handler(getMainLooper()).post(() -> Toast.makeText(
                    FloatingWindowService.this, "悬浮窗已在运行，可在应用设置中关闭", Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void checkUpdate() {
        }

        @JavascriptInterface
        public String getVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public int getBallSize() {
            return FloatingWindowService.getBallSizeDp(FloatingWindowService.this);
        }

        @JavascriptInterface
        public int getBallOpacity() {
            return FloatingWindowService.getBallOpacity(FloatingWindowService.this);
        }

        @JavascriptInterface
        public void setBallSize(final int size) {
            new android.os.Handler(getMainLooper()).post(() -> FloatingWindowService.setBallSizeDp(FloatingWindowService.this, size));
        }

        @JavascriptInterface
        public void setBallOpacity(final int percent) {
            new android.os.Handler(getMainLooper()).post(() -> FloatingWindowService.setBallOpacity(FloatingWindowService.this, percent));
        }

        @JavascriptInterface
        public int getOverlayOpacity() {
            return FloatingWindowService.getOverlayOpacity(FloatingWindowService.this);
        }

        @JavascriptInterface
        public void setOverlayOpacity(final int percent) {
            new android.os.Handler(getMainLooper()).post(() -> FloatingWindowService.setOverlayOpacity(FloatingWindowService.this, percent));
        }

        @JavascriptInterface
        public int getSearchOpacity() {
            return FloatingWindowService.getSearchOpacity(FloatingWindowService.this);
        }

        @JavascriptInterface
        public void setSearchOpacity(final int percent) {
            new android.os.Handler(getMainLooper()).post(() -> FloatingWindowService.setSearchOpacity(FloatingWindowService.this, percent));
        }

        @JavascriptInterface
        public int getResultsTier() {
            return FloatingWindowService.getResultsTier(FloatingWindowService.this);
        }

        @JavascriptInterface
        public void setResultsTier(final int tier) {
            new android.os.Handler(getMainLooper()).post(() -> FloatingWindowService.setResultsTier(FloatingWindowService.this, tier));
        }
    }

    // ---- 搜索球（最小化态）----

    private View buildBall() {
        BallView b = new BallView();
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(ballSizeDp), dp(ballSizeDp)));
        b.setOnTouchListener(new BallTouch());
        return b;
    }

    // 自绘不透明渐变圆球（避免 TextView 背景/状态导致的半透明观感）
    private class BallView extends View {
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        BallView() {
            super(FloatingWindowService.this);
            ringPaint.setStyle(Paint.Style.STROKE);
            ringPaint.setStrokeWidth(dpf(1.2f));
            ringPaint.setColor(Color.parseColor("#FFF8EC"));
            ringPaint.setAlpha(110);
            fgPaint.setColor(Color.parseColor("#FFF8EC"));
            fgPaint.setStyle(Paint.Style.STROKE);
            fgPaint.setStrokeWidth(dpf(2.4f));
            fgPaint.setStrokeCap(Paint.Cap.ROUND);
            setLayerType(LAYER_TYPE_HARDWARE, null);
            setContentDescription("布谷工具箱搜索球");
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            if (w > 0 && h > 0) {
                bgPaint.setShader(new LinearGradient(0, 0, w, h,
                        Color.parseColor("#F0B33F"), Color.parseColor("#7A4A22"), Shader.TileMode.CLAMP));
            }
        }

        @Override
        protected void onDraw(Canvas c) {
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float r = Math.min(getWidth(), getHeight()) / 2f - dpf(1f);
            if (bgPaint.getShader() == null) {
                bgPaint.setShader(new LinearGradient(0, 0, Math.max(1, getWidth()), Math.max(1, getHeight()),
                        Color.parseColor("#F0B33F"), Color.parseColor("#7A4A22"), Shader.TileMode.CLAMP));
            }
            c.drawCircle(cx, cy, r, bgPaint);
            c.drawCircle(cx, cy, r - dpf(2f), ringPaint);
            float bw = r * 0.40f;
            float stroke = Math.max(dpf(2.2f), r * 0.12f);
            fgPaint.setStrokeWidth(stroke);
            c.drawLine(cx - bw, cy - r * 0.27f, cx + bw, cy - r * 0.27f, fgPaint);
            c.drawLine(cx - bw, cy, cx + bw, cy, fgPaint);
            c.drawLine(cx - bw, cy + r * 0.27f, cx + bw, cy + r * 0.27f, fgPaint);
        }
    }

    private WindowManager.LayoutParams buildBallParams() {
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        int px = dp(ballSizeDp);
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(px, px, type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.START;
        p.alpha = Math.max(0.2f, Math.min(1f, ballOpacity / 100f));
        p.x = getResources().getDisplayMetrics().widthPixels - px - dp(12);
        p.y = statusBarHeight + dp(120);
        return p;
    }

    private void minimizeToBall() {
        try {
            if (webView != null) {
                webView.stopLoading();
                webView.destroy();
                webView = null;
            }
            if (overlay != null) wm.removeViewImmediate(overlay);
        } catch (Exception ignored) {
        }
        overlay = null;
        minimized = true;
        if (ball == null) ball = buildBall();
        if (ballParams == null) ballParams = buildBallParams();
        applyBallConfig();
        try {
            wm.addView(ball, ballParams);
        } catch (Exception ignored) {
        }
    }

    private void showSearchBar() {
        try {
            if (ball != null) wm.removeViewImmediate(ball);
        } catch (Exception ignored) {
        }
        if (searchBar == null) searchBar = buildSearchBar();
        if (barParams == null) barParams = buildBarParams();
        try {
            wm.addView(searchBar, barParams);
        } catch (Exception ignored) {
        }
        try {
            searchBar.requestFocus();
            if (searchWebView != null) {
                searchWebView.requestFocus();
                searchWebView.requestFocusFromTouch();
            }
        } catch (Exception ignored) {
        }
    }

    private void backToBall() {
        try {
            if (searchBar != null) wm.removeViewImmediate(searchBar);
        } catch (Exception ignored) {
        }
        try {
            wm.addView(ball, ballParams);
        } catch (Exception ignored) {
        }
    }

    private void hideOverlays() {
        try {
            if (searchBar != null) wm.removeViewImmediate(searchBar);
        } catch (Exception ignored) {
        }
        try {
            if (ball != null) wm.removeViewImmediate(ball);
        } catch (Exception ignored) {
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface", "ClickableViewAccessibility"})
    private FrameLayout buildSearchBar() {
        FrameLayout wrapper = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#FFF8EC"));
        bg.setCornerRadius(dp(22));
        wrapper.setBackground(bg);
        wrapper.setClipToOutline(true);
        wrapper.setElevation(dp(10));

        searchWebView = new WebView(this);
        searchWebView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        searchWebView.setBackgroundColor(Color.TRANSPARENT);
        searchWebView.setFocusable(true);
        searchWebView.setFocusableInTouchMode(true);
        WebSettings settings = searchWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(MainActivity.ASSET_HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        searchWebView.setWebViewClient(new WebViewClient() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return MainActivity.intercept(loader, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if (MainActivity.ASSET_HOST.equals(uri.getHost())) return false;
                if ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                return false;
            }
        });
        try {
            searchWebView.addJavascriptInterface(new SearchBridge(), "XbgdSearch");
        } catch (Throwable ignored) {
        }
        wrapper.addView(searchWebView);
        searchWebView.loadUrl(MainActivity.ENTRY_URL + "?floatsearch=1");
        return wrapper;
    }

    // 悬浮窗搜索面板桥接：动态高度、长按拖动、放大/缩小/关闭、打开结果
    private class SearchBridge {
        @JavascriptInterface
        public float getHeight() {
            if (barParams == null) return 64f;
            float density = getResources().getDisplayMetrics().density;
            return density > 0 ? barParams.height / density : barParams.height;
        }

        @JavascriptInterface
        public int getResultsTier() {
            return FloatingWindowService.getResultsTier(FloatingWindowService.this);
        }

        @JavascriptInterface
        public int getSearchOpacity() {
            return FloatingWindowService.getSearchOpacity(FloatingWindowService.this);
        }

        @JavascriptInterface
        public void setHeight(final float cssHeight) {
            new android.os.Handler(getMainLooper()).post(() -> {
                if (barParams == null || searchBar == null) return;
                int screenH = getResources().getDisplayMetrics().heightPixels;
                int maxH = Math.max(dp(58), screenH - Math.max(barParams.y, statusBarHeight) - dp(12));
                int h = Math.max(dp(58), Math.min(dp(Math.round(cssHeight)), maxH));
                if (barParams.height != h) {
                    barParams.height = h;
                    try {
                        wm.updateViewLayout(searchBar, barParams);
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public void dragBy(final float dxCss, final float dyCss) {
            new android.os.Handler(getMainLooper()).post(() -> {
                if (barParams == null || searchBar == null) return;
                float density = getResources().getDisplayMetrics().density;
                int dx = Math.round(dxCss * density);
                int dy = Math.round(dyCss * density);
                int screenW = getResources().getDisplayMetrics().widthPixels;
                int screenH = getResources().getDisplayMetrics().heightPixels;
                barParams.x = Math.max(0, Math.min(barParams.x + dx, Math.max(0, screenW - barParams.width)));
                barParams.y = Math.max(statusBarHeight, Math.min(barParams.y + dy, Math.max(statusBarHeight, screenH - dp(58) - dp(8))));
                try {
                    wm.updateViewLayout(searchBar, barParams);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void searchExpand(final String query) {
            final String q = query == null ? "" : query.trim();
            new android.os.Handler(getMainLooper()).post(() -> {
                final String hash = q.isEmpty() ? lastHash : "#search?q=" + urlEncode(q);
                hideOverlays();
                try {
                    buildOverlay(hash);
                } catch (Exception ignored) {
                    stopSelf();
                }
            });
        }

        @JavascriptInterface
        public void expand() {
            new android.os.Handler(getMainLooper()).post(() -> {
                hideOverlays();
                try {
                    buildOverlay(lastHash);
                } catch (Exception ignored) {
                    stopSelf();
                }
            });
        }

        @JavascriptInterface
        public void collapse() {
            new android.os.Handler(getMainLooper()).post(FloatingWindowService.this::backToBall);
        }

        @JavascriptInterface
        public void close() {
            new android.os.Handler(getMainLooper()).post(FloatingWindowService.this::stopSelf);
        }

        @JavascriptInterface
        public void openResult(final String href) {
            new android.os.Handler(getMainLooper()).post(() -> {
                String h = href == null || href.isEmpty() ? "#home" : href;
                if (!h.startsWith("#")) return;
                hideOverlays();
                try {
                    buildOverlay(h);
                } catch (Exception ignored) {
                    stopSelf();
                }
            });
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            if (url == null || url.isEmpty()) return;
            new android.os.Handler(getMainLooper()).post(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Exception ignored) {
                }
            });
        }
    }

    private WindowManager.LayoutParams buildBarParams() {
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        int width = Math.min(dp(400), screenW - dp(12));
        int height = dp(64);
        int posX = (screenW - width) / 2;
        int posY = statusBarHeight + dp(24);
        try {
            android.content.SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
            if (sp.contains("search_x")) posX = Math.max(0, Math.min(sp.getInt("search_x", posX), Math.max(0, screenW - width)));
            if (sp.contains("search_y")) posY = Math.max(statusBarHeight, Math.min(sp.getInt("search_y", posY), Math.max(statusBarHeight, screenH - height - dp(8))));
        } catch (Exception ignored) {
        }
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(width, height, type,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.START;
        p.alpha = Math.max(0.2f, Math.min(1f, getSearchOpacity(this) / 100f));
        p.x = posX;
        p.y = posY;
        p.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE;
        return p;
    }

    private String urlEncode(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    // 搜索球触摸：拖动跟手 + 边缘吸附；位移小于阈值按点击处理展开搜索条
    private class BallTouch implements View.OnTouchListener {
        private float startX, startY;
        private int baseX, baseY;
        private boolean moved = false;

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            if (ballParams == null) return false;
            int screenW = getResources().getDisplayMetrics().widthPixels;
            int screenH = getResources().getDisplayMetrics().heightPixels;
            if (e.getAction() == MotionEvent.ACTION_DOWN) {
                startX = e.getRawX();
                startY = e.getRawY();
                baseX = ballParams.x;
                baseY = ballParams.y;
                moved = false;
                return true;
            }
            if (e.getAction() == MotionEvent.ACTION_MOVE) {
                float dx = e.getRawX() - startX;
                float dy = e.getRawY() - startY;
                if (Math.abs(dx) > dp(10) || Math.abs(dy) > dp(10)) moved = true;
                if (moved) {
                    int px = dp(ballSizeDp);
                    ballParams.x = Math.max(0, Math.min(baseX + Math.round(dx), screenW - px));
                    ballParams.y = Math.max(statusBarHeight,
                            Math.min(baseY + Math.round(dy), screenH - px - dp(24)));
                    try {
                        wm.updateViewLayout(ball, ballParams);
                    } catch (Exception ignored) {
                    }
                }
                return true;
            }
            if (e.getAction() == MotionEvent.ACTION_UP) {
                if (moved) {
                    // 边缘吸附：靠最近一侧贴边
                    int px = dp(ballSizeDp);
                    boolean right = ballParams.x + px / 2 > screenW / 2;
                    ballParams.x = right ? screenW - px : 0;
                    try {
                        wm.updateViewLayout(ball, ballParams);
                    } catch (Exception ignored) {
                    }
                } else {
                    showSearchBar();
                }
                return true;
            }
            return false;
        }
    }

    private class DragTouch implements View.OnTouchListener {
        private float startX, startY;
        private int baseX, baseY;

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            if (params == null) return false;
            if (e.getAction() == MotionEvent.ACTION_DOWN) {
                startX = e.getRawX();
                startY = e.getRawY();
                baseX = params.x;
                baseY = params.y;
                return true;
            }
            if (e.getAction() == MotionEvent.ACTION_MOVE) {
                params.x = Math.max(0, Math.min(baseX + Math.round(e.getRawX() - startX),
                        getResources().getDisplayMetrics().widthPixels - params.width));
                params.y = Math.max(statusBarHeight, Math.min(baseY + Math.round(e.getRawY() - startY),
                        getResources().getDisplayMetrics().heightPixels - params.height));
                wm.updateViewLayout(overlay, params);
                return true;
            }
            if (e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_CANCEL) {
                saveBounds();
            }
            return false;
        }
    }

    // 边缘 / 角落拖拽缩放：left / right / top / bottom / se / sw
    private class EdgeResizeTouch implements View.OnTouchListener {
        private final String edge;
        private float startX, startY;
        private int baseX, baseY, baseW, baseH;

        EdgeResizeTouch(String edge) {
            this.edge = edge;
        }

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            if (params == null) return false;
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    startX = e.getRawX();
                    startY = e.getRawY();
                    baseX = params.x;
                    baseY = params.y;
                    baseW = params.width;
                    baseH = params.height;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    int dx = Math.round(e.getRawX() - startX);
                    int dy = Math.round(e.getRawY() - startY);
                    int screenW = getResources().getDisplayMetrics().widthPixels;
                    int screenH = getResources().getDisplayMetrics().heightPixels;
                    int x = baseX, y = baseY, w = baseW, h = baseH;
                    boolean left = "left".equals(edge) || "sw".equals(edge);
                    boolean right = "right".equals(edge) || "se".equals(edge);
                    boolean top = "top".equals(edge);
                    boolean bottom = "bottom".equals(edge) || "se".equals(edge) || "sw".equals(edge);
                    if (right) {
                        w = Math.max(dp(180), Math.min(baseW + dx, screenW - baseX));
                    }
                    if (left) {
                        int newW = Math.max(dp(180), Math.min(baseW - dx, baseX + baseW));
                        x = baseX + (baseW - newW);
                        w = newW;
                    }
                    if (bottom) {
                        h = Math.max(dp(220), Math.min(baseH + dy, screenH - baseY));
                    }
                    if (top) {
                        int maxH = baseY + baseH - statusBarHeight;
                        int newH = Math.max(dp(220), Math.min(baseH - dy, maxH));
                        y = baseY + (baseH - newH);
                        h = newH;
                    }
                    params.x = Math.max(0, x);
                    params.y = Math.max(statusBarHeight, y);
                    params.width = w;
                    params.height = h;
                    try {
                        wm.updateViewLayout(overlay, params);
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    saveBounds();
                    return true;
                default:
                    return false;
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_NOT_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (current == this) current = null;
        try {
            if (webView != null) {
                webView.stopLoading();
                webView.destroy();
                webView = null;
            }
            if (searchWebView != null) {
                searchWebView.stopLoading();
                searchWebView.destroy();
                searchWebView = null;
            }
            if (wm != null && overlay != null) wm.removeViewImmediate(overlay);
            hideOverlays();
        } catch (Exception ignored) {
        }
        overlay = null;
        ball = null;
        searchBar = null;
        minimized = false;
        super.onDestroy();
    }
}

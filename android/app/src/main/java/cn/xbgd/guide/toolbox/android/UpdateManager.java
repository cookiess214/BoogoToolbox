package cn.xbgd.guide.toolbox.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;

public final class UpdateManager {

    private static final String LATEST_API = "https://api.github.com/repos/cookiess214/BoogoToolbox/releases/latest";
    private static final String APK_PREFIX = "boogo-toolbox-android-v";

    private UpdateManager() {
    }

    public static void check(Activity activity, boolean showUpToDateToast) {
        Executors.newSingleThreadExecutor().execute(() -> {
            try {
                HttpURLConnection conn = (HttpURLConnection) new URL(LATEST_API).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "xbgd-android-updater");
                int code = conn.getResponseCode();
                if (code != 200) return;
                StringBuilder sb = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) sb.append(line);
                }
                JSONObject release = new JSONObject(sb.toString());
                String tag = release.optString("tag_name", "");
                String notes = cleanNotes(release.optString("body", ""));
                String releaseUrl = release.optString("html_url", "");
                String apkUrl = "";
                JSONArray assets = release.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i += 1) {
                        JSONObject asset = assets.getJSONObject(i);
                        String name = asset.optString("name", "");
                        if (name.startsWith(APK_PREFIX) && name.endsWith(".apk")) {
                            apkUrl = asset.optString("browser_download_url", "");
                            break;
                        }
                    }
                }
                String current = activity.getPackageManager()
                        .getPackageInfo(activity.getPackageName(), 0).versionName;
                final String latestVersion = tag.startsWith("v") ? tag.substring(1) : tag;
                final String finalApkUrl = apkUrl;
                final String finalNotes = notes.length() > 1400 ? notes.substring(0, 1400) + "\n…" : notes;
                final String finalReleaseUrl = releaseUrl;
                final String finalTag = tag;
                final boolean newer = compareVersion(latestVersion, current) > 0;
                activity.runOnUiThread(() -> {
                    if (newer && !finalApkUrl.isEmpty()) showDialog(activity, finalTag, current,
                            finalNotes, finalReleaseUrl, finalApkUrl);
                    else if (showUpToDateToast) Toast.makeText(activity, "当前已是最新版本", Toast.LENGTH_SHORT).show();
                });
            } catch (Exception ignored) {
                if (showUpToDateToast) {
                    activity.runOnUiThread(() -> Toast.makeText(activity, "暂无法检查更新，请稍后重试",
                            Toast.LENGTH_SHORT).show());
                }
            }
        });
    }

    // 更新说明清洗：去掉 HTML 标签 / Markdown 标记与异常控制字符，避免弹窗中出现乱码与错乱符号
    private static String cleanNotes(String body) {
        if (body == null) return "";
        String t = body.replace("\r\n", "\n").replace("\r", "\n");
        t = t.replaceAll("(?is)<a[^>]*>(.*?)</a>", "$1");
        t = t.replaceAll("(?is)<(strong|b|em|i|code|h[1-6])[^>]*>(.*?)</\\1>", "$2");
        t = t.replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("(?i)</(p|li|div|h[1-6])>", "\n").replaceAll("(?i)<li[^>]*>", "· ");
        t = t.replaceAll("<[^>]+>", "");
        t = t.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'").replace("&nbsp;", " ")
                .replace("&mdash;", "—").replace("&ndash;", "–").replace("&hellip;", "…").replace("&middot;", "·")
                .replace("&ldquo;", "“").replace("&rdquo;", "”");
        t = t.replaceAll("(?m)^#{1,6}\\s+", "").replace("**", "").replace("`", "");
        t = t.replaceAll("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFEFF]", "");
        t = t.replaceAll("[ \\t]+\\n", "\n").replaceAll("\\n{3,}", "\n\n");
        return t.trim();
    }

    private static int compareVersion(String a, String b) {
        String[] pa = a == null ? new String[0] : a.split("\\.");
        String[] pb = b == null ? new String[0] : b.split("\\.");
        int n = Math.max(pa.length, pb.length);
        for (int i = 0; i < n; i += 1) {
            int x = i < pa.length ? parseInt(pa[i]) : 0;
            int y = i < pb.length ? parseInt(pb[i]) : 0;
            if (x != y) return Integer.compare(x, y);
        }
        return 0;
    }

    private static int parseInt(String s) {
        try {
            return Integer.parseInt(s.replaceAll("[^0-9]", ""));
        } catch (Exception e) {
            return 0;
        }
    }

    private static void showDialog(Activity activity, String tag, String current, String notes,
                                   String releaseUrl, String apkUrl) {
        if (activity.isFinishing()) return;
        new AlertDialog.Builder(activity)
                .setTitle("发现新版本 " + tag)
                .setMessage("当前版本 v" + current + "\n\n更新内容：\n" + (notes.isEmpty() ? "请查看发布页" : notes))
                .setPositiveButton("下载更新", (d, w) -> startDownload(activity, tag, apkUrl))
                .setNeutralButton("查看发布页", (d, w) -> {
                    try {
                        activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(releaseUrl)));
                    } catch (Exception ignored) {
                    }
                })
                .setNegativeButton("稍后", null)
                .show();
    }

    private static void startDownload(Activity activity, String tag, String apkUrl) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(activity, "请先允许「安装未知应用」，然后再次点击下载更新", Toast.LENGTH_LONG).show();
            try {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
            } catch (Exception ignored) {
            }
            return;
        }
        String name = APK_PREFIX + (tag.startsWith("v") ? tag.substring(1) : tag) + ".apk";
        DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) return;
        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(apkUrl));
        req.setTitle("布谷工具箱 " + tag);
        req.setDescription("正在下载 Android 安装包…");
        req.setMimeType("application/vnd.android.package-archive");
        req.setAllowedNetworkTypes(DownloadManager.Request.NETWORK_WIFI | DownloadManager.Request.NETWORK_MOBILE);
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        long id = dm.enqueue(req);
        Toast.makeText(activity, "已开始下载，完成后点击通知安装", Toast.LENGTH_SHORT).show();
        activity.getSharedPreferences("xbgd-update", Context.MODE_PRIVATE)
                .edit().putLong("download_id", id).commit();
    }

    public static final class DownloadReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
            long saved = context.getSharedPreferences("xbgd-update", Context.MODE_PRIVATE)
                    .getLong("download_id", -1);
            if (id < 0 || id != saved) return;
            DownloadManager dm = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) return;
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (c != null && c.moveToFirst()
                        && c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                        == DownloadManager.STATUS_SUCCESSFUL) {
                    Uri uri = dm.getUriForDownloadedFile(id);
                    if (uri == null) return;
                    Intent install = new Intent(Intent.ACTION_VIEW);
                    install.setDataAndType(uri, "application/vnd.android.package-archive");
                    install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    context.startActivity(install);
                }
            } catch (Exception ignored) {
            }
        }
    }
}

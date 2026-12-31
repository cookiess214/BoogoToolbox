package cn.xbgd.guide.toolbox.android;

import android.content.Context;

import java.io.File;
import java.io.FileReader;
import java.io.PrintWriter;
import java.io.StringWriter;

/**
 * 捕获未处理的异常并写入应用私有目录，下次启动时由 MainActivity 展示，
 * 便于在没有 adb 环境的手机上收集崩溃堆栈。
 */
public final class CrashReporter implements Thread.UncaughtExceptionHandler {

    private static volatile File logFile;
    private final Thread.UncaughtExceptionHandler previous;

    private CrashReporter(Thread.UncaughtExceptionHandler previous) {
        this.previous = previous;
    }

    public static void install(Context context) {
        try {
            File dir = context.getExternalFilesDir(null);
            if (dir == null) dir = context.getFilesDir();
            if (dir == null) return;
            File f = new File(dir, "crash-log.txt");
            logFile = f;
            Thread current = Thread.currentThread();
            Thread.UncaughtExceptionHandler prev = current.getUncaughtExceptionHandler();
            current.setUncaughtExceptionHandler(new CrashReporter(prev));
        } catch (Throwable ignored) {
        }
    }

    /** 读取上次崩溃日志；无日志或读取失败返回空字符串。最多保留 3000 字符。 */
    public static String readLast(Context context) {
        try {
            File dir = context.getExternalFilesDir(null);
            if (dir == null) dir = context.getFilesDir();
            File f = new File(dir, "crash-log.txt");
            if (!f.exists()) return "";
            StringBuilder sb = new StringBuilder();
            try (FileReader fr = new FileReader(f)) {
                char[] buf = new char[4096];
                int n;
                while ((n = fr.read(buf)) > 0 && sb.length() < 8000) sb.append(buf, 0, n);
            }
            String text = sb.toString().trim();
            if (text.length() > 3000) text = text.substring(0, 3000) + "\n…(已截断)";
            return text;
        } catch (Throwable t) {
            return "";
        }
    }

    public static void clear(Context context) {
        try {
            File dir = context.getExternalFilesDir(null);
            if (dir == null) dir = context.getFilesDir();
            if (dir != null) new File(dir, "crash-log.txt").delete();
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void uncaughtException(Thread thread, Throwable throwable) {
        try {
            File f = logFile;
            if (f != null) {
                StringWriter sw = new StringWriter();
                throwable.printStackTrace(new PrintWriter(sw));
                try (PrintWriter pw = new PrintWriter(f)) {
                    pw.println("time: " + System.currentTimeMillis());
                    pw.println("thread: " + thread.getName());
                    pw.print(sw.toString());
                }
            }
        } catch (Throwable ignored) {
        }
        if (previous != null) previous.uncaughtException(thread, throwable);
        else System.exit(2);
    }
}

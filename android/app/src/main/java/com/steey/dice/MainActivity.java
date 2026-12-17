package com.steey.dice;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Bundle;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.AlertDialog;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileWriter;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {

    /** 지난번에 앱이 멈춘 까닭(오류 기록). 휴대폰 안에만 두고 다음에 켤 때 보여 준 뒤 지운다(서버로 보내지 않음) */
    private static final String CRASH_FILE = "last_crash.txt";
    private static boolean crashLogInstalled = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        installCrashLog();
        // 이 앱 안에 만든 플러그인은 super.onCreate 전에 등록한다
        registerPlugin(GoogleSignInPlugin.class);
        registerPlugin(PlayBillingPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        showLastCrash();
    }

    /**
     * 앱이 멈추면 그 오류 기록을 파일로 남긴다. Play 에서 받은 앱은 컴퓨터에 연결해 기록을 볼 수 없고,
     * Play Console 의 비정상 종료 화면도 앱 설정을 마치기 전에는 보이지 않아서 둔다(docs/03).
     */
    private void installCrashLog() {
        if (crashLogInstalled) return;
        crashLogInstalled = true;
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        final File file = new File(getApplicationContext().getFilesDir(), CRASH_FILE);
        final String head = describeApp(getApplicationContext());
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try (PrintWriter w = new PrintWriter(new FileWriter(file, false))) {
                w.println(head);
                w.println("스레드: " + thread.getName());
                error.printStackTrace(w);
            } catch (Throwable ignored) {
                // 기록을 못 남겨도 원래대로 앱을 끝낸다
            }
            if (prev != null) prev.uncaughtException(thread, error);
            else System.exit(2);
        });
    }

    @SuppressWarnings("deprecation")
    private static String describeApp(Context c) {
        String version = "?";
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? p.getLongVersionCode() : p.versionCode;
            version = p.versionName + " (" + code + ")";
        } catch (Exception ignored) {
            // 버전을 못 읽어도 기록은 남긴다
        }
        return "풍선마블 " + version + " · 안드로이드 " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") · " + Build.MANUFACTURER + " " + Build.MODEL;
    }

    /** 지난번 오류 기록이 있으면 한 번 보여 주고 지운다. '복사'로 붙여 넣어 개발자에게 보낼 수 있다 */
    private void showLastCrash() {
        File file = new File(getFilesDir(), CRASH_FILE);
        if (!file.exists()) return;
        String text;
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[(int) Math.min(file.length(), 16_000)];
            int n = in.read(buf);
            text = new String(buf, 0, Math.max(n, 0), StandardCharsets.UTF_8);
        } catch (Exception e) {
            text = "(오류 기록을 읽지 못했어요)";
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
        final String log = text;
        TextView view = new TextView(this);
        view.setText(log);
        view.setTextIsSelectable(true);
        view.setTextSize(11);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        view.setPadding(pad, pad / 2, pad, 0);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(view);
        new AlertDialog.Builder(this)
            .setTitle("지난번에 앱이 멈췄어요")
            .setView(scroll)
            .setPositiveButton("복사", (d, w) -> {
                ClipboardManager cb = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cb != null) cb.setPrimaryClip(ClipData.newPlainText("풍선마블 오류 기록", log));
                Toast.makeText(this, "오류 기록을 복사했어요", Toast.LENGTH_SHORT).show();
            })
            .setNegativeButton("닫기", null)
            .show();
    }
}

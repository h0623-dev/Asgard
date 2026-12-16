package com.example.boomhillballoon;

import android.app.Activity;
import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.AuthenticationResult;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;
import com.google.android.gms.tasks.Task;

/**
 * Google Play 게임즈 로그인(PGS v2). 웹 코드: src/platform/play-games.ts, 서버 확인: server/google.ts
 *
 * - 앱이 켜질 때 PlayGamesSdk 를 초기화하면 Google Play 게임즈가 저절로 로그인을 시도한다(전에 로그인한 기기는 바로 됨).
 * - signIn: 로그인되어 있으면(interactive 면 로그인 창을 띄운 뒤) 게임 서버용 인증 코드를 받아 돌려준다.
 *   서버가 그 코드를 Google 에 확인해 플레이어 ID 를 얻는다. 앱은 플레이어 이름·ID 를 따로 읽지 않는다.
 * - Play 게임즈 프로젝트 ID 와 게임 서버 OAuth 클라이언트 ID 는 빌드할 때 넣는다(app/build.gradle, docs/03).
 *   비어 있으면 초기화하지 않고 configured=false 를 돌려준다(개발용 빌드).
 */
@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {

    private static boolean initialized = false;

    private static String appId(Context c) {
        return c.getString(R.string.game_services_project_id).trim();
    }

    private static String serverClientId(Context c) {
        return c.getString(R.string.play_games_server_client_id).trim();
    }

    /** 빌드에 Play 게임즈 설정이 들어 있나 */
    static boolean configured(Context c) {
        return appId(c).matches("\\d{6,30}") && serverClientId(c).endsWith(".apps.googleusercontent.com");
    }

    /** MainApplication.onCreate 에서 부른다(Play 게임즈 안내대로 Application 에서). 설정이 없으면 아무것도 하지 않는다 */
    static void init(Context c) {
        if (initialized || !configured(c)) return;
        PlayGamesSdk.initialize(c);
        initialized = true;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("configured", configured(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        Context c = getContext();
        if (!configured(c)) {
            call.reject("Play 게임즈 설정이 없는 빌드입니다", "not_configured");
            return;
        }
        init(c);
        Activity activity = getActivity();
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        GamesSignInClient client = PlayGames.getGamesSignInClient(activity);
        Task<AuthenticationResult> task = interactive ? client.signIn() : client.isAuthenticated();
        task.addOnCompleteListener(t -> {
            boolean ok = t.isSuccessful() && t.getResult() != null && t.getResult().isAuthenticated();
            if (!ok) {
                JSObject r = new JSObject();
                r.put("signedIn", false);
                call.resolve(r);
                return;
            }
            client.requestServerSideAccess(serverClientId(c), false).addOnCompleteListener(codeTask -> {
                JSObject r = new JSObject();
                r.put("signedIn", true);
                String code = codeTask.isSuccessful() ? codeTask.getResult() : null;
                if (code != null && !code.isEmpty()) r.put("code", code);
                call.resolve(r);
            });
        });
    }
}

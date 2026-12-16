package com.steey.dice;

import android.app.Activity;
import android.content.Context;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.concurrent.Executor;

/**
 * Google 계정으로 로그인(안드로이드 Credential Manager). 웹 코드: src/platform/google-sign-in.ts, 서버 확인: server/google.ts
 *
 * - signIn: Google 이 서명한 ID 토큰을 받아 돌려준다. 앱은 토큰을 서버로 보내기만 하고 안의 이름·이메일을 읽지 않는다.
 *   interactive=false(앱을 켤 때): 이 앱에 로그인한 적 있는 Google 계정이 있을 때만 저절로 로그인(없으면 아무 창도 없음)
 *   interactive=true(버튼): 'Google 계정으로 로그인' 창(계정 고르기·추가)
 * - signOut: 다음에 켤 때 저절로 로그인하지 않게 한다(계정을 지웠을 때)
 * - 웹 클라이언트 ID(Google Cloud 콘솔에서 만든 '웹 애플리케이션' OAuth 클라이언트)는 빌드할 때 넣는다(app/build.gradle, docs/03).
 *   비어 있으면 configured=false(로그인 버튼이 보이지 않는 개발용 빌드).
 */
@CapacitorPlugin(name = "GoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    private static String webClientId(Context c) {
        return c.getString(R.string.google_web_client_id).trim();
    }

    static boolean configured(Context c) {
        return webClientId(c).endsWith(".apps.googleusercontent.com");
    }

    private Executor main() {
        return ContextCompat.getMainExecutor(getContext());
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
            call.reject("Google 로그인 설정이 없는 빌드입니다", "not_configured");
            return;
        }
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        GetCredentialRequest.Builder request = new GetCredentialRequest.Builder();
        if (interactive) {
            request.addCredentialOption(new GetSignInWithGoogleOption.Builder(webClientId(c)).build());
        } else {
            request.addCredentialOption(new GetGoogleIdOption.Builder()
                .setServerClientId(webClientId(c))
                .setFilterByAuthorizedAccounts(true)
                .setAutoSelectEnabled(true)
                .build());
        }
        Activity activity = getActivity();
        CredentialManager.create(c).getCredentialAsync(activity, request.build(), new CancellationSignal(), main(),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    JSObject r = new JSObject();
                    Credential cred = response.getCredential();
                    if (cred instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(cred.getType())) {
                        try {
                            r.put("signedIn", true);
                            r.put("idToken", GoogleIdTokenCredential.createFrom(cred.getData()).getIdToken());
                            call.resolve(r);
                            return;
                        } catch (Exception e) {
                            // 아래로: 토큰을 읽지 못함
                        }
                    }
                    r.put("signedIn", false);
                    r.put("reason", "nocode");
                    call.resolve(r);
                }

                @Override
                public void onError(GetCredentialException e) {
                    JSObject r = new JSObject();
                    r.put("signedIn", false);
                    // 창을 닫음 / 이 기기에 쓸 계정이 없음(저절로 로그인할 계정 없음 포함) / 그 밖의 오류
                    r.put("reason", e instanceof GetCredentialCancellationException ? "cancelled"
                        : e instanceof NoCredentialException ? "noaccount" : "error");
                    call.resolve(r);
                }
            });
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        CredentialManager.create(getContext()).clearCredentialStateAsync(new ClearCredentialStateRequest(), new CancellationSignal(), main(),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void unused) {
                    call.resolve();
                }

                @Override
                public void onError(ClearCredentialException e) {
                    call.resolve();
                }
            });
    }
}

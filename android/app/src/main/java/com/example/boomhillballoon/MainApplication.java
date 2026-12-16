package com.example.boomhillballoon;

import android.app.Application;

/**
 * 앱 시작. Google Play 게임즈는 SDK 의 자동 초기화(PlayGamesInitProvider)를 끄고(AndroidManifest.xml)
 * 여기서 설정이 들어간 빌드만 초기화한다 → 설정 없는 개발용 빌드에서는 Play 게임즈가 아예 움직이지 않는다.
 */
public class MainApplication extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        PlayGamesPlugin.init(this);
    }
}

import './ui/styles.css';
import { App } from './app.ts';
import { installAudioUnlock } from './audio/sound.ts';
import { runBootSequence } from './ui/boot.ts';
import { installBackButton } from './platform/native.ts';
import { startUpdater, watchUpdates } from './platform/updater.ts';
import { probeArt } from './ui/pics.ts';
import { loadGameFont } from './ui/font.ts';

// 자동 업데이트(절대 규칙): 가장 먼저 — 이 묶음이 잘 켜졌다고 알리고 새 버전을 확인한다
const update = startUpdater().catch(() => ({ kind: 'none' }) as const);
installAudioUnlock();
const app = new App(document.getElementById('lobby')!, document.getElementById('match')!);
// 안드로이드 뒤로가기(시작 화면부터)
void installBackButton(() => app.back());
// 개발 확인용: ?debug 로 열면 콘솔에서 window.__app (뒤로가기 확인은 __app.back())
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __app: app });

// 시작 화면(BI·고유번호·출처 표기)을 보여 주는 동안 에셋 확인, 그림 미리 받기, 글씨체(주아·나눔스퀘어라운드) 불러오기
const art = probeArt();
const font = loadGameFont();
const skipBoot = new URLSearchParams(location.search).has('skipboot') && import.meta.env.DEV;
(skipBoot ? update.then(() => undefined) : runBootSequence(document.getElementById('boot')!, art, update))
  .then(() => Promise.all([art, font]))
  .then(() => {
    app.start();
    // 실행 중에 새 버전이 나오면 "업데이트가 필요합니다" → 게임 종료(서버가 알려 주는 것과 같다)
    void watchUpdates(() => app.updateRequired());
  });

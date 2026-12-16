import './ui/styles.css';
import { App } from './app.ts';
import { installAudioUnlock } from './audio/sound.ts';
import { runBootSequence } from './ui/boot.ts';
import { installBackButton } from './platform/native.ts';
import { probeArt } from './ui/pics.ts';

installAudioUnlock();
const app = new App(document.getElementById('lobby')!, document.getElementById('match')!);
// 안드로이드 뒤로가기(시작 화면부터)
void installBackButton(() => app.back());
// 개발 확인용: ?debug 로 열면 콘솔에서 window.__app (뒤로가기 확인은 __app.back())
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __app: app });

// 시작 화면(BI·고유번호·출처 표기)을 보여 주는 동안 에셋 확인, 그림 미리 받기
const art = probeArt();
const skipBoot = new URLSearchParams(location.search).has('skipboot') && import.meta.env.DEV;
(skipBoot ? Promise.resolve() : runBootSequence(document.getElementById('boot')!, art))
  .then(() => art)
  .then(() => app.start());

import './ui/styles.css';
import { App } from './app.ts';
import { installAudioUnlock } from './audio/sound.ts';
import { runBootSequence } from './ui/boot.ts';
import { probeArt } from './ui/pics.ts';

installAudioUnlock();
const app = new App(document.getElementById('lobby')!, document.getElementById('match')!);
// 개발 확인용: ?debug 로 열면 콘솔에서 window.__app
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __app: app });

// 시작 화면(BI·고유번호·출처 표기)을 보여 주는 동안 에셋 확인
const art = probeArt();
const skipBoot = new URLSearchParams(location.search).has('skipboot') && import.meta.env.DEV;
(skipBoot ? Promise.resolve() : runBootSequence(document.getElementById('boot')!))
  .then(() => art)
  .then(() => app.start());

import Phaser from 'phaser';
import './ui/styles.css';
import { GameController } from './game/controller';
import { StageScene } from './game/StageScene';
import { probeArt } from './game/art';
import { localSaveStorage } from './platform/storage';
import { mountHud } from './ui/hud';
import { enableArt, mountPanel } from './ui/panel';
import { showModal } from './ui/modal';
import { runBootSequence } from './ui/boot';
import { formatDuration, formatNumber } from './core/format';

const ctrl = new GameController(localSaveStorage);
const field = document.getElementById('field')!;
const panel = document.getElementById('panel')!;

const updateHud = mountHud(document.getElementById('hud')!, field, ctrl);
const updatePanel = mountPanel(panel, ctrl);

// HUD는 자주, 패널(구매 버튼 활성화 등)은 상태 변화 시 + 주기적으로 갱신
let panelDirty = true;
ctrl.onChange(() => { panelDirty = true; });
let ticks = 0;
setInterval(() => {
  updateHud();
  if (panelDirty || ++ticks % 5 === 0) { updatePanel(); panelDirty = false; }
}, 100);

/**
 * 전투 캔버스는 기기 픽셀 해상도로 그리고(zoom = 1/dpr), CSS 크기는 #field 에 맞춘다.
 * 고해상도 휴대폰에서도 도트 그림과 글자가 흐려지지 않게 하기 위함.
 */
async function startStage(): Promise<void> {
  const art = await probeArt();
  if (art) enableArt(panel);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const size = () => [Math.max(1, Math.round(field.clientWidth * dpr)), Math.max(1, Math.round(field.clientHeight * dpr))] as const;
  const [w, h] = size();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: field,
    width: w,
    height: h,
    backgroundColor: art ? '#3e6e33' : '#1b2540',
    scale: { mode: Phaser.Scale.NONE, zoom: 1 / dpr },
    render: { smoothPixelArt: true },
    scene: [],
    callbacks: {
      postBoot: (g) => g.scene.add('stage', StageScene, true, { ctrl, art }),
    },
  });
  // 개발 확인용: ?debug 로 열면 콘솔에서 window.__game, window.__ctrl 로 접근
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __game: game, __ctrl: ctrl });
  new ResizeObserver(() => {
    const [nw, nh] = size();
    if (nw !== game.scale.width || nh !== game.scale.height) game.scale.resize(nw, nh);
  }).observe(field);
}
void startStage();

// ── 방치 보상 ──
function offerOfflineReward(): void {
  const reward = ctrl.pendingOfflineReward();
  if (reward.gold <= 0) return;
  showModal(
    '돌아오신 것을 환영합니다',
    `자리를 비운 ${formatDuration(reward.seconds)} 동안 수비대가 ${formatNumber(reward.gold)} 골드를 모았습니다.`,
    [{ label: '받기', primary: true, onClick: () => ctrl.claimOffline(reward) }],
  );
  // 같은 시간에 대해 중복 지급되지 않도록 기준 시각을 즉시 갱신
  ctrl.save();
}
let started = false;
runBootSequence(document.getElementById('boot')!).then(() => {
  started = true;
  ctrl.paused = false;
  offerOfflineReward();
});

document.addEventListener('visibilitychange', () => {
  if (!started) return;
  if (document.visibilityState === 'hidden') ctrl.save();
  else offerOfflineReward();
});
window.addEventListener('pagehide', () => ctrl.save());

import Phaser from 'phaser';
import './ui/styles.css';
import { GameController } from './game/controller';
import { BattleScene } from './game/BattleScene';
import { probeArt } from './game/art';
import { localSaveStorage } from './platform/storage';
import { mountHud } from './ui/hud';
import { mountPanel, showHeroPortraits } from './ui/panel';
import { showModal } from './ui/modal';
import { runBootSequence } from './ui/boot';
import { formatDuration, formatNumber } from './core/format';

const ctrl = new GameController(localSaveStorage);

const updateHud = mountHud(document.getElementById('hud')!, ctrl);
const updatePanel = mountPanel(document.getElementById('panel')!, ctrl);

// HUD는 자주, 패널(구매 버튼 활성화 등)은 상태 변화 시 + 주기적으로 갱신
let panelDirty = true;
ctrl.onChange(() => { panelDirty = true; });
setInterval(() => {
  updateHud();
  if (panelDirty) { updatePanel(); panelDirty = false; }
}, 100);

/**
 * 전투 캔버스는 기기 픽셀 해상도로 그리고(zoom = 1/dpr), CSS 크기는 #field 에 맞춘다.
 * 고해상도 휴대폰에서도 도트 그림과 글자가 흐려지지 않게 하기 위함.
 */
async function startBattle(): Promise<void> {
  const field = document.getElementById('field')!;
  const art = await probeArt();
  if (art) showHeroPortraits(document.getElementById('panel')!);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const size = () => [Math.max(1, Math.round(field.clientWidth * dpr)), Math.max(1, Math.round(field.clientHeight * dpr))] as const;
  const [w, h] = size();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: field,
    width: w,
    height: h,
    backgroundColor: art ? '#5e9c45' : '#1b2540',
    scale: { mode: Phaser.Scale.NONE, zoom: 1 / dpr },
    render: { smoothPixelArt: true },
    scene: [],
    callbacks: {
      postBoot: (g) => g.scene.add('battle', BattleScene, true, { ctrl, art }),
    },
  });
  // 개발 확인용: ?debug 로 열면 콘솔에서 window.__game 으로 접근
  if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __game: Phaser.Game }).__game = game;
  new ResizeObserver(() => {
    const [nw, nh] = size();
    if (nw !== game.scale.width || nh !== game.scale.height) game.scale.resize(nw, nh);
  }).observe(field);
}
void startBattle();

// ── 방치 보상 ──
function offerOfflineReward(): void {
  const reward = ctrl.pendingOfflineReward();
  if (reward.gold <= 0) return;
  showModal(
    '돌아오신 것을 환영합니다',
    `자리를 비운 ${formatDuration(reward.seconds)} 동안 ${formatNumber(reward.gold)} 골드를 모았습니다.`,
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

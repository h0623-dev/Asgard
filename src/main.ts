import Phaser from 'phaser';
import './ui/styles.css';
import { GameController } from './game/controller';
import { BattleScene } from './game/BattleScene';
import { localSaveStorage } from './platform/storage';
import { mountHud } from './ui/hud';
import { mountPanel } from './ui/panel';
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

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'field',
  backgroundColor: '#1b2540',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  render: { antialias: true },
  scene: [],
  callbacks: {
    postBoot: (game) => game.scene.add('battle', BattleScene, true, { ctrl }),
  },
});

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

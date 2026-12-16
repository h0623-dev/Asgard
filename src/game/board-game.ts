/**
 * Phaser 게임(보드 캔버스) 만들기. 로비에서는 Phaser를 받지 않도록 판이 시작될 때 동적으로 불러온다.
 * 캔버스는 기기 픽셀 해상도로 그리고(zoom = 1/dpr) CSS 크기는 부모 요소에 맞춘다.
 */
import Phaser from 'phaser';
import { BattleScene } from './BattleScene.ts';
import { BoardScene, type BoardInit } from './BoardScene.ts';

export { BattleScene, BoardScene };
export type { BoardInit };
export type { Fighter, StageInfo } from './BattleScene.ts';

let game: Phaser.Game | null = null;
let observer: ResizeObserver | null = null;
/** 지금 캔버스가 들어 있는 판 화면 자리(판마다 새로 만들어진다) */
let host: HTMLElement | null = null;

function deviceSize(parent: HTMLElement): [number, number] {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  return [Math.max(1, Math.round(parent.clientWidth * dpr)), Math.max(1, Math.round(parent.clientHeight * dpr))];
}

/** 캔버스 크기를 자리에 맞춘다. 판 화면을 숨기면 크기가 0이 되는데, 그때는 그대로 두고 다시 보일 때 맞춘다 */
function fit(): void {
  if (!game || !host || !host.clientWidth || !host.clientHeight) return;
  const [nw, nh] = deviceSize(host);
  if (nw !== game.scale.width || nh !== game.scale.height) game.scale.resize(nw, nh);
}

/** 새 판의 보드를 띄운다. 이미 게임이 있으면 캔버스를 새 판 화면으로 옮기고 장면만 새로 만든다 */
export function startBoard(parent: HTMLElement, init: Omit<BoardInit, 'onReady'>): Promise<BoardScene> {
  return new Promise((resolve) => {
    const data: BoardInit = { ...init, onReady: resolve };
    if (game) {
      if (game.canvas.parentElement !== parent) parent.append(game.canvas);
      game.scale.parent = parent;
      host = parent;
      observer?.disconnect();
      observer?.observe(parent);
      fit();
      game.scale.updateBounds();
      game.loop.wake();
      // 전투 무대가 보드 위에 그려지도록 보드 → 전투 순서로 다시 넣는다
      if (game.scene.getScene('battle')) game.scene.remove('battle');
      if (game.scene.getScene('board')) game.scene.remove('board');
      game.scene.add('board', BoardScene, true, data);
      game.scene.add('battle', BattleScene, true);
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const [w, h] = deviceSize(parent);
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      width: w,
      height: h,
      backgroundColor: '#2d4a2a',
      scale: { mode: Phaser.Scale.NONE, zoom: 1 / dpr },
      render: { smoothPixelArt: true },
      scene: [],
      callbacks: { postBoot: (g) => { g.scene.add('board', BoardScene, true, data); g.scene.add('battle', BattleScene, true); } },
    });
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __game: game });
    host = parent;
    observer = new ResizeObserver(fit);
    observer.observe(parent);
  });
}

/** 보드 위 전투 무대. 붐힐 에셋(전투 연출 포함)이 없으면 null → DOM 연출로 */
export function battleStage(): BattleScene | null {
  const s = game?.scene.getScene('battle') as BattleScene | null | undefined;
  return s && s.usable() ? s : null;
}

/** 판이 끝나 로비로 갈 때: 장면을 내리고 그리기 루프를 재운다(배터리) */
export function stopBoard(): void {
  if (!game) return;
  // 장면 지우기는 그리는 도중이면 다음 프레임으로 미뤄지는데, 루프를 재우면 그 프레임이 오지 않는다. 무대는 지금 닫는다
  (game.scene.getScene('battle') as BattleScene | null)?.retire();
  if (game.scene.getScene('battle')) game.scene.remove('battle');
  if (game.scene.getScene('board')) game.scene.remove('board');
  game.loop.sleep();
}

/**
 * Phaser 게임(보드 캔버스) 만들기. 로비에서는 Phaser를 받지 않도록 판이 시작될 때 동적으로 불러온다.
 * 캔버스는 기기 픽셀 해상도로 그리고(zoom = 1/dpr) CSS 크기는 부모 요소에 맞춘다.
 */
import Phaser from 'phaser';
import { BoardScene, type BoardInit } from './BoardScene.ts';

export { BoardScene };
export type { BoardInit };

let game: Phaser.Game | null = null;
let observer: ResizeObserver | null = null;

function deviceSize(parent: HTMLElement): [number, number] {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  return [Math.max(1, Math.round(parent.clientWidth * dpr)), Math.max(1, Math.round(parent.clientHeight * dpr))];
}

/** 새 판의 보드를 띄운다. 이미 게임이 있으면 장면만 새로 만든다 */
export function startBoard(parent: HTMLElement, init: Omit<BoardInit, 'onReady'>): Promise<BoardScene> {
  return new Promise((resolve) => {
    const data: BoardInit = { ...init, onReady: resolve };
    if (game) {
      game.loop.wake();
      if (game.scene.getScene('board')) game.scene.remove('board');
      game.scene.add('board', BoardScene, true, data);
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
      callbacks: { postBoot: (g) => { g.scene.add('board', BoardScene, true, data); } },
    });
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __game: game });
    observer = new ResizeObserver(() => {
      if (!game) return;
      const [nw, nh] = deviceSize(parent);
      if (nw !== game.scale.width || nh !== game.scale.height) game.scale.resize(nw, nh);
    });
    observer.observe(parent);
  });
}

/** 판이 끝나 로비로 갈 때: 장면을 내리고 그리기 루프를 재운다(배터리) */
export function stopBoard(): void {
  if (!game) return;
  if (game.scene.getScene('board')) game.scene.remove('board');
  game.loop.sleep();
}

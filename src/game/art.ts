/**
 * 붐힐마을 에셋(public/boomhill/, `npm run assets`로 생성) 로딩과 애니메이션 등록(Phaser).
 * 에셋은 Lab Track 라이선스상 저장소에 올리지 않으므로, 없으면 보드는 임시 도형으로 그린다.
 * 에셋이 있는지 확인하는 probeArt()는 Phaser 없이 쓰도록 src/ui/pics.ts 에 있다.
 */
import Phaser from 'phaser';
import { ART_BASE } from '../config.ts';

export { ART_BASE };
const CELL = 40;

export interface KitAnim { frames: number[]; frame_ms: number[]; loop: boolean }
export interface KitSprite {
  file: string;
  frame_w: number;
  frame_h: number;
  columns: number;
  frame_count: number;
  /** 칸(40px) 왼쪽 위 기준으로 그림을 그릴 위치 */
  offset: { x: number; y: number };
  animations: Record<string, KitAnim>;
}
export type KitGroup = 'characters' | 'effects' | 'items' | 'tiles';
export type Kit = Record<KitGroup, Record<string, KitSprite>>;
type MonsterAnims = Record<string, Record<string, { frames: string[]; ms: number[] }>>;

export const kitKey = (name: string) => `kit-${name}`;
export const MONSTER_ATLAS = 'bh-monsters';
/** 보드에서 쓰는 아이콘(kit/icons/). 키: `icon-${이름}` */
export const BOARD_ICONS = ['card_banana', 'card_dart', 'deco_fountain', 'deco_windmill'] as const;
export const iconKey = (name: string) => `icon-${name}`;

/** preload()에서 호출 */
export function queueArt(scene: Phaser.Scene): void {
  const load = scene.load;
  // 같은 게임에서 판을 다시 시작할 때는 이미 받은 것을 다시 받지 않는다
  if (scene.textures.exists(MONSTER_ATLAS)) return;
  load.setPath(ART_BASE);
  for (const name of BOARD_ICONS) load.image(iconKey(name), `kit/icons/${name}.png`);
  load.json('bh-kit', 'kit.json');
  load.json('bh-monster-anims', 'monsters-anims.json');
  load.atlas(MONSTER_ATLAS, 'monsters.png', 'monsters.json');
  // 스프라이트시트의 칸 크기는 kit.json 에 있으므로 그것을 읽은 뒤 이어서 받는다
  load.once('filecomplete-json-bh-kit', (_key: string, _type: string, kit: Kit) => {
    for (const group of Object.values(kit)) {
      for (const [name, meta] of Object.entries(group)) {
        load.spritesheet(kitKey(name), 'kit/' + meta.file, { frameWidth: meta.frame_w, frameHeight: meta.frame_h });
      }
    }
  });
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** create()에서 호출. 애니메이션 키: `${이름}:${동작}` (예: 'bazzi:idle_right', 'SM00:walk') */
export function registerAnims(scene: Phaser.Scene): Kit {
  const kit = scene.cache.json.get('bh-kit') as Kit;
  const anims = scene.anims;
  for (const group of Object.values(kit)) {
    for (const [name, meta] of Object.entries(group)) {
      for (const [anim, a] of Object.entries(meta.animations)) {
        const key = `${name}:${anim}`;
        if (anims.exists(key)) continue;
        anims.create({
          key,
          frames: a.frames.map((frame) => ({ key: kitKey(name), frame })),
          frameRate: 1000 / avg(a.frame_ms),
          repeat: a.loop ? -1 : 0,
        });
      }
    }
  }
  const monsters = scene.cache.json.get('bh-monster-anims') as MonsterAnims;
  for (const [sprite, roles] of Object.entries(monsters)) {
    for (const [role, a] of Object.entries(roles)) {
      const key = `${sprite}:${role}`;
      if (anims.exists(key)) continue;
      anims.create({
        key,
        frames: a.frames.map((frame) => ({ key: MONSTER_ATLAS, frame })),
        frameRate: 1000 / avg(a.ms),
        repeat: role === 'die' ? 0 : -1,
      });
    }
  }
  return kit;
}

/** 키트 그림의 기준점: 'feet' = 칸 아래쪽 가운데(캐릭터, 타일), 'center' = 칸 가운데(효과) */
export function kitOrigin(meta: KitSprite, anchor: 'feet' | 'center'): { x: number; y: number } {
  const x = (CELL / 2 - meta.offset.x) / meta.frame_w;
  const y = ((anchor === 'feet' ? CELL : CELL / 2) - meta.offset.y) / meta.frame_h;
  return { x, y };
}

/** 애니메이션 한 바퀴 길이(ms) */
export function animDuration(scene: Phaser.Scene, key: string): number {
  const a = scene.anims.get(key);
  return a ? a.duration : 0;
}

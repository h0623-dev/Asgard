/**
 * 붐힐마을 에셋(public/boomhill/, `npm run assets`로 생성) 로딩과 애니메이션 등록(Phaser).
 * 에셋은 Lab Track 라이선스상 저장소에 올리지 않으므로, 없으면 보드는 임시 도형으로 그린다.
 * 에셋이 있는지 확인하는 probeArt()는 Phaser 없이 쓰도록 src/ui/pics.ts 에 있다.
 */
import Phaser from 'phaser';
import { ART_BASE } from '../config.ts';
import { CHAR_IDS, ITEM_IDS } from '../shared/data.ts';
import type { CharWear, DecoId, Look } from '../shared/deco.ts';
import { dressSheet, wearKey, wornIds, type DecoJson, type WearArt } from '../ui/dress.ts';
import { DIE_CYCLE, DIE_REST } from '../ui/dice.ts';
import { recolor } from '../ui/recolor.ts';
import { PAD_TYPES, padName, type PadType } from '../ui/texts.ts';
import type { MapPieceInfo } from './village-map.ts';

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
  /** 캐릭터: 팀 색 레이어 표시(같은 칸 배치의 흑백 그림, 흰색 = 팀 색 부분). 예전 에셋에는 없다 */
  team?: string;
  /** 캐릭터: 서 있을 때 발바닥이 칸 아래쪽보다 몇 px 위에 있는지(원본 그림은 칸 바닥에서 조금 떠 있다) */
  sole?: number;
}

/** 그림자·받침을 발에 맞출 때: 칸 아래쪽(kitOrigin 'feet')에서 발바닥까지 그림 px. 예전 에셋은 6(원본 기준) */
export const soleLift = (meta: KitSprite) => meta.sole ?? 6;
export type KitGroup = 'characters' | 'effects' | 'items' | 'tiles';
const KIT_GROUPS: KitGroup[] = ['characters', 'effects', 'items', 'tiles'];
export type Kit = Record<KitGroup, Record<string, KitSprite>> & {
  /** 자리(seat)별 팀 색 [r, g, b]. null = 원본 그대로(빨강) */
  team_tint?: (number[] | null)[];
};

export const kitKey = (name: string) => `kit-${name}`;
const teamMaskKey = (char: string) => `kit-team-${char}`;
/** 보드에서 쓰는 아이콘(kit/icons/). 키: `icon-${이름}` */
export const BOARD_ICONS = ['tile_item', 'tile_curse', 'tile_arena', 'tile_joker'] as const;
/**
 * 속성 깃발(1:1 대결, kit/icons/tile_flag*.png): 원본 빨강(자리 0), 파랑(자리 1), 회색(아무도 없음).
 * 예전 에셋에는 없다(없으면 도형으로 그린다)
 */
export const FLAG_ICONS = ['tile_flag', 'tile_flag_1', 'tile_flag_n'] as const;
export const FLAG_ICON = (side: number | null): (typeof FLAG_ICONS)[number] => (side === null ? 'tile_flag_n' : side === 1 ? 'tile_flag_1' : 'tile_flag');
/** 붐힐 주사위(kit/icons/die*.png, 멈춘 모습과 구르는 모습): 운명의 주사위 칸, 전투 주사위. 예전 에셋에는 없다 */
export const DIE_ICONS = DIE_CYCLE;
export const iconKey = (name: string) => `icon-${name}`;
/** 발판 물건 그림 키(src/ui/texts.ts PAD_TYPES). 예전 에셋에는 없다(없으면 칸 안에 예전 표시를 그린다) */
export const padKey = (t: PadType) => iconKey(padName(t));

/** 주사위 그림을 다 받았으면 true(픽셀 그림이라 키울 때 번지지 않게 한다) */
export function diceReady(scene: Phaser.Scene): boolean {
  if (!DIE_ICONS.every((n) => scene.textures.exists(iconKey(n)))) return false;
  for (const n of DIE_ICONS) scene.textures.get(iconKey(n)).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return true;
}
/** 보드 지형 아틀라스(map.png/map.json). 프레임 이름: `${조각}:${번호}` */
export const MAP_KEY = 'bh-map';
export const MAP_INFO_KEY = 'bh-map-info';
/** 전투 연출 아틀라스(fx.png/fx.json). 프레임 이름: `${조각}:${번호}`. 예전 에셋에는 없다 */
export const FX_KEY = 'bh-fx';
export const FX_INFO_KEY = 'bh-fx-info';
/** 전투에서 보여 주는 카드 그림. 키: iconKey(`card_${id}`) */
export const cardKey = (id: string) => iconKey(`card_${id}`);
/** 꾸미기 정보(deco.json)와 그림 키 */
export const DECO_KEY = 'bh-deco';
export const decoKey = (id: DecoId) => `deco-${id}`;
/** 꾸미기 주사위 그림 키(장면 이름은 DIE_CYCLE). 예전 에셋에는 없다(없으면 기본 주사위) */
export const diceKey = (id: DecoId, frame: string) => `deco-${id}-${frame}`;
/** 물풍선 장식: 그림 키 kitKey(bombName(id)), 애니메이션 `${bombName(id)}:idle` */
export const bombName = (id: DecoId) => `bomb~${id}`;
/** 판 위에 쓰는 UI 키트 그림(덤비기 때 상대 머리 위 '위험!'·화살표). 예전 에셋에는 없다(없으면 글자·도형으로) */
export const BOARD_UI = ['danger', 'arrow_down'] as const;
export const uiKey = (name: (typeof BOARD_UI)[number]) => `ui-${name}`;
/** 이야기 판 몬스터 아틀라스(mon.png/mon.json). 프레임 이름: `${몬스터}_${동작}:${번호}`. 예전 에셋에는 없다(없으면 도형으로) */
export const MON_KEY = 'bh-mon';
export const MON_INFO_KEY = 'bh-mon-info';
/** 없어도 판은 그릴 수 있는 파일(받지 못하면 그것만 빼고 그린다). 꾸미기 그림(deco-, kit-bomb~)도 그렇다 */
export const OPTIONAL_KEYS = new Set<string>([MAP_KEY, MAP_INFO_KEY, FX_KEY, FX_INFO_KEY, DECO_KEY, MON_KEY, MON_INFO_KEY, ...ITEM_IDS.map(cardKey), ...CHAR_IDS.map(teamMaskKey), ...DIE_ICONS.map(iconKey), ...FLAG_ICONS.map(iconKey), ...PAD_TYPES.map(padKey), ...BOARD_UI.map(uiKey)]);
export const optionalKey = (key: string) => OPTIONAL_KEYS.has(key) || key.startsWith('deco-') || key.startsWith(kitKey('bomb~'));

/**
 * 판에 나온 사람들의 꾸미기 그림을 받는다(preload 에서). 장식·이름표는 그림 한 장, 물풍선은 키트처럼 스프라이트시트,
 * 주사위는 장면마다 한 장(diceKey). 같은 게임에서 이미 받은 것은 다시 받지 않는다
 */
export function queueDecos(scene: Phaser.Scene, looks: (Look | undefined)[]): void {
  const ids = new Set<DecoId>();
  for (const look of looks) {
    for (const w of Object.values(look?.wear ?? {})) {
      for (const id of wornIds(w)) ids.add(id);
      // 캐릭터마다 고른 물풍선·주사위(전투에서 싸우는 캐릭터의 것을 쓴다)
      if (w?.bomb) ids.add(w.bomb);
      if (w?.dice) ids.add(w.dice);
    }
    if (look?.bomb) ids.add(look.bomb);
    if (look?.dice) ids.add(look.dice);
    if (look?.plate) ids.add(look.plate);
  }
  if (!ids.size) return;
  const load = scene.load;
  load.setPath(ART_BASE);
  const queue = (json: DecoJson) => {
    for (const id of ids) {
      if (scene.textures.exists(decoKey(id)) || scene.textures.exists(kitKey(bombName(id))) || scene.textures.exists(diceKey(id, DIE_REST))) continue;
      const wear = json.wear[id], plate = json.plate[id], bomb = json.bomb[id], dice = json.dice?.[id];
      if (wear) load.image(decoKey(id), wear.file);
      else if (plate) load.image(decoKey(id), plate.file);
      else if (bomb) load.spritesheet(kitKey(bombName(id)), bomb.file, { frameWidth: bomb.frame_w, frameHeight: bomb.frame_h });
      else if (dice) for (const f of DIE_CYCLE) load.image(diceKey(id, f), `${dice.dir}${id}_${f}.png`);
    }
  };
  if (scene.cache.json.exists(DECO_KEY)) queue(scene.cache.json.get(DECO_KEY) as DecoJson);
  else {
    load.json(DECO_KEY, 'deco.json');
    load.once(`filecomplete-json-${DECO_KEY}`, (_key: string, _type: string, json: DecoJson) => queue(json));
  }
}

/** 물풍선 장식 정보(그림을 받았으면). 애니메이션도 이때 만든다. 없으면 null → 기본 물풍선 */
export function bombArt(scene: Phaser.Scene, id: DecoId | undefined): { name: string; meta: KitSprite } | null {
  if (!id || !scene.cache.json.exists(DECO_KEY)) return null;
  const info = (scene.cache.json.get(DECO_KEY) as DecoJson).bomb[id];
  const name = bombName(id);
  if (!info || !scene.textures.exists(kitKey(name))) return null;
  const meta: KitSprite = { ...info };
  createAnims(scene, name, meta);
  return { name, meta };
}

/**
 * 주사위 한 장면의 그림 키: 꾸미기 주사위를 다 받았으면 그것, 아니면 기본 주사위(iconKey).
 * 픽셀 그림이라 키울 때 번지지 않게 한다
 */
export function dieTexture(scene: Phaser.Scene, skin: DecoId | null | undefined, frame: string): string {
  if (skin && DIE_CYCLE.every((f) => scene.textures.exists(diceKey(skin, f)))) {
    const key = diceKey(skin, frame);
    scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
  }
  return iconKey(frame);
}

/** 이름표 그림 키(받았으면) */
export function plateArt(scene: Phaser.Scene, id: DecoId | undefined): string | null {
  return id && scene.textures.exists(decoKey(id)) ? decoKey(id) : null;
}

/** 받아 둔 장식 그림(받지 못한 것은 빼고) */
function wearParts(scene: Phaser.Scene, wear: CharWear | undefined): WearArt[] {
  if (!wear || !scene.cache.json.exists(DECO_KEY)) return [];
  const json = scene.cache.json.get(DECO_KEY) as DecoJson;
  return wornIds(wear).flatMap((id) => {
    const info = json.wear[id];
    if (!info || !scene.textures.exists(decoKey(id))) return [];
    return [{ info, img: scene.textures.get(decoKey(id)).getSourceImage() as HTMLImageElement }];
  });
}

export interface FxPieceInfo {
  frames: number;
  /** anim: 모든 프레임이 같은 크기 */
  w?: number;
  h?: number;
  anim?: { frames: number[]; frame_ms: number[] };
  /** glyphs(글자·숫자): 프레임마다 [너비, 높이] */
  sizes?: [number, number][];
}

/** preload()에서 호출 */
export function queueArt(scene: Phaser.Scene): void {
  const load = scene.load;
  // 같은 게임에서 판을 다시 시작할 때는 이미 받은 것을 다시 받지 않는다
  if (scene.cache.json.exists('bh-kit')) return;
  load.setPath(ART_BASE);
  for (const name of [...BOARD_ICONS, ...DIE_ICONS, ...FLAG_ICONS]) load.image(iconKey(name), `kit/icons/${name}.png`);
  for (const id of ITEM_IDS) load.image(cardKey(id), `kit/icons/card_${id}.png`);
  for (const t of PAD_TYPES) load.image(padKey(t), `kit/icons/${padName(t)}.png`);
  for (const name of BOARD_UI) load.image(uiKey(name), `ui/${name}.png`);
  load.atlas(FX_KEY, 'fx.png', 'fx.json');
  load.json(FX_INFO_KEY, 'fx.json');
  // 지형: 아틀라스(그림)와 같은 JSON 의 pieces(조각 크기·애니메이션)
  load.atlas(MAP_KEY, 'map.png', 'map.json');
  load.json(MAP_INFO_KEY, 'map.json');
  load.json('bh-kit', 'kit.json');
  // 스프라이트시트의 칸 크기는 kit.json 에 있으므로 그것을 읽은 뒤 이어서 받는다
  load.once('filecomplete-json-bh-kit', (_key: string, _type: string, kit: Kit) => {
    for (const group of KIT_GROUPS) {
      for (const [name, meta] of Object.entries(kit[group] ?? {})) {
        load.spritesheet(kitKey(name), 'kit/' + meta.file, { frameWidth: meta.frame_w, frameHeight: meta.frame_h });
        if (meta.team) load.image(teamMaskKey(name), 'kit/' + meta.team);
      }
    }
  });
}

/** 몬스터 한 마리: 모든 동작이 같은 상자(w×h), foot = 칸 바닥 가운데의 상자 안 자리 */
export interface MonPiece {
  w: number;
  h: number;
  foot: { x: number; y: number };
  /** 서 있는 모습(첫 동작)이 그려진 곳: 발밑 가운데(x, y)와 크기. 예전 몬스터 그림에는 없다 */
  stand?: { x: number; y: number; w: number; h: number };
  anims: Record<string, { frames: number[]; frame_ms: number[]; count: number }>;
}

/** 이야기 판이면 preload() 에서: 몬스터 그림을 받는다(이미 받았으면 그대로) */
export function queueMon(scene: Phaser.Scene): void {
  if (scene.textures.exists(MON_KEY)) return;
  scene.load.setPath(ART_BASE);
  scene.load.atlas(MON_KEY, 'mon.png', 'mon.json');
  scene.load.json(MON_INFO_KEY, 'mon.json');
}

/** 몬스터 정보(없으면 null). 애니메이션 키: `mon:${몬스터}_${동작}`(걷기·숨쉬기는 되풀이, 나머지는 한 번) */
export function registerMon(scene: Phaser.Scene): Record<string, MonPiece> | null {
  if (!scene.textures.exists(MON_KEY) || !scene.cache.json.exists(MON_INFO_KEY)) return null;
  const info = (scene.cache.json.get(MON_INFO_KEY) as { pieces?: Record<string, MonPiece> }).pieces;
  if (!info) return null;
  scene.textures.get(MON_KEY).setFilter(Phaser.Textures.FilterMode.NEAREST);
  for (const [name, p] of Object.entries(info)) {
    for (const [act, a] of Object.entries(p.anims)) {
      const key = `mon:${name}_${act}`;
      if (scene.anims.exists(key)) continue;
      scene.anims.create({
        key,
        frames: a.frames.map((i, k) => ({ key: MON_KEY, frame: `${name}_${act}:${i}`, duration: a.frame_ms[k] })),
        repeat: act === 'walk' || act === 'idle' || act === 'idle2' ? -1 : 0,
      });
    }
  }
  return info;
}

/** 지형 조각 정보(없으면 null: 예전 에셋이면 지형 없이 그린다). 움직이는 조각의 애니메이션 키: `map:${조각}` */
export function registerMap(scene: Phaser.Scene): Record<string, MapPieceInfo> | null {
  if (!scene.textures.exists(MAP_KEY) || !scene.cache.json.exists(MAP_INFO_KEY)) return null;
  const info = (scene.cache.json.get(MAP_INFO_KEY) as { pieces?: Record<string, MapPieceInfo> }).pieces;
  if (!info) return null;
  scene.textures.get(MAP_KEY).setFilter(Phaser.Textures.FilterMode.NEAREST);
  for (const [name, p] of Object.entries(info)) {
    const key = `map:${name}`;
    if (!p.anim || scene.anims.exists(key)) continue;
    scene.anims.create({
      key,
      frames: p.anim.frames.map((i, k) => ({ key: MAP_KEY, frame: `${name}:${i}`, duration: p.anim!.frame_ms[k] })),
      repeat: -1,
    });
  }
  return info;
}

/** 전투 연출 조각 정보(없으면 null). 애니메이션 키: `fx:${조각}`(한 번만 재생) */
export function registerFx(scene: Phaser.Scene): Record<string, FxPieceInfo> | null {
  if (!scene.textures.exists(FX_KEY) || !scene.cache.json.exists(FX_INFO_KEY)) return null;
  const info = (scene.cache.json.get(FX_INFO_KEY) as { pieces?: Record<string, FxPieceInfo> }).pieces;
  if (!info) return null;
  for (const [name, p] of Object.entries(info)) {
    const key = `fx:${name}`;
    if (!p.anim || scene.anims.exists(key)) continue;
    scene.anims.create({
      key,
      frames: p.anim.frames.map((i, k) => ({ key: FX_KEY, frame: `${name}:${i}`, duration: p.anim!.frame_ms[k] })),
      repeat: 0,
    });
  }
  return info;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

function createAnims(scene: Phaser.Scene, name: string, meta: KitSprite): void {
  for (const [anim, a] of Object.entries(meta.animations)) {
    const key = `${name}:${anim}`;
    if (scene.anims.exists(key)) continue;
    scene.anims.create({
      key,
      frames: a.frames.map((frame) => ({ key: kitKey(name), frame })),
      frameRate: 1000 / avg(a.frame_ms),
      repeat: a.loop ? -1 : 0,
    });
  }
}

/** create()에서 호출. 애니메이션 키: `${이름}:${동작}` (예: 'bazzi:idle_right') */
export function registerAnims(scene: Phaser.Scene): Kit {
  const kit = scene.cache.json.get('bh-kit') as Kit;
  for (const group of KIT_GROUPS) {
    for (const [name, meta] of Object.entries(kit[group] ?? {})) createAnims(scene, name, meta);
  }
  return kit;
}

/**
 * 자리(seat) 색으로 칠하고 장식(꾸미기)을 입힌 캐릭터(크레이지아케이드처럼 팀 색 부분만 바뀐다).
 * 처음 한 번 그림과 애니메이션을 만들고, 이름을 돌려준다: 그림 키 kitKey(이름), 애니메이션 `${이름}:${동작}`.
 * 장식을 입으면 프레임이 넓어질 수 있으므로 그림의 메타는 charMeta(scene, 이름)로 얻는다.
 * 칠할 것도 입힐 것도 없으면(0번 자리 빨강, 팀 색 표시가 없는 예전 에셋) 원래 캐릭터 이름 그대로.
 */
export function teamChar(scene: Phaser.Scene, char: string, seat: number, wear?: CharWear): string {
  const kit = scene.cache.json.get('bh-kit') as Kit | undefined;
  const meta = kit?.characters?.[char];
  if (!kit || !meta || !scene.textures.exists(kitKey(char))) return char;
  const tint = scene.textures.exists(teamMaskKey(char)) ? kit.team_tint?.[seat] : null;
  const parts = wearParts(scene, wear);
  if (!tint && !parts.length) return char;
  const name = `${char}@${tint ? seat : 0}${parts.length ? `~${wearKey(wear)}` : ''}`;
  const key = kitKey(name);
  if (!scene.textures.exists(key)) {
    let src: HTMLImageElement | HTMLCanvasElement = scene.textures.get(kitKey(char)).getSourceImage() as HTMLImageElement;
    if (tint) src = recolor(src, scene.textures.get(teamMaskKey(char)).getSourceImage() as HTMLImageElement, tint);
    let m: KitSprite = meta;
    if (parts.length) {
      const d = dressSheet(src, meta, parts);
      src = d.sheet;
      m = { ...meta, ...d.meta, frame_count: meta.frame_count };
    }
    const tex = scene.textures.addCanvas(key, src as HTMLCanvasElement);
    if (!tex) return char;
    kit.characters[name] = m;
    // 스프라이트시트처럼 번호 프레임(왼쪽 위부터 줄마다)
    for (let i = 0; i < m.frame_count; i++) {
      tex.add(i, 0, (i % m.columns) * m.frame_w, Math.floor(i / m.columns) * m.frame_h, m.frame_w, m.frame_h);
    }
  }
  createAnims(scene, name, kit.characters[name] ?? meta);
  return name;
}

/** teamChar 가 돌려준 이름의 메타(장식을 입으면 프레임 크기·offset 이 다르다) */
export function charMeta(scene: Phaser.Scene, name: string, char: string): KitSprite {
  const kit = scene.cache.json.get('bh-kit') as Kit;
  return kit.characters[name] ?? kit.characters[char];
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

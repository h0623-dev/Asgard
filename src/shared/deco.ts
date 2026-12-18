/**
 * 꾸미기: 캐릭터 장식(머리·등·손), 물풍선 장식, 주사위, 이름표. 그림은 모두 붐힐마을 에셋(CharDeco·BombDeco·IDDeco)이고
 * id 와 원본 그림은 에셋 파이프라인(scripts/boomhill/build_assets.py DECO_WEAR·DECO_BOMB·DECO_DICE·DECO_PLATE)에 같은 이름으로 있다.
 * 주사위는 붐힐 주사위에 같은 이름의 물풍선 무늬를 입힌 것(dice_수박 ↔ bomb_수박).
 * 코인(판에서 버는 돈)이나 다이아(충전 재화, 값은 코인 값의 1/10, src/shared/wallet.ts)로 산다.
 * 장식(머리·등·손)·물풍선·주사위는 캐릭터마다 따로 사고 따로 고른다(산 캐릭터만 쓴다. 사용자 2026-12-18). 이름표만 계정에 하나.
 * 판 위(함정 물풍선·이동 주사위·판정 주사위)는 대표 캐릭터(판에 나온 첫 캐릭터)의 것, 전투는 싸우는 캐릭터의 것을 쓴다.
 * 남에게는 판(자리 정보)·광장·방에서 보인다.
 */
import { CHARACTERS, CHAR_IDS, type CharId } from './data.ts';
import type { Profile, ProfileResult } from './progression.ts';
import { gemPriceOf, pay, type PayWith } from './wallet.ts';

/** 캐릭터 장식 부위 */
export type DecoPart = 'head' | 'back' | 'hand';
export type DecoKind = DecoPart | 'bomb' | 'dice' | 'plate';
export const DECO_PARTS: readonly DecoPart[] = ['head', 'back', 'hand'];
export const DECO_KINDS: readonly DecoKind[] = ['head', 'back', 'hand', 'bomb', 'dice', 'plate'];
export const KIND_NAMES: Record<DecoKind, string> = { head: '머리', back: '등', hand: '손', bomb: '물풍선', dice: '주사위', plate: '이름표' };

export interface DecoDef { kind: DecoKind; name: string; price: number }

export const DECOS = {
  // 머리
  wizard_hat: { kind: 'head', name: '마법사 모자', price: 500 },
  ribbon_hat: { kind: 'head', name: '리본 모자', price: 400 },
  crown: { kind: 'head', name: '왕관', price: 1200 },
  star_bandana: { kind: 'head', name: '별무늬 두건', price: 400 },
  straw_hat: { kind: 'head', name: '밀짚모자', price: 400 },
  santa_hat: { kind: 'head', name: '산타 모자', price: 600 },
  reindeer: { kind: 'head', name: '루돌프 탈', price: 800 },
  mouse: { kind: 'head', name: '생쥐 탈', price: 800 },
  heart_glasses: { kind: 'head', name: '하트 안경', price: 300 },
  star_pal: { kind: 'head', name: '별 친구', price: 600 },
  ice_tiara: { kind: 'head', name: '얼음 날개 머리띠', price: 900 },
  rainbow_glasses: { kind: 'head', name: '무지개 안경', price: 300 },
  mini_crown: { kind: 'head', name: '꼬마 왕관', price: 700 },
  heart_band: { kind: 'head', name: '하트 머리띠', price: 400 },
  silver_tiara: { kind: 'head', name: '은빛 티아라', price: 900 },
  flower_band: { kind: 'head', name: '꽃 머리띠', price: 500 },
  space_helmet: { kind: 'head', name: '우주 헬멧', price: 1000 },
  // 등
  butterfly_blue: { kind: 'back', name: '파란 나비 날개', price: 600 },
  bear_pack: { kind: 'back', name: '북극곰 가방', price: 500 },
  snow_wings: { kind: 'back', name: '눈꽃 날개', price: 900 },
  angel_wings: { kind: 'back', name: '천사 날개', price: 1200 },
  devil_wings: { kind: 'back', name: '악마 날개', price: 1200 },
  neon_wings: { kind: 'back', name: '네온 날개', price: 800 },
  wreath: { kind: 'back', name: '성탄 장식', price: 700 },
  bee_wings: { kind: 'back', name: '꿀벌 날개', price: 500 },
  butterfly_orange: { kind: 'back', name: '주황 나비 날개', price: 600 },
  lotus: { kind: 'back', name: '연꽃 날개', price: 1000 },
  dusk_wings: { kind: 'back', name: '황혼 날개', price: 1000 },
  night_wings: { kind: 'back', name: '밤하늘 날개', price: 1000 },
  fairy_wings: { kind: 'back', name: '요정 날개', price: 1500 },
  // 손
  heart_balloon: { kind: 'hand', name: '날개 하트 풍선', price: 500 },
  pumpkin_bat: { kind: 'hand', name: '호박 박쥐 풍선', price: 600 },
  galaxy_balloon: { kind: 'hand', name: '은하수 풍선', price: 600 },
  astronaut: { kind: 'hand', name: '우주인 풍선', price: 700 },
  jack_lantern: { kind: 'hand', name: '호박 등불', price: 600 },
  bubble_pal: { kind: 'hand', name: '물방울 친구 풍선', price: 600 },
  princess_doll: { kind: 'hand', name: '공주 인형', price: 700 },
  smile_balloon: { kind: 'hand', name: '웃음 풍선', price: 300 },
  frying_pan: { kind: 'hand', name: '달걀 프라이팬', price: 500 },
  trident: { kind: 'hand', name: '황금 삼지창', price: 900 },
  toy_hammer: { kind: 'hand', name: '뿅망치', price: 700 },
  jewel_heart: { kind: 'hand', name: '보석 하트', price: 800 },
  lollipop: { kind: 'hand', name: '소용돌이 사탕', price: 400 },
  bandage_heart: { kind: 'hand', name: '반창고 하트', price: 400 },
  // 물풍선
  bomb_watermelon: { kind: 'bomb', name: '수박 물풍선', price: 400 },
  bomb_rainbow: { kind: 'bomb', name: '무지개 물풍선', price: 600 },
  bomb_snowglobe: { kind: 'bomb', name: '눈 오는 물풍선', price: 500 },
  bomb_skull: { kind: 'bomb', name: '해골 물풍선', price: 600 },
  bomb_snowman: { kind: 'bomb', name: '눈사람 물풍선', price: 500 },
  bomb_fire: { kind: 'bomb', name: '불꽃 물풍선', price: 800 },
  bomb_burger: { kind: 'bomb', name: '햄버거 물풍선', price: 500 },
  bomb_sun: { kind: 'bomb', name: '해님 물풍선', price: 600 },
  bomb_candy: { kind: 'bomb', name: '줄무늬 사탕 물풍선', price: 400 },
  bomb_baseball: { kind: 'bomb', name: '야구공 물풍선', price: 400 },
  bomb_flamingo: { kind: 'bomb', name: '홍학 튜브 물풍선', price: 700 },
  bomb_duck: { kind: 'bomb', name: '오리 물풍선', price: 500 },
  bomb_cherry: { kind: 'bomb', name: '벚꽃 물풍선', price: 500 },
  bomb_frog: { kind: 'bomb', name: '개구리 물풍선', price: 500 },
  bomb_squirrel: { kind: 'bomb', name: '다람쥐 물풍선', price: 600 },
  bomb_apple: { kind: 'bomb', name: '사과 물풍선', price: 400 },
  bomb_penguin: { kind: 'bomb', name: '펭귄 물풍선', price: 700 },
  // 주사위(같은 이름의 물풍선 무늬)
  dice_watermelon: { kind: 'dice', name: '수박 주사위', price: 400 },
  dice_rainbow: { kind: 'dice', name: '무지개 주사위', price: 600 },
  dice_snowglobe: { kind: 'dice', name: '눈 오는 주사위', price: 500 },
  dice_skull: { kind: 'dice', name: '해골 주사위', price: 600 },
  dice_snowman: { kind: 'dice', name: '눈사람 주사위', price: 500 },
  dice_fire: { kind: 'dice', name: '불꽃 주사위', price: 800 },
  dice_burger: { kind: 'dice', name: '햄버거 주사위', price: 500 },
  dice_sun: { kind: 'dice', name: '해님 주사위', price: 600 },
  dice_candy: { kind: 'dice', name: '줄무늬 사탕 주사위', price: 400 },
  dice_baseball: { kind: 'dice', name: '야구공 주사위', price: 400 },
  dice_flamingo: { kind: 'dice', name: '홍학 튜브 주사위', price: 700 },
  dice_duck: { kind: 'dice', name: '오리 주사위', price: 500 },
  dice_cherry: { kind: 'dice', name: '벚꽃 주사위', price: 500 },
  dice_frog: { kind: 'dice', name: '개구리 주사위', price: 500 },
  dice_squirrel: { kind: 'dice', name: '다람쥐 주사위', price: 600 },
  dice_apple: { kind: 'dice', name: '사과 주사위', price: 400 },
  dice_penguin: { kind: 'dice', name: '펭귄 주사위', price: 700 },
  // 이름표
  plate_night_town: { kind: 'plate', name: '밤하늘 마을', price: 300 },
  plate_gold: { kind: 'plate', name: '황금 반짝이', price: 600 },
  plate_leopard: { kind: 'plate', name: '표범 무늬', price: 400 },
  plate_starsea: { kind: 'plate', name: '별빛 바다', price: 400 },
  plate_beach: { kind: 'plate', name: '여름 바닷가', price: 500 },
  plate_shooting_star: { kind: 'plate', name: '무지개 별똥별', price: 600 },
  plate_night_city: { kind: 'plate', name: '밤의 도시', price: 500 },
  plate_marine: { kind: 'plate', name: '바다 줄무늬', price: 300 },
  plate_hearts: { kind: 'plate', name: '파스텔 하트', price: 500 },
  plate_flowers: { kind: 'plate', name: '보라 꽃밭', price: 500 },
  plate_rainbow: { kind: 'plate', name: '무지개 테두리', price: 300 },
  plate_autumn: { kind: 'plate', name: '가을 숲', price: 500 },
} as const satisfies Record<string, DecoDef>;

export type DecoId = keyof typeof DECOS;
export const DECO_IDS = Object.keys(DECOS) as DecoId[];
export const isDeco = (v: unknown): v is DecoId => typeof v === 'string' && Object.hasOwn(DECOS, v);
export const decoKind = (id: DecoId): DecoKind => DECOS[id].kind;
export const isPart = (k: unknown): k is DecoPart => typeof k === 'string' && (DECO_PARTS as readonly string[]).includes(k);
/** 캐릭터마다 따로 가지는 꾸미기: 장식 세 부위와 물풍선·주사위 */
export type CharKind = DecoPart | 'bomb' | 'dice';
export const CHAR_KINDS: readonly CharKind[] = ['head', 'back', 'hand', 'bomb', 'dice'];
export const isCharKind = (k: unknown): k is CharKind => typeof k === 'string' && (CHAR_KINDS as readonly string[]).includes(k);
const isKind = (k: unknown): k is DecoKind => typeof k === 'string' && (DECO_KINDS as readonly string[]).includes(k);
const isChar = (c: unknown): c is CharId => typeof c === 'string' && (CHAR_IDS as readonly string[]).includes(c);

/** 한 캐릭터가 입은 장식(부위마다 하나)과 쓰는 물풍선·주사위(없으면 기본) */
export type CharWear = Partial<Record<CharKind, DecoId>>;
/**
 * 남에게 보이는 꾸미기: 판에 나온 캐릭터들의 차림(wear, 캐릭터마다 물풍선·주사위 포함), 이름표.
 * bomb·dice 는 대표 캐릭터(판에 나온 첫 캐릭터)의 것: 판 위 함정·주사위에 쓴다. 전투는 wear[싸우는 캐릭터] 의 것(bombOf·diceOf)
 */
export interface Look { wear?: Partial<Record<CharId, CharWear>>; bomb?: DecoId; dice?: DecoId; plate?: DecoId }

/** 전투에서 char 가 던지는 물풍선·굴리는 주사위(없으면 기본) */
export const bombOf = (look: Look | undefined, char: CharId): DecoId | null => look?.wear?.[char]?.bomb ?? null;
export const diceOf = (look: Look | undefined, char: CharId): DecoId | null => look?.wear?.[char]?.dice ?? null;

/** 프로필에 저장하는 꾸미기 */
export interface DecoState {
  /** 계정이 가진 꾸미기(이름표) */
  decos: DecoId[];
  /** 캐릭터마다 가진 꾸미기(장식·물풍선·주사위). 산 캐릭터만 쓴다 */
  charDecos: Partial<Record<CharId, DecoId[]>>;
  /** 캐릭터마다 입은 장식과 쓰는 물풍선·주사위 */
  wear: Partial<Record<CharId, CharWear>>;
  /** 단 이름표(없으면 없음) */
  plate: DecoId | null;
}

export const emptyDecoState = (): DecoState => ({ decos: [], charDecos: {}, wear: {}, plate: null });

const charName = (c: CharId) => CHARACTERS[c].name;

/** 대표 캐릭터: 팀의 첫 자리(가지지 않았으면 가진 캐릭터 중 처음) */
export function leadOf(p: Pick<Profile, 'team' | 'chars'>): CharId | null {
  const team = Array.isArray(p.team) ? p.team : [];
  return team.find((c) => isChar(c) && p.chars?.[c]) ?? CHAR_IDS.find((c) => p.chars?.[c]) ?? null;
}

/** 가졌는가: 장식·물풍선·주사위는 char 가, 이름표는 계정이 */
export function ownsDeco(p: Pick<Profile, 'decos' | 'charDecos'>, id: DecoId, char?: CharId | null): boolean {
  if (!isCharKind(DECOS[id].kind)) return p.decos.includes(id);
  return !!char && !!p.charDecos[char]?.includes(id);
}

/** 안내 글의 '…을/를' */
const WEAR_NOTE: Record<'bomb' | 'dice', string> = { bomb: '물풍선을', dice: '주사위를' };

/** 입히기·떼기(id 가 null 이면 벗기기·기본으로). 장식·물풍선·주사위는 char(가진 캐릭터)가 그것을 가져야 한다 */
export function wearDeco(p: Profile, kind: unknown, id: unknown, char?: unknown): ProfileResult {
  if (!isKind(kind)) return { ok: false, error: '없는 꾸미기 자리입니다' };
  if (id !== null && (!isDeco(id) || DECOS[id].kind !== kind)) return { ok: false, error: '없는 꾸미기입니다' };
  if (isCharKind(kind)) {
    if (!isChar(char) || !p.chars[char]) return { ok: false, error: '가지지 않은 캐릭터입니다' };
    if (id !== null && !ownsDeco(p, id, char)) return { ok: false, error: `${charName(char)}에게 아직 없는 꾸미기입니다` };
    const now: CharWear = { ...p.wear[char] };
    if (id === null) delete now[kind];
    else now[kind] = id;
    const wear = { ...p.wear };
    if (Object.keys(now).length) wear[char] = now;
    else delete wear[char];
    const note = isPart(kind)
      ? (id === null ? `${charName(char)}의 ${KIND_NAMES[kind]} 장식을 벗겼어요` : `${charName(char)}에게 '${DECOS[id].name}'을(를) 입혔어요`)
      : `${charName(char)}의 ${WEAR_NOTE[kind]} ${id === null ? '기본으로' : `'${DECOS[id].name}'(으)로`} 바꿨어요`;
    return { ok: true, profile: { ...p, wear }, note };
  }
  if (id !== null && !p.decos.includes(id)) return { ok: false, error: '아직 가지지 않은 꾸미기입니다' };
  const note = id === null ? '이름표를 뗐어요' : `'${DECOS[id].name}' 이름표를 달았어요`;
  return { ok: true, profile: { ...p, plate: id }, note };
}

/** 다이아 값(코인 값의 1/10, 올림) */
export const decoGems = (id: DecoId) => gemPriceOf(DECOS[id].price);

/**
 * 코인이나 다이아로 사기(how 를 안 주면 코인). 사면 바로 입힌다.
 * 장식·물풍선·주사위는 char(가진 캐릭터)의 것으로 사고(다른 캐릭터는 따로 사야 한다), 이름표는 계정에
 */
export function buyDeco(p: Profile, id: unknown, char?: unknown, how: unknown = 'coins'): ProfileResult {
  if (!isDeco(id)) return { ok: false, error: '없는 꾸미기입니다' };
  if (how !== 'coins' && how !== 'gems') return { ok: false, error: '값을 치를 방법을 골라 주세요' };
  const can = canGetDeco(p, id, char);
  if (can) return { ok: false, error: can };
  const paid = pay(p, DECOS[id].price, how as PayWith);
  if (!paid) return { ok: false, error: how === 'gems' ? '다이아가 부족합니다' : '코인이 부족합니다' };
  return grantDeco(paid, id, char);
}

/** 그 꾸미기를 받을 수 없는 까닭(받을 수 있으면 null): 장식·물풍선·주사위는 받을 캐릭터(char)를 가져야 하고, 이미 있으면 안 된다 */
export function canGetDeco(p: Profile, id: DecoId, char?: unknown): string | null {
  const forChar = isCharKind(DECOS[id].kind);
  if (forChar && !(isChar(char) && p.chars[char])) return '꾸미기를 줄 캐릭터를 골라 주세요';
  if (ownsDeco(p, id, forChar ? (char as CharId) : null)) return forChar ? `${charName(char as CharId)}에게 이미 있는 꾸미기입니다` : '이미 가진 꾸미기입니다';
  return null;
}

/** 꾸미기를 준다(값은 이미 치렀다. canGetDeco 로 먼저 확인한다). 받으면 바로 입힌다 */
export function grantDeco(p: Profile, id: DecoId, char?: unknown): ProfileResult {
  const def = DECOS[id];
  const forChar = isCharKind(def.kind);
  const who = char as CharId;
  const bought: Profile = forChar
    ? { ...p, charDecos: { ...p.charDecos, [who]: [...(p.charDecos[who] ?? []), id] } }
    : { ...p, decos: [...p.decos, id] };
  const worn = wearDeco(bought, def.kind, id, char);
  const profile = worn.ok ? worn.profile : bought;
  const note = !forChar ? `'${def.name}'을(를) 샀어요` : isPart(def.kind) ? `'${def.name}'을(를) 사서 ${charName(who)}에게 입혔어요` : `'${def.name}'을(를) 사서 ${charName(who)}에게 줬어요`;
  return { ok: true, profile, note };
}

/** 남에게 보이는 꾸미기(판에 나온 캐릭터들 것만) */
export function lookOf(p: Pick<Profile, 'wear' | 'plate'>, chars: readonly CharId[]): Look {
  const look: Look = {};
  for (const c of chars) {
    const w = p.wear?.[c];
    if (w && Object.keys(w).length) (look.wear ??= {})[c] = { ...w };
  }
  leadPicks(look, chars);
  if (p.plate) look.plate = p.plate;
  return look;
}

/** 판 위에 쓰는 물풍선·주사위: 대표 캐릭터(첫 캐릭터)의 것 */
function leadPicks(look: Look, chars: readonly CharId[]): void {
  const lead = chars[0] ? look.wear?.[chars[0]] : undefined;
  if (lead?.bomb) look.bomb = lead.bomb;
  if (lead?.dice) look.dice = lead.dice;
}

/** AI 의 꾸미기: 캐릭터마다 부위별로 1/3 쯤 무작위 장식, 물풍선·주사위는 1/4 쯤. 이름표는 달지 않는다 */
export function botLook(randInt: (n: number) => number, chars: readonly CharId[]): Look {
  const byKind = (k: DecoKind) => DECO_IDS.filter((id) => DECOS[id].kind === k);
  const look: Look = {};
  for (const c of chars) {
    const w: CharWear = {};
    for (const kind of CHAR_KINDS) {
      if (randInt(isPart(kind) ? 3 : 4) !== 0) continue;
      const list = byKind(kind);
      w[kind] = list[randInt(list.length)];
    }
    if (Object.keys(w).length) (look.wear ??= {})[c] = w;
  }
  leadPicks(look, chars);
  return look;
}

/**
 * 저장된 값 바로잡기(repairProfile 에서): 모르는 것·가지지 않은 것·자리가 맞지 않는 것은 뺀다.
 * 캐릭터마다 가지기 전(2026-12-18 전, charDecos 가 없는 저장)의 꾸미기는 옮긴다(사용자 2026-12-18):
 * 장식은 입고 있던 캐릭터들에게, 아무도 입지 않았으면 대표 캐릭터에게. 물풍선·주사위는 대표 캐릭터에게(쓰던 것은 그대로 고른 채로)
 */
export function repairDecoState(p: Partial<Profile> & { bomb?: unknown; dice?: unknown }): DecoState {
  const owned = CHAR_IDS.filter((c) => p.chars?.[c]);
  const all = [...new Set((Array.isArray(p.decos) ? p.decos : []).filter(isDeco))];
  const decos = all.filter((id) => !isCharKind(DECOS[id].kind));
  const charDecos: Partial<Record<CharId, DecoId[]>> = {};
  const give = (c: CharId, id: DecoId) => {
    const list = (charDecos[c] ??= []);
    if (!list.includes(id)) list.push(id);
  };
  const rawWear = (c: CharId): Record<string, unknown> => {
    const w = p.wear?.[c];
    return w && typeof w === 'object' ? (w as Record<string, unknown>) : {};
  };
  const legacy = !p.charDecos || typeof p.charDecos !== 'object';
  const lead = owned.length ? leadOf({ team: p.team ?? [], chars: p.chars ?? {} }) : null;
  if (!legacy) {
    for (const c of owned) {
      const list = p.charDecos![c];
      if (Array.isArray(list)) for (const id of list) if (isDeco(id) && isCharKind(DECOS[id].kind)) give(c, id);
    }
  } else {
    for (const id of all) {
      const kind = DECOS[id].kind;
      if (!isCharKind(kind)) continue;
      const wearers = isPart(kind) ? owned.filter((c) => rawWear(c)[kind] === id) : [];
      if (wearers.length) for (const c of wearers) give(c, id);
      else if (lead) give(lead, id);
    }
  }
  const wear: Partial<Record<CharId, CharWear>> = {};
  for (const c of owned) {
    const w = rawWear(c);
    const picked: Record<string, unknown> = legacy && c === lead ? { ...w, bomb: p.bomb, dice: p.dice } : w;
    const ok: CharWear = {};
    for (const kind of CHAR_KINDS) {
      const id = picked[kind];
      if (isDeco(id) && DECOS[id].kind === kind && charDecos[c]?.includes(id)) ok[kind] = id;
    }
    if (Object.keys(ok).length) wear[c] = ok;
  }
  const plate = isDeco(p.plate) && DECOS[p.plate].kind === 'plate' && decos.includes(p.plate) ? p.plate : null;
  return { decos, charDecos, wear, plate };
}

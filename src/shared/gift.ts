/**
 * 선물 코드(원작의 시리얼 카드). 운영자가 서버에서 코드를 만들고(/admin/gifts, server/admin.ts),
 * 이용자가 앱에 코드를 넣으면 보상(코인·다이아·캐릭터·꾸미기)을 바로 받는다. 코드로 준 다이아는 무료 다이아다(청약철회 대상 아님).
 * 코드는 저장소(공개)에 적지 않고 서버 DB 에만 둔다.
 *
 * - 묶음(grp): 한 계정은 한 묶음에서 하나만 받는다.
 *   · 같이 쓰는 코드: 코드 하나를 여러 사람이 쓴다(묶음 = 코드). 쓸 수 있는 사람 수(maxUses)를 정할 수 있다(0 이면 제한 없음).
 *   · 한 번만 쓰는 코드: 같은 묶음에 코드를 여러 개 만들고, 코드마다 한 사람만 쓴다(maxUses 1).
 * - 이미 가진 캐릭터는 뽑기처럼 그 캐릭터 조각으로(DUPLICATE_SHARDS), 이미 가진 꾸미기는 DUPLICATE_REFUND 코인으로 바꿔 준다.
 * - 장식·물풍선·주사위는 캐릭터마다 따로 가지므로 대표 캐릭터(팀 첫 자리)가 받는다(사용자 2026-12-18). 이름표는 계정에.
 */
import { CHARACTERS, CHAR_IDS, type CharId } from './data.ts';
import { DECOS, isCharKind, leadOf, type DecoId } from './deco.ts';
import { DUPLICATE_REFUND, addDuplicate, type Profile } from './progression.ts';

/** 만드는 코드에 쓰는 글자(헷갈리는 0·O·1·I·L 은 뺌) */
export const GIFT_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 만드는 코드 길이(4글자씩 끊어 보여 준다) */
export const GIFT_CODE_LEN = 12;
/** 이용자가 넣는 코드 길이(운영자가 직접 정한 말도 받는다) */
export const GIFT_CODE_MIN = 4;
export const GIFT_CODE_MAX = 20;
/** 보상 한도(운영자 실수 막기) */
export const GIFT_COINS_MAX = 100_000;
export const GIFT_GEMS_MAX = 10_000;
export const GIFT_DECOS_MAX = 20;
/** 틀린 코드를 이만큼 넣으면 잠시 막는다(코드 맞혀 보기 막기) */
export const GIFT_TRY_MAX = 5;
export const GIFT_TRY_MS = 10 * 60_000;
/** 한 번에 만드는 한 번만 쓰는 코드 수 한도 */
export const GIFT_BATCH_MAX = 5000;

/** gems 는 다이아(없으면 0, 다이아를 넣기 전에 만든 코드에는 없다) */
export interface GiftReward { coins: number; gems?: number; chars: CharId[]; decos: DecoId[] }

/** 넣은 코드 → 비교하는 모양(대문자, 띄어쓰기·'-' 뺌). 맞지 않으면 null */
export function normalizeGiftCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return code.length >= GIFT_CODE_MIN && code.length <= GIFT_CODE_MAX && /^[A-Z0-9]+$/.test(code) ? code : null;
}

/** 보여 줄 때 4글자씩 끊기(ABCD-EFGH-JKMN) */
export function formatGiftCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

/** 운영자가 보낸 보상을 검사해 고친다(잘못된 것은 null) */
export function cleanGiftReward(x: unknown): GiftReward | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Partial<Record<keyof GiftReward, unknown>>;
  const coins = typeof r.coins === 'number' && Number.isFinite(r.coins) ? Math.floor(r.coins) : 0;
  if (coins < 0 || coins > GIFT_COINS_MAX) return null;
  const gems = typeof r.gems === 'number' && Number.isFinite(r.gems) ? Math.floor(r.gems) : 0;
  if (gems < 0 || gems > GIFT_GEMS_MAX) return null;
  const list = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : null);
  const chars = list(r.chars);
  const decos = list(r.decos);
  if (!chars || !decos) return null;
  if (!chars.every((c) => (CHAR_IDS as readonly unknown[]).includes(c))) return null;
  if (!decos.every((d) => typeof d === 'string' && Object.hasOwn(DECOS, d))) return null;
  const out: GiftReward = { coins, ...(gems ? { gems } : {}), chars: [...new Set(chars as CharId[])], decos: [...new Set(decos as DecoId[])] };
  if (out.decos.length > GIFT_DECOS_MAX) return null;
  if (!out.coins && !gems && !out.chars.length && !out.decos.length) return null;
  return out;
}

/** 보상을 한 줄로(운영자 화면·안내) */
export function giftText(r: GiftReward): string {
  const bits: string[] = [];
  if (r.coins) bits.push(`${r.coins}코인`);
  if (r.gems) bits.push(`다이아 ${r.gems}개`);
  for (const c of r.chars) bits.push(CHARACTERS[c].name);
  for (const d of r.decos) bits.push(DECOS[d].name);
  return bits.join(', ');
}

/** 보상 주기: 이미 가진 캐릭터는 조각으로(최고 레벨이면 반짝 조각으로), 꾸미기는 DUPLICATE_REFUND 코인으로. got 은 받은 것을 한 줄씩 */
export function giveGift(p: Profile, r: GiftReward): { profile: Profile; got: string[] } {
  let coins = r.coins;
  const got: string[] = [];
  if (r.coins) got.push(`${r.coins}코인`);
  if (r.gems) got.push(`다이아 ${r.gems}개`);
  const chars = { ...p.chars };
  let shards = p.shards;
  let sparks = p.sparks;
  for (const c of r.chars) {
    if (chars[c]) {
      const d = addDuplicate({ shards, sparks, chars }, c);
      ({ shards, sparks } = d);
      got.push(`${CHARACTERS[c].name}(이미 있어서 ${d.spark ? '반짝 조각' : '조각'} ${d.got}개)`);
    } else { chars[c] = 1; got.push(`캐릭터 ${CHARACTERS[c].name}`); }
  }
  const decos = [...p.decos];
  const charDecos = { ...p.charDecos };
  const lead = leadOf({ team: p.team, chars });
  for (const d of r.decos) {
    const name = DECOS[d].name;
    // 이름표: 계정에
    if (!isCharKind(DECOS[d].kind)) {
      if (decos.includes(d)) { coins += DUPLICATE_REFUND; got.push(`${name}(이미 있어서 ${DUPLICATE_REFUND}코인)`); }
      else { decos.push(d); got.push(name); }
      continue;
    }
    // 장식·물풍선·주사위: 대표 캐릭터에게(캐릭터가 하나도 없으면 코인으로)
    if (!lead) { coins += DUPLICATE_REFUND; got.push(`${name}(받을 캐릭터가 없어 ${DUPLICATE_REFUND}코인)`); continue; }
    const who = CHARACTERS[lead].name;
    const list = charDecos[lead] ?? [];
    if (list.includes(d)) { coins += DUPLICATE_REFUND; got.push(`${name}(${who}에게 이미 있어서 ${DUPLICATE_REFUND}코인)`); }
    else { charDecos[lead] = [...list, d]; got.push(`${name}(${who}에게)`); }
  }
  return { profile: { ...p, coins: p.coins + coins, gems: p.gems + (r.gems ?? 0), chars, shards, sparks, decos, charDecos }, got };
}

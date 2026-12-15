/** 화면 문구(게임 방법, 칸 설명, 이모트) */
import { MAX_ROUNDS } from '../shared/rules.ts';
import { parseFace, type Face, type TileType } from '../shared/data.ts';
import type { EmoteId } from '../shared/protocol.ts';

export const TILE_HELP: Record<TileType, string> = {
  start: '모두 여기서 출발합니다',
  goal: '가장 먼저 닿으면 1등! 남은 칸 수와 딱 맞지 않아도 됩니다',
  plain: '아무 일도 없는 길입니다',
  item: '아이템 카드를 1장 얻습니다',
  monster: '몬스터와 배틀! 이기면 카드 1장, 지면 2칸 뒤로',
  gate: '지름길 문지기. 이겨야 지나갈 수 있고, 지면 2칸 뒤로',
  boost: '물살을 타고 3칸 더 갑니다',
  slip: '바나나 길. 미끄러져 2칸 뒤로',
  heal: '분수. 체력을 50% 회복합니다',
  checkpoint: '쉼터. 체력 20% 회복. 기절하면 마지막으로 지난 쉼터에서 다시 시작',
  dice: '주사위를 한 번 더 굴립니다(한 턴에 1번)',
  water: '물웅덩이. 물풍선에 갇혀 1턴 쉽니다(바늘이 있으면 탈출)',
};

export const HOW_TO_PLAY: string[] = [
  '4팀이 차례로 주사위를 굴려 붐힐마을 한 바퀴를 돌고, 골에 먼저 닿으면 1등입니다.',
  '내 차례에 주사위를 굴려 나온 수만큼 갑니다. 굴리기 전에 카드를 1장 쓸 수 있습니다.',
  '다른 팀과 같은 칸에 멈추면 배틀! 팀 3명이 각자 주사위를 굴려 공격과 방어를 더합니다.',
  '받은 피해보다 많이 때린 쪽이 이기고 상대 카드 1장을 뺏습니다. 칸에 들어온(덮친) 쪽이 공격 +1.',
  '몬스터 칸에서는 몬스터와 싸웁니다. 몬스터 체력만큼 때리면 승리, 카드 1장을 얻습니다.',
  '갈림길에서는 지름길(문지기 몬스터를 이겨야 통과)과 본길 중 고릅니다.',
  '체력이 0이 되면 기절: 마지막 쉼터로 돌아가 1턴 쉽니다.',
  `${MAX_ROUNDS}라운드가 지나면 골에 가장 가까운 팀부터 순위가 정해집니다.`,
  '★가 나오면 그 캐릭터의 스킬이 터집니다. 팀 맨 앞(리더)의 리더 능력은 판 내내 적용됩니다.',
];

export const EMOTE_TEXT: Record<EmoteId, string> = { hi: '안녕!', gg: '잘했어!', wow: '와!', sorry: '미안해~' };

export const PLACE_LABEL = ['1등', '2등', '3등', '4등'];

/** 주사위 면 표시: 숫자와 종류 */
export function faceInfo(f: Face): { cls: 'atk' | 'def' | 'star'; big: string; small: string } {
  const p = parseFace(f);
  if (p.kind === 'star') return { cls: 'star', big: '★', small: '스킬' };
  if (p.kind === 'def') return { cls: 'def', big: String(p.value), small: '방어' };
  return { cls: 'atk', big: String(p.value), small: '공격' };
}

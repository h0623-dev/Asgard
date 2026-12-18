/**
 * 길드: 서버(server/game-server.ts)와 앱(src/ui/guild-ui.ts)이 같이 쓰는 규칙.
 *
 * - 한 사람은 길드 하나에만 든다. 만든 사람이 길드장이다(코인 GUILD_COST 를 쓴다).
 * - 목록·이름 찾기에서 골라 바로 들어간다(GUILD_MAX 명까지). 길드장이 내보낸 사람은 하루 동안 그 길드에 다시 못 들어온다.
 * - 길드장은 공지 한 줄을 쓰고, 길드원을 내보내고, 길드장을 넘긴다. 길드장이 나가면 가장 먼저 들어온 길드원이 길드장이 된다.
 *   마지막 한 명이 나가면 길드가 없어진다.
 * - 길드 채팅은 접속한 길드원에게 간다. 지난 글은 서버 메모리에만 잠깐 둔다(저장하지 않는다).
 */
import { hasBadWord } from './chat.ts';

/** 길드 인원 */
export const GUILD_MAX = 20;
/** 길드 만드는 값(코인) */
export const GUILD_COST = 1000;
/** 길드 이름 글자 수 */
export const GUILD_NAME_MIN = 2;
export const GUILD_NAME_MAX = 8;
/** 공지 글자 수 */
export const GUILD_NOTICE_MAX = 40;
/** 길드 채팅에서 들어온 길드원에게 보여 주는 지난 글 수(서버 메모리에만 있다) */
export const GUILD_HISTORY = 30;
/** 길드 목록에 보이는 길드 수 */
export const GUILD_LIST_MAX = 30;
/** 길드장이 내보낸 사람이 그 길드에 다시 못 들어오는 시간 */
export const GUILD_KICK_MS = 24 * 3600_000;
/** 길드 일(만들기·들어가기·나가기)을 잇달아 못 하게: 이만큼 사이를 둔다 */
export const GUILD_GAP_MS = 2000;

/** 길드 이름: 한글·영문·숫자 2~8자(띄어쓰기 없음) */
export function guildNameError(name: string): string {
  if (!new RegExp(`^[가-힣A-Za-z0-9]{${GUILD_NAME_MIN},${GUILD_NAME_MAX}}$`).test(name)) return `길드 이름은 ${GUILD_NAME_MIN}~${GUILD_NAME_MAX}자, 한글·영문·숫자만 쓸 수 있어요`;
  if (hasBadWord(name)) return '길드 이름에 쓸 수 없는 말이 들어 있어요';
  return '';
}

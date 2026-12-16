/**
 * 친구: 서버(server/game-server.ts)와 앱(src/ui/lobby.ts)이 같이 쓰는 규칙.
 * 친구 코드는 계정마다 하나인 8글자(헷갈리는 I·L·O·U 없음). 화면에는 4글자씩 끊어 'ABCD-EFGH' 로 보인다.
 */

/** 친구 사이: friend 친구 / sent 내가 신청함(답을 기다림) / got 신청을 받음 */
export type FriendRel = 'friend' | 'sent' | 'got';

/** 친구는 몇 명까지 */
export const FRIEND_MAX = 50;
/** 받은 친구 신청(답하지 않은 것)은 몇 개까지 */
export const FRIEND_GOT_MAX = 30;
/** 보낸 친구 신청(답을 기다리는 것)은 몇 개까지 */
export const FRIEND_SENT_MAX = 20;

/** 친구 코드 글자(Crockford base32: 0-9, A-Z 에서 I L O U 를 뺀 32자) */
export const FRIEND_CODE_CHARS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const FRIEND_CODE_LEN = 8;

/** 입력한 친구 코드를 서버가 찾는 모양으로: 대문자, 띄어쓰기·'-' 빼기, 헷갈리는 글자 고치기(O→0, I·L→1). 모양이 틀리면 '' */
export function normalizeFriendCode(raw: string): string {
  const s = raw.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== FRIEND_CODE_LEN) return '';
  for (const c of s) if (!FRIEND_CODE_CHARS.includes(c)) return '';
  return s;
}

/** 화면에 보일 모양: ABCD-EFGH */
export const formatFriendCode = (code: string): string => (code.length === FRIEND_CODE_LEN ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

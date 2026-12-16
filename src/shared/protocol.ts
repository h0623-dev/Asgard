/**
 * 클라이언트 ↔ 서버 메시지(WebSocket, JSON 한 줄씩).
 * 서버가 판의 모든 난수와 규칙을 처리하고, 클라이언트는 행동 요청만 보낸다.
 */
import type { BoardId, CharId, ModeId } from './data.ts';
import type { Profile } from './progression.ts';
import type { Action, GameEvent, GameView } from './rules.ts';
export type { Profile };

/**
 * 3: hello 에 build(빌드 번호)를 보내고, 서버가 {t:'update'} 로 업데이트를 요구할 수 있다(자동 업데이트).
 * 4: 판 방식(개인전·2:2·3:3)과 판(지도) 고르기. 게임 상태에 mode·편(side)이 생겼다.
 *    (같은 4 안에서 Google Play 게임즈 로그인 google·googleSwitch 를 더했다. 모르는 메시지는 서로 무시하므로 버전은 그대로)
 * 올리면 예전 앱은 접속할 수 없다. 올릴 때는 업데이트 묶음을 먼저 내보내고 서버를 바꾼다(docs/04)
 */
export const PROTOCOL_VERSION = 4;
export const EMOTES = ['hi', 'gg', 'wow', 'sorry'] as const;
export type EmoteId = (typeof EMOTES)[number];

export interface SeatInfo { seat: number; name: string; bot: boolean; connected: boolean; team: { id: CharId; level: number }[] }
/** 방에서 고르는 판: 판 id 또는 무작위 */
export type BoardPick = BoardId | 'random';
/** 방 안의 사람: side 는 팀전에서 고른 편(0 빨강, 1 파랑) */
export interface RoomMember { name: string; team: { id: CharId; level: number }[]; side: number; host: boolean }

export type ClientMsg =
  /** build: 앱의 빌드 번호(config.ts BUILD_ID). 서버가 내보낸 최신 묶음과 다르면 update 를 받는다 */
  | { t: 'hello'; v: number; token?: string; build?: string }
  | { t: 'rename'; name: string }
  | { t: 'setTeam'; team: CharId[] }
  | { t: 'levelUp'; id: CharId }
  | { t: 'summon' }
  /** 빠른 대전: 판 방식마다 따로 줄을 선다. 판은 무작위 */
  | { t: 'quick'; mode?: ModeId }
  | { t: 'cancel' }
  | { t: 'practice'; mode?: ModeId; board?: BoardPick }
  | { t: 'createRoom'; mode?: ModeId }
  | { t: 'joinRoom'; code: string }
  /** 방장: 판 방식·판 바꾸기 */
  | { t: 'roomSet'; mode?: ModeId; board?: BoardPick }
  /** 팀전 방에서 내 편 바꾸기 */
  | { t: 'roomSide' }
  | { t: 'startRoom' }
  | { t: 'leave' }
  | { t: 'act'; a: Action }
  | { t: 'emote'; id: EmoteId }
  /** 내 계정(손님 프로필)을 서버에서 지운다. 판 도중에는 안 됨 */
  | { t: 'deleteAccount' }
  /**
   * Google Play 게임즈 로그인: 앱이 받은 서버용 인증 코드. 서버가 Google 에 확인한 뒤 이 계정을 연결하거나,
   * 이미 다른 기록에 연결된 Google 계정이면 그 기록을 알려 준다(google other). auto: 앱이 켜질 때 저절로 한 로그인
   */
  | { t: 'google'; code: string; auto?: boolean }
  /** google other 를 받은 뒤 "그 기록으로 바꾸기" */
  | { t: 'googleSwitch' };

/** Google 계정에 연결된 다른 기록(바꿀지 묻을 때 보여 준다) */
export interface RecordSummary { name: string; coins: number; chars: number; games: number; firsts: number }

export type ServerMsg =
  /** google: 이 계정이 Google Play 게임즈에 연결되어 있다 */
  | { t: 'welcome'; token: string; profile: Profile; google?: boolean }
  /**
   * Google 로그인 결과. linked: 이 계정이 연결됨 / other: 그 Google 계정은 다른 기록에 연결되어 있음(googleSwitch 로 바꿀 수 있다)
   * failed: 확인하지 못함(auto 로그인이면 앱은 조용히 넘긴다)
   */
  | { t: 'google'; state: 'linked' } | { t: 'google'; state: 'other'; other: RecordSummary } | { t: 'google'; state: 'failed'; message: string }
  | { t: 'profile'; profile: Profile; note?: string; summoned?: { id: CharId; duplicate: boolean } }
  | { t: 'error'; message: string }
  | { t: 'queue'; mode: ModeId; waiting: number; need: number; seconds: number }
  | { t: 'room'; code: string; host: boolean; mode: ModeId; board: BoardPick; members: RoomMember[]; me: number }
  | { t: 'start'; matchId: string; seat: number; seats: SeatInfo[]; state: GameView; timeLeft: number; practice: boolean }
  | { t: 'events'; events: GameEvent[]; state: GameView; timeLeft: number }
  | { t: 'seats'; seats: SeatInfo[] }
  | { t: 'emote'; seat: number; id: EmoteId }
  /** place: 개인전은 등수, 팀전은 이긴 편 1 · 진 편 2 */
  | { t: 'result'; ranking: number[]; coins: number; place: number; profile: Profile }
  | { t: 'left' }
  /** 계정을 지웠다. 이 연결은 더 이상 계정이 없다(다시 hello 하면 새 손님 계정) */
  | { t: 'deleted' }
  /** 새 버전이 나왔다: 앱은 "업데이트가 필요합니다"를 띄우고 끝낸다(다음에 켤 때 자동 업데이트). 서버는 바로 연결을 끊는다 */
  | { t: 'update' };

/** 행동 제한 시간(초) */
export const TURN_SECONDS = 15;
/** 전투 준비(카드·기술 고르기) 제한 시간(초) */
export const BATTLE_SECONDS = 8;
/** 빠른 대전: 사람을 기다리는 최대 시간(초). 지나면 빈자리를 봇으로 채운다 */
export const QUEUE_SECONDS = 12;

/**
 * 이벤트를 화면에 보여 주는 데 걸리는 대략의 시간(ms).
 * 서버는 이만큼 기다린 뒤 봇을 움직이고 제한 시간을 센다 → 사람이 애니메이션을 다 본 뒤에 차례가 온다.
 */
export function animMs(events: GameEvent[]): number {
  let ms = 0;
  for (const e of events) {
    switch (e.e) {
      case 'roll': ms += 1000; break;
      case 'move': ms += 180 * e.path.length; break;
      case 'push': ms += 150 * e.path.length + 300; break;
      case 'jump': ms += 900; break;
      case 'clash': ms += 1400; break;
      case 'battle': ms += 6000; break;
      case 'out': ms += 1300; break;
      case 'fate': case 'escape': ms += 1300; break;
      case 'jail': case 'trap': case 'item': case 'joker': ms += 700; break;
      case 'skill': ms += 900; break;
      case 'tile': ms += 450; break;
      case 'draw': case 'steal': ms += 400; break;
      case 'boost': case 'pass': ms += 300; break;
      case 'skip': ms += 600; break;
      case 'finish': case 'end': ms += 800; break;
      default: break;
    }
  }
  return ms;
}

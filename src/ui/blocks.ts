/**
 * 채팅 차단 목록. 이 기기에만 저장한다(서버에는 보내지 않음 — 개인정보처리방침).
 * 차단한 사람의 채팅 글과 초대는 보이지 않는다. uid 는 서버가 주는 공개 번호(계정마다 같음).
 */
import { STORAGE_KEYS } from '../config.ts';
import { localSaveStorage as storage } from '../platform/storage.ts';

export interface Blocked { uid: string; name: string }

const MAX_BLOCKED = 200;
let cache: Blocked[] | null = null;

export function blockedList(): Blocked[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(storage.load(STORAGE_KEYS.blocked) ?? '[]') as unknown;
    cache = Array.isArray(raw)
      ? raw.filter((b): b is Blocked => !!b && typeof b.uid === 'string' && typeof b.name === 'string').slice(0, MAX_BLOCKED)
      : [];
  } catch {
    cache = [];
  }
  return cache;
}

export const isBlocked = (uid: string): boolean => !!uid && blockedList().some((b) => b.uid === uid);

function save(list: Blocked[]): void {
  cache = list.slice(-MAX_BLOCKED);
  storage.save(STORAGE_KEYS.blocked, JSON.stringify(cache));
}

export function block(uid: string, name: string): void {
  if (!uid || isBlocked(uid)) return;
  save([...blockedList(), { uid, name }]);
}

export function unblock(uid: string): void {
  save(blockedList().filter((b) => b.uid !== uid));
}

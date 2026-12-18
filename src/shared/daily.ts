/**
 * 하루 미션·출석·우편함(서버가 이 규칙으로 프로필을 바꾸고, 앱은 같은 규칙으로 화면을 그린다).
 * - 하루는 대한민국 시간 0시에 바뀐다(dayOf)
 * - 출석: 그날 처음 접속하면 도장 하나. 7일 판을 돌며(이어서 오지 않아도 된다) 날마다 선물이 우편함으로 온다
 * - 하루 미션: 날마다 3개(첫째는 늘 '판 하기'). 다 하면 보상을 받고, 셋 다 받으면 보너스
 * - 우편함: 출석 선물·기념 선물이 온다. 받으면 코인이 들어오고 우편은 사라진다. 30일이 지나면 받지 않은 우편도 사라진다
 */
import type { MatchKind, Profile, ProfileResult } from './progression.ts';
import { KST } from './ranking.ts';

export type MissionId = 'play' | 'rank' | 'friendly' | 'battle' | 'ko' | 'first' | 'chat' | 'summon';
export interface MissionDef { text: string; target: number; reward: number }
/** text 의 {n} 은 목표 수 */
export const MISSIONS: Record<MissionId, MissionDef> = {
  play: { text: '아무 판이나 {n}판 하기', target: 3, reward: 60 },
  rank: { text: '랭크전 {n}판 하기', target: 2, reward: 80 },
  friendly: { text: '친선전(방) {n}판 하기', target: 1, reward: 80 },
  battle: { text: '전투에서 {n}번 이기기', target: 5, reward: 60 },
  ko: { text: '상대를 {n}번 탈락시키기', target: 1, reward: 80 },
  first: { text: '1등(팀전은 승리) {n}번 하기', target: 1, reward: 100 },
  chat: { text: '광장에서 {n}번 이야기하기', target: 1, reward: 30 },
  // 레벨업이 조각으로 바뀌어(조각이 없으면 깰 수 없다) '레벨 올리기' 대신 뽑기(사용자 2026-12-18)
  summon: { text: '캐릭터 뽑기 {n}번 하기', target: 1, reward: 50 },
};
export const MISSION_IDS = Object.keys(MISSIONS) as MissionId[];
/** 하루 미션 수 */
export const DAILY_COUNT = 3;
/** 그날 미션 보상을 모두 받으면 더 받는 코인 */
export const DAILY_BONUS = 100;

/** 그날의 미션 하나. target·reward 는 그날 정한 값(규칙이 바뀌어도 그날 것은 그대로) */
export interface Mission { id: MissionId; target: number; reward: number; progress: number; claimed: boolean }
export interface DailyState { day: string; missions: Mission[]; bonus: boolean }

/** 출석 7일 판의 날마다 선물(코인) */
export const ATTEND_REWARDS = [50, 60, 70, 80, 100, 120, 300];
/** day: 마지막으로 출석한 날. count: 7일 판에서 몇째 날까지 찍었나(1~7). total: 모두 몇 번 출석했나 */
export interface AttendState { day: string; count: number; total: number }

/** 우편 한 통. until 이 지나면 사라진다 */
export interface Mail { id: number; at: number; title: string; body: string; coins: number; until: number }
export const MAIL_DAYS = 30;
/** 우편함에 둘 수 있는 우편 수(넘치면 오래된 것부터 사라진다) */
export const MAIL_MAX = 50;
/** 기념 선물: from~to 사이에 접속한 모두에게 한 번씩 우편으로 */
export interface MailEvent { id: string; title: string; body: string; coins: number; from: number; to: number }
/** KST 날짜의 0시 */
const kstDate = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - KST;
export const MAIL_EVENTS: readonly MailEvent[] = [
  {
    id: 'mailbox-2026-12', title: '우편함이 생겼어요',
    body: '하루 미션·출석·우편함이 생긴 기념 선물이에요. 날마다 들어와서 출석 선물과 미션 보상을 받아 가세요!',
    coins: 200, from: kstDate(2026, 12, 1), to: kstDate(2027, 2, 1),
  },
];
/** 받은 기념 선물 id 를 기억하는 수 */
const EVENTS_MAX = 50;

const DAY_MS = 24 * 3600_000;

/** 그때의 날: 'YYYY-MM-DD'(대한민국 시간) */
export function dayOf(now: number): string {
  return new Date(now + KST).toISOString().slice(0, 10);
}

/** 그날이 끝나는 때(다음 날 0시, 대한민국 시간) */
export function dayEnd(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return kstDate(y, m, d + 1);
}

export function missionText(m: { id: MissionId; target: number }): string {
  return MISSIONS[m.id].text.replace('{n}', String(m.target));
}

/** 문자열 해시(FNV-1a): 같은 사람·같은 날이면 같은 미션 */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

/** 그 사람의 그날 미션: 첫째는 늘 '판 하기', 나머지는 겹치지 않게 고른다 */
export function pickMissions(profileId: string, day: string): Mission[] {
  const pool = MISSION_IDS.filter((id) => id !== 'play');
  const ids: MissionId[] = ['play'];
  let h = hash(`${profileId}|${day}`);
  while (ids.length < DAILY_COUNT && pool.length) {
    ids.push(pool.splice(h % pool.length, 1)[0]);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  }
  return ids.map((id) => ({ id, target: MISSIONS[id].target, reward: MISSIONS[id].reward, progress: 0, claimed: false }));
}

export function emptyDaily(): Pick<Profile, 'daily' | 'attend' | 'mail' | 'mailSeq' | 'events'> {
  return { daily: { day: '', missions: [], bonus: false }, attend: { day: '', count: 0, total: 0 }, mail: [], mailSeq: 0, events: [] };
}

/** 날이 바뀌었으면 새 미션. 바뀐 게 없으면 받은 프로필 그대로 */
export function rollDaily(p: Profile, now: number): Profile {
  const day = dayOf(now);
  if (p.daily.day === day) return p;
  return { ...p, daily: { day, missions: pickMissions(p.id, day), bonus: false } };
}

/** 미션 진행: 그 미션이 오늘 있으면 n 만큼(목표까지만). 바뀐 게 없으면 받은 프로필 그대로 */
export function track(p: Profile, id: MissionId, n: number, now: number): Profile {
  if (!(n > 0)) return p;
  const out = rollDaily(p, now);
  let changed = false;
  const missions = out.daily.missions.map((m) => {
    if (m.id !== id || m.progress >= m.target) return m;
    changed = true;
    return { ...m, progress: Math.min(m.target, m.progress + Math.floor(n)) };
  });
  return changed ? { ...out, daily: { ...out.daily, missions } } : out;
}

/** 끝까지 한 판의 미션 진행(도중에 나간 판은 세지 않는다). wins: 이긴 전투 수, kos: 탈락시킨 수, first: 1등·팀전 이김 */
export function trackMatch(p: Profile, r: { kind: MatchKind; wins: number; kos: number; first: boolean }, now: number): Profile {
  let out = track(p, 'play', 1, now);
  if (r.kind === 'rank') out = track(out, 'rank', 1, now);
  if (r.kind === 'room') out = track(out, 'friendly', 1, now);
  out = track(out, 'battle', r.wins, now);
  out = track(out, 'ko', r.kos, now);
  if (r.first) out = track(out, 'first', 1, now);
  return out;
}

/** 다 한 미션의 보상(idx) 또는 모든 미션 보너스('bonus') 받기 */
export function claimMission(p: Profile, idx: number | 'bonus', now: number): ProfileResult {
  const d = p.daily;
  if (d.day !== dayOf(now)) return { ok: false, error: '날이 바뀌었어요. 오늘의 미션을 다시 확인해 주세요' };
  if (idx === 'bonus') {
    if (d.bonus) return { ok: false, error: '이미 받은 보너스예요' };
    if (!d.missions.length || !d.missions.every((m) => m.claimed)) return { ok: false, error: '오늘 미션 보상을 모두 받으면 받을 수 있어요' };
    return { ok: true, profile: { ...p, coins: p.coins + DAILY_BONUS, daily: { ...d, bonus: true } }, note: `모든 미션 보너스 ${DAILY_BONUS}코인을 받았어요` };
  }
  const m = Number.isInteger(idx) ? d.missions[idx] : undefined;
  if (!m) return { ok: false, error: '없는 미션입니다' };
  if (m.claimed) return { ok: false, error: '이미 받은 보상이에요' };
  if (m.progress < m.target) return { ok: false, error: '아직 다 하지 않은 미션이에요' };
  const missions = d.missions.map((x, i) => (i === idx ? { ...x, claimed: true } : x));
  return { ok: true, profile: { ...p, coins: p.coins + m.reward, daily: { ...d, missions } }, note: `미션 보상 ${m.reward}코인을 받았어요` };
}

/** 받을 수 있는 미션 보상 수(보너스 포함). 날이 지났으면 0 */
export function claimableMissions(p: Profile, now: number): number {
  const d = p.daily;
  if (d.day !== dayOf(now)) return 0;
  const n = d.missions.filter((m) => !m.claimed && m.progress >= m.target).length;
  return n + (!d.bonus && d.missions.length > 0 && d.missions.every((m) => m.claimed) ? 1 : 0);
}

/** 우편 넣기(새것이 앞). days: 받을 수 있는 날 수 */
export function addMail(p: Profile, m: { title: string; body: string; coins: number }, now: number, days = MAIL_DAYS): Profile {
  const id = p.mailSeq + 1;
  const mail: Mail = { id, at: now, title: m.title, body: m.body, coins: Math.max(0, Math.floor(m.coins)), until: now + days * DAY_MS };
  return { ...p, mailSeq: id, mail: [mail, ...p.mail].slice(0, MAIL_MAX) };
}

/** 기한이 지난 우편 치우기 */
export function pruneMail(p: Profile, now: number): Profile {
  const mail = p.mail.filter((m) => m.until > now);
  return mail.length === p.mail.length ? p : { ...p, mail };
}

/** 받을 수 있는 우편 수 */
export function mailCount(p: Profile, now: number): number {
  return p.mail.filter((m) => m.until > now).length;
}

/** 우편 받기: id 가 있으면 그 우편, 없으면 모두. 받은 우편은 사라진다 */
export function claimMail(p: Profile, id: number | undefined, now: number): ProfileResult {
  const live = p.mail.filter((m) => m.until > now);
  const take = id === undefined ? live : live.filter((m) => m.id === id);
  if (!take.length) return { ok: false, error: id === undefined ? '받을 우편이 없어요' : '우편을 찾지 못했어요(기한이 지났을 수 있어요)' };
  const coins = take.reduce((a, m) => a + m.coins, 0);
  const taken = new Set(take.map((m) => m.id));
  return {
    ok: true,
    profile: { ...p, coins: p.coins + coins, mail: live.filter((m) => !taken.has(m.id)) },
    note: !coins ? (take.length === 1 ? '우편을 읽었어요' : `우편 ${take.length}통을 읽었어요`)
      : take.length === 1 ? `${coins}코인을 받았어요` : `우편 ${take.length}통에서 ${coins}코인을 받았어요`,
  };
}

/** 오늘 처음이면 출석 도장을 찍고 선물을 우편으로 보낸다 */
export function attend(p: Profile, now: number): { profile: Profile; attended?: { count: number; coins: number; total: number } } {
  const day = dayOf(now);
  const a = p.attend;
  if (a.day === day) return { profile: p };
  const count = a.count >= ATTEND_REWARDS.length ? 1 : a.count + 1;
  const total = a.total + 1;
  const coins = ATTEND_REWARDS[count - 1];
  let out: Profile = { ...p, attend: { day, count, total } };
  out = addMail(out, { title: `출석 ${count}일째 선물`, body: `${total}번째 출석이에요. 오늘도 와 줘서 고마워요!`, coins }, now);
  return { profile: out, attended: { count, coins, total } };
}

/** 아직 받지 않은 기념 선물을 우편으로 */
export function giveEvents(p: Profile, now: number): Profile {
  let out = p;
  for (const e of MAIL_EVENTS) {
    if (now < e.from || now >= e.to || out.events.includes(e.id)) continue;
    out = addMail(out, e, now);
    out = { ...out, events: [e.id, ...out.events].slice(0, EVENTS_MAX) };
  }
  return out;
}

/** 접속할 때·날이 바뀌었을 때: 우편 치우기 → 오늘 미션 → 출석 → 기념 선물. 바뀐 게 없으면 받은 프로필 그대로 */
export function dailyUpdate(p: Profile, now: number): { profile: Profile; attended?: { count: number; coins: number; total: number } } {
  let out = pruneMail(p, now);
  out = rollDaily(out, now);
  const a = attend(out, now);
  out = giveEvents(a.profile, now);
  return { profile: out, ...(a.attended ? { attended: a.attended } : {}) };
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : d);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** 저장된 값 바로잡기(repairProfile 에서) */
export function repairDaily(p: Partial<Profile>): Pick<Profile, 'daily' | 'attend' | 'mail' | 'mailSeq' | 'events'> {
  const d = p.daily;
  const missions = (Array.isArray(d?.missions) ? d.missions : [])
    .filter((m) => m && (MISSION_IDS as string[]).includes(m.id)).slice(0, DAILY_COUNT + 2)
    .map((m): Mission => {
      const target = Math.max(1, num(m.target, MISSIONS[m.id].target));
      return { id: m.id, target, reward: Math.max(0, num(m.reward, MISSIONS[m.id].reward)), progress: Math.min(target, Math.max(0, num(m.progress))), claimed: m.claimed === true };
    });
  const a = p.attend;
  const mail = (Array.isArray(p.mail) ? p.mail : []).filter((m) => m && typeof m.id === 'number').slice(0, MAIL_MAX)
    .map((m): Mail => ({ id: num(m.id), at: num(m.at), title: str(m.title, 60), body: str(m.body, 300), coins: Math.max(0, num(m.coins)), until: num(m.until) }));
  const mailSeq = Math.max(num(p.mailSeq), ...mail.map((m) => m.id), 0);
  return {
    daily: { day: str(d?.day, 10), missions, bonus: d?.bonus === true },
    attend: { day: str(a?.day, 10), count: Math.min(ATTEND_REWARDS.length, Math.max(0, num(a?.count))), total: Math.max(0, num(a?.total)) },
    mail, mailSeq,
    events: (Array.isArray(p.events) ? p.events : []).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 40)).slice(0, EVENTS_MAX),
  };
}

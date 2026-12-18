/**
 * 프로필 저장소. 손님 계정: 기기가 처음 접속하면 서버가 토큰을 발급하고, 토큰의 해시로 프로필을 찾는다.
 * Google 계정에 연결한 계정은 Google 계정 번호(sub)의 해시(googleKey)로도 찾는다 → 다른 기기·다시 설치한 앱에서
 * Google 로 로그인하면 그 기기용 토큰을 하나 더 발급한다(addToken). 토큰도 Google 계정 번호도 원래 값은 저장하지 않는다.
 * 실서비스는 SQLite 하나에 저장한다(SqlStore): Node 서버는 SQLite 파일(server/sqlite.ts),
 * Cloudflare 는 Durable Object 안의 SQLite(cloudflare/game-hub.ts). 이 파일은 둘 다에서 돌아야 하니 Node 전용 모듈을 쓰지 않는다.
 */
import { createHash, randomBytes } from 'node:crypto';
import { FRIEND_CODE_CHARS, FRIEND_CODE_LEN, type FriendRel } from '../src/shared/friends.ts';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';

/** 친구 관계 한 줄(owner 쪽에서 본 것). 친구가 되면 두 사람 모두에게 한 줄씩 있다 */
export interface FriendLink { other: string; rel: FriendRel; at: number }

/**
 * 신고 한 줄(src/shared/report.ts). context: 신고한 곳과 신고된 사람의 최근 채팅 글(JSON).
 * counted: 누적 제재에 세는 신고(판을 몇 판 한 이용자), handled: 이미 제재에 쓴 신고(다시 세지 않는다)
 */
export interface ReportRow { id: number; at: number; reporter: string; target: string; reason: string; text: string; context: string; counted: boolean; handled: boolean }

/**
 * 선물 코드 한 줄(src/shared/gift.ts). grp: 묶음(한 계정은 한 묶음에서 하나만), reward: GiftReward JSON,
 * maxUses: 이 코드를 쓸 수 있는 사람 수(0 이면 제한 없음), starts·ends: 쓸 수 있는 때(ends 0 이면 끝 없음)
 */
export interface GiftCodeRow { code: string; grp: string; title: string; reward: string; maxUses: number; uses: number; starts: number; ends: number; active: boolean; createdAt: number }
/** 운영자 보기: 묶음 하나(codes: 코드 수, uses: 받은 사람 수, sample: 첫 코드) */
export interface GiftGroup { grp: string; title: string; reward: string; maxUses: number; codes: number; uses: number; starts: number; ends: number; active: boolean; createdAt: number; sample: string }

/**
 * 다이아 결제 한 줄(server/play-billing.ts). token: Google Play 구매 토큰의 해시(원래 값은 저장하지 않는다), profile: 계정 번호,
 * product: 상품 id, gems: 넣은 다이아, order: Google 주문 번호, at: 넣은 시각.
 * 전자상거래법(대금 결제·재화 공급 기록 5년)에 따라 계정을 지워도 PURCHASE_KEEP_DAYS 동안 남긴다(개인정보처리방침)
 */
export interface PurchaseRow { token: string; profile: string; product: string; gems: number; order: string; at: number }
/** 결제 기록 보관 기간(일) */
export const PURCHASE_KEEP_DAYS = 5 * 365 + 2;

/** 길드 한 줄(src/shared/guild.ts). master: 길드장 계정 번호, at: 만든 때 */
export interface GuildRec { id: string; name: string; notice: string; master: string; at: number }
/** 길드원 한 줄(계정 번호, 들어온 때) */
export interface GuildMemberRec { profile: string; at: number }

export interface ProfileStore {
  byToken(token: string): Profile | null;
  byId(id: string): Profile | null;
  /** 새 손님 계정: [토큰, 프로필] */
  create(now: number): [string, Profile];
  /** 이 계정에 쓸 토큰을 하나 더 만든다(Google 로 다른 기기에서 로그인). 한 계정의 추가 토큰은 MAX_TOKENS 개까지 */
  addToken(id: string, now: number): string;
  /** Google 연결: googleKey(Google 계정 번호) 로 계정 찾기 */
  byGoogle(key: string): Profile | null;
  /** 이 계정이 Google 에 연결되어 있나 */
  googleLinked(id: string): boolean;
  /** 계정을 Google 에 연결한다(그 key 를 쓰는 다른 계정이 없을 때만 부른다) */
  linkGoogle(id: string, key: string): void;
  save(p: Profile): void;
  /** 접속했다고 표시(마지막 이용 시각). 오래 안 쓴 계정 정리에 쓴다 */
  touch(id: string, now: number): void;
  /** 계정 삭제(이용자가 앱에서 지울 때) */
  delete(id: string): void;
  /** before 이전부터 쓰지 않은 계정을 지우고 지운 수를 돌려준다 */
  purge(before: number): number;
  /** 이 계정의 친구 코드(친구 추가에 쓴다) */
  friendCode(id: string): string;
  /** 친구 코드로 계정 찾기(normalizeFriendCode 한 값) */
  byFriendCode(code: string): Profile | null;
  /** 이 계정의 친구·보낸 신청·받은 신청 */
  friendLinks(id: string): FriendLink[];
  /** from 이 to 에게 친구 신청(from 쪽 sent, to 쪽 got) */
  requestFriend(from: string, to: string, now: number): void;
  /** 두 계정을 친구로 */
  makeFriends(a: string, b: string, now: number): void;
  /** 두 계정 사이의 친구 관계·신청을 지운다(거절, 신청 취소, 친구 끊기) */
  unfriend(a: string, b: string): void;
  /** 그 시즌 랭크전을 한 계정을 점수 높은 순으로 limit 명 */
  ranking(season: string, limit: number): Profile[];
  /** 그 시즌에 points 보다 점수가 높은 계정 수 + 1(같은 점수는 같은 순위) */
  rankOf(season: string, points: number): number;
  /** 공개 번호(publicId)로 계정 찾기(접속하지 않은 사람 신고) */
  byPublicId(uid: string): Profile | null;
  /** 신고 남기기 */
  addReport(r: Omit<ReportRow, 'id' | 'handled'>): void;
  /** 이 계정이 since 뒤에 보낸 신고(한도 확인) */
  reportsBy(reporter: string, since: number): { target: string; at: number }[];
  /** 이 계정이 since 뒤에 그 사유로 받은 신고 가운데 세는 것(아직 제재에 쓰지 않은 것)을 보낸 서로 다른 계정 */
  reportersOf(target: string, reason: string, since: number): string[];
  /** 제재에 쓴 신고는 다시 세지 않는다 */
  markHandled(target: string, reason: string): void;
  /** 최근 신고(새것부터, 운영자 보기) */
  reports(limit: number): ReportRow[];
  /** before 이전 신고를 지우고 지운 수를 돌려준다(보관 기간) */
  purgeReports(before: number): number;
  /** 선물 코드 찾기(normalizeGiftCode 한 값) */
  giftCode(code: string): GiftCodeRow | null;
  /** 선물 코드 넣기(이미 있는 코드는 건너뛴다). 넣은 수 */
  addGiftCodes(rows: Omit<GiftCodeRow, 'uses' | 'active'>[]): number;
  /** 그 묶음이 있나 */
  giftGroupExists(grp: string): boolean;
  /** 이 계정이 그 묶음에서 이미 받았나 */
  giftUsed(grp: string, profileId: string): boolean;
  /** 받았다고 적기(코드의 사용 수 +1, 계정의 사용 기록) */
  useGift(code: string, grp: string, profileId: string, at: number): void;
  /** 묶음 목록(새것부터, 운영자 보기) */
  giftGroups(limit: number): GiftGroup[];
  /** 그 묶음의 코드들(운영자가 나눠 줄 목록) */
  giftCodesOf(grp: string): { code: string; uses: number; maxUses: number }[];
  /** 묶음을 쓸 수 있게·없게. 바꾼 코드 수 */
  setGiftActive(grp: string, active: boolean): number;
  /** 결제 기록 찾기(구매 토큰의 해시) */
  purchase(token: string): PurchaseRow | null;
  /** 결제 기록 넣기. 이미 있는 구매 토큰이면 넣지 않고 false */
  addPurchase(r: PurchaseRow): boolean;
  /** 이 계정의 결제 기록(새것부터) */
  purchasesOf(profile: string, limit: number): PurchaseRow[];
  /** before 이전 결제 기록을 지우고 지운 수를 돌려준다(보관 기간) */
  purgePurchases(before: number): number;
  /** 이 계정이 든 길드(없으면 null) */
  guildOf(profileId: string): GuildRec | null;
  guild(id: string): GuildRec | null;
  /** 길드원(들어온 차례) */
  guildMembers(id: string): GuildMemberRec[];
  /** 길드 만들기: 만든 사람이 길드장으로 든다. 같은 이름(대소문자 무시)이 있거나 그 사람이 이미 길드에 있으면 null */
  createGuild(name: string, master: string, now: number): GuildRec | null;
  /** 길드에 넣기(이미 길드에 있거나 길드가 없으면 false) */
  joinGuild(id: string, profileId: string, now: number): boolean;
  /**
   * 길드에서 빼기. 길드장이 나가면 가장 먼저 들어온 길드원이 길드장이 되고, 마지막 한 명이면 길드를 지운다.
   * 든 길드가 없었으면 null, 아니면 그 길드 id 와 남은 길드(없어졌으면 rec null)
   */
  leaveGuild(profileId: string): { id: string; rec: GuildRec | null } | null;
  /** 길드장·공지 바꾸기 */
  updateGuild(id: string, change: { master?: string; notice?: string }): void;
  /** 길드 목록: 이름에 q 가 든 것(대소문자 무시, q 가 비면 모두), 인원이 많은 차례 */
  guildList(q: string, limit: number): (GuildRec & { members: number })[];
  close(): void;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');
const newId = () => randomBytes(9).toString('base64url');
/** Google 계정 번호(ID 토큰의 sub) → 저장하는 값(해시). 원래 번호는 저장하지 않는다 */
export const googleKey = (sub: string) => createHash('sha256').update(`google:${sub}`).digest('hex');
/** 한 계정에 Google 로그인으로 더 만든 토큰을 몇 개까지 둘지(오래된 것부터 지움) */
export const MAX_TOKENS = 5;
export const guestName = () => `손님${1000 + (randomBytes(2).readUInt16BE(0) % 9000)}`;
/** 계정 번호 → 다른 이용자에게 보내는 공개 번호(12글자). 계정 번호를 거꾸로 알 수 없다 */
export const publicId = (profileId: string): string => createHash('sha256').update(`uid:${profileId}`).digest('base64url').slice(0, 12);
/** 계정 번호 → 친구 코드(8글자). 계정 번호를 거꾸로 알 수 없다 */
export function makeFriendCode(id: string): string {
  const h = createHash('sha256').update(`friend:${id}`).digest();
  let code = '';
  for (let i = 0; i < FRIEND_CODE_LEN; i++) code += FRIEND_CODE_CHARS[h[i] & 31];
  return code;
}

export class MemoryStore implements ProfileStore {
  private byHash = new Map<string, string>();
  private profiles = new Map<string, Profile>();
  private used = new Map<string, number>();
  private google = new Map<string, string>();
  /** owner → (other → 관계) */
  private links = new Map<string, Map<string, { rel: FriendRel; at: number }>>();
  private reportRows: ReportRow[] = [];
  private gifts = new Map<string, GiftCodeRow>();
  /** `${grp}\n${profileId}` → 받은 코드 */
  private giftUses = new Map<string, { code: string; at: number }>();
  private buys = new Map<string, PurchaseRow>();
  private guildRows = new Map<string, GuildRec>();
  /** 계정 → 든 길드 */
  private guildIn = new Map<string, { guild: string; at: number; seq: number }>();
  private guildSeq = 0;
  byToken(token: string): Profile | null {
    const id = this.byHash.get(hashToken(token));
    const p = id ? this.profiles.get(id) : undefined;
    return p ? structuredClone(p) : null;
  }
  byId(id: string): Profile | null {
    const p = this.profiles.get(id);
    return p ? structuredClone(p) : null;
  }
  create(now: number): [string, Profile] {
    const token = newToken();
    const p = newProfile(newId(), guestName(), now);
    this.byHash.set(hashToken(token), p.id);
    this.profiles.set(p.id, structuredClone(p));
    this.used.set(p.id, now);
    return [token, p];
  }
  addToken(id: string, _now: number): string {
    const token = newToken();
    this.byHash.set(hashToken(token), id);
    const mine = [...this.byHash].filter(([, pid]) => pid === id).map(([h]) => h);
    // 맨 처음 토큰(손님으로 만들 때)은 남기고 추가 토큰만 MAX_TOKENS 개로
    for (const h of mine.slice(1, Math.max(1, mine.length - MAX_TOKENS))) this.byHash.delete(h);
    return token;
  }
  byGoogle(key: string): Profile | null {
    const id = this.google.get(key);
    return id ? this.byId(id) : null;
  }
  googleLinked(id: string): boolean { return [...this.google.values()].includes(id); }
  linkGoogle(id: string, key: string): void { if (this.profiles.has(id)) this.google.set(key, id); }
  save(p: Profile): void { this.profiles.set(p.id, structuredClone(p)); this.used.set(p.id, Date.now()); }
  touch(id: string, now: number): void { if (this.profiles.has(id)) this.used.set(id, now); }
  delete(id: string): void {
    this.profiles.delete(id);
    this.used.delete(id);
    for (const [h, pid] of this.byHash) if (pid === id) this.byHash.delete(h);
    for (const [k, pid] of this.google) if (pid === id) this.google.delete(k);
    for (const other of this.links.get(id)?.keys() ?? []) this.links.get(other)?.delete(id);
    this.links.delete(id);
    this.reportRows = this.reportRows.filter((r) => r.reporter !== id && r.target !== id);
    for (const k of this.giftUses.keys()) if (k.endsWith(`\n${id}`)) this.giftUses.delete(k);
    this.leaveGuild(id);
  }
  purge(before: number): number {
    const old = [...this.used].filter(([, t]) => t < before).map(([id]) => id);
    for (const id of old) this.delete(id);
    return old.length;
  }
  friendCode(id: string): string { return makeFriendCode(id); }
  byFriendCode(code: string): Profile | null {
    for (const id of this.profiles.keys()) if (makeFriendCode(id) === code) return this.byId(id);
    return null;
  }
  friendLinks(id: string): FriendLink[] {
    return [...(this.links.get(id) ?? [])].map(([other, l]) => ({ other, rel: l.rel, at: l.at }));
  }
  private setLink(owner: string, other: string, rel: FriendRel, at: number): void {
    let m = this.links.get(owner);
    if (!m) this.links.set(owner, (m = new Map()));
    m.set(other, { rel, at });
  }
  requestFriend(from: string, to: string, now: number): void {
    if (!this.profiles.has(from) || !this.profiles.has(to)) return;
    this.setLink(from, to, 'sent', now);
    this.setLink(to, from, 'got', now);
  }
  makeFriends(a: string, b: string, now: number): void {
    if (!this.profiles.has(a) || !this.profiles.has(b)) return;
    this.setLink(a, b, 'friend', now);
    this.setLink(b, a, 'friend', now);
  }
  unfriend(a: string, b: string): void {
    this.links.get(a)?.delete(b);
    this.links.get(b)?.delete(a);
  }
  private ranked(season: string): Profile[] {
    return [...this.profiles.values()].filter((p) => p.rank?.season === season && p.rank.games > 0);
  }
  ranking(season: string, limit: number): Profile[] {
    return this.ranked(season).sort((a, b) => b.rank.points - a.rank.points || b.rank.games - a.rank.games).slice(0, limit).map((p) => structuredClone(p));
  }
  rankOf(season: string, points: number): number {
    return this.ranked(season).filter((p) => p.rank.points > points).length + 1;
  }
  byPublicId(uid: string): Profile | null {
    for (const id of this.profiles.keys()) if (publicId(id) === uid) return this.byId(id);
    return null;
  }
  addReport(r: Omit<ReportRow, 'id' | 'handled'>): void {
    this.reportRows.push({ ...r, id: this.reportRows.length ? this.reportRows[this.reportRows.length - 1].id + 1 : 1, handled: false });
  }
  reportsBy(reporter: string, since: number): { target: string; at: number }[] {
    return this.reportRows.filter((r) => r.reporter === reporter && r.at > since).map((r) => ({ target: r.target, at: r.at }));
  }
  reportersOf(target: string, reason: string, since: number): string[] {
    return [...new Set(this.reportRows.filter((r) => r.target === target && r.reason === reason && r.at > since && r.counted && !r.handled).map((r) => r.reporter))];
  }
  markHandled(target: string, reason: string): void {
    for (const r of this.reportRows) if (r.target === target && r.reason === reason) r.handled = true;
  }
  reports(limit: number): ReportRow[] {
    return this.reportRows.slice(-limit).reverse().map((r) => ({ ...r }));
  }
  purgeReports(before: number): number {
    const n = this.reportRows.length;
    this.reportRows = this.reportRows.filter((r) => r.at >= before);
    return n - this.reportRows.length;
  }
  giftCode(code: string): GiftCodeRow | null {
    const g = this.gifts.get(code);
    return g ? { ...g } : null;
  }
  addGiftCodes(rows: Omit<GiftCodeRow, 'uses' | 'active'>[]): number {
    let n = 0;
    for (const r of rows) if (!this.gifts.has(r.code)) { this.gifts.set(r.code, { ...r, uses: 0, active: true }); n++; }
    return n;
  }
  giftGroupExists(grp: string): boolean { return [...this.gifts.values()].some((g) => g.grp === grp); }
  giftUsed(grp: string, profileId: string): boolean { return this.giftUses.has(`${grp}\n${profileId}`); }
  useGift(code: string, grp: string, profileId: string, at: number): void {
    const g = this.gifts.get(code);
    if (g) g.uses++;
    this.giftUses.set(`${grp}\n${profileId}`, { code, at });
  }
  giftGroups(limit: number): GiftGroup[] {
    const groups = new Map<string, GiftGroup>();
    for (const g of this.gifts.values()) {
      const x = groups.get(g.grp);
      if (x) { x.codes++; x.uses += g.uses; if (g.code < x.sample) x.sample = g.code; continue; }
      groups.set(g.grp, { grp: g.grp, title: g.title, reward: g.reward, maxUses: g.maxUses, codes: 1, uses: g.uses, starts: g.starts, ends: g.ends, active: g.active, createdAt: g.createdAt, sample: g.code });
    }
    return [...groups.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }
  giftCodesOf(grp: string): { code: string; uses: number; maxUses: number }[] {
    return [...this.gifts.values()].filter((g) => g.grp === grp).sort((a, b) => (a.code < b.code ? -1 : 1)).map((g) => ({ code: g.code, uses: g.uses, maxUses: g.maxUses }));
  }
  setGiftActive(grp: string, active: boolean): number {
    let n = 0;
    for (const g of this.gifts.values()) if (g.grp === grp) { g.active = active; n++; }
    return n;
  }
  purchase(token: string): PurchaseRow | null {
    const r = this.buys.get(token);
    return r ? { ...r } : null;
  }
  addPurchase(r: PurchaseRow): boolean {
    if (this.buys.has(r.token)) return false;
    this.buys.set(r.token, { ...r });
    return true;
  }
  purchasesOf(profile: string, limit: number): PurchaseRow[] {
    return [...this.buys.values()].filter((r) => r.profile === profile).sort((a, b) => b.at - a.at).slice(0, limit).map((r) => ({ ...r }));
  }
  purgePurchases(before: number): number {
    const old = [...this.buys.values()].filter((r) => r.at < before);
    for (const r of old) this.buys.delete(r.token);
    return old.length;
  }
  close(): void {}
  guildOf(profileId: string): GuildRec | null {
    const m = this.guildIn.get(profileId);
    return m ? this.guild(m.guild) : null;
  }
  guild(id: string): GuildRec | null {
    const g = this.guildRows.get(id);
    return g ? { ...g } : null;
  }
  guildMembers(id: string): GuildMemberRec[] {
    return [...this.guildIn].filter(([, m]) => m.guild === id).sort((a, b) => a[1].at - b[1].at || a[1].seq - b[1].seq)
      .map(([profile, m]) => ({ profile, at: m.at }));
  }
  createGuild(name: string, master: string, now: number): GuildRec | null {
    const low = name.toLowerCase();
    if (this.guildIn.has(master) || [...this.guildRows.values()].some((g) => g.name.toLowerCase() === low)) return null;
    const g: GuildRec = { id: newId(), name, notice: '', master, at: now };
    this.guildRows.set(g.id, g);
    this.guildIn.set(master, { guild: g.id, at: now, seq: ++this.guildSeq });
    return { ...g };
  }
  joinGuild(id: string, profileId: string, now: number): boolean {
    if (this.guildIn.has(profileId) || !this.guildRows.has(id)) return false;
    this.guildIn.set(profileId, { guild: id, at: now, seq: ++this.guildSeq });
    return true;
  }
  leaveGuild(profileId: string): { id: string; rec: GuildRec | null } | null {
    const m = this.guildIn.get(profileId);
    if (!m) return null;
    this.guildIn.delete(profileId);
    const left = this.guildMembers(m.guild);
    const g = this.guildRows.get(m.guild);
    if (!left.length || !g) { this.guildRows.delete(m.guild); return { id: m.guild, rec: null }; }
    if (g.master === profileId) g.master = left[0].profile;
    return { id: m.guild, rec: { ...g } };
  }
  updateGuild(id: string, change: { master?: string; notice?: string }): void {
    const g = this.guildRows.get(id);
    if (!g) return;
    if (change.master !== undefined && this.guildIn.get(change.master)?.guild === id) g.master = change.master;
    if (change.notice !== undefined) g.notice = change.notice;
  }
  guildList(q: string, limit: number): (GuildRec & { members: number })[] {
    const low = q.toLowerCase();
    const count = new Map<string, number>();
    for (const m of this.guildIn.values()) count.set(m.guild, (count.get(m.guild) ?? 0) + 1);
    return [...this.guildRows.values()].filter((g) => !low || g.name.toLowerCase().includes(low))
      .map((g) => ({ ...g, members: count.get(g.id) ?? 0 }))
      .sort((a, b) => b.members - a.members || a.at - b.at).slice(0, limit);
  }
}

export type SqlValue = string | number | null;

/** SqlStore 가 쓰는 SQL 실행기: node:sqlite(server/sqlite.ts)와 Durable Object 의 ctx.storage.sql(cloudflare/) 이 같은 모양으로 맞춘다 */
export interface SqlDb {
  run(sql: string, ...params: SqlValue[]): void;
  get<T>(sql: string, ...params: SqlValue[]): T | undefined;
  all<T>(sql: string, ...params: SqlValue[]): T[];
  close(): void;
}

/** gift_codes 한 줄(SQL 칸 이름 그대로) */
interface GiftSql { code: string; grp: string; title: string; reward: string; max_uses: number; uses: number; starts: number; ends: number; active: number; created_at: number }
const giftRow = (r: GiftSql): GiftCodeRow => ({
  code: r.code, grp: r.grp, title: r.title, reward: r.reward, maxUses: r.max_uses, uses: r.uses, starts: r.starts, ends: r.ends, active: r.active === 1, createdAt: r.created_at,
});

export class SqlStore implements ProfileStore {
  private readonly db: SqlDb;
  constructor(db: SqlDb) {
    this.db = db;
    db.run(`CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      google_key TEXT
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS tokens (
      token_hash TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS tokens_profile ON tokens(profile_id)');
    // 예전 DB(Google 연결 전에 만든 것): Google 연결 칸을 더한다
    const cols = db.all<{ name: string }>('PRAGMA table_info(profiles)');
    if (!cols.some((c) => c.name === 'google_key')) db.run('ALTER TABLE profiles ADD COLUMN google_key TEXT');
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS profiles_google ON profiles(google_key)');
    // 친구: 친구 코드 칸(예전 계정은 여기서 채운다)과 친구 관계(owner 쪽에서 본 한 줄씩)
    if (!cols.some((c) => c.name === 'friend_code')) db.run('ALTER TABLE profiles ADD COLUMN friend_code TEXT');
    for (const r of db.all<{ id: string }>('SELECT id FROM profiles WHERE friend_code IS NULL')) {
      db.run('UPDATE profiles SET friend_code = ? WHERE id = ?', makeFriendCode(r.id), r.id);
    }
    db.run('CREATE INDEX IF NOT EXISTS profiles_friend_code ON profiles(friend_code)');
    db.run(`CREATE TABLE IF NOT EXISTS friends (
      owner TEXT NOT NULL,
      other TEXT NOT NULL,
      rel TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (owner, other)
    )`);
    db.run('CREATE INDEX IF NOT EXISTS friends_other ON friends(other)');
    // 랭킹: 이번 시즌 점수를 칸으로도 둔다(save 가 프로필에서 옮겨 적는다)
    if (!cols.some((c) => c.name === 'season')) db.run('ALTER TABLE profiles ADD COLUMN season TEXT');
    if (!cols.some((c) => c.name === 'points')) db.run('ALTER TABLE profiles ADD COLUMN points INTEGER');
    if (!cols.some((c) => c.name === 'rank_games')) db.run('ALTER TABLE profiles ADD COLUMN rank_games INTEGER');
    db.run('CREATE INDEX IF NOT EXISTS profiles_rank ON profiles(season, points)');
    // 신고: 접속하지 않은 사람도 찾게 공개 번호 칸(예전 계정은 여기서 채운다)과 신고 표
    if (!cols.some((c) => c.name === 'public_id')) db.run('ALTER TABLE profiles ADD COLUMN public_id TEXT');
    for (const r of db.all<{ id: string }>('SELECT id FROM profiles WHERE public_id IS NULL')) {
      db.run('UPDATE profiles SET public_id = ? WHERE id = ?', publicId(r.id), r.id);
    }
    db.run('CREATE INDEX IF NOT EXISTS profiles_public_id ON profiles(public_id)');
    db.run(`CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      reporter TEXT NOT NULL,
      target TEXT NOT NULL,
      reason TEXT NOT NULL,
      text TEXT NOT NULL,
      context TEXT NOT NULL,
      counted INTEGER NOT NULL,
      handled INTEGER NOT NULL DEFAULT 0
    )`);
    db.run('CREATE INDEX IF NOT EXISTS reports_target ON reports(target, reason, at)');
    db.run('CREATE INDEX IF NOT EXISTS reports_reporter ON reports(reporter, at)');
    // 선물 코드(src/shared/gift.ts)와 받은 기록(한 계정은 한 묶음에서 하나만)
    db.run(`CREATE TABLE IF NOT EXISTS gift_codes (
      code TEXT PRIMARY KEY,
      grp TEXT NOT NULL,
      title TEXT NOT NULL,
      reward TEXT NOT NULL,
      max_uses INTEGER NOT NULL,
      uses INTEGER NOT NULL DEFAULT 0,
      starts INTEGER NOT NULL,
      ends INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS gift_codes_grp ON gift_codes(grp)');
    db.run(`CREATE TABLE IF NOT EXISTS gift_uses (
      grp TEXT NOT NULL,
      profile_id TEXT NOT NULL,
      code TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (grp, profile_id)
    )`);
    db.run('CREATE INDEX IF NOT EXISTS gift_uses_profile ON gift_uses(profile_id)');
    // 다이아 결제 기록(한 구매 토큰은 한 번만). 계정을 지워도 보관 기간 동안 남긴다
    db.run(`CREATE TABLE IF NOT EXISTS purchases (
      token TEXT PRIMARY KEY,
      profile TEXT NOT NULL,
      product TEXT NOT NULL,
      gems INTEGER NOT NULL,
      order_id TEXT NOT NULL,
      at INTEGER NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS purchases_profile ON purchases(profile, at)');
    // 길드(src/shared/guild.ts)와 길드원(한 계정은 한 길드에만)
    db.run(`CREATE TABLE IF NOT EXISTS guilds (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      notice TEXT NOT NULL DEFAULT '',
      master TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS guild_members (
      profile TEXT PRIMARY KEY,
      guild TEXT NOT NULL,
      joined_at INTEGER NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS guild_members_guild ON guild_members(guild, joined_at)');
  }
  private parse(row: { data: string } | undefined): Profile | null {
    if (!row) return null;
    try { return repairProfile(JSON.parse(row.data) as Profile); } catch { return null; }
  }
  byToken(token: string): Profile | null {
    const h = hashToken(token);
    return this.parse(this.db.get('SELECT data FROM profiles WHERE token_hash = ?', h))
      ?? this.parse(this.db.get('SELECT p.data FROM tokens t JOIN profiles p ON p.id = t.profile_id WHERE t.token_hash = ?', h));
  }
  addToken(id: string, now: number): string {
    const token = newToken();
    this.db.run('INSERT INTO tokens (token_hash, profile_id, created_at) VALUES (?, ?, ?)', hashToken(token), id, now);
    this.db.run(`DELETE FROM tokens WHERE profile_id = ? AND token_hash NOT IN
      (SELECT token_hash FROM tokens WHERE profile_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`, id, id, MAX_TOKENS);
    return token;
  }
  byGoogle(key: string): Profile | null {
    return this.parse(this.db.get('SELECT data FROM profiles WHERE google_key = ?', key));
  }
  googleLinked(id: string): boolean {
    return !!this.db.get<{ google_key: string | null }>('SELECT google_key FROM profiles WHERE id = ?', id)?.google_key;
  }
  linkGoogle(id: string, key: string): void {
    this.db.run('UPDATE profiles SET google_key = ? WHERE id = ?', key, id);
  }
  byId(id: string): Profile | null {
    return this.parse(this.db.get('SELECT data FROM profiles WHERE id = ?', id));
  }
  create(now: number): [string, Profile] {
    const token = newToken();
    const p = newProfile(newId(), guestName(), now);
    this.db.run('INSERT INTO profiles (id, token_hash, data, updated_at, friend_code, public_id) VALUES (?, ?, ?, ?, ?, ?)', p.id, hashToken(token), JSON.stringify(p), now, makeFriendCode(p.id), publicId(p.id));
    return [token, p];
  }
  save(p: Profile): void {
    const r = p.rank;
    this.db.run('UPDATE profiles SET data = ?, updated_at = ?, season = ?, points = ?, rank_games = ? WHERE id = ?',
      JSON.stringify(p), Date.now(), r?.season || null, r?.points ?? null, r?.games ?? 0, p.id);
  }
  touch(id: string, now: number): void {
    this.db.run('UPDATE profiles SET updated_at = ? WHERE id = ?', now, id);
  }
  delete(id: string): void {
    this.db.run('DELETE FROM tokens WHERE profile_id = ?', id);
    this.db.run('DELETE FROM friends WHERE owner = ? OR other = ?', id, id);
    this.db.run('DELETE FROM reports WHERE reporter = ? OR target = ?', id, id);
    this.db.run('DELETE FROM gift_uses WHERE profile_id = ?', id);
    this.leaveGuild(id);
    this.db.run('DELETE FROM profiles WHERE id = ?', id);
  }
  purge(before: number): number {
    const n = this.db.all('DELETE FROM profiles WHERE updated_at < ? RETURNING id', before).length;
    this.db.run('DELETE FROM tokens WHERE profile_id NOT IN (SELECT id FROM profiles)');
    this.db.run('DELETE FROM friends WHERE owner NOT IN (SELECT id FROM profiles) OR other NOT IN (SELECT id FROM profiles)');
    this.db.run('DELETE FROM reports WHERE reporter NOT IN (SELECT id FROM profiles) OR target NOT IN (SELECT id FROM profiles)');
    this.db.run('DELETE FROM gift_uses WHERE profile_id NOT IN (SELECT id FROM profiles)');
    // 지운 계정이 든 길드: 길드원에서 빼고 길드장을 넘기거나 빈 길드를 지운다
    const gone = this.db.all<{ guild: string }>('DELETE FROM guild_members WHERE profile NOT IN (SELECT id FROM profiles) RETURNING guild');
    for (const g of new Set(gone.map((r) => r.guild))) this.settleGuild(g);
    return n;
  }
  friendCode(id: string): string {
    return this.db.get<{ friend_code: string | null }>('SELECT friend_code FROM profiles WHERE id = ?', id)?.friend_code ?? makeFriendCode(id);
  }
  byFriendCode(code: string): Profile | null {
    return this.parse(this.db.get('SELECT data FROM profiles WHERE friend_code = ? LIMIT 1', code));
  }
  friendLinks(id: string): FriendLink[] {
    return this.db.all<FriendLink>('SELECT other, rel, at FROM friends WHERE owner = ? ORDER BY at', id);
  }
  private setLink(owner: string, other: string, rel: FriendRel, at: number): void {
    this.db.run(`INSERT INTO friends (owner, other, rel, at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner, other) DO UPDATE SET rel = excluded.rel, at = excluded.at`, owner, other, rel, at);
  }
  requestFriend(from: string, to: string, now: number): void {
    this.setLink(from, to, 'sent', now);
    this.setLink(to, from, 'got', now);
  }
  makeFriends(a: string, b: string, now: number): void {
    this.setLink(a, b, 'friend', now);
    this.setLink(b, a, 'friend', now);
  }
  unfriend(a: string, b: string): void {
    this.db.run('DELETE FROM friends WHERE (owner = ? AND other = ?) OR (owner = ? AND other = ?)', a, b, b, a);
  }
  ranking(season: string, limit: number): Profile[] {
    return this.db.all<{ data: string }>('SELECT data FROM profiles WHERE season = ? AND rank_games > 0 ORDER BY points DESC, rank_games DESC LIMIT ?', season, limit)
      .flatMap((r) => this.parse(r) ?? []);
  }
  rankOf(season: string, points: number): number {
    return (this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM profiles WHERE season = ? AND rank_games > 0 AND points > ?', season, points)?.n ?? 0) + 1;
  }
  byPublicId(uid: string): Profile | null {
    return this.parse(this.db.get('SELECT data FROM profiles WHERE public_id = ? LIMIT 1', uid));
  }
  addReport(r: Omit<ReportRow, 'id' | 'handled'>): void {
    this.db.run('INSERT INTO reports (at, reporter, target, reason, text, context, counted) VALUES (?, ?, ?, ?, ?, ?, ?)',
      r.at, r.reporter, r.target, r.reason, r.text, r.context, r.counted ? 1 : 0);
  }
  reportsBy(reporter: string, since: number): { target: string; at: number }[] {
    return this.db.all('SELECT target, at FROM reports WHERE reporter = ? AND at > ?', reporter, since);
  }
  reportersOf(target: string, reason: string, since: number): string[] {
    return this.db.all<{ reporter: string }>('SELECT DISTINCT reporter FROM reports WHERE target = ? AND reason = ? AND at > ? AND counted = 1 AND handled = 0', target, reason, since)
      .map((r) => r.reporter);
  }
  markHandled(target: string, reason: string): void {
    this.db.run('UPDATE reports SET handled = 1 WHERE target = ? AND reason = ?', target, reason);
  }
  reports(limit: number): ReportRow[] {
    return this.db.all<Omit<ReportRow, 'counted' | 'handled'> & { counted: number; handled: number }>('SELECT * FROM reports ORDER BY id DESC LIMIT ?', limit)
      .map((r) => ({ ...r, counted: r.counted === 1, handled: r.handled === 1 }));
  }
  purgeReports(before: number): number {
    return this.db.all('DELETE FROM reports WHERE at < ? RETURNING id', before).length;
  }
  giftCode(code: string): GiftCodeRow | null {
    const r = this.db.get<GiftSql>('SELECT * FROM gift_codes WHERE code = ?', code);
    return r ? giftRow(r) : null;
  }
  addGiftCodes(rows: Omit<GiftCodeRow, 'uses' | 'active'>[]): number {
    let n = 0;
    for (const r of rows) {
      n += this.db.all(`INSERT INTO gift_codes (code, grp, title, reward, max_uses, starts, ends, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(code) DO NOTHING RETURNING code`, r.code, r.grp, r.title, r.reward, r.maxUses, r.starts, r.ends, r.createdAt).length;
    }
    return n;
  }
  giftGroupExists(grp: string): boolean {
    return !!this.db.get('SELECT 1 AS x FROM gift_codes WHERE grp = ? LIMIT 1', grp);
  }
  giftUsed(grp: string, profileId: string): boolean {
    return !!this.db.get('SELECT 1 AS x FROM gift_uses WHERE grp = ? AND profile_id = ?', grp, profileId);
  }
  useGift(code: string, grp: string, profileId: string, at: number): void {
    this.db.run('UPDATE gift_codes SET uses = uses + 1 WHERE code = ?', code);
    this.db.run('INSERT INTO gift_uses (grp, profile_id, code, at) VALUES (?, ?, ?, ?) ON CONFLICT(grp, profile_id) DO NOTHING', grp, profileId, code, at);
  }
  giftGroups(limit: number): GiftGroup[] {
    return this.db.all<Omit<GiftSql, 'code'> & { codes: number; sample: string }>(`SELECT grp, MIN(title) AS title, MIN(reward) AS reward, MAX(max_uses) AS max_uses,
      COUNT(*) AS codes, SUM(uses) AS uses, MIN(starts) AS starts, MAX(ends) AS ends, MAX(active) AS active, MIN(created_at) AS created_at, MIN(code) AS sample
      FROM gift_codes GROUP BY grp ORDER BY MIN(created_at) DESC LIMIT ?`, limit)
      .map((r) => ({ grp: r.grp, title: r.title, reward: r.reward, maxUses: r.max_uses, codes: r.codes, uses: r.uses, starts: r.starts, ends: r.ends, active: r.active === 1, createdAt: r.created_at, sample: r.sample }));
  }
  giftCodesOf(grp: string): { code: string; uses: number; maxUses: number }[] {
    return this.db.all<{ code: string; uses: number; max_uses: number }>('SELECT code, uses, max_uses FROM gift_codes WHERE grp = ? ORDER BY code', grp)
      .map((r) => ({ code: r.code, uses: r.uses, maxUses: r.max_uses }));
  }
  setGiftActive(grp: string, active: boolean): number {
    return this.db.all('UPDATE gift_codes SET active = ? WHERE grp = ? RETURNING code', active ? 1 : 0, grp).length;
  }
  purchase(token: string): PurchaseRow | null {
    const r = this.db.get<Omit<PurchaseRow, 'order'> & { order_id: string }>('SELECT * FROM purchases WHERE token = ?', token);
    return r ? { token: r.token, profile: r.profile, product: r.product, gems: r.gems, order: r.order_id, at: r.at } : null;
  }
  addPurchase(r: PurchaseRow): boolean {
    return this.db.all('INSERT INTO purchases (token, profile, product, gems, order_id, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(token) DO NOTHING RETURNING token',
      r.token, r.profile, r.product, r.gems, r.order, r.at).length > 0;
  }
  purchasesOf(profile: string, limit: number): PurchaseRow[] {
    return this.db.all<Omit<PurchaseRow, 'order'> & { order_id: string }>('SELECT * FROM purchases WHERE profile = ? ORDER BY at DESC LIMIT ?', profile, limit)
      .map((r) => ({ token: r.token, profile: r.profile, product: r.product, gems: r.gems, order: r.order_id, at: r.at }));
  }
  purgePurchases(before: number): number {
    return this.db.all('DELETE FROM purchases WHERE at < ? RETURNING token', before).length;
  }
  guildOf(profileId: string): GuildRec | null {
    const r = this.db.get<{ guild: string }>('SELECT guild FROM guild_members WHERE profile = ?', profileId);
    return r ? this.guild(r.guild) : null;
  }
  guild(id: string): GuildRec | null {
    const r = this.db.get<{ id: string; name: string; notice: string; master: string; created_at: number }>('SELECT * FROM guilds WHERE id = ?', id);
    return r ? { id: r.id, name: r.name, notice: r.notice, master: r.master, at: r.created_at } : null;
  }
  guildMembers(id: string): GuildMemberRec[] {
    return this.db.all<{ profile: string; joined_at: number }>('SELECT profile, joined_at FROM guild_members WHERE guild = ? ORDER BY joined_at, rowid', id)
      .map((r) => ({ profile: r.profile, at: r.joined_at }));
  }
  createGuild(name: string, master: string, now: number): GuildRec | null {
    if (this.db.get('SELECT 1 AS x FROM guild_members WHERE profile = ?', master)) return null;
    const g: GuildRec = { id: newId(), name, notice: '', master, at: now };
    if (!this.db.all('INSERT INTO guilds (id, name, notice, master, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id', g.id, name, '', master, now).length) return null;
    this.db.run('INSERT INTO guild_members (profile, guild, joined_at) VALUES (?, ?, ?)', master, g.id, now);
    return g;
  }
  joinGuild(id: string, profileId: string, now: number): boolean {
    if (!this.db.get('SELECT 1 AS x FROM guilds WHERE id = ?', id)) return false;
    return this.db.all('INSERT INTO guild_members (profile, guild, joined_at) VALUES (?, ?, ?) ON CONFLICT(profile) DO NOTHING RETURNING profile', profileId, id, now).length > 0;
  }
  leaveGuild(profileId: string): { id: string; rec: GuildRec | null } | null {
    const r = this.db.all<{ guild: string }>('DELETE FROM guild_members WHERE profile = ? RETURNING guild', profileId)[0];
    return r ? { id: r.guild, rec: this.settleGuild(r.guild) } : null;
  }
  /** 길드원이 빠진 뒤: 아무도 없으면 길드를 지우고, 길드장이 없으면 가장 먼저 들어온 길드원에게 넘긴다 */
  private settleGuild(id: string): GuildRec | null {
    const first = this.db.get<{ profile: string }>('SELECT profile FROM guild_members WHERE guild = ? ORDER BY joined_at, rowid LIMIT 1', id);
    if (!first) { this.db.run('DELETE FROM guilds WHERE id = ?', id); return null; }
    this.db.run('UPDATE guilds SET master = ? WHERE id = ? AND master NOT IN (SELECT profile FROM guild_members WHERE guild = ?)', first.profile, id, id);
    return this.guild(id);
  }
  updateGuild(id: string, change: { master?: string; notice?: string }): void {
    if (change.master !== undefined) this.db.run('UPDATE guilds SET master = ? WHERE id = ? AND EXISTS (SELECT 1 FROM guild_members WHERE profile = ? AND guild = ?)', change.master, id, change.master, id);
    if (change.notice !== undefined) this.db.run('UPDATE guilds SET notice = ? WHERE id = ?', change.notice, id);
  }
  guildList(q: string, limit: number): (GuildRec & { members: number })[] {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db.all<{ id: string; name: string; notice: string; master: string; created_at: number; members: number }>(`SELECT g.*, COUNT(m.profile) AS members
      FROM guilds g LEFT JOIN guild_members m ON m.guild = g.id WHERE g.name LIKE ? ESCAPE '\\'
      GROUP BY g.id ORDER BY members DESC, g.created_at LIMIT ?`, like, limit)
      .map((r) => ({ id: r.id, name: r.name, notice: r.notice, master: r.master, at: r.created_at, members: r.members }));
  }
  close(): void { this.db.close(); }
}

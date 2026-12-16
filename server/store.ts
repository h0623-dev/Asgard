/**
 * 프로필 저장소. 손님 계정: 기기가 처음 접속하면 서버가 토큰을 발급하고, 토큰의 해시로 프로필을 찾는다.
 * Google Play 게임즈에 연결한 계정은 플레이어 ID의 해시(googleKey)로도 찾는다 → 다른 기기·다시 설치한 앱에서
 * Google 로 로그인하면 그 기기용 토큰을 하나 더 발급한다(addToken). 토큰도 플레이어 ID도 원래 값은 저장하지 않는다.
 * 실서비스는 SQLite 파일(node:sqlite) 하나로 시작한다. 이용자가 많아지면 이 인터페이스만 바꿔 DB를 옮긴다.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { newProfile, repairProfile, type Profile } from '../src/shared/progression.ts';

export interface ProfileStore {
  byToken(token: string): Profile | null;
  byId(id: string): Profile | null;
  /** 새 손님 계정: [토큰, 프로필] */
  create(now: number): [string, Profile];
  /** 이 계정에 쓸 토큰을 하나 더 만든다(Google 로 다른 기기에서 로그인). 한 계정의 추가 토큰은 MAX_TOKENS 개까지 */
  addToken(id: string, now: number): string;
  /** Google Play 게임즈 연결: googleKey(플레이어 ID) 로 계정 찾기 */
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
  close(): void;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');
const newId = () => randomBytes(9).toString('base64url');
/** Google Play 게임즈 플레이어 ID → 저장하는 값(해시). 원래 ID 는 저장하지 않는다 */
export const googleKey = (playerId: string) => createHash('sha256').update(`pgs:${playerId}`).digest('hex');
/** 한 계정에 Google 로그인으로 더 만든 토큰을 몇 개까지 둘지(오래된 것부터 지움) */
export const MAX_TOKENS = 5;
export const guestName = () => `손님${1000 + (randomBytes(2).readUInt16BE(0) % 9000)}`;

export class MemoryStore implements ProfileStore {
  private byHash = new Map<string, string>();
  private profiles = new Map<string, Profile>();
  private used = new Map<string, number>();
  private google = new Map<string, string>();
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
  }
  purge(before: number): number {
    const old = [...this.used].filter(([, t]) => t < before).map(([id]) => id);
    for (const id of old) this.delete(id);
    return old.length;
  }
  close(): void {}
}

export class SqliteStore implements ProfileStore {
  private db: DatabaseSync;
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tokens (
        token_hash TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS tokens_profile ON tokens(profile_id);
    `);
    // 예전 DB: Google 연결 칸을 더한다
    const cols = this.db.prepare('PRAGMA table_info(profiles)').all() as { name: string }[];
    if (!cols.some((c) => c.name === 'google_key')) this.db.exec('ALTER TABLE profiles ADD COLUMN google_key TEXT');
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS profiles_google ON profiles(google_key)');
  }
  private parse(row: { data: string } | undefined): Profile | null {
    if (!row) return null;
    try { return repairProfile(JSON.parse(row.data) as Profile); } catch { return null; }
  }
  byToken(token: string): Profile | null {
    const h = hashToken(token);
    return this.parse(this.db.prepare('SELECT data FROM profiles WHERE token_hash = ?').get(h) as { data: string } | undefined)
      ?? this.parse(this.db.prepare('SELECT p.data FROM tokens t JOIN profiles p ON p.id = t.profile_id WHERE t.token_hash = ?').get(h) as { data: string } | undefined);
  }
  addToken(id: string, now: number): string {
    const token = newToken();
    this.db.prepare('INSERT INTO tokens (token_hash, profile_id, created_at) VALUES (?, ?, ?)').run(hashToken(token), id, now);
    this.db.prepare(`DELETE FROM tokens WHERE profile_id = ? AND token_hash NOT IN
      (SELECT token_hash FROM tokens WHERE profile_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`).run(id, id, MAX_TOKENS);
    return token;
  }
  byGoogle(key: string): Profile | null {
    return this.parse(this.db.prepare('SELECT data FROM profiles WHERE google_key = ?').get(key) as { data: string } | undefined);
  }
  googleLinked(id: string): boolean {
    const row = this.db.prepare('SELECT google_key FROM profiles WHERE id = ?').get(id) as { google_key: string | null } | undefined;
    return !!row?.google_key;
  }
  linkGoogle(id: string, key: string): void {
    this.db.prepare('UPDATE profiles SET google_key = ? WHERE id = ?').run(key, id);
  }
  byId(id: string): Profile | null {
    return this.parse(this.db.prepare('SELECT data FROM profiles WHERE id = ?').get(id) as { data: string } | undefined);
  }
  create(now: number): [string, Profile] {
    const token = newToken();
    const p = newProfile(newId(), guestName(), now);
    this.db.prepare('INSERT INTO profiles (id, token_hash, data, updated_at) VALUES (?, ?, ?, ?)').run(p.id, hashToken(token), JSON.stringify(p), now);
    return [token, p];
  }
  save(p: Profile): void {
    this.db.prepare('UPDATE profiles SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(p), Date.now(), p.id);
  }
  touch(id: string, now: number): void {
    this.db.prepare('UPDATE profiles SET updated_at = ? WHERE id = ?').run(now, id);
  }
  delete(id: string): void {
    this.db.prepare('DELETE FROM tokens WHERE profile_id = ?').run(id);
    this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
  }
  purge(before: number): number {
    const n = Number(this.db.prepare('DELETE FROM profiles WHERE updated_at < ?').run(before).changes);
    this.db.prepare('DELETE FROM tokens WHERE profile_id NOT IN (SELECT id FROM profiles)').run();
    return n;
  }
  close(): void { this.db.close(); }
}

/** 백업 파일 이름: game-20261216-040000.db (UTC) */
const BACKUP_NAME = /^game-\d{8}-\d{6}\.db$/;

/**
 * DB 파일의 사본을 dir 에 만들고, 오래된 사본은 keep 개만 남긴다. 만든 파일 경로를 돌려준다.
 * 게임 서버가 켜져 있어도 된다(VACUUM INTO 는 한 시점의 온전한 사본을 만든다).
 */
export function backupDatabase(file: string, dir: string, keep = 14, now = new Date()): string {
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const out = join(dir, `game-${stamp}.db`);
  const db = new DatabaseSync(file);
  try {
    db.prepare('VACUUM INTO ?').run(out);
  } finally {
    db.close();
  }
  const all = readdirSync(dir).filter((f) => BACKUP_NAME.test(f)).sort();
  for (const f of all.slice(0, Math.max(0, all.length - Math.max(1, keep)))) rmSync(join(dir, f));
  return out;
}

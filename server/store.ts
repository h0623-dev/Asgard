/**
 * 프로필 저장소. 손님 계정: 기기가 처음 접속하면 서버가 토큰을 발급하고, 토큰의 해시로 프로필을 찾는다.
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
export const guestName = () => `손님${1000 + (randomBytes(2).readUInt16BE(0) % 9000)}`;

export class MemoryStore implements ProfileStore {
  private byHash = new Map<string, string>();
  private profiles = new Map<string, Profile>();
  private used = new Map<string, number>();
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
  save(p: Profile): void { this.profiles.set(p.id, structuredClone(p)); this.used.set(p.id, Date.now()); }
  touch(id: string, now: number): void { if (this.profiles.has(id)) this.used.set(id, now); }
  delete(id: string): void {
    this.profiles.delete(id);
    this.used.delete(id);
    for (const [h, pid] of this.byHash) if (pid === id) this.byHash.delete(h);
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
    `);
  }
  byToken(token: string): Profile | null {
    const row = this.db.prepare('SELECT data FROM profiles WHERE token_hash = ?').get(hashToken(token)) as { data: string } | undefined;
    if (!row) return null;
    try { return repairProfile(JSON.parse(row.data) as Profile); } catch { return null; }
  }
  byId(id: string): Profile | null {
    const row = this.db.prepare('SELECT data FROM profiles WHERE id = ?').get(id) as { data: string } | undefined;
    if (!row) return null;
    try { return repairProfile(JSON.parse(row.data) as Profile); } catch { return null; }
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
    this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
  }
  purge(before: number): number {
    return Number(this.db.prepare('DELETE FROM profiles WHERE updated_at < ?').run(before).changes);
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

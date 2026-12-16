/**
 * Node 서버의 저장소: SQLite 파일 하나(node:sqlite). 내용과 규칙은 store.ts 의 SqlStore 와 같다.
 * Cloudflare 에서는 이 파일을 쓰지 않는다(Durable Object 안의 SQLite, cloudflare/game-hub.ts).
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { SqlStore, type SqlDb, type SqlValue } from './store.ts';

function nodeSql(file: string): SqlDb {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  const cache = new Map<string, StatementSync>();
  const stmt = (sql: string) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, (s = db.prepare(sql)));
    return s;
  };
  return {
    run: (sql: string, ...p: SqlValue[]) => { stmt(sql).run(...p); },
    get: <T>(sql: string, ...p: SqlValue[]) => stmt(sql).get(...p) as T | undefined,
    all: <T>(sql: string, ...p: SqlValue[]) => stmt(sql).all(...p) as T[],
    close: () => db.close(),
  };
}

export class SqliteStore extends SqlStore {
  constructor(file: string) { super(nodeSql(file)); }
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

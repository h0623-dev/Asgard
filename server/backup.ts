/**
 * DB 백업: node server/backup.ts  (게임 서버가 켜져 있어도 된다)
 *
 * 환경 변수
 *   DB_FILE     기본 ./data/game.db
 *   BACKUP_DIR  기본 DB_FILE 옆 backups/
 *   KEEP        남길 백업 개수, 기본 14
 *
 * 서버 컴퓨터가 통째로 고장 나도 남도록, 만든 파일은 다른 곳(내 컴퓨터, 클라우드 저장소)에도 복사해 둔다.
 */
import { dirname, join } from 'node:path';
import { backupDatabase } from './sqlite.ts';

const file = process.env.DB_FILE ?? './data/game.db';
const dir = process.env.BACKUP_DIR ?? join(dirname(file), 'backups');
const keep = Number(process.env.KEEP ?? 14);
console.log(`backup: ${backupDatabase(file, dir, Number.isFinite(keep) ? keep : 14)}`);

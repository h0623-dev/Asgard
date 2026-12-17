/**
 * Play Console 에 AAB 올리기 — npm run play:upload [-- 옵션]
 *
 * Google Play Developer API(androidpublisher v3)로 AAB 를 올리고 테스트 트랙에 출시한다.
 * Play Console 웹 화면에서 '새 버전 만들기 → AAB 올리기 → 출시'를 누르는 것과 같다.
 * 준비(서비스 계정·권한·키 넣는 곳): docs/03_플레이스토어_출시_체크리스트.md '명령으로 올리기'
 *
 * 열쇠(서비스 계정 JSON 키)는 저장소에 두지 않는다. 둘 중 하나로 준다
 *   PLAY_SERVICE_ACCOUNT_JSON   JSON 키 내용 그대로, 또는 base64 로 바꾼 것
 *   PLAY_SERVICE_ACCOUNT_FILE   JSON 키 파일 경로
 *
 * 옵션
 *   --aab <경로>        올릴 AAB(기본: android/app/build/outputs/bundle/release/app-release.aab)
 *   --track <이름>      internal(기본, 내부 테스트) 또는 alpha(비공개 테스트).
 *                       오픈 테스트(beta)·프로덕션(production)은 랩 트랙에서 '공개'라서 이 도구로는 올리지 않는다(docs/01)
 *   --notes <글>        출시 노트(한국어). 기본: '버전 <versionName> (<versionCode>)'
 *   --draft             출시하지 않고 초안으로만 둔다(Play Console 에서 직접 '출시 시작')
 *   --status            올리지 않고 트랙에 지금 무엇이 있는지만 본다
 */
import { spawnSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';

// 작업 환경의 HTTPS 프록시를 fetch 가 쓰게 한다(내 컴퓨터처럼 프록시가 없으면 그대로)
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  process.exit(r.status ?? 1);
}

const PACKAGE = 'com.steey.dice';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;
const TRACKS = new Set(['internal', 'alpha']);

const { values: opt } = parseArgs({
  options: {
    aab: { type: 'string', default: 'android/app/build/outputs/bundle/release/app-release.aab' },
    track: { type: 'string', default: 'internal' },
    notes: { type: 'string' },
    draft: { type: 'boolean', default: false },
    status: { type: 'boolean', default: false },
  },
});

function fail(msg: string): never {
  console.error(`실패: ${msg}`);
  process.exit(1);
}

if (!TRACKS.has(opt.track!)) fail(`트랙 '${opt.track}' 에는 올리지 않습니다. internal(내부 테스트) 또는 alpha(비공개 테스트)만 됩니다. 오픈 테스트·프로덕션은 새 고유번호를 받고 랩 트랙 공개 절차를 밟은 뒤 Play Console 에서 직접 합니다(docs/01).`);

interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }

function serviceAccount(): ServiceAccount {
  let text = '';
  const file = process.env.PLAY_SERVICE_ACCOUNT_FILE;
  const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (file) {
    if (!existsSync(file)) fail(`PLAY_SERVICE_ACCOUNT_FILE 의 파일이 없습니다: ${file}`);
    text = readFileSync(file, 'utf8');
  } else if (raw) {
    text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  } else {
    fail('서비스 계정 키가 없습니다. PLAY_SERVICE_ACCOUNT_JSON(키 내용) 또는 PLAY_SERVICE_ACCOUNT_FILE(키 파일 경로)을 넣어 주세요(docs/03 \'명령으로 올리기\').');
  }
  let sa: ServiceAccount;
  try { sa = JSON.parse(text) as ServiceAccount; } catch { fail('서비스 계정 키가 JSON 이 아닙니다(키 파일 내용을 처음 { 부터 마지막 } 까지 그대로 넣어 주세요).'); }
  if (!sa.client_email || !sa.private_key) fail('서비스 계정 키에 client_email·private_key 가 없습니다(Google Cloud 콘솔 › 서비스 계정 › 키 › JSON 으로 만든 파일인지 확인).');
  return sa;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** 서비스 계정으로 1시간짜리 접근 토큰을 받는다(JWT 서명 → OAuth 토큰 교환) */
async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: tokenUri, iat: now, exp: now + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(sa.private_key);
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64url(sig)}` }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) fail(`Google 로그인(토큰) 실패 ${res.status}: ${j.error ?? ''} ${j.error_description ?? ''}. 키를 지웠거나 잘못 넣었는지 확인하세요.`);
  return j.access_token;
}

let token = '';
async function api<T>(method: string, url: string, body?: unknown, raw?: { data: Buffer; type: string }): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(raw ? { 'Content-Type': raw.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: raw ? new Uint8Array(raw.data) : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try { msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text; } catch { /* 글 그대로 */ }
    const hint = res.status === 401 || res.status === 403
      ? ' (Play Console › 사용자 및 권한에서 서비스 계정에 이 앱의 \'테스트 트랙에 앱 출시\' 권한을 줬는지, Google Cloud 에서 Google Play Android Developer API 를 사용 설정했는지 확인. 권한을 준 직후에는 몇 분~하루 걸릴 수 있음)'
      : '';
    fail(`${method} ${url.replace(API, '').replace(UPLOAD, '(올리기)')} → ${res.status}: ${msg.slice(0, 500)}${hint}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

interface Release { name?: string; versionCodes?: string[]; status?: string; releaseNotes?: { language: string; text: string }[] }
interface Track { track: string; releases?: Release[] }

function showTrack(t: Track): void {
  if (!t.releases?.length) { console.log(`  ${t.track}: (비어 있음)`); return; }
  for (const r of t.releases) console.log(`  ${t.track}: ${r.name ?? '-'} · versionCode ${(r.versionCodes ?? []).join(',') || '-'} · ${r.status}`);
}

const sa = serviceAccount();
token = await accessToken(sa);
console.log(`서비스 계정: ${sa.client_email}`);

const edit = await api<{ id: string }>('POST', `${API}/edits`, {});
const editUrl = `${API}/edits/${edit.id}`;

if (opt.status) {
  for (const name of ['internal', 'alpha', 'beta', 'production']) {
    const t = await api<Track>('GET', `${editUrl}/tracks/${name}`).catch(() => ({ track: name }) as Track);
    showTrack(t);
  }
  await api('DELETE', editUrl);
  process.exit(0);
}

if (!existsSync(opt.aab!)) fail(`AAB 가 없습니다: ${opt.aab}. 먼저 docs/03 'AAB' 순서로 만드세요(npx cap sync android → cd android && ./gradlew bundleRelease).`);
const aab = readFileSync(opt.aab!);
console.log(`올리는 중: ${opt.aab} (${(statSync(opt.aab!).size / 1024 / 1024).toFixed(1)}MB) → ${opt.track}`);

const bundle = await api<{ versionCode: number; sha256: string }>('POST', `${UPLOAD}/edits/${edit.id}/bundles?uploadType=media`, undefined, { data: aab, type: 'application/octet-stream' });
console.log(`AAB 받음: versionCode ${bundle.versionCode}`);

const gradle = readFileSync('android/app/build.gradle', 'utf8');
const versionName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1] ?? '';
const notes = opt.notes ?? `버전 ${versionName} (${bundle.versionCode})`;
const release: Release = {
  name: `${bundle.versionCode} (${versionName})`,
  versionCodes: [String(bundle.versionCode)],
  status: opt.draft ? 'draft' : 'completed',
  releaseNotes: [{ language: 'ko-KR', text: notes.slice(0, 500) }],
};
const track = await api<Track>('PUT', `${editUrl}/tracks/${opt.track}`, { track: opt.track, releases: [release] });
await api('POST', `${editUrl}:commit`);
console.log(`끝: ${opt.draft ? '초안으로 저장' : '테스터에게 출시'}했습니다.`);
showTrack(track);

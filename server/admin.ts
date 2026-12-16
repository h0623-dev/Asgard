/**
 * 운영자 화면: 신고 보기·처리(/admin/reports). Cloudflare(cloudflare/game-hub.ts)와 Node 서버(server/main.ts)가 같이 쓴다.
 *
 * - ADMIN_TOKEN(비밀 값)이 없으면 이 주소는 없는 것처럼 404 를 낸다.
 *   Cloudflare 는 대시보드 Workers → balloon-marble → 설정(Settings) → 변수 및 비밀(Variables and Secrets)에서 넣는다(docs/04).
 * - GET  /admin/reports       화면(HTML, 데이터 없음). 화면에서 비밀 값을 넣으면 아래 JSON 을 읽는다
 * - GET  /admin/reports.json  최근 신고(Authorization: Bearer <ADMIN_TOKEN>)
 * - POST /admin/reports/act   { uid, act: mute|rename|unmute|done, reason? } 처리
 * 틀린 비밀 값이 1분에 10번 넘게 들어오면 잠시 막는다. 신고 기록은 개인정보라 캐시·검색엔진 색인을 막는다.
 */

export type AdminAct = 'mute' | 'rename' | 'unmute' | 'done';
const ACTS: readonly AdminAct[] = ['mute', 'rename', 'unmute', 'done'];

export interface AdminWho { uid: string; name: string; games: number; mutedUntil: number }
export interface AdminReport {
  id: number;
  at: number;
  reason: string;
  reasonName: string;
  text: string;
  counted: boolean;
  handled: boolean;
  context: { where: string; name: string; chat: { at: number; ch: string; text: string }[] };
  reporter: AdminWho;
  target: AdminWho;
}

export interface AdminGame {
  reportList(limit?: number): AdminReport[];
  adminAct(uid: string, act: AdminAct, reason?: string): string;
}

/** 틀린 비밀 값 세기(서버 하나에 하나) */
export class AdminGuard {
  private fails: number[] = [];
  blocked(now: number): boolean {
    this.fails = this.fails.filter((t) => now - t < 60_000);
    return this.fails.length >= 10;
  }
  fail(now: number): void { this.fails.push(now); }
}

const enc = new TextEncoder();
/** 길이와 내용을 같은 시간에 비교한다(비밀 값을 한 글자씩 맞혀 보지 못하게) */
function same(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i]! ^ y[i]!;
  return d === 0;
}

const SECURE = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...SECURE, 'Content-Type': 'application/json; charset=utf-8' } });

/** /admin/ 로 시작하는 요청 처리 */
export async function adminFetch(req: Request, game: AdminGame, token: string | undefined, guard: AdminGuard, now = Date.now()): Promise<Response> {
  const path = new URL(req.url).pathname;
  if (!token || token.length < 16) return new Response('Not found', { status: 404 });
  if (path === '/admin/reports' || path === '/admin/reports/') {
    if (req.method !== 'GET') return new Response(null, { status: 405 });
    return new Response(PAGE, {
      headers: { ...SECURE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'" },
    });
  }
  if (path !== '/admin/reports.json' && path !== '/admin/reports/act') return new Response('Not found', { status: 404 });
  if (guard.blocked(now)) return json({ error: '잠시 뒤에 다시 해 주세요' }, 429);
  const given = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
  if (!same(given, token)) { guard.fail(now); return json({ error: '비밀 값이 맞지 않아요' }, 401); }
  if (path === '/admin/reports.json') {
    if (req.method !== 'GET') return new Response(null, { status: 405 });
    return json({ reports: game.reportList(300) });
  }
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  let body: { uid?: unknown; act?: unknown; reason?: unknown };
  try { body = JSON.parse((await req.text()).slice(0, 2000)) as typeof body; } catch { return json({ error: '잘못된 요청' }, 400); }
  if (typeof body.uid !== 'string' || !ACTS.includes(body.act as AdminAct)) return json({ error: '잘못된 요청' }, 400);
  return json({ message: game.adminAct(body.uid, body.act as AdminAct, typeof body.reason === 'string' ? body.reason : undefined) });
}

/** 운영자 화면. 데이터는 비밀 값을 넣은 뒤 JSON 으로 읽고, 모든 글은 textContent 로만 넣는다 */
const PAGE = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>풍선마블 신고 보기</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;margin:16px;background:#f4f6fb;color:#1d2433}
h1{font-size:20px;margin:0 0 12px}form{display:flex;gap:8px;margin-bottom:12px}input{flex:1;max-width:360px;padding:6px 8px}
button{padding:5px 10px;border:1px solid #9aa6bd;border-radius:6px;background:#fff;cursor:pointer}button:hover{background:#e8eefc}
.r{background:#fff;border:1px solid #d5dbe8;border-radius:10px;padding:10px 12px;margin:8px 0}.r.done{opacity:.55}
.top{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}.reason{font-weight:700;color:#b3261e}.muted{color:#6b7488;font-size:12px}
.chat{margin:6px 0 0;padding:6px 8px;background:#f7f8fb;border-radius:6px;font-size:13px}.chat div{white-space:pre-wrap;word-break:break-all}
.acts{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}#msg{min-height:20px;color:#1a5fb4}
</style></head><body>
<h1>풍선마블 · 신고 보기</h1>
<form id="f"><input id="k" type="password" placeholder="운영자 비밀 값(ADMIN_TOKEN)" autocomplete="off"><button>보기</button><button type="button" id="out">잊기</button></form>
<div id="msg"></div><div id="list"></div>
<script>
const $=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=String(x);return e};
const kst=(at)=>{const d=new Date(at+9*3600e3);const p=(n)=>String(n).padStart(2,'0');return (d.getUTCMonth()+1)+'/'+d.getUTCDate()+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes())};
const CH={plaza:'광장',room:'방',match:'판',side:'우리 편'};
let key=sessionStorage.getItem('k')||'';
const msg=(t)=>{document.getElementById('msg').textContent=t};
async function call(path,init){const r=await fetch(path,{...init,headers:{...(init&&init.headers),Authorization:'Bearer '+key}});const j=await r.json().catch(()=>({error:'응답을 읽지 못했어요'}));if(!r.ok)throw new Error(j.error||r.status);return j}
function who(w){const s=$('span','',w.name+' ('+w.uid+') · '+w.games+'판');if(w.mutedUntil)s.append($('span','muted',' · 채팅 막힘 '+kst(w.mutedUntil)+'까지'));return s}
async function act(uid,a,reason){if(a!=='done'&&!confirm('정말 할까요?'))return;try{msg((await call('/admin/reports/act',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uid,act:a,reason})})).message);load()}catch(e){msg(e.message)}}
async function load(){if(!key){msg('비밀 값을 넣어 주세요');return}
 try{const {reports}=await call('/admin/reports.json');const list=document.getElementById('list');list.replaceChildren();
  msg('신고 '+reports.length+'건(최근 것부터, 90일 동안 보관)');
  for(const r of reports){const b=$('div','r'+(r.handled?' done':''));const top=$('div','top');
   top.append($('span','reason',r.reasonName),$('span','muted',kst(r.at)+' · '+(r.context.where||'')+(r.counted?'':' · 판 수가 적은 신고자(누적에 안 셈)')+(r.handled?' · 처리함':'')));
   b.append(top);const t=$('div');t.append('신고된 사람: ',who(r.target));if(r.context.name&&r.context.name!==r.target.name)t.append($('span','muted',' (신고할 때 이름: '+r.context.name+')'));b.append(t);
   const f=$('div');f.append('신고한 사람: ',who(r.reporter));b.append(f);
   if(r.text)b.append($('div','','적은 글: '+r.text));
   if(r.context.chat&&r.context.chat.length){const c=$('div','chat');c.append($('div','muted','신고된 사람의 최근 채팅'));for(const l of r.context.chat)c.append($('div','',kst(l.at)+' ['+(CH[l.ch]||l.ch)+'] '+l.text));b.append(c)}
   const a=$('div','acts');const btn=(t,x)=>{const e=$('button','',t);e.onclick=()=>act(r.target.uid,x,r.reason);a.append(e)};
   btn('채팅 하루 막기','mute');btn('손님 이름으로 바꾸기','rename');if(r.target.mutedUntil)btn('채팅 막기 풀기','unmute');if(!r.handled)btn('처리함','done');
   b.append(a);list.append(b)}
 }catch(e){msg(e.message)}}
document.getElementById('f').onsubmit=(e)=>{e.preventDefault();key=document.getElementById('k').value.trim();sessionStorage.setItem('k',key);load()};
document.getElementById('out').onclick=()=>{key='';sessionStorage.removeItem('k');document.getElementById('list').replaceChildren();msg('잊었어요')};
if(key)load();
</script></body></html>`;

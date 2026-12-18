/**
 * 운영자 화면: 신고 보기·처리(/admin/reports), 선물 코드 만들기·보기(/admin/gifts).
 * Cloudflare(cloudflare/game-hub.ts)와 Node 서버(server/main.ts)가 같이 쓴다.
 *
 * - ADMIN_TOKEN(비밀 값)이 없으면 이 주소는 없는 것처럼 404 를 낸다.
 *   Cloudflare 는 대시보드 Workers → balloon-marble → 설정(Settings) → 변수 및 비밀(Variables and Secrets)에서 넣는다(docs/04).
 * - GET  /admin/reports       화면(HTML, 데이터 없음). 화면에서 비밀 값을 넣으면 아래 JSON 을 읽는다
 * - GET  /admin/reports.json  최근 신고(Authorization: Bearer <ADMIN_TOKEN>)
 * - POST /admin/reports/act   { uid, act: mute|rename|unmute|done, reason? } 처리
 * - GET  /admin/gifts         선물 코드 화면(HTML, 데이터 없음)
 * - GET  /admin/gifts.json    묶음 목록과 고를 수 있는 캐릭터·꾸미기
 * - GET  /admin/gifts/codes.json?grp=  그 묶음의 코드(나눠 줄 목록)
 * - POST /admin/gifts/create  AdminGiftCreate 로 코드 만들기
 * - POST /admin/gifts/toggle  { grp, active } 묶음 멈추기·다시 쓰기
 * 틀린 비밀 값이 1분에 10번 넘게 들어오면 잠시 막는다. 신고 기록·선물 코드는 남이 보면 안 되니 캐시·검색엔진 색인을 막는다.
 */
import { CHARACTERS, CHAR_IDS } from '../src/shared/data.ts';
import { DECOS, DECO_IDS, KIND_NAMES } from '../src/shared/deco.ts';
import { GIFT_BATCH_MAX, GIFT_COINS_MAX, GIFT_DECOS_MAX, GIFT_GEMS_MAX } from '../src/shared/gift.ts';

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

/** 운영자 보기: 선물 코드 묶음 하나. name: 같이 쓰는 코드면 그 코드, 아니면 묶음 이름. uses: 받은 사람 수 */
export interface AdminGift {
  grp: string; name: string; kind: 'shared' | 'single'; title: string; reward: string;
  maxUses: number; codes: number; uses: number; starts: number; ends: number; active: boolean; createdAt: number;
}
/** 선물 코드 만들기(GameServer.giftCreate 가 검사한다). 시각은 ms, 0 이나 없으면 시작 = 지금, 끝 = 없음 */
export interface AdminGiftCreate {
  kind?: unknown; title?: unknown; reward?: unknown; starts?: unknown; ends?: unknown;
  /** shared: 정한 코드(없으면 만든다)와 받을 수 있는 사람 수(0 = 제한 없음) */
  code?: unknown; maxUses?: unknown;
  /** single: 만들 코드 수와 묶음 이름 */
  count?: unknown; name?: unknown;
}

export interface AdminGame {
  reportList(limit?: number): AdminReport[];
  adminAct(uid: string, act: AdminAct, reason?: string): string;
  giftList(limit?: number): AdminGift[];
  giftCodes(grp: string): { code: string; uses: number; maxUses: number }[];
  giftToggle(grp: string, active: boolean): string;
  giftCreate(req: AdminGiftCreate): { ok: true; message: string; grp: string; codes: string[] } | { ok: false; error: string };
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

const page = (html: string) => new Response(html, {
  headers: { ...SECURE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'" },
});
/** 비밀 값이 있어야 하는 JSON 주소: [주소, 방법] */
const API: Record<string, 'GET' | 'POST'> = {
  '/admin/reports.json': 'GET', '/admin/reports/act': 'POST',
  '/admin/gifts.json': 'GET', '/admin/gifts/codes.json': 'GET', '/admin/gifts/create': 'POST', '/admin/gifts/toggle': 'POST',
};

/** /admin/ 로 시작하는 요청 처리 */
export async function adminFetch(req: Request, game: AdminGame, token: string | undefined, guard: AdminGuard, now = Date.now()): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  if (!token || token.length < 16) return new Response('Not found', { status: 404 });
  if (path === '/admin/reports' || path === '/admin/gifts') {
    if (req.method !== 'GET') return new Response(null, { status: 405 });
    return page(path === '/admin/reports' ? PAGE : GIFT_PAGE);
  }
  const method = API[path];
  if (!method) return new Response('Not found', { status: 404 });
  if (guard.blocked(now)) return json({ error: '잠시 뒤에 다시 해 주세요' }, 429);
  const given = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
  if (!same(given, token)) { guard.fail(now); return json({ error: '비밀 값이 맞지 않아요' }, 401); }
  if (req.method !== method) return new Response(null, { status: 405 });
  if (path === '/admin/reports.json') return json({ reports: game.reportList(300) });
  if (path === '/admin/gifts.json') {
    return json({
      groups: game.giftList(300),
      chars: CHAR_IDS.map((id) => ({ id, name: CHARACTERS[id].name })),
      decos: DECO_IDS.map((id) => ({ id, name: DECOS[id].name, kind: KIND_NAMES[DECOS[id].kind] })),
      limits: { coins: GIFT_COINS_MAX, gems: GIFT_GEMS_MAX, decos: GIFT_DECOS_MAX, batch: GIFT_BATCH_MAX },
    });
  }
  if (path === '/admin/gifts/codes.json') {
    const grp = url.searchParams.get('grp') ?? '';
    return json({ codes: grp ? game.giftCodes(grp) : [] });
  }
  let body: Record<string, unknown>;
  try { body = JSON.parse((await req.text()).slice(0, 4000)) as typeof body; } catch { return json({ error: '잘못된 요청' }, 400); }
  if (!body || typeof body !== 'object') return json({ error: '잘못된 요청' }, 400);
  if (path === '/admin/gifts/create') {
    const r = game.giftCreate(body as AdminGiftCreate);
    return r.ok ? json(r) : json({ error: r.error }, 400);
  }
  if (path === '/admin/gifts/toggle') {
    if (typeof body.grp !== 'string' || typeof body.active !== 'boolean') return json({ error: '잘못된 요청' }, 400);
    return json({ message: game.giftToggle(body.grp, body.active) });
  }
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
.nav{font-size:14px;font-weight:400;margin-left:12px}
</style></head><body>
<h1>풍선마블 · 신고 보기 <a class="nav" href="/admin/gifts">선물 코드 →</a></h1>
<form id="f"><input id="k" type="password" placeholder="운영자 비밀 값(ADMIN_TOKEN)" autocomplete="off"><button>보기</button><button type="button" id="out">잊기</button></form>
<div id="msg"></div><div id="list"></div>
<script>
const $=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=String(x);return e};
const kst=(at)=>{const d=new Date(at+9*3600e3);const p=(n)=>String(n).padStart(2,'0');return (d.getUTCMonth()+1)+'/'+d.getUTCDate()+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes())};
const CH={plaza:'광장',room:'방',match:'판',side:'우리 편',friend:'귓속말',guild:'길드'};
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

/** 선물 코드 화면. 신고 보기와 같은 비밀 값(이 창에서 한 번 넣으면 두 화면이 같이 쓴다). 시각은 대한민국 시간 */
const GIFT_PAGE = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>풍선마블 선물 코드</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;margin:16px;background:#f4f6fb;color:#1d2433;max-width:900px}
h1{font-size:20px;margin:0 0 12px}h2{font-size:16px;margin:18px 0 8px}.nav{font-size:14px;font-weight:400;margin-left:12px}
#f{display:flex;gap:8px;margin-bottom:12px}#f input{flex:1;max-width:360px;padding:6px 8px}
button{padding:5px 10px;border:1px solid #9aa6bd;border-radius:6px;background:#fff;cursor:pointer}button:hover{background:#e8eefc}
.box{background:#fff;border:1px solid #d5dbe8;border-radius:10px;padding:12px 14px;margin:8px 0}
label{display:block;margin:6px 0}input[type=text],input[type=number],input[type=datetime-local]{padding:4px 6px}
.pick{display:flex;flex-wrap:wrap;gap:4px 12px;margin:4px 0}.pick label{display:inline;margin:0;font-size:13px}
details{margin:6px 0}summary{cursor:pointer}.muted{color:#6b7488;font-size:12px}#msg{min-height:20px;color:#1a5fb4;white-space:pre-wrap}
.g{display:grid;grid-template-columns:1fr auto;gap:4px 12px}.g.off{opacity:.55}.name{font-weight:700}.acts{display:flex;gap:6px;flex-wrap:wrap;align-items:start}
textarea{width:100%;min-height:120px;font:13px ui-monospace,monospace}
</style></head><body>
<h1>풍선마블 · 선물 코드 <a class="nav" href="/admin/reports">← 신고 보기</a></h1>
<form id="f"><input id="k" type="password" placeholder="운영자 비밀 값(ADMIN_TOKEN)" autocomplete="off"><button>열기</button><button type="button" id="out">잊기</button></form>
<div id="msg"></div>
<div id="main" hidden>
<h2>새 코드 만들기</h2>
<div class="box">
 <label>선물 이름(받는 사람에게 보여요, 30글자까지) <input type="text" id="title" maxlength="30" placeholder="예) 출시 기념 선물" size="30"></label>
 <label>코인 <input type="number" id="coins" min="0" value="0"> <span class="muted" id="coinMax"></span></label>
 <label>다이아 <input type="number" id="gems" min="0" value="0"> <span class="muted" id="gemMax"></span> <span class="muted">(무료로 주는 다이아예요)</span></label>
 <div>캐릭터 <span class="muted">(이미 가진 사람은 코인으로 받아요)</span><div class="pick" id="chars"></div></div>
 <details><summary>꾸미기 고르기 <span class="muted" id="decoN"></span> <span class="muted">(장식·물풍선·주사위는 받는 사람의 대표 캐릭터가, 이름표는 계정이 받아요)</span></summary><div id="decos"></div></details>
 <label>쓸 수 있는 때(대한민국 시간, 비우면 지금부터) <input type="datetime-local" id="starts"> ~ <input type="datetime-local" id="ends"> <span class="muted">끝을 비우면 끝 없음</span></label>
 <div style="margin-top:8px">
  <label><input type="radio" name="kind" value="shared" checked> <b>같이 쓰는 코드</b> — 코드 하나를 여러 사람이 써요(한 사람은 한 번)</label>
  <div id="sharedOpt" style="margin-left:22px">
   <label>코드(영어 대문자·숫자 4~20글자, 비우면 자동) <input type="text" id="code" maxlength="24" placeholder="예) BOOMHILL2027"></label>
   <label>받을 수 있는 사람 수 <input type="number" id="maxUses" min="0" value="0"> <span class="muted">0 이면 제한 없음, 정하면 선착순</span></label>
  </div>
  <label><input type="radio" name="kind" value="single"> <b>한 번만 쓰는 코드 여러 개</b> — 코드마다 한 사람만 써요(원작의 시리얼 카드처럼). 한 사람은 이 묶음에서 하나만</label>
  <div id="singleOpt" style="margin-left:22px" hidden>
   <label>만들 코드 수 <input type="number" id="count" min="1" value="10"> <span class="muted" id="batchMax"></span></label>
   <label>묶음 이름(나만 봐요, 비우면 선물 이름과 날짜) <input type="text" id="name" maxlength="40"></label>
  </div>
 </div>
 <button id="make" style="margin-top:8px">만들기</button>
 <div id="made" hidden><p class="muted">만든 코드(복사해서 나눠 주세요. 아래 목록의 '코드 보기'로 다시 볼 수 있어요)</p><textarea id="madeCodes" readonly></textarea></div>
</div>
<h2>만든 코드</h2>
<div id="list"></div>
</div>
<script>
const $=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=String(x);return e};
const kst=(at)=>{const d=new Date(at+9*3600e3);const p=(n)=>String(n).padStart(2,'0');return d.getUTCFullYear()+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate())+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes())};
const fromKst=(v)=>{if(!v)return 0;const m=/^(\\d+)-(\\d+)-(\\d+)T(\\d+):(\\d+)/.exec(v);return m?Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5])-9*3600e3:0};
const fmt=(c)=>c.match(/.{1,4}/g).join('-');
let key=sessionStorage.getItem('k')||'';
const msg=(t)=>{document.getElementById('msg').textContent=t};
const el=(id)=>document.getElementById(id);
async function call(path,init){const r=await fetch(path,{...init,headers:{...(init&&init.headers),Authorization:'Bearer '+key}});const j=await r.json().catch(()=>({error:'응답을 읽지 못했어요'}));if(!r.ok)throw new Error(j.error||r.status);return j}
const post=(path,body)=>call(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
let picked=false;
function pickers(chars,decos,limits){if(picked)return;picked=true;
 el('coinMax').textContent='0~'+limits.coins;el('gemMax').textContent='0~'+limits.gems;el('batchMax').textContent='1~'+limits.batch+'개';
 for(const c of chars){const l=$('label');const i=$('input');i.type='checkbox';i.value=c.id;i.className='ch';l.append(i,' '+c.name);el('chars').append(l)}
 const kinds={};for(const d of decos)(kinds[d.kind]=kinds[d.kind]||[]).push(d);
 for(const k in kinds){const w=$('div');w.append($('div','muted',k));const p=$('div','pick');for(const d of kinds[k]){const l=$('label');const i=$('input');i.type='checkbox';i.value=d.id;i.className='dc';i.onchange=countDecos;l.append(i,' '+d.name);p.append(l)}w.append(p);el('decos').append(w)}
 el('decoN').dataset.max=limits.decos}
function countDecos(){const n=document.querySelectorAll('.dc:checked').length;el('decoN').textContent=n?n+'개 고름':''}
for(const r of document.querySelectorAll('input[name=kind]'))r.onchange=()=>{const s=document.querySelector('input[name=kind]:checked').value==='shared';el('sharedOpt').hidden=!s;el('singleOpt').hidden=s};
function save(name,text){const a=$('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download=name;document.body.append(a);a.click();a.remove()}
async function showCodes(g){try{const {codes}=await call('/admin/gifts/codes.json?grp='+encodeURIComponent(g.grp));
 const lines=codes.map((c)=>fmt(c.code)+(g.kind==='single'?(c.uses?'  (씀)':''):''));save((g.name||'codes')+'.txt',lines.join('\\n')+'\\n');msg('코드 '+codes.length+'개를 파일로 받았어요')}catch(e){msg(e.message)}}
async function toggle(g){if(!confirm(g.active?'이 코드를 멈출까요? 멈추면 아무도 못 받아요':'다시 쓸 수 있게 할까요?'))return;try{msg((await post('/admin/gifts/toggle',{grp:g.grp,active:!g.active})).message);load()}catch(e){msg(e.message)}}
async function load(){if(!key){msg('비밀 값을 넣어 주세요');return}
 try{const {groups,chars,decos,limits}=await call('/admin/gifts.json');pickers(chars,decos,limits);el('main').hidden=false;
  const list=el('list');list.replaceChildren();if(!groups.length)list.append($('p','muted','아직 만든 코드가 없어요'));
  for(const g of groups){const b=$('div','box g'+(g.active?'':' off'));const left=$('div');
   left.append($('div','name',(g.kind==='shared'?'코드 '+g.name:'묶음 '+g.name)+(g.active?'':' · 멈춤')));
   left.append($('div','','선물 이름: '+g.title+' · 보상: '+g.reward));
   const used=g.kind==='shared'?('받은 사람 '+g.uses+(g.maxUses?' / '+g.maxUses+'명':'명(제한 없음)')):('코드 '+g.codes+'개 가운데 '+g.uses+'개 씀');
   left.append($('div','muted',used+' · '+kst(g.starts)+' ~ '+(g.ends?kst(g.ends):'끝 없음')+' · 만든 때 '+kst(g.createdAt)));
   const a=$('div','acts');const bt=(t,f)=>{const e=$('button','',t);e.onclick=f;a.append(e)};
   bt('코드 보기(파일)',()=>showCodes(g));bt(g.active?'멈추기':'다시 쓰기',()=>toggle(g));
   b.append(left,a);list.append(b)}
 }catch(e){msg(e.message)}}
el('make').onclick=async()=>{const kind=document.querySelector('input[name=kind]:checked').value;
 const reward={coins:Math.floor(+el('coins').value||0),gems:Math.floor(+el('gems').value||0),chars:[...document.querySelectorAll('.ch:checked')].map((i)=>i.value),decos:[...document.querySelectorAll('.dc:checked')].map((i)=>i.value)};
 const body={kind,title:el('title').value,reward,starts:fromKst(el('starts').value),ends:fromKst(el('ends').value)};
 if(kind==='shared'){body.code=el('code').value;body.maxUses=Math.floor(+el('maxUses').value||0)}else{body.count=Math.floor(+el('count').value||0);body.name=el('name').value}
 try{const r=await post('/admin/gifts/create',body);msg(r.message);el('made').hidden=false;el('madeCodes').value=r.codes.map(fmt).join('\\n');load()}catch(e){msg(e.message)}};
el('f').onsubmit=(e)=>{e.preventDefault();key=el('k').value.trim();sessionStorage.setItem('k',key);msg('');load()};
el('out').onclick=()=>{key='';sessionStorage.removeItem('k');el('main').hidden=true;el('list').replaceChildren();msg('잊었어요')};
if(key)load();
</script></body></html>`;

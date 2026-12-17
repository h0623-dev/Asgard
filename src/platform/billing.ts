/**
 * 다이아 충전(Google Play 결제, 안드로이드 앱 안에서만).
 * 네이티브: android/app/src/main/java/com/steey/dice/PlayBillingPlugin.java, 서버 확인: server/play-billing.ts, 규칙: src/shared/wallet.ts
 *
 * 흐름: buy(결제 창) → Google Play 가 준 구매 정보·서명을 서버로 보냄({t:'purchase'}) → 서버가 서명을 확인하고 다이아를 넣음
 * → 서버가 granted·done 으로 답하면 consume(Google Play 쪽 결제를 끝냄). 서버의 답을 받기 전에 앱이 꺼져도
 * 결제는 끝나지 않은 채 남아 있어서, 다음 접속 때 pending() 으로 찾아 다시 보낸다 → 돈을 내고 다이아를 못 받는 일이 없다.
 * 웹(개발용)이나 플러그인이 없는 옛 앱(versionCode 3 이하)에서는 쓸 수 없다(available=false).
 */
export interface PlayPurchaseInfo {
  /** Google Play 의 구매 정보(JSON 글 그대로, 서버가 서명을 확인한다) */
  data: string;
  signature: string;
  token: string;
  /** 아직 결제 중(편의점 결제 등). 끝나면 다시 온다 */
  pending: boolean;
  products: string[];
}
export interface PlayProduct { id: string; name: string; price: string; micros: number; currency: string }

interface PlayBillingPlugin {
  status(): Promise<{ ready: boolean }>;
  products(opts: { ids: string[] }): Promise<{ products: PlayProduct[]; code: number }>;
  buy(opts: { id: string; accountId: string }): Promise<{ state: 'done' | 'cancelled' | 'owned' | 'error'; code: number; purchases: PlayPurchaseInfo[] }>;
  pending(): Promise<{ purchases: PlayPurchaseInfo[]; code: number }>;
  consume(opts: { token: string }): Promise<{ ok: boolean; code: number }>;
  addListener(event: 'purchase', fn: (r: { purchases: PlayPurchaseInfo[] }) => void): Promise<unknown>;
}

declare global {
  /** 개발용(vite 개발 서버에서만): 브라우저에서 충전 흐름을 보려고 넣는 가짜 플러그인 */
  var __fakePlayBilling: PlayBillingPlugin | undefined;
}

let loading: Promise<PlayBillingPlugin | null> | null = null;
/** 옛 앱이라 충전을 쓸 수 없다(플러그인이 없다) */
let oldApp = false;

function load(): Promise<PlayBillingPlugin | null> {
  loading ??= (async () => {
    if (import.meta.env.DEV && globalThis.__fakePlayBilling) return globalThis.__fakePlayBilling;
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) return null;
      if (!Capacitor.isPluginAvailable('PlayBilling')) { oldApp = true; return null; }
      return registerPlugin<PlayBillingPlugin>('PlayBilling');
    } catch {
      return null;
    }
  })();
  return loading;
}

/** 충전을 쓸 수 있나: ok / web(브라우저·개발) / old(플러그인이 없는 옛 앱: 스토어에서 업데이트) */
export async function billingSupport(): Promise<'ok' | 'web' | 'old'> {
  const p = await load();
  return p ? 'ok' : oldApp ? 'old' : 'web';
}

/** 상품 가격(이 기기의 통화·형식). 받지 못하면 빈 목록 */
export async function playProducts(ids: string[]): Promise<PlayProduct[]> {
  const p = await load();
  if (!p) return [];
  try { return (await p.products({ ids })).products ?? []; } catch { return []; }
}

export type BuyResult =
  | { ok: true; purchases: PlayPurchaseInfo[] }
  /** cancelled: 창을 닫음 / owned: 끝내지 않은 같은 상품 결제가 있음(서버로 다시 보내면 풀린다) / error: 그 밖 */
  | { ok: false; reason: 'unavailable' | 'cancelled' | 'owned' | 'error' };

/** 결제 창. accountId: 서버가 준 공개 번호(uid). 서버는 이 번호의 계정에만 다이아를 넣는다 */
export async function playBuy(id: string, accountId: string): Promise<BuyResult> {
  const p = await load();
  if (!p) return { ok: false, reason: 'unavailable' };
  try {
    const r = await p.buy({ id, accountId });
    if (r.state === 'done') return { ok: true, purchases: r.purchases ?? [] };
    return { ok: false, reason: r.state === 'cancelled' || r.state === 'owned' ? r.state : 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** 끝내지 않은 결제(서버로 다시 보낼 것) */
export async function playPending(): Promise<PlayPurchaseInfo[]> {
  const p = await load();
  if (!p) return [];
  try { return (await p.pending()).purchases ?? []; } catch { return []; }
}

/** 서버가 다이아를 넣었다고 답한 결제를 끝낸다 */
export async function playConsume(token: string): Promise<boolean> {
  const p = await load();
  if (!p || !token) return false;
  try { return (await p.consume({ token })).ok; } catch { return false; }
}

/** 결제 창 밖에서 끝난 결제(나중에 끝난 대기 결제 등) */
export async function onPlayPurchase(fn: (purchases: PlayPurchaseInfo[]) => void): Promise<void> {
  const p = await load();
  try { await p?.addListener('purchase', (r) => fn(r.purchases ?? [])); } catch { /* 무시 */ }
}

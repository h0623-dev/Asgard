/**
 * Google Play 결제 확인(서버). 다이아 충전(src/shared/wallet.ts)에 쓴다.
 *
 * 앱(안드로이드 PlayBilling 플러그인, Google Play 결제 라이브러리)이 결제를 마치면 Google Play 가 준 구매 정보(JSON 글)와
 * 그 서명을 게임 서버로 보낸다. 서버는 앱의 공개 라이선스 키(Play Console › 수익 창출 설정 › 라이선스)로 서명을 확인한 뒤에만
 * 다이아를 넣는다 → 앱을 고쳐 가짜 결제를 보내도 받지 않는다. 한 결제(구매 토큰)는 한 번만 넣는다(server/store.ts purchases).
 * 공개 키는 비밀이 아니다(서명 확인만 할 수 있다). 카드 번호 같은 결제 정보는 Google 만 가지고, 게임은 받지 않는다.
 *
 * 환경 변수
 *   PLAY_LICENSE_KEY  Play Console 의 'Base64 인코딩 RSA 공개 키'(MIIBIjAN… 한 줄). 없으면 충전을 받지 않는다(앱은 '충전 준비 중')
 *
 * 서명 확인은 표준 Web Crypto(crypto.subtle)로 한다 → Node 서버와 Cloudflare(cloudflare/) 양쪽에서 같은 코드가 돈다.
 * 아직 하지 않은 것: 환불·결제 취소된 결제의 다이아 회수(Voided Purchases API, 서비스 계정이 필요) — docs/02 '재화'
 */

/** 앱 패키지 이름(android/app/build.gradle applicationId) */
export const PLAY_PACKAGE = 'com.steey.dice';

/** 구매 정보(Google Play 의 originalJson 에서 쓰는 것만) */
export interface PlayPurchase {
  orderId: string;
  packageName: string;
  productId: string;
  purchaseTime: number;
  /** 0 결제 끝, 그 밖(4 등)은 아직 결제 중 */
  purchaseState: number;
  purchaseToken: string;
  /** 결제할 때 앱이 넣은 우리 공개 번호(publicId) */
  obfuscatedAccountId: string;
  quantity: number;
}

/** (구매 정보 글, 서명) → 서명이 맞으면 구매 정보, 아니면 null */
export type PlayVerifier = (data: string, signature: string) => Promise<PlayPurchase | null>;

/** 환경 변수의 공개 키(Base64 한 줄). 모양이 틀리면 null */
export function playLicenseKey(env: Record<string, unknown>): string | null {
  const raw = env.PLAY_LICENSE_KEY;
  const key = typeof raw === 'string' ? raw.replace(/\s/g, '') : '';
  return /^MII[A-Za-z0-9+/]{100,2000}={0,2}$/.test(key) ? key : null;
}

/** base64(보통·url 둘 다) → 바이트. 모양이 틀리면 null */
function b64bytes(s: string): Uint8Array<ArrayBuffer> | null {
  const t = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(t)) return null;
  try {
    const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const int = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : d);

/** 구매 정보 글 → PlayPurchase(필요한 칸이 없으면 null). 서명 확인과 따로 쓰지 않는다 */
export function parsePurchase(data: string): PlayPurchase | null {
  let x: Record<string, unknown>;
  try {
    const v = JSON.parse(data) as unknown;
    if (!v || typeof v !== 'object') return null;
    x = v as Record<string, unknown>;
  } catch {
    return null;
  }
  const p: PlayPurchase = {
    orderId: str(x.orderId), packageName: str(x.packageName), productId: str(x.productId),
    purchaseTime: int(x.purchaseTime, 0), purchaseState: int(x.purchaseState, 0), purchaseToken: str(x.purchaseToken),
    obfuscatedAccountId: str(x.obfuscatedAccountId), quantity: Math.min(99, Math.max(1, int(x.quantity, 1))),
  };
  return p.packageName && p.productId && p.purchaseToken ? p : null;
}

export function playVerifier(licenseKey: string): PlayVerifier {
  let key: Promise<CryptoKey | null> | null = null;
  const getKey = () => (key ??= (async () => {
    const der = b64bytes(licenseKey);
    if (!der) return null;
    try {
      return await crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-1' }, false, ['verify']);
    } catch {
      return null;
    }
  })());
  return async (data, signature) => {
    const k = await getKey();
    const sig = b64bytes(signature);
    if (!k || !sig || !data) return null;
    let ok = false;
    try { ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, sig, new TextEncoder().encode(data)); } catch { ok = false; }
    return ok ? parsePurchase(data) : null;
  };
}

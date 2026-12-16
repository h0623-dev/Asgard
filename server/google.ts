/**
 * Google 로그인 확인(서버).
 *
 * 앱(안드로이드 GoogleSignIn 플러그인, Credential Manager)이 받은 Google ID 토큰을 게임 서버로 보낸다.
 * 서버는 Google 의 공개 키(https://www.googleapis.com/oauth2/v3/certs)로 서명을 확인하고, 우리 웹 클라이언트 ID 로
 * 발급된(aud) 아직 유효한 토큰인지 본 뒤 Google 계정 번호(sub) 하나만 꺼낸다.
 * 토큰 안의 이메일·이름·사진 주소는 읽지 않고, 토큰도 저장하지 않는다. 클라이언트 보안 비밀은 쓰지 않는다.
 *
 * 환경 변수
 *   GOOGLE_WEB_CLIENT_ID  Google Cloud 콘솔에서 만든 '웹 애플리케이션' OAuth 클라이언트 ID(…apps.googleusercontent.com).
 *                         앱 빌드에 넣는 값과 같다(docs/03). 없으면 Google 로그인을 받지 않는다(손님 계정만)
 *
 * 서명 확인은 표준 Web Crypto(crypto.subtle)로 한다 → Node 서버와 Cloudflare(cloudflare/) 양쪽에서 같은 코드가 돈다.
 */

/** ID 토큰 → Google 계정 번호(sub). 확인하지 못하면 null */
export type GoogleVerifier = (idToken: string) => Promise<string | null>;

export function googleClientId(env: Record<string, unknown>): string | null {
  const raw = env.GOOGLE_WEB_CLIENT_ID;
  const id = typeof raw === 'string' ? raw.trim() : '';
  return /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) ? id : null;
}

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
/** 기기와 서버 시계가 조금 어긋나도 받는다(초) */
const SKEW = 300;
/** Google 계정 번호 모양(숫자) */
const SUB = /^\d{1,64}$/;

interface Jwk extends JsonWebKey { kid?: string }
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

/** base64url → 바이트. 모양이 틀리면 null */
function b64bytes(part: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[\w-]*$/.test(part)) return null;
  try {
    const bin = atob(part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function b64json(part: string): Record<string, unknown> | null {
  const bytes = b64bytes(part);
  if (!bytes) return null;
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface VerifierOptions {
  fetchImpl?: typeof fetch;
  /** 지금 시각(초). 테스트용 */
  now?: () => number;
  timeoutMs?: number;
}

export function googleVerifier(clientId: string, opts: VerifierOptions = {}): GoogleVerifier {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const timeoutMs = opts.timeoutMs ?? 8000;
  let keys = new Map<string, CryptoKey>();
  let keysUntil = 0;
  let lastFetch = 0;

  /** Google 공개 키. Cache-Control max-age 동안 다시 받지 않는다. 모르는 kid 면 한 번 다시 받는다(키를 바꾼 직후) */
  async function keyFor(kid: string): Promise<CryptoKey | null> {
    const t = now();
    if (keys.has(kid) && t < keysUntil) return keys.get(kid)!;
    if (t - lastFetch < 10 && keys.size) return keys.get(kid) ?? null; // 모르는 kid 로 계속 받게 하지 않는다
    lastFetch = t;
    const res = await fetchImpl(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return keys.get(kid) ?? null;
    const body = (await res.json()) as { keys?: Jwk[] };
    const next = new Map<string, CryptoKey>();
    for (const k of body.keys ?? []) {
      if (typeof k.kid !== 'string' || k.kty !== 'RSA' || typeof k.n !== 'string' || typeof k.e !== 'string') continue;
      try {
        next.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, RSA, false, ['verify']));
      } catch { /* 이상한 키는 건너뜀 */ }
    }
    if (next.size) {
      keys = next;
      const age = /max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '');
      keysUntil = t + Math.min(Number(age?.[1] ?? 3600), 24 * 3600);
    }
    return keys.get(kid) ?? null;
  }

  return async (idToken) => {
    if (typeof idToken !== 'string' || idToken.length > 4000) return null;
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const head = b64json(parts[0]);
    const claims = b64json(parts[1]);
    if (!head || !claims || head.alg !== 'RS256' || typeof head.kid !== 'string') return null;
    const key = await keyFor(head.kid);
    if (!key) return null;
    const sig = b64bytes(parts[2]);
    if (!sig) return null;
    const signed = await crypto.subtle.verify(RSA, key, sig, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)).catch(() => false);
    if (!signed) return null;
    const t = now();
    if (!ISSUERS.has(String(claims.iss))) return null;
    if (claims.aud !== clientId) return null;
    if (typeof claims.exp !== 'number' || claims.exp < t - SKEW) return null;
    if (typeof claims.iat === 'number' && claims.iat > t + SKEW) return null;
    return typeof claims.sub === 'string' && SUB.test(claims.sub) ? claims.sub : null;
  };
}

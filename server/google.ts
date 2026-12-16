/**
 * Google Play 게임즈 로그인 확인(서버).
 *
 * 앱(안드로이드 PlayGames 플러그인)이 로그인한 뒤 받은 "서버용 인증 코드"를 게임 서버로 보낸다.
 * 서버는 그 코드를 Google 에 보내 액세스 토큰으로 바꾸고(oauth2.googleapis.com), 그 토큰이 우리 게임(앱 ID)에
 * 발급된 것인지 확인하면서 플레이어 ID 를 받는다(games.googleapis.com applications.verify).
 * 받는 것은 플레이어 ID 하나뿐이다(이름·이메일·사진은 받지 않는다). 토큰은 확인에만 쓰고 저장하지 않는다.
 *
 * 환경 변수(셋 다 있어야 켜진다. Play Console·Google Cloud 에서 만드는 법은 docs/03)
 *   PLAY_GAMES_APP_ID         Play Console → Play 게임즈 서비스 → 설정의 "프로젝트 ID"(숫자)
 *   GOOGLE_OAUTH_CLIENT_ID    같은 곳에서 만든 "게임 서버" OAuth 클라이언트 ID(…apps.googleusercontent.com)
 *   GOOGLE_OAUTH_CLIENT_SECRET 그 클라이언트의 보안 비밀(비밀번호처럼 다룬다. deploy/.env 에만, git 에 올리지 않음)
 */

/** 인증 코드 → 플레이어 ID. 확인하지 못하면 null */
export type GoogleVerifier = (code: string) => Promise<string | null>;

export interface PlayGamesConfig { appId: string; clientId: string; clientSecret: string }

export function playGamesConfig(env: Record<string, string | undefined> = process.env): PlayGamesConfig | null {
  const appId = env.PLAY_GAMES_APP_ID?.trim() ?? '';
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? '';
  if (!/^\d{6,30}$/.test(appId) || !clientId || !clientSecret) return null;
  return { appId, clientId, clientSecret };
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const verifyUrl = (appId: string) => `https://games.googleapis.com/games/v1/applications/${encodeURIComponent(appId)}/verify`;
/** 플레이어 ID 모양(Google 이 숫자·영문으로 준다). 이상한 값은 받지 않는다 */
const PLAYER_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function playGamesVerifier(cfg: PlayGamesConfig, fetchImpl: typeof fetch = fetch, timeoutMs = 8000): GoogleVerifier {
  return async (code) => {
    if (!code || code.length > 512) return null;
    const tokenRes = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: 'authorization_code', redirect_uri: '',
      }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!tokenRes.ok) return null;
    const tok = (await tokenRes.json()) as { access_token?: unknown };
    if (typeof tok.access_token !== 'string' || !tok.access_token) return null;
    const res = await fetchImpl(verifyUrl(cfg.appId), {
      headers: { authorization: `Bearer ${tok.access_token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { player_id?: unknown };
    return typeof body.player_id === 'string' && PLAYER_ID.test(body.player_id) ? body.player_id : null;
  };
}

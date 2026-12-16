/**
 * 업데이트 묶음 Worker(cloudflare/app.wrangler.jsonc). npm run release:web 이 만든 release/app/
 * (latest.json, bundles/<빌드 번호>.zip)을 그대로 내준다. 게임 Worker 가 /app/* 를 여기로 넘긴다(서비스 바인딩).
 * 게임 Worker 와 나눠 둔 까닭: 업데이트를 내보낼 때마다 게임 방(Durable Object)을 다시 시작하지 않으려고.
 * 바깥 주소는 없다(workers_dev: false) — 게임 Worker 를 거쳐서만 읽는다.
 */
interface AppEnv { ASSETS: Fetcher }

export default {
  fetch(req: Request, env: AppEnv): Promise<Response> {
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<AppEnv>;

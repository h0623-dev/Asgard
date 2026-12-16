import WebSocket from 'ws';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../../src/shared/protocol.ts';

/** 서버 테스트용 앱 하나(WebSocket). 받은 메시지를 쌓아 두고 wait 로 꺼낸다 */
export class Client {
  msgs: ServerMsg[] = [];
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws: WebSocket;
  private opened: Promise<void>;
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.opened = new Promise<void>((r) => this.ws.once('open', () => r()));
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => { if (w.pred(m)) { w.resolve(m); return false; } return true; });
    });
  }
  send(m: ClientMsg | Record<string, unknown>) { this.ws.send(JSON.stringify(m)); }
  wait<T extends ServerMsg['t']>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 6000): Promise<Extract<ServerMsg, { t: T }>> {
    const p = (m: ServerMsg) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>);
    const hit = this.msgs.find(p);
    if (hit) { this.msgs.splice(this.msgs.indexOf(hit), 1); return Promise.resolve(hit as Extract<ServerMsg, { t: T }>); }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), ms);
      this.waiters.push({ pred: p, resolve: (m) => { clearTimeout(timer); this.msgs.splice(this.msgs.indexOf(m), 1); resolve(m as Extract<ServerMsg, { t: T }>); } });
    });
  }
  /** 채팅 줄 기다리기 */
  line(pred: (l: Extract<ServerMsg, { t: 'chat' }>['line']) => boolean) {
    return this.wait('chat', (m) => pred(m.line)).then((m) => m.line);
  }
  async hello(token?: string) {
    await this.opened;
    this.send({ t: 'hello', v: PROTOCOL_VERSION, build: 'test', ...(token ? { token } : {}) });
    return this.wait('welcome');
  }
  /** 지금까지 받은 메시지를 버린다 */
  drain() { this.msgs = []; }
  close() { this.ws.close(); }
}

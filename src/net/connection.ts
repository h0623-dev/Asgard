/**
 * 게임 서버 연결(WebSocket). 끊기면 점점 늦게(최대 15초) 다시 붙고, 붙으면 저장해 둔 토큰으로 hello를 보낸다.
 */
import { BUILD_ID } from '../config.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';

export type NetStatus = 'connecting' | 'online' | 'offline';

const CONNECT_TIMEOUT_MS = 7000;

export class Connection {
  status: NetStatus = 'offline';
  onMessage: (m: ServerMsg) => void = () => {};
  onStatus: (s: NetStatus) => void = () => {};
  private ws: WebSocket | null = null;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private readonly url: string;
  private readonly token: () => string | null;

  constructor(url: string, token: () => string | null) {
    this.url = url;
    this.token = token;
  }

  start(): void {
    this.stopped = false;
    if (!this.ws) this.open();
  }

  /** 다시 연결하지 않고 끊는다(다른 기기에서 접속 등) */
  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setStatus('offline');
  }

  /** 기다리지 않고 바로 다시 연결 */
  reconnectNow(): void {
    this.stopped = false;
    this.retry = 0;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (!this.ws) this.open();
  }

  send(msg: ClientMsg): boolean {
    if (this.status !== 'online' || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private setStatus(s: NetStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.onStatus(s);
  }

  private open(): void {
    this.setStatus('connecting');
    let ws: WebSocket;
    try { ws = new WebSocket(this.url); } catch { this.closed(null); return; }
    this.ws = ws;
    const timeout = setTimeout(() => { if (ws.readyState !== WebSocket.OPEN) ws.close(); }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      clearTimeout(timeout);
      const token = this.token();
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, build: BUILD_ID, ...(token ? { token } : {}) } satisfies ClientMsg));
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg: ServerMsg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.t === 'welcome') { this.retry = 0; this.setStatus('online'); }
      this.onMessage(msg);
    };
    ws.onclose = () => { clearTimeout(timeout); this.closed(ws); };
    ws.onerror = () => {};
  }

  private closed(ws: WebSocket | null): void {
    if (ws && this.ws !== ws) return;
    this.ws = null;
    this.setStatus('offline');
    if (this.stopped || this.retryTimer) return;
    const delay = Math.min(15000, 1000 * 2 ** this.retry++);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; if (!this.stopped && !this.ws) this.open(); }, delay);
  }
}

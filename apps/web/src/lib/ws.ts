'use client';

import type { ClientMessage, ServerMessage } from '@aetherforge/shared';

import { api } from './api';

/**
 * The match socket.
 *
 * Deliberately dumb: it authenticates with a one-shot ticket, forwards typed
 * messages, and reconnects with backoff. It holds no game state — on
 * reconnect it asks the server for a fresh view rather than trying to reconcile
 * a local model, because a client-side model is exactly the thing that can
 * diverge from the authoritative one.
 */
export type ConnectionState =
  'idle' | 'connecting' | 'authenticating' | 'ready' | 'reconnecting' | 'failed';

export interface MatchSocketHandlers {
  onMessage: (message: ServerMessage) => void;
  onStateChange?: (state: ConnectionState) => void;
}

const MAX_BACKOFF_MS = 15_000;

export class MatchSocket {
  private socket: WebSocket | null = null;
  private handlers: MatchSocketHandlers;
  private state: ConnectionState = 'idle';
  private attempt = 0;
  private closedByUs = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly queue: ClientMessage[] = [];

  constructor(handlers: MatchSocketHandlers) {
    this.handlers = handlers;
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.handlers.onStateChange?.(state);
  }

  async connect(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.closedByUs = false;
    this.setState(this.attempt === 0 ? 'connecting' : 'reconnecting');

    let ticket: string;
    try {
      ({ ticket } = await api.post<{ ticket: string }>('/auth/ws-ticket'));
    } catch {
      this.scheduleReconnect();
      return;
    }

    // Same origin as the page, so the Next dev proxy and a production reverse
    // proxy both work without a separate WS host to configure.
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = process.env.NEXT_PUBLIC_WS_URL ?? `${protocol}//${window.location.hostname}:4200`;
    const socket = new WebSocket(`${base}/ws`);
    this.socket = socket;

    socket.onopen = () => {
      this.setState('authenticating');
      socket.send(JSON.stringify({ type: 'AUTH', ticket }));
    };

    socket.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      if (message.type === 'AUTH_OK') {
        this.attempt = 0;
        this.setState('ready');
        this.startPing();
        // Anything the UI tried to send while the socket was down.
        for (const queued of this.queue.splice(0)) this.rawSend(queued);
      }
      this.handlers.onMessage(message);
    };

    socket.onclose = () => {
      this.stopPing();
      this.socket = null;
      if (this.closedByUs) {
        this.setState('idle');
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      // `onclose` always follows, and that is where reconnection is handled.
    };
  }

  private scheduleReconnect(): void {
    if (this.closedByUs) return;
    this.attempt += 1;
    if (this.attempt > 8) {
      this.setState('failed');
      return;
    }
    this.setState('reconnecting');
    // Exponential backoff with jitter, so a server restart does not produce a
    // synchronised stampede from every client at once.
    const delay = Math.min(MAX_BACKOFF_MS, 2 ** this.attempt * 250) * (0.7 + Math.random() * 0.6);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connect(), delay);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => this.send({ type: 'PING' }), 25_000);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private rawSend(message: ClientMessage): void {
    this.socket?.send(JSON.stringify(message));
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN && this.state === 'ready') {
      this.rawSend(message);
      return;
    }
    // Pings are not worth replaying, and a queue of stale ones is noise.
    if (message.type !== 'PING') this.queue.push(message);
    void this.connect();
  }

  close(): void {
    this.closedByUs = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.stopPing();
    this.queue.length = 0;
    this.socket?.close(1000, 'client closed');
    this.socket = null;
    this.setState('idle');
  }
}

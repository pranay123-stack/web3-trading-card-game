import type { Server as HttpServer } from 'node:http';

import type { MatchEvent, MatchState, PlayerSide } from '@aetherforge/engine';
import {
  WS_PROTOCOL_VERSION,
  clientMessageSchema,
  type ClientMessage,
  type MatchOpponentInfo,
  type ServerErrorCode,
  type ServerMessage,
} from '@aetherforge/shared';
import { levelFromXp } from '@aetherforge/shared';
import { WebSocketServer, type WebSocket } from 'ws';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { isAppError } from '../lib/errors.js';
import { randomToken } from '../lib/ids.js';
import { childLogger } from '../logger.js';
import { KEYS, consumeKey, redis } from '../redis.js';
import {
  applyPlayerAction,
  applyTimeout,
  loadState,
  rewardsFor,
  runBotTurn,
  sideOf,
  viewFor,
} from '../services/matchService.js';
import {
  joinQueue,
  leaveQueue,
  queueEntryFor,
  queueSize,
  runMatchmakingTick,
  searchWindowFor,
  type Pairing,
} from '../services/matchmakingService.js';

const log = childLogger({ component: 'ws' });

const TICKET_TTL_SECONDS = 30;

interface Connection {
  readonly id: string;
  readonly socket: WebSocket;
  userId: string | null;
  displayName: string;
  matchId: string | null;
  /** Sliding-window message counter, for per-socket rate limiting. */
  windowStart: number;
  windowCount: number;
  isAlive: boolean;
}

/**
 * The real-time gateway.
 *
 * Three things make this the trust boundary rather than a message relay:
 *
 *   1. **Auth is a single-use ticket, not a token in the URL.** WebSocket URLs
 *      end up in proxy logs and browser history; a 30-second one-shot ticket
 *      that Redis deletes on read does not.
 *   2. **Clients send intent, never state.** A message says "play hand card
 *      h7 at c3"; the engine decides what that means.
 *   3. **Each side receives a redacted view.** The opponent's hand is sent as a
 *      count. A client cannot reveal information it was never given.
 */
export class MatchGateway {
  private readonly wss: WebSocketServer;
  private readonly connections = new Map<string, Connection>();
  private readonly byUser = new Map<string, Set<string>>();
  private readonly turnTimers = new Map<string, NodeJS.Timeout>();
  private matchmakerTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private queueTimer: NodeJS.Timeout | null = null;

  constructor(server: HttpServer) {
    this.wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
    this.wss.on('connection', (socket) => this.onConnection(socket));
    this.startMatchmaker();
    this.startHeartbeat();
    this.startQueueUpdates();
  }

  // -----------------------------------------------------------------------
  // Tickets
  // -----------------------------------------------------------------------

  /** Mints a single-use, short-lived ticket for an authenticated user. */
  static async issueTicket(userId: string): Promise<{ ticket: string; expiresIn: number }> {
    const ticket = randomToken(24);
    await redis().set(KEYS.wsTicket(ticket), userId, 'EX', TICKET_TTL_SECONDS);
    return { ticket, expiresIn: TICKET_TTL_SECONDS };
  }

  // -----------------------------------------------------------------------
  // Connection lifecycle
  // -----------------------------------------------------------------------

  private onConnection(socket: WebSocket): void {
    const connection: Connection = {
      id: randomToken(12),
      socket,
      userId: null,
      displayName: '',
      matchId: null,
      windowStart: Date.now(),
      windowCount: 0,
      isAlive: true,
    };
    this.connections.set(connection.id, connection);

    socket.on('pong', () => {
      connection.isAlive = true;
    });
    socket.on('message', (raw) => {
      void this.onMessage(connection, raw.toString());
    });
    socket.on('close', () => this.onClose(connection));
    socket.on('error', (error) => log.debug({ err: error }, 'socket error'));

    // An unauthenticated socket is not allowed to sit open indefinitely.
    setTimeout(() => {
      if (!connection.userId && socket.readyState === socket.OPEN) {
        this.send(connection, {
          type: 'ERROR',
          code: 'UNAUTHENTICATED',
          message: 'No AUTH message received',
        });
        socket.close(4001, 'unauthenticated');
      }
    }, 10_000).unref();
  }

  private onClose(connection: Connection): void {
    this.connections.delete(connection.id);
    if (connection.userId) {
      const sockets = this.byUser.get(connection.userId);
      sockets?.delete(connection.id);
      if (sockets && sockets.size === 0) {
        this.byUser.delete(connection.userId);
        // Dropping out of the queue on disconnect keeps ghosts out of pairing.
        void leaveQueue(connection.userId).catch(() => undefined);
      }
    }
  }

  private async onMessage(connection: Connection, raw: string): Promise<void> {
    if (!this.checkRate(connection)) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.send(connection, {
        type: 'ERROR',
        code: 'BAD_MESSAGE',
        message: 'Message was not valid JSON',
      });
      return;
    }

    const result = clientMessageSchema.safeParse(parsed);
    if (!result.success) {
      this.send(connection, {
        type: 'ERROR',
        code: 'BAD_MESSAGE',
        message: 'Message failed validation',
      });
      return;
    }
    const message = result.data;

    if (message.type === 'AUTH') {
      await this.handleAuth(connection, message.ticket);
      return;
    }
    if (!connection.userId) {
      this.send(connection, { type: 'ERROR', code: 'UNAUTHENTICATED', message: 'Send AUTH first' });
      return;
    }

    try {
      await this.route(connection, message);
    } catch (error) {
      const code: ServerErrorCode = isAppError(error)
        ? (error.code as ServerErrorCode)
        : 'INTERNAL';
      const detail = isAppError(error) ? error.message : 'Something went wrong';
      if (!isAppError(error)) {
        log.error(
          { err: error, type: message.type, userId: connection.userId },
          'ws handler failed',
        );
      }
      this.send(connection, { type: 'ERROR', code, message: detail });
    }
  }

  /**
   * Per-socket rate limit. A client that exceeds it is disconnected rather than
   * throttled: a well-behaved client never comes close, so exceeding it means
   * either a bug or an attempt to flood the match loop.
   */
  private checkRate(connection: Connection): boolean {
    const now = Date.now();
    if (now - connection.windowStart >= 1000) {
      connection.windowStart = now;
      connection.windowCount = 0;
    }
    connection.windowCount += 1;
    if (connection.windowCount > env().WS_MESSAGE_RATE) {
      this.send(connection, { type: 'ERROR', code: 'RATE_LIMITED', message: 'Too many messages' });
      connection.socket.close(4029, 'rate limited');
      return false;
    }
    return true;
  }

  private async handleAuth(connection: Connection, ticket: string): Promise<void> {
    const userId = await consumeKey(KEYS.wsTicket(ticket));
    if (!userId) {
      this.send(connection, {
        type: 'ERROR',
        code: 'UNAUTHENTICATED',
        message: 'Ticket is invalid or expired',
      });
      connection.socket.close(4001, 'bad ticket');
      return;
    }

    const user = await prisma().user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    connection.userId = userId;
    connection.displayName = user?.displayName ?? 'Player';

    let sockets = this.byUser.get(userId);
    if (!sockets) {
      sockets = new Set();
      this.byUser.set(userId, sockets);
    }
    sockets.add(connection.id);

    this.send(connection, {
      type: 'AUTH_OK',
      userId,
      displayName: connection.displayName,
      protocolVersion: WS_PROTOCOL_VERSION,
    });

    // Reconnecting mid-match drops the player straight back into it.
    const activeMatchId = await redis().get(KEYS.userMatch(userId));
    if (activeMatchId) await this.attachToMatch(connection, activeMatchId);
  }

  private async route(connection: Connection, message: ClientMessage): Promise<void> {
    const userId = connection.userId;
    if (!userId) return;

    switch (message.type) {
      case 'PING':
        this.send(connection, { type: 'PONG', time: Date.now() });
        return;

      case 'QUEUE_JOIN': {
        const entry = await joinQueue(userId, message.mode, message.deckId);
        this.send(connection, { type: 'QUEUE_JOINED', mode: entry.mode, queuedAt: entry.queuedAt });
        return;
      }

      case 'QUEUE_LEAVE':
        await leaveQueue(userId);
        this.send(connection, { type: 'QUEUE_LEFT' });
        return;

      case 'JOIN_MATCH':
        await this.attachToMatch(connection, message.matchId);
        return;

      case 'REQUEST_STATE': {
        const state = await loadState(message.matchId);
        if (!state) {
          this.send(connection, {
            type: 'ERROR',
            code: 'MATCH_NOT_FOUND',
            message: 'That match is over or unknown',
          });
          return;
        }
        const side = sideOf(state, userId);
        if (side === null) {
          this.send(connection, {
            type: 'ERROR',
            code: 'NOT_IN_MATCH',
            message: 'You are not in that match',
          });
          return;
        }
        this.send(connection, {
          type: 'MATCH_STATE',
          matchId: state.matchId,
          view: viewFor(state, side),
          events: [],
        });
        return;
      }

      case 'ACTION': {
        const result = await applyPlayerAction(
          message.matchId,
          userId,
          message.sequence,
          message.action,
        );
        await this.broadcastState(result.state, result.events);
        if (result.finished) {
          await this.announceEnd(result.state);
        } else {
          this.scheduleTurnTimer(result.state);
          await this.maybeRunBot(result.state);
        }
        return;
      }

      default:
        this.send(connection, {
          type: 'ERROR',
          code: 'BAD_MESSAGE',
          message: 'Unsupported message',
        });
    }
  }

  private async attachToMatch(connection: Connection, matchId: string): Promise<void> {
    const state = await loadState(matchId);
    if (!state || !connection.userId) {
      this.send(connection, {
        type: 'ERROR',
        code: 'MATCH_NOT_FOUND',
        message: 'That match is over or unknown',
      });
      return;
    }
    const side = sideOf(state, connection.userId);
    if (side === null) {
      this.send(connection, {
        type: 'ERROR',
        code: 'NOT_IN_MATCH',
        message: 'You are not in that match',
      });
      return;
    }

    connection.matchId = matchId;
    const opponent = await this.opponentInfo(state, side);
    this.send(connection, {
      type: 'MATCH_FOUND',
      matchId,
      side,
      opponent,
      mode: 'CASUAL',
    });
    this.send(connection, { type: 'MATCH_STATE', matchId, view: viewFor(state, side), events: [] });
    this.scheduleTurnTimer(state);
    await this.maybeRunBot(state);
  }

  // -----------------------------------------------------------------------
  // Broadcasting
  // -----------------------------------------------------------------------

  private async broadcastState(state: MatchState, events: readonly MatchEvent[]): Promise<void> {
    for (const side of [0, 1] as const) {
      const userId = state.players[side].userId;
      const view = viewFor(state, side);
      this.sendToUser(userId, {
        type: 'MATCH_STATE',
        matchId: state.matchId,
        view,
        // Events are shared: they describe public actions. Anything private
        // (a card drawn) is already redacted inside the view, and the event's
        // own payload only names what both players could see happen.
        events: this.redactEvents(events, side),
      });
    }
  }

  /**
   * Removes information from the event stream that the receiving side is not
   * entitled to. Currently that is exactly one thing: which card an opponent
   * drew.
   */
  private redactEvents(events: readonly MatchEvent[], side: PlayerSide): unknown[] {
    return events.map((event) => {
      if (event.type === 'CARD_DRAWN' && event.side !== side) {
        return { type: 'CARD_DRAWN', side: event.side, instanceId: event.instanceId, cardId: 0 };
      }
      return event;
    });
  }

  private async announceEnd(state: MatchState): Promise<void> {
    this.clearTurnTimer(state.matchId);
    for (const side of [0, 1] as const) {
      const userId = state.players[side].userId;
      this.sendToUser(userId, {
        type: 'MATCH_ENDED',
        matchId: state.matchId,
        outcome: state.outcome,
        rewards: rewardsFor(state.matchId, userId),
      });
    }
  }

  private async opponentInfo(state: MatchState, side: PlayerSide): Promise<MatchOpponentInfo> {
    const opponentSide = side === 0 ? 1 : 0;
    const userId = state.players[opponentSide].userId;
    const user = await prisma().user.findUnique({
      where: { id: userId },
      select: {
        displayName: true,
        isBot: true,
        xp: true,
        stats: { select: { rating: true } },
        wallets: { where: { isPrimary: true }, select: { address: true }, take: 1 },
      },
    });
    return {
      userId,
      displayName: user?.displayName ?? state.players[opponentSide].displayName,
      address: user?.wallets[0]?.address ?? null,
      rating: user?.stats?.rating ?? 1000,
      level: levelFromXp(user?.xp ?? 0).level,
      isBot: user?.isBot ?? false,
    };
  }

  private send(connection: Connection, message: ServerMessage): void {
    if (connection.socket.readyState !== connection.socket.OPEN) return;
    connection.socket.send(JSON.stringify(message));
  }

  private sendToUser(userId: string, message: ServerMessage): void {
    const sockets = this.byUser.get(userId);
    if (!sockets) return;
    const payload = JSON.stringify(message);
    for (const id of sockets) {
      const connection = this.connections.get(id);
      if (connection && connection.socket.readyState === connection.socket.OPEN) {
        connection.socket.send(payload);
      }
    }
  }

  // -----------------------------------------------------------------------
  // Turn timers
  // -----------------------------------------------------------------------

  /**
   * The turn clock lives here, not in the browser. The client's countdown is
   * cosmetic; this is what actually ends a turn, so a player who closes their
   * laptop cannot stall the match forever.
   */
  private scheduleTurnTimer(state: MatchState): void {
    this.clearTurnTimer(state.matchId);
    if (state.status !== 'ACTIVE') return;

    const seconds = env().TURN_TIMER_SECONDS;
    const activeSide = state.activePlayer;
    const deadline = Date.now() + seconds * 1000;

    for (const side of [0, 1] as const) {
      this.sendToUser(state.players[side].userId, {
        type: 'TURN_TIMER',
        matchId: state.matchId,
        activeSide,
        deadline,
      });
    }

    const timer = setTimeout(() => {
      void this.onTurnTimeout(state.matchId, activeSide);
    }, seconds * 1000);
    timer.unref();
    this.turnTimers.set(state.matchId, timer);
  }

  private clearTurnTimer(matchId: string): void {
    const timer = this.turnTimers.get(matchId);
    if (timer) {
      clearTimeout(timer);
      this.turnTimers.delete(matchId);
    }
  }

  private async onTurnTimeout(matchId: string, side: PlayerSide): Promise<void> {
    try {
      const result = await applyTimeout(matchId, side);
      if (!result) return;
      await this.broadcastState(result.state, result.events);
      if (result.finished) await this.announceEnd(result.state);
      else {
        this.scheduleTurnTimer(result.state);
        await this.maybeRunBot(result.state);
      }
    } catch (error) {
      log.error({ err: error, matchId }, 'turn timeout failed');
    }
  }

  // -----------------------------------------------------------------------
  // Bot
  // -----------------------------------------------------------------------

  /**
   * Runs the practice bot if it is its turn.
   *
   * A short delay before it acts is not decoration: an opponent that responds
   * in under a millisecond reads as a bug, and the player cannot see what
   * happened.
   */
  private async maybeRunBot(state: MatchState): Promise<void> {
    if (state.status === 'ENDED') return;
    const botSide = await this.findBotSide(state);
    if (botSide === null) return;

    const shouldAct =
      state.status === 'MULLIGAN'
        ? !state.players[botSide].mulliganDone
        : state.activePlayer === botSide;
    if (!shouldAct) return;

    const matchId = state.matchId;
    const botUserId = state.players[botSide].userId;
    setTimeout(() => {
      void (async () => {
        try {
          const results = await runBotTurn(matchId, botUserId);
          for (const result of results) {
            await this.broadcastState(result.state, result.events);
          }
          const last = results.at(-1);
          if (!last) return;
          if (last.finished) await this.announceEnd(last.state);
          else this.scheduleTurnTimer(last.state);
        } catch (error) {
          log.error({ err: error, matchId }, 'bot turn failed');
        }
      })();
    }, 900).unref();
  }

  private readonly botSideCache = new Map<string, PlayerSide | null>();

  private async findBotSide(state: MatchState): Promise<PlayerSide | null> {
    const cached = this.botSideCache.get(state.matchId);
    if (cached !== undefined) return cached;

    const users = await prisma().user.findMany({
      where: { id: { in: [state.players[0].userId, state.players[1].userId] } },
      select: { id: true, isBot: true },
    });
    const botUser = users.find((user) => user.isBot);
    const side: PlayerSide | null = botUser
      ? botUser.id === state.players[0].userId
        ? 0
        : 1
      : null;
    this.botSideCache.set(state.matchId, side);
    return side;
  }

  // -----------------------------------------------------------------------
  // Background loops
  // -----------------------------------------------------------------------

  private startMatchmaker(): void {
    const tick = async (): Promise<void> => {
      try {
        const pairings = await runMatchmakingTick();
        for (const pairing of pairings) await this.announcePairing(pairing);
      } catch (error) {
        log.error({ err: error }, 'matchmaking tick failed');
      }
    };
    this.matchmakerTimer = setInterval(() => void tick(), env().MATCHMAKER_TICK_MS);
    this.matchmakerTimer.unref();
  }

  private async announcePairing(pairing: Pairing): Promise<void> {
    const { state } = pairing.match;
    for (const side of [0, 1] as const) {
      const userId = state.players[side].userId;
      const opponent = await this.opponentInfo(state, side);
      this.sendToUser(userId, {
        type: 'MATCH_FOUND',
        matchId: state.matchId,
        side,
        opponent,
        mode: pairing.mode,
      });
      this.sendToUser(userId, {
        type: 'MATCH_STATE',
        matchId: state.matchId,
        view: viewFor(state, side),
        events: this.redactEvents(pairing.match.events, side),
      });
    }
    this.scheduleTurnTimer(state);
    await this.maybeRunBot(state);
  }

  /** Keeps queued players informed instead of leaving them watching a spinner. */
  private startQueueUpdates(): void {
    const tick = async (): Promise<void> => {
      const now = Date.now();
      for (const [userId] of this.byUser) {
        const entry = await queueEntryFor(userId).catch(() => null);
        if (!entry) continue;
        const waitingMs = now - entry.queuedAt;
        this.sendToUser(userId, {
          type: 'QUEUE_UPDATE',
          mode: entry.mode,
          waitingMs,
          searchWindow: searchWindowFor(waitingMs),
          playersInQueue: await queueSize(entry.mode).catch(() => 0),
        });
      }
    };
    this.queueTimer = setInterval(() => void tick(), 2_000);
    this.queueTimer.unref();
  }

  /** Drops sockets that stopped answering, so timers and rooms do not leak. */
  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      for (const connection of this.connections.values()) {
        if (!connection.isAlive) {
          connection.socket.terminate();
          continue;
        }
        connection.isAlive = false;
        try {
          connection.socket.ping();
        } catch {
          connection.socket.terminate();
        }
      }
    }, 30_000);
    this.heartbeatTimer.unref();
  }

  async close(): Promise<void> {
    if (this.matchmakerTimer) clearInterval(this.matchmakerTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.queueTimer) clearInterval(this.queueTimer);
    for (const timer of this.turnTimers.values()) clearTimeout(timer);
    this.turnTimers.clear();
    for (const connection of this.connections.values())
      connection.socket.close(1001, 'server shutting down');
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }

  get connectionCount(): number {
    return this.connections.size;
  }
}

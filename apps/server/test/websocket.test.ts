import { STARTER_DECKS } from '@aetherforge/cards';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import type { App } from '../src/app.js';
import { prisma } from '../src/db/client.js';
import { MatchGateway } from '../src/ws/gateway.js';
import {
  authHeaders,
  closeTestApp,
  grantCards,
  resetPlayerData,
  signIn,
  TEST_KEYS,
  testApp,
  type TestPlayer,
} from './helpers.js';

let app: App;
let gateway: MatchGateway;
let port: number;
let player: TestPlayer;
let deckId: string;
const sockets: WebSocket[] = [];

const starter = STARTER_DECKS[0];
if (!starter) throw new Error('no starter deck fixture');
const legalCards = starter.cards.map((entry) => ({ cardId: entry.cardId, count: entry.count }));

beforeAll(async () => {
  app = await testApp();
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  port = typeof address === 'object' && address ? address.port : 0;
  gateway = new MatchGateway(app.server);
});

afterAll(async () => {
  await gateway.close();
  await closeTestApp();
  await prisma().$disconnect();
});

beforeEach(async () => {
  await resetPlayerData();
  player = await signIn(app, TEST_KEYS.alice);
  await grantCards(player.userId, legalCards);
  const created = await app.inject({
    method: 'POST',
    url: '/api/decks',
    headers: authHeaders(player),
    payload: { name: 'Ember', cards: legalCards },
  });
  deckId = created.json().deck.id;
});

afterEach(() => {
  for (const socket of sockets.splice(0)) {
    if (socket.readyState === socket.OPEN) socket.close();
  }
});

interface ServerFrame {
  type: string;
  [key: string]: unknown;
}

/** A socket wrapper that queues frames so a test can await the one it wants. */
function connect(): {
  socket: WebSocket;
  next: (type: string, timeoutMs?: number) => Promise<ServerFrame>;
} {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  sockets.push(socket);
  const received: ServerFrame[] = [];
  const waiters: { type: string; resolve: (frame: ServerFrame) => void }[] = [];

  socket.on('message', (raw) => {
    const frame = JSON.parse(raw.toString()) as ServerFrame;
    const index = waiters.findIndex((waiter) => waiter.type === frame.type);
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      waiter?.resolve(frame);
    } else {
      received.push(frame);
    }
  });

  const next = (type: string, timeoutMs = 8000): Promise<ServerFrame> => {
    const index = received.findIndex((frame) => frame.type === type);
    if (index >= 0) {
      const [frame] = received.splice(index, 1);
      return Promise.resolve(frame as ServerFrame);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${type}`)), timeoutMs);
      waiters.push({
        type,
        resolve: (frame) => {
          clearTimeout(timer);
          resolve(frame);
        },
      });
    });
  };

  return { socket, next };
}

async function open(socket: WebSocket): Promise<void> {
  if (socket.readyState === socket.OPEN) return;
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
}

async function ticketFor(target: TestPlayer): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/ws-ticket',
    headers: authHeaders(target),
  });
  return (response.json() as { ticket: string }).ticket;
}

describe('websocket authentication', () => {
  it('accepts a valid ticket', async () => {
    const { socket, next } = connect();
    await open(socket);
    socket.send(JSON.stringify({ type: 'AUTH', ticket: await ticketFor(player) }));
    const frame = await next('AUTH_OK');
    expect(frame.userId).toBe(player.userId);
    expect(frame.protocolVersion).toBe(1);
  });

  it('refuses an unknown ticket', async () => {
    const { socket, next } = connect();
    await open(socket);
    socket.send(JSON.stringify({ type: 'AUTH', ticket: 'not-a-real-ticket-value' }));
    const frame = await next('ERROR');
    expect(frame.code).toBe('UNAUTHENTICATED');
  });

  /** A ticket is one-shot: capturing it from a log buys nothing after first use. */
  it('refuses to reuse a ticket', async () => {
    const ticket = await ticketFor(player);

    const first = connect();
    await open(first.socket);
    first.socket.send(JSON.stringify({ type: 'AUTH', ticket }));
    await first.next('AUTH_OK');

    const second = connect();
    await open(second.socket);
    second.socket.send(JSON.stringify({ type: 'AUTH', ticket }));
    const frame = await second.next('ERROR');
    expect(frame.code).toBe('UNAUTHENTICATED');
  });

  it('refuses every other message before AUTH', async () => {
    const { socket, next } = connect();
    await open(socket);
    socket.send(JSON.stringify({ type: 'QUEUE_LEAVE' }));
    const frame = await next('ERROR');
    expect(frame.code).toBe('UNAUTHENTICATED');
  });

  it('rejects malformed frames without dropping the connection', async () => {
    const { socket, next } = connect();
    await open(socket);
    socket.send('this is not json');
    expect((await next('ERROR')).code).toBe('BAD_MESSAGE');

    socket.send(JSON.stringify({ type: 'ACTION', matchId: 'x' }));
    expect((await next('ERROR')).code).toBe('BAD_MESSAGE');

    // Still usable afterwards.
    socket.send(JSON.stringify({ type: 'AUTH', ticket: await ticketFor(player) }));
    expect((await next('AUTH_OK')).userId).toBe(player.userId);
  });
});

describe('gameplay over the socket', () => {
  async function authenticated(target = player) {
    const connection = connect();
    await open(connection.socket);
    connection.socket.send(JSON.stringify({ type: 'AUTH', ticket: await ticketFor(target) }));
    await connection.next('AUTH_OK');
    return connection;
  }

  it('queues, matches against the bot, and streams state', async () => {
    const { socket, next } = await authenticated();
    socket.send(JSON.stringify({ type: 'QUEUE_JOIN', mode: 'CASUAL', deckId }));
    await next('QUEUE_JOINED');

    const found = await next('MATCH_FOUND', 15_000);
    expect(found.matchId).toBeTruthy();
    expect((found.opponent as { isBot: boolean }).isBot).toBe(true);

    const state = await next('MATCH_STATE', 15_000);
    const view = state.view as {
      you: { hand: unknown[] };
      opponent: { hand: unknown[]; handCount: number };
    };
    expect(view.you.hand.length).toBeGreaterThan(0);
    expect(view.opponent.handCount).toBeGreaterThan(0);
  });

  /** The fog-of-war guarantee: the opponent's cards are never on the wire. */
  it('never sends the opponent hand contents', async () => {
    const { socket, next } = await authenticated();
    socket.send(JSON.stringify({ type: 'QUEUE_JOIN', mode: 'CASUAL', deckId }));
    await next('MATCH_FOUND', 15_000);
    const state = await next('MATCH_STATE', 15_000);

    const view = state.view as {
      opponent: { hand: { cardId?: number }[]; deckCount: number };
    };
    expect(view.opponent.hand.length).toBeGreaterThan(0);
    for (const card of view.opponent.hand) {
      expect(card.cardId).toBeUndefined();
    }
    expect(JSON.stringify(state.view)).not.toContain('"deck"');
  });

  it('rejects an action with the wrong sequence number', async () => {
    const { socket, next } = await authenticated();
    socket.send(JSON.stringify({ type: 'QUEUE_JOIN', mode: 'CASUAL', deckId }));
    const found = await next('MATCH_FOUND', 15_000);
    await next('MATCH_STATE', 15_000);

    socket.send(
      JSON.stringify({
        type: 'ACTION',
        matchId: found.matchId,
        sequence: 4242,
        action: { type: 'MULLIGAN', replace: [] },
      }),
    );
    const error = await next('ERROR', 10_000);
    expect(error.code).toBe('SEQUENCE_MISMATCH');
  });

  it('refuses to act in a match the player is not in', async () => {
    const { socket, next } = await authenticated();
    socket.send(
      JSON.stringify({
        type: 'ACTION',
        matchId: 'some-other-match',
        sequence: 0,
        action: { type: 'END_TURN' },
      }),
    );
    const error = await next('ERROR', 10_000);
    expect(['NOT_FOUND', 'MATCH_NOT_FOUND', 'FORBIDDEN']).toContain(error.code);
  });

  it('reattaches a reconnecting player to their live match', async () => {
    const first = await authenticated();
    first.socket.send(JSON.stringify({ type: 'QUEUE_JOIN', mode: 'CASUAL', deckId }));
    const found = await first.next('MATCH_FOUND', 15_000);
    first.socket.close();

    // A fresh socket authenticates and is dropped straight back into the match.
    const second = await authenticated();
    const rejoined = await second.next('MATCH_FOUND', 15_000);
    expect(rejoined.matchId).toBe(found.matchId);
  });

  it('answers a ping', async () => {
    const { socket, next } = await authenticated();
    socket.send(JSON.stringify({ type: 'PING' }));
    expect((await next('PONG')).time).toBeGreaterThan(0);
  });

  it('leaves the queue on request', async () => {
    const { socket, next } = await authenticated();
    socket.send(JSON.stringify({ type: 'QUEUE_JOIN', mode: 'RANKED', deckId }));
    await next('QUEUE_JOINED');
    socket.send(JSON.stringify({ type: 'QUEUE_LEAVE' }));
    await next('QUEUE_LEFT');
  });
});

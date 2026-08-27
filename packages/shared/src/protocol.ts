import { z } from 'zod';

/**
 * The WebSocket wire protocol.
 *
 * Every inbound message is parsed with these schemas before anything else looks
 * at it, so a malformed or hostile payload is rejected at the edge rather than
 * somewhere deep in the match loop. The schemas are shared with the client, so
 * the two ends cannot drift.
 */

export const WS_PROTOCOL_VERSION = 1;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

const entityRef = z.string().min(1).max(64);
const playerSide = z.union([z.literal(0), z.literal(1)]);

/**
 * A gameplay action, as the client is allowed to express it.
 *
 * Note what is absent: no `side`. The server fills that in from the
 * authenticated session, so a client cannot act on its opponent's behalf by
 * setting a field.
 */
export const clientActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('MULLIGAN'),
    replace: z.array(z.string().min(1).max(64)).max(10),
  }),
  z.object({
    type: z.literal('PLAY_CARD'),
    handInstanceId: z.string().min(1).max(64),
    target: entityRef.optional(),
    boardIndex: z.number().int().min(0).max(6).optional(),
  }),
  z.object({
    type: z.literal('ATTACK'),
    attackerInstanceId: z.string().min(1).max(64),
    target: entityRef,
  }),
  z.object({ type: z.literal('END_TURN') }),
  z.object({ type: z.literal('CONCEDE') }),
]);
export type ClientAction = z.infer<typeof clientActionSchema>;

export const queueModeSchema = z.enum(['CASUAL', 'RANKED']);
export type QueueMode = z.infer<typeof queueModeSchema>;

// ---------------------------------------------------------------------------
// Client -> server
// ---------------------------------------------------------------------------

export const clientMessageSchema = z.discriminatedUnion('type', [
  /** Must be the first message on a socket. Everything else is refused until it succeeds. */
  z.object({ type: z.literal('AUTH'), ticket: z.string().min(8).max(256) }),
  z.object({
    type: z.literal('QUEUE_JOIN'),
    mode: queueModeSchema,
    deckId: z.string().min(1).max(64),
  }),
  z.object({ type: z.literal('QUEUE_LEAVE') }),
  z.object({ type: z.literal('JOIN_MATCH'), matchId: z.string().min(1).max(64) }),
  /**
   * `sequence` is the client's view of how many actions have been applied. The
   * server rejects anything that is not exactly the next one, which makes
   * duplicate sends, reordered sends and replayed captures all fail closed.
   */
  z.object({
    type: z.literal('ACTION'),
    matchId: z.string().min(1).max(64),
    sequence: z.number().int().min(0).max(100_000),
    action: clientActionSchema,
  }),
  z.object({ type: z.literal('REQUEST_STATE'), matchId: z.string().min(1).max(64) }),
  z.object({ type: z.literal('PING') }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---------------------------------------------------------------------------
// Server -> client
// ---------------------------------------------------------------------------

export type ServerErrorCode =
  | 'UNAUTHENTICATED'
  | 'BAD_MESSAGE'
  | 'RATE_LIMITED'
  | 'NOT_IN_MATCH'
  | 'MATCH_NOT_FOUND'
  | 'DECK_INVALID'
  | 'ALREADY_QUEUED'
  | 'ALREADY_IN_MATCH'
  | 'SEQUENCE_MISMATCH'
  | 'ACTION_REJECTED'
  | 'INTERNAL';

export interface MatchOpponentInfo {
  readonly userId: string;
  readonly displayName: string;
  readonly address: string | null;
  readonly rating: number;
  readonly level: number;
  readonly isBot: boolean;
}

export interface MatchRewardSummary {
  readonly xpGained: number;
  readonly shardsGained: number;
  readonly ratingBefore: number;
  readonly ratingAfter: number;
  readonly ratingDelta: number;
  readonly levelBefore: number;
  readonly levelAfter: number;
  readonly questsCompleted: readonly string[];
  readonly achievementsUnlocked: readonly string[];
}

/**
 * Server messages are plain TypeScript types rather than zod schemas: the
 * server is the only producer, so validating its own output on the way out
 * would cost time and prove nothing.
 */
export type ServerMessage =
  | { type: 'AUTH_OK'; userId: string; displayName: string; protocolVersion: number }
  | { type: 'ERROR'; code: ServerErrorCode; message: string; sequence?: number }
  | { type: 'QUEUE_JOINED'; mode: QueueMode; queuedAt: number }
  | {
      type: 'QUEUE_UPDATE';
      mode: QueueMode;
      waitingMs: number;
      searchWindow: number;
      playersInQueue: number;
    }
  | { type: 'QUEUE_LEFT' }
  | {
      type: 'MATCH_FOUND';
      matchId: string;
      side: 0 | 1;
      opponent: MatchOpponentInfo;
      mode: QueueMode;
    }
  | { type: 'MATCH_STATE'; matchId: string; view: unknown; events: readonly unknown[] }
  | { type: 'TURN_TIMER'; matchId: string; activeSide: 0 | 1; deadline: number }
  | { type: 'MATCH_ENDED'; matchId: string; outcome: unknown; rewards: MatchRewardSummary | null }
  | { type: 'PONG'; time: number };

export function isClientMessage(value: unknown): value is ClientMessage {
  return clientMessageSchema.safeParse(value).success;
}

export { playerSide as playerSideSchema };

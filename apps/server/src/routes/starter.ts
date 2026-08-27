import { claimStarterSchema } from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import { prisma } from '../db/client.js';
import { AppError } from '../lib/errors.js';
import { issueStarterVoucher, voucherSignerAddress } from '../services/voucherService.js';
import { primaryAddressOf } from '../services/userService.js';
import { requireAuth, userIdOf } from './context.js';

export async function starterRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Returns a signed voucher the player submits themselves.
   *
   * The server does not mint. It signs a permission slip; the player pays the
   * gas and the contract enforces every constraint. That keeps the backend out
   * of the business of holding funds and sending transactions.
   */
  app.post('/api/starter/claim', { preHandler: requireAuth }, async (request) => {
    const { deckKey } = claimStarterSchema.parse(request.body);
    const userId = userIdOf(request);
    const address = await primaryAddressOf(userId);
    if (!address) throw AppError.badRequest('NO_WALLET', 'Connect a wallet before claiming');
    const voucher = await issueStarterVoucher(userId, address, deckKey);
    return { voucher };
  });

  app.get('/api/starter/status', { preHandler: requireAuth }, async (request) => {
    const userId = userIdOf(request);
    const [user, voucher] = await Promise.all([
      prisma().user.findUnique({
        where: { id: userId },
        select: { hasClaimedStarter: true, starterDeckKey: true },
      }),
      prisma().starterVoucher.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { redeemedAt: true, deadline: true, nonce: true },
      }),
    ]);
    return {
      claimed: user?.hasClaimedStarter ?? false,
      deckKey: user?.starterDeckKey ?? null,
      redeemed: voucher?.redeemedAt !== null && voucher?.redeemedAt !== undefined,
      voucherExpiresAt: voucher?.deadline?.toISOString() ?? null,
      signerAddress: voucherSignerAddress(),
    };
  });
}

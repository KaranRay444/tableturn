import { Router } from 'express';
import { z } from 'zod';
import { paymentsConfigured, type Config } from '../config';
import { asyncHandler, badRequest, conflict, notFound } from '../errors';
import { createRazorpayOrder } from '../payments/razorpay';
import type { Realtime } from '../realtime/socket';
import { ipAndParam, rateLimit } from '../middleware/rateLimit';
import type { Store } from '../store/store';

const placeOrderSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
        note: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(50),
});

/**
 * Guest routes are authorised by the table QR token alone — no signup, the
 * way table ordering has to work. The token is unguessable (128-bit random)
 * and only ever exposes that one table's session.
 */
export function guestRouter(store: Store, config: Config, realtime: Realtime): Router {
  const router = Router();

  async function resolveTable(qrToken: string) {
    const table = await store.getTableByQrToken(qrToken);
    if (!table) throw notFound('Table');
    return table;
  }

  // Menu + current session for the scanned table.
  router.get(
    '/:qrToken',
    rateLimit({ windowMs: 60_000, max: 120, keyFn: ipAndParam('qrToken') }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const [restaurant, menu, session] = await Promise.all([
        store.getRestaurant(table.restaurantId),
        store.listMenu(table.restaurantId),
        store.getOpenSession(table.id),
      ]);
      const orders = session ? await store.listOrdersBySession(session.id) : [];
      const bill = session ? await store.getBillBySession(session.id) : null;
      res.json({
        restaurant: restaurant ? { id: restaurant.id, name: restaurant.name } : null,
        table: { id: table.id, label: table.label },
        menu: menu.filter((m) => m.isAvailable),
        session,
        orders,
        bill,
        // Lets the guest page show "pay online" vs "pay at counter" without
        // probing the payment endpoint first.
        paymentsEnabled: paymentsConfigured(config),
      });
    }),
  );

  router.post(
    '/:qrToken/orders',
    rateLimit({
      windowMs: 5 * 60_000,
      max: 30,
      keyFn: ipAndParam('qrToken'),
      message: 'Too many orders from this table. Please wait a moment or ask the staff.',
    }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const body = placeOrderSchema.parse(req.body);

      // Prices and names come from the menu, never from the client.
      const items = [];
      for (const line of body.items) {
        const menuItem = await store.getMenuItem(line.menuItemId);
        if (!menuItem || menuItem.restaurantId !== table.restaurantId) {
          throw badRequest(`Unknown menu item: ${line.menuItemId}`);
        }
        if (!menuItem.isAvailable) throw conflict(`${menuItem.name} is not available right now`);
        items.push({
          menuItemId: menuItem.id,
          name: menuItem.name,
          pricePaise: menuItem.pricePaise,
          quantity: line.quantity,
          note: line.note ?? null,
        });
      }

      let result;
      try {
        result = await store.placeGuestOrder(table, items);
      } catch (err) {
        if ((err as { code?: string }).code === 'SESSION_BILLED') {
          throw conflict('This table has a bill pending payment. Please ask the cashier.');
        }
        throw err;
      }

      realtime.emitToRestaurant(table.restaurantId, 'order:created', result.order);
      realtime.emitToTable(table.id, 'order:created', result.order);
      res.status(201).json(result);
    }),
  );

  /**
   * Start online payment for this table's bill. Creates a Razorpay order
   * for the guest checkout; the bill is still marked paid only by the
   * verified webhook, never by anything the browser reports.
   */
  router.post(
    '/:qrToken/bill/payment-order',
    rateLimit({ windowMs: 5 * 60_000, max: 10, keyFn: ipAndParam('qrToken') }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const session = await store.getOpenSession(table.id);
      const bill = session ? await store.getBillBySession(session.id) : null;
      if (!bill) throw notFound('Bill');
      if (bill.status === 'paid') throw conflict('Bill is already paid');

      const razorpayOrder = await createRazorpayOrder(config, bill.totalPaise, bill.id);
      const updated = await store.attachRazorpayOrder(bill.id, razorpayOrder.id);
      res.json({
        bill: updated,
        razorpay: {
          orderId: razorpayOrder.id,
          amount: razorpayOrder.amount,
          currency: razorpayOrder.currency,
          keyId: config.razorpay.keyId,
        },
      });
    }),
  );

  return router;
}

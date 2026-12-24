import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { verifyStaffToken } from '../auth/auth';
import type { Config } from '../config';
import type { Store } from '../store/store';

/**
 * Real-time rooms:
 *  - `restaurant:<id>` — staff dashboards (kitchen KOT board, waiter, cashier)
 *  - `table:<id>` — guests who scanned that table's QR code
 *
 * Staff authenticate with their JWT; guests with the table QR token. Events:
 * order:created, order:updated, bill:created, bill:paid.
 */
export interface Realtime {
  io: Server;
  emitToRestaurant(restaurantId: string, event: string, payload: unknown): void;
  emitToTable(tableId: string, event: string, payload: unknown): void;
}

export function attachRealtime(server: HttpServer, config: Config, store: Store): Realtime {
  const io = new Server(server, { cors: { origin: true } });

  io.on('connection', async (socket) => {
    const { token, qrToken } = socket.handshake.auth as {
      token?: string;
      qrToken?: string;
    };
    try {
      if (token) {
        const staff = verifyStaffToken(config, token);
        await socket.join(`restaurant:${staff.restaurantId}`);
        socket.emit('connected', { room: `restaurant:${staff.restaurantId}` });
      } else if (qrToken) {
        const table = await store.getTableByQrToken(qrToken);
        if (!table) throw new Error('Unknown table');
        await socket.join(`table:${table.id}`);
        socket.emit('connected', { room: `table:${table.id}` });
      } else {
        socket.disconnect(true);
      }
    } catch {
      socket.disconnect(true);
    }
  });

  return {
    io,
    emitToRestaurant(restaurantId, event, payload) {
      io.to(`restaurant:${restaurantId}`).emit(event, payload);
    },
    emitToTable(tableId, event, payload) {
      io.to(`table:${tableId}`).emit(event, payload);
    },
  };
}

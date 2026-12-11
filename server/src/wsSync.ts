import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import type { LoadedRoom, RoomStore } from './roomStore.js';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

interface RoomChannel {
  loaded: LoadedRoom;
  awareness: awarenessProtocol.Awareness;
  clients: Map<WebSocket, { memberId: string; role: string; controlledIds: Set<number> }>;
}

export class YjsWsCoordinator {
  private readonly wss: WebSocketServer;
  private readonly channels = new Map<string, RoomChannel>();
  private readonly pendingAuth = new WeakMap<
    IncomingMessage,
    { roomId: string; memberId: string; role: string }
  >();

  constructor(private readonly store: RoomStore) {
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const auth = this.pendingAuth.get(req);
      if (!auth) {
        ws.close(4401, 'Unauthorized');
        return;
      }
      this.pendingAuth.delete(req);
      this.handleConnection(ws, auth);
    });
  }

  private getOrCreateChannel(roomId: string): RoomChannel | null {
    const existing = this.channels.get(roomId);
    if (existing) return existing;

    const loaded = this.store.getOrLoadRoom(roomId);
    if (!loaded) return null;

    const awareness = new awarenessProtocol.Awareness(loaded.doc);
    const channel: RoomChannel = {
      loaded,
      awareness,
      clients: new Map(),
    };

    const broadcast = (data: Uint8Array, originWs?: WebSocket) => {
      for (const [clientWs] of channel.clients) {
        if (clientWs !== originWs && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data);
        }
      }
    };

    loaded.doc.on('update', (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const originWs = origin instanceof WebSocket ? origin : undefined;
      broadcast(encoding.toUint8Array(encoder), originWs);
    });

    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        const changedClients = added.concat(updated, removed);
        if (origin instanceof WebSocket) {
          const info = channel.clients.get(origin);
          if (info) {
            added.forEach((id) => info.controlledIds.add(id));
            removed.forEach((id) => info.controlledIds.delete(id));
          }
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
        );
        broadcast(encoding.toUint8Array(encoder));
      }
    );

    this.channels.set(roomId, channel);
    return channel;
  }

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(request.url || '/', 'http://localhost');
    const match = url.pathname.match(/^\/ws\/rooms\/([^/]+)$/);
    if (!match) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const roomId = decodeURIComponent(match[1]);
    const token = url.searchParams.get('token') || '';
    const member = this.store.authenticateMember(roomId, token);

    if (!member) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    this.pendingAuth.set(request, {
      roomId,
      memberId: member.id,
      role: member.role,
    });

    this.wss.handleUpgrade(request, socket, head, (ws) => {
      this.wss.emit('connection', ws, request);
    });
  }

  private handleConnection(
    ws: WebSocket,
    auth: { roomId: string; memberId: string; role: string }
  ): void {
    const channel = this.getOrCreateChannel(auth.roomId);
    if (!channel) {
      ws.close(4404, 'Room not found');
      return;
    }

    channel.clients.set(ws, {
      memberId: auth.memberId,
      role: auth.role,
      controlledIds: new Set(),
    });

    const memberRecord = channel.loaded.record.members.find(
      (m) => m.id === auth.memberId
    );
    if (memberRecord) {
      memberRecord.online = true;
      memberRecord.lastSeenAt = new Date().toISOString();
    }

    // Send Sync Step 1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, channel.loaded.doc);
    ws.send(encoding.toUint8Array(syncEncoder));

    // Send current awareness states
    const awarenessStates = channel.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEncoder,
        awarenessProtocol.encodeAwarenessUpdate(
          channel.awareness,
          Array.from(awarenessStates.keys())
        )
      );
      ws.send(encoding.toUint8Array(awEncoder));
    }

    ws.on('message', (raw: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const bytes = Array.isArray(raw)
          ? new Uint8Array(Buffer.concat(raw))
          : new Uint8Array(raw as ArrayBuffer);
        const decoder = decoding.createDecoder(bytes);
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MSG_SYNC) {
          // Check sub-message type without losing position
          const peekDecoder = decoding.createDecoder(bytes);
          decoding.readVarUint(peekDecoder); // MSG_SYNC
          const syncMessageType = decoding.readVarUint(peekDecoder);

          // Enforce server-side read-only restriction for viewers (only SyncStep1 allowed)
          const clientInfo = channel.clients.get(ws);
          const currentMember = channel.loaded.record.members.find(
            (m) => m.id === auth.memberId
          );
          const effectiveRole = currentMember?.role ?? clientInfo?.role ?? 'viewer';
          if (effectiveRole === 'viewer' && syncMessageType !== 0) {
            return;
          }

          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, channel.loaded.doc, ws);
          if (encoding.length(encoder) > 1) {
            ws.send(encoding.toUint8Array(encoder));
          }
        } else if (messageType === MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(
            channel.awareness,
            decoding.readVarUint8Array(decoder),
            ws
          );
        }
      } catch (err) {
        console.error('[WS] Failed handling message:', err);
      }
    });

    ws.on('close', () => {
      const info = channel.clients.get(ws);
      channel.clients.delete(ws);
      if (info && info.controlledIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          channel.awareness,
          Array.from(info.controlledIds),
          null
        );
      }

      const stillConnected = Array.from(channel.clients.values()).some(
        (c) => c.memberId === auth.memberId
      );
      if (!stillConnected && memberRecord) {
        memberRecord.online = false;
        memberRecord.lastSeenAt = new Date().toISOString();
      }
      this.store.schedulePersist(auth.roomId);
    });
  }

  getOnlineCount(roomId: string): number {
    return this.channels.get(roomId)?.clients.size ?? 0;
  }

  disconnectMember(roomId: string, memberId: string, reason = 'Access revoked by room owner'): void {
    const channel = this.channels.get(roomId);
    if (!channel) return;
    for (const [ws, info] of channel.clients.entries()) {
      if (info.memberId === memberId) {
        ws.close(4403, reason);
      }
    }
  }

  close(): void {
    for (const channel of this.channels.values()) {
      for (const ws of channel.clients.keys()) {
        ws.terminate();
      }
      channel.awareness.destroy();
    }
    this.channels.clear();
    this.wss.close();
  }
}

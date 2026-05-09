// ============================================================
// Messaging Routes + WebSocket Handler
//
// All message bodies are encrypted (AES-256-GCM) before storage.
// WebSocket connections enable real-time message delivery.
// ============================================================

import type { FastifyInstance } from "fastify";
import type { SocketStream } from "@fastify/websocket";
import { encryptForDb, decryptFromDb } from "@emr/crypto";

export async function messagingRoutes(fastify: FastifyInstance) {
  // ── GET /messaging/threads ────────────────────────────────
  // List all message threads for the current user
  fastify.get(
    "/threads",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;

      const threads = await fastify.db.thread.findMany({
        where: {
          orgId,
          participantIds: { has: userId },
        },
        orderBy: { lastMessageAt: "desc" },
        take: 50,
      });

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "message.view_thread",
        resourceType: "thread",
        metadata: { threadCount: threads.length },
      });

      return reply.send({
        success: true,
        data: { threads },
      });
    }
  );

  // ── GET /messaging/threads/:id/messages ───────────────────
  // Get messages in a thread (paginated)
  fastify.get<{
    Params: { id: string };
    Querystring: { cursor?: string; limit?: string };
  }>(
    "/threads/:id/messages",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { id: threadId } = request.params;
      const limit = Math.min(parseInt(request.query.limit ?? "50", 10), 100);

      // Verify user is a participant in this thread
      const thread = await fastify.db.thread.findFirst({
        where: { id: threadId, orgId, participantIds: { has: userId } },
      });

      if (!thread) {
        return reply.status(404).send({
          success: false,
          error: { code: "THREAD_NOT_FOUND", message: "Thread not found" },
        });
      }

      const messages = await fastify.db.message.findMany({
        where: {
          threadId,
          orgId,
          deletedAt: null,
          ...(request.query.cursor
            ? { sentAt: { lt: new Date(request.query.cursor) } }
            : {}),
        },
        orderBy: { sentAt: "desc" },
        take: limit,
      });

      // Decrypt message bodies
      const decryptedMessages = await Promise.all(
        messages.map(async (msg) => ({
          id: msg.id,
          threadId: msg.threadId,
          senderId: msg.senderId,
          body: await decryptFromDb(msg.bodyEncrypted),
          sentAt: msg.sentAt.toISOString(),
          readAt: msg.readAt?.toISOString() ?? null,
        }))
      );

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "message.view_thread",
        resourceType: "message",
        resourceId: threadId,
        metadata: { messageCount: messages.length },
      });

      return reply.send({
        success: true,
        data: {
          messages: decryptedMessages,
          hasMore: messages.length === limit,
          nextCursor: messages.length === limit
            ? messages[messages.length - 1]?.sentAt.toISOString()
            : null,
        },
      });
    }
  );

  // ── POST /messaging/threads ───────────────────────────────
  // Create a new message thread
  fastify.post<{
    Body: {
      participantIds: string[];
      threadType: "provider_patient" | "provider_provider";
      initialMessage?: string;
    };
  }>(
    "/threads",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { participantIds, threadType, initialMessage } = request.body;

      // Always include the sender in participants
      const allParticipants = [...new Set([userId, ...participantIds])];

      const thread = await fastify.db.thread.create({
        data: {
          orgId,
          threadType,
          participantIds: allParticipants,
          lastMessageAt: initialMessage ? new Date() : null,
        },
      });

      // Send initial message if provided
      if (initialMessage) {
        const kmsKeyArn = process.env["KMS_KEY_ARN"] ?? "";
        const encryptedBody = await encryptForDb(initialMessage, kmsKeyArn);

        await fastify.db.message.create({
          data: {
            orgId,
            threadId: thread.id,
            senderId: userId,
            bodyEncrypted: encryptedBody ?? "",
            messageType: "in_app",
          },
        });
      }

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "thread.create",
        resourceType: "thread",
        resourceId: thread.id,
        metadata: { threadType, participantCount: allParticipants.length },
      });

      return reply.status(201).send({
        success: true,
        data: { id: thread.id, threadType, participantIds: allParticipants },
      });
    }
  );

  // ── POST /messaging/threads/:id/messages ──────────────────
  // Send a message in a thread
  fastify.post<{
    Params: { id: string };
    Body: { body: string };
  }>(
    "/threads/:id/messages",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { id: threadId } = request.params;
      const { body: messageBody } = request.body;

      if (!messageBody || messageBody.trim().length === 0) {
        return reply.status(400).send({
          success: false,
          error: { code: "EMPTY_MESSAGE", message: "Message body cannot be empty" },
        });
      }

      // Verify user is a participant
      const thread = await fastify.db.thread.findFirst({
        where: { id: threadId, orgId, participantIds: { has: userId } },
      });

      if (!thread) {
        return reply.status(404).send({
          success: false,
          error: { code: "THREAD_NOT_FOUND", message: "Thread not found" },
        });
      }

      // Encrypt the message body before storing
      const kmsKeyArn = process.env["KMS_KEY_ARN"] ?? "";
      const encryptedBody = await encryptForDb(messageBody.trim(), kmsKeyArn);

      const message = await fastify.db.message.create({
        data: {
          orgId,
          threadId,
          senderId: userId,
          bodyEncrypted: encryptedBody ?? "",
          messageType: "in_app",
        },
      });

      // Update thread's last message timestamp
      await fastify.db.thread.update({
        where: { id: threadId },
        data: { lastMessageAt: message.sentAt },
      });

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "message.send",
        resourceType: "message",
        resourceId: message.id,
        metadata: { threadId },
      });

      // TODO: Broadcast to WebSocket subscribers
      // wsManager.broadcast(threadId, { type: 'message:new', payload: message });

      return reply.status(201).send({
        success: true,
        data: {
          id: message.id,
          threadId,
          senderId: userId,
          body: messageBody.trim(), // Return unencrypted to sender
          sentAt: message.sentAt.toISOString(),
        },
      });
    }
  );

  // ── WebSocket /messaging/ws ───────────────────────────────
  // Real-time message delivery
  fastify.get(
    "/ws",
    { websocket: true, preHandler: [fastify.authenticate] },
    (connection: SocketStream, request) => {
      const { userId, orgId } = request.user;
      fastify.log.info(`WebSocket connected: user=${userId} org=${orgId}`);
      const ws = connection.socket;

      ws.on("message", (rawData: Buffer | string) => {
        // Clients can send: { type: "ping" } to keep connection alive
        try {
          const data = JSON.parse(rawData.toString()) as { type?: string };
          if (data.type === "ping") {
            ws.send(JSON.stringify({ type: "pong" }));
          }
        } catch {
          // Ignore invalid messages
        }
      });

      ws.on("close", () => {
        fastify.log.info(`WebSocket disconnected: user=${userId}`);
      });
    }
  );
}

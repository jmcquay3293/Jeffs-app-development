// ============================================================
// Admin Routes (admin role only)
// Practice managers use these to manage their team,
// view audit logs, and configure the EMR connection.
// ============================================================

import type { FastifyInstance } from "fastify";

export async function adminRoutes(fastify: FastifyInstance) {
  const adminOnly = [fastify.authenticate, fastify.requireRole(["admin"])];

  // ── GET /admin/providers ──────────────────────────────────
  fastify.get(
    "/providers",
    { preHandler: adminOnly },
    async (request, reply) => {
      const { orgId } = request.user;

      const providers = await fastify.db.user.findMany({
        where: { orgId, role: "provider" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          specialty: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
        orderBy: { lastName: "asc" },
      });

      return reply.send({ success: true, data: { providers } });
    }
  );

  // ── GET /admin/audit-logs ─────────────────────────────────
  // Returns audit log entries — paginated, newest first
  fastify.get<{
    Querystring: {
      page?: string;
      limit?: string;
      userId?: string;
      phiOnly?: string;
    };
  }>(
    "/audit-logs",
    { preHandler: adminOnly },
    async (request, reply) => {
      const { userId: adminId, orgId, role } = request.user;
      const page = parseInt(request.query.page ?? "1", 10);
      const limit = Math.min(parseInt(request.query.limit ?? "50", 10), 200);
      const skip = (page - 1) * limit;

      const where = {
        orgId,
        ...(request.query.userId ? { actorId: request.query.userId } : {}),
        ...(request.query.phiOnly === "true" ? { phiAccessed: true } : {}),
      };

      const [logs, total] = await Promise.all([
        fastify.db.auditLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip,
          take: limit,
          include: {
            actor: { select: { firstName: true, lastName: true } },
          },
        }),
        fastify.db.auditLog.count({ where }),
      ]);

      // Viewing audit logs is itself an auditable action
      await fastify.audit.log({
        orgId,
        actorId: adminId,
        actorRole: role,
        actorIp: request.ip,
        action: "admin.view_audit_logs",
        resourceType: "audit_log",
        phiAccessed: false,
        metadata: { page, limit, filters: request.query },
      });

      return reply.send({
        success: true,
        data: {
          logs: logs.map((l) => ({
            id: l.id,
            actor: `${l.actor.firstName} ${l.actor.lastName}`,
            actorIp: l.actorIp,
            action: l.action,
            resourceType: l.resourceType,
            resourceId: l.resourceId,
            phiAccessed: l.phiAccessed,
            createdAt: l.createdAt.toISOString(),
          })),
          pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        },
      });
    }
  );

  // ── GET /admin/fhir-status ────────────────────────────────
  fastify.get(
    "/fhir-status",
    { preHandler: adminOnly },
    async (request, reply) => {
      const { orgId } = request.user;

      const connection = await fastify.db.fhirConnection.findUnique({
        where: { orgId },
        select: {
          emrName: true,
          scopes: true,
          tokenExpiresAt: true,
          lastSyncAt: true,
          createdAt: true,
        },
      });

      return reply.send({
        success: true,
        data: {
          connected: !!connection,
          emrName: connection?.emrName ?? null,
          scopes: connection?.scopes ?? [],
          tokenExpiresAt: connection?.tokenExpiresAt?.toISOString() ?? null,
          lastSyncAt: connection?.lastSyncAt?.toISOString() ?? null,
          connectedSince: connection?.createdAt?.toISOString() ?? null,
        },
      });
    }
  );
}

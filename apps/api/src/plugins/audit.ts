// ============================================================
// Audit Plugin
//
// HIPAA requires logging every access to Protected Health
// Information. This plugin wires the audit logger to the
// database and makes it available to all route handlers.
// ============================================================

import fp from "fastify-plugin";
import { AuditLogger } from "@emr/audit";
import type { FastifyInstance } from "fastify";
import type { AuditEvent } from "@emr/audit";
import type { Prisma } from "@prisma/client";

declare module "fastify" {
  interface FastifyInstance {
    audit: AuditLogger;
  }
}

export const auditPlugin = fp(async (fastify: FastifyInstance) => {
  // Database-backed audit writer
  const dbAuditWriter = async (event: AuditEvent): Promise<void> => {
    await fastify.db.auditLog.create({
      data: {
        orgId: event.orgId,
        actorId: event.actorId,
        actorIp: event.actorIp,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId ?? null,
        phiAccessed: event.phiAccessed,
        metadata: (event.metadata ?? {}) as Prisma.InputJsonObject,
      },
    });
  };

  const logger = new AuditLogger(
    process.env["NODE_ENV"] === "development"
      ? async (event) => {
          // In development, log to console AND database
          console.log(
            `[AUDIT] ${event.action} | org=${event.orgId} | user=${event.actorId} | phi=${event.phiAccessed}`
          );
          await dbAuditWriter(event);
        }
      : dbAuditWriter
  );

  fastify.decorate("audit", logger);
});

// ============================================================
// Patient Routes
// Returns minimal patient info from our cache + FHIR pull.
// Full clinical chart always lives in the EMR.
// ============================================================

import type { FastifyInstance } from "fastify";
import { decryptFromDb } from "@emr/crypto";

export async function patientRoutes(fastify: FastifyInstance) {
  // ── GET /patients/:id ─────────────────────────────────────
  fastify.get<{ Params: { id: string } }>(
    "/:id",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { id } = request.params;

      const patient = await fastify.db.patient.findFirst({
        where: { id, orgId },
      });

      if (!patient) {
        return reply.status(404).send({
          success: false,
          error: { code: "NOT_FOUND", message: "Patient not found" },
        });
      }

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "patient.view",
        resourceType: "patient",
        resourceId: id,
      });

      return reply.send({
        success: true,
        data: {
          id: patient.id,
          fhirPatientId: patient.fhirPatientId,
          displayName: await decryptFromDb(patient.displayNameEncrypted),
          mrn: await decryptFromDb(patient.mrnEncrypted),
          timezone: patient.timezone,
        },
      });
    }
  );

  // ── GET /patients/:id/appointments ────────────────────────
  fastify.get<{ Params: { id: string } }>(
    "/:id/appointments",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { id: patientId } = request.params;

      const appointments = await fastify.db.appointment.findMany({
        where: { patientId, orgId },
        orderBy: { scheduledStart: "desc" },
        take: 20,
      });

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "patient.view",
        resourceType: "appointment",
        resourceId: patientId,
        metadata: { count: appointments.length },
      });

      const decrypted = await Promise.all(
        appointments.map(async (a) => ({
          id: a.id,
          scheduledStart: a.scheduledStart.toISOString(),
          scheduledEnd: a.scheduledEnd.toISOString(),
          visitType: a.visitType,
          status: a.status,
        }))
      );

      return reply.send({ success: true, data: { appointments: decrypted } });
    }
  );
}

// ============================================================
// FHIR Proxy Routes
// The Chrome extension uses these to access FHIR data
// without exposing EMR tokens to the browser directly.
// All requests are authenticated and audited.
// ============================================================

import type { FastifyInstance } from "fastify";
import { FhirClient } from "@emr/fhir-client";
import { decryptFromDb } from "@emr/crypto";

export async function fhirProxyRoutes(fastify: FastifyInstance) {
  // Helper: get FHIR client for the requesting org
  async function getFhirClient(orgId: string): Promise<FhirClient | null> {
    const [org, connection] = await Promise.all([
      fastify.db.organization.findUnique({ where: { id: orgId } }),
      fastify.db.fhirConnection.findUnique({ where: { orgId } }),
    ]);

    if (!org?.fhirBaseUrl || !connection) return null;

    const accessToken = await decryptFromDb(connection.accessTokenEncrypted);
    if (!accessToken) return null;

    return new FhirClient(org.fhirBaseUrl, accessToken);
  }

  // ── GET /fhir/Patient/:id ─────────────────────────────────
  fastify.get<{ Params: { id: string } }>(
    "/Patient/:id",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { id: patientId } = request.params;

      const client = await getFhirClient(orgId);
      if (!client) {
        return reply.status(503).send({
          success: false,
          error: {
            code: "FHIR_NOT_CONNECTED",
            message: "EMR not connected. Ask your admin to configure the FHIR connection.",
          },
        });
      }

      const patient = await client.getPatient(patientId);

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "fhir.patient_read",
        resourceType: "Patient",
        resourceId: patientId,
      });

      return reply.send({ success: true, data: patient });
    }
  );

  // ── GET /fhir/Appointment ─────────────────────────────────
  fastify.get<{
    Querystring: { actor?: string; date?: string };
  }>(
    "/Appointment",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { actor, date } = request.query;

      const client = await getFhirClient(orgId);
      if (!client) {
        return reply.status(503).send({
          success: false,
          error: { code: "FHIR_NOT_CONNECTED", message: "EMR not connected" },
        });
      }

      const practitionerId = actor ?? userId;
      const targetDate = date ?? new Date().toISOString().split("T")[0];
      const appointments = await client.getAppointmentsForDate(
        practitionerId,
        targetDate as string
      );

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "fhir.appointment_read",
        resourceType: "Appointment",
        metadata: { date: targetDate, count: appointments.length },
      });

      return reply.send({ success: true, data: { appointments } });
    }
  );
}

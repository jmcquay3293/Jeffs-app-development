// ============================================================
// Schedule Routes
// Providers use these endpoints to view their daily appointments.
// Data is pulled from the FHIR cache and enriched.
// ============================================================

import type { FastifyInstance } from "fastify";
import { decryptFromDb } from "@emr/crypto";

export async function scheduleRoutes(fastify: FastifyInstance) {
  // ── GET /schedule/today ───────────────────────────────────
  // Returns today's appointments for the logged-in provider
  fastify.get(
    "/today",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      // Admins see all providers; providers only see their own
      const providerFilter =
        role === "admin" ? { orgId } : { orgId, providerId: userId };

      const appointments = await fastify.db.appointment.findMany({
        where: {
          ...providerFilter,
          scheduledStart: { gte: today, lt: tomorrow },
          status: { not: "cancelled" },
        },
        orderBy: [
          { routeSequence: "asc" },
          { scheduledStart: "asc" },
        ],
        include: {
          provider: {
            select: { firstName: true, lastName: true },
          },
        },
      });

      // Decrypt encrypted fields before sending to client
      const decryptedAppointments = await Promise.all(
        appointments.map(async (appt) => ({
          id: appt.id,
          fhirAppointmentId: appt.fhirAppointmentId,
          providerId: appt.providerId,
          providerName: `${appt.provider.firstName} ${appt.provider.lastName}`,
          patientId: appt.patientId,
          scheduledStart: appt.scheduledStart.toISOString(),
          scheduledEnd: appt.scheduledEnd.toISOString(),
          visitType: appt.visitType,
          status: appt.status,
          address: await decryptFromDb(appt.addressEncrypted),
          lat: appt.lat,
          lng: appt.lng,
          routeSequence: appt.routeSequence,
        }))
      );

      // Audit log: PHI accessed
      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "schedule.view_today",
        resourceType: "appointment",
        metadata: { appointmentCount: appointments.length },
      });

      return reply.send({
        success: true,
        data: {
          date: today.toISOString().split("T")[0],
          appointments: decryptedAppointments,
        },
      });
    }
  );

  // ── GET /schedule/:date ───────────────────────────────────
  // Returns appointments for a specific date (YYYY-MM-DD)
  fastify.get<{ Params: { date: string } }>(
    "/:date",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { date } = request.params;

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return reply.status(400).send({
          success: false,
          error: { code: "INVALID_DATE", message: "Date must be YYYY-MM-DD format" },
        });
      }

      const startOfDay = new Date(`${date}T00:00:00Z`);
      const endOfDay = new Date(`${date}T23:59:59Z`);

      const providerFilter =
        role === "admin" ? { orgId } : { orgId, providerId: userId };

      const appointments = await fastify.db.appointment.findMany({
        where: {
          ...providerFilter,
          scheduledStart: { gte: startOfDay, lte: endOfDay },
          status: { not: "cancelled" },
        },
        orderBy: [{ routeSequence: "asc" }, { scheduledStart: "asc" }],
      });

      const decryptedAppointments = await Promise.all(
        appointments.map(async (appt) => ({
          id: appt.id,
          patientId: appt.patientId,
          scheduledStart: appt.scheduledStart.toISOString(),
          scheduledEnd: appt.scheduledEnd.toISOString(),
          visitType: appt.visitType,
          status: appt.status,
          address: await decryptFromDb(appt.addressEncrypted),
          lat: appt.lat,
          lng: appt.lng,
          routeSequence: appt.routeSequence,
        }))
      );

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "schedule.view_date",
        resourceType: "appointment",
        metadata: { date, appointmentCount: appointments.length },
      });

      return reply.send({
        success: true,
        data: { date, appointments: decryptedAppointments },
      });
    }
  );

  // ── PATCH /appointments/:id/status ───────────────────────
  // Provider updates visit status (e.g., "arrived", "completed")
  fastify.patch<{
    Params: { id: string };
    Body: { status: string };
  }>(
    "/appointments/:id/status",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const { id } = request.params;
      const { status } = request.body;

      const validStatuses = [
        "confirmed", "en_route", "arrived", "in_progress", "completed", "cancelled", "no_show",
      ];
      if (!validStatuses.includes(status)) {
        return reply.status(400).send({
          success: false,
          error: { code: "INVALID_STATUS", message: `Status must be one of: ${validStatuses.join(", ")}` },
        });
      }

      const appt = await fastify.db.appointment.findFirst({
        where: { id, orgId },
      });

      if (!appt) {
        return reply.status(404).send({
          success: false,
          error: { code: "NOT_FOUND", message: "Appointment not found" },
        });
      }

      // Providers can only update their own appointments
      if (role === "provider" && appt.providerId !== userId) {
        return reply.status(403).send({
          success: false,
          error: { code: "FORBIDDEN", message: "Cannot update another provider's appointment" },
        });
      }

      await fastify.db.appointment.update({
        where: { id },
        data: { status },
      });

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "appointment.status_update",
        resourceType: "appointment",
        resourceId: id,
        metadata: { newStatus: status, previousStatus: appt.status },
      });

      return reply.send({
        success: true,
        data: { id, status },
      });
    }
  );
}

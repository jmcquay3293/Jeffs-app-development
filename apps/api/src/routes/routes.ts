// ============================================================
// Route Optimization Routes
// Calls NextBillion.ai to find the most efficient order
// for a provider's home visits, minimizing drive time.
// ============================================================

import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import { decryptFromDb } from "@emr/crypto";
import type { Waypoint } from "@emr/types";

const NEXTBILLION_API_BASE = "https://api.nextbillion.io";

export async function routeOptimizationRoutes(fastify: FastifyInstance) {
  // ── GET /routes/today ─────────────────────────────────────
  // Returns today's optimized route for the provider
  fastify.get(
    "/today",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const today = new Date().toISOString().split("T")[0] as string;

      const plan = await fastify.db.routePlan.findUnique({
        where: {
          orgId_providerId_planDate: {
            orgId,
            providerId: userId,
            planDate: today,
          },
        },
      });

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "route.view",
        resourceType: "route_plan",
        metadata: { date: today },
      });

      if (!plan) {
        return reply.send({
          success: true,
          data: null, // No route plan yet — client should call POST /routes/optimize
        });
      }

      return reply.send({
        success: true,
        data: {
          id: plan.id,
          planDate: plan.planDate,
          waypoints: plan.waypoints,
          totalDistanceKm: plan.totalDistanceKm,
          totalDriveMin: plan.totalDriveMin,
          optimizedAt: plan.optimizedAt.toISOString(),
        },
      });
    }
  );

  // ── POST /routes/optimize ─────────────────────────────────
  // Calls NextBillion.ai to optimize the provider's route for today
  fastify.post<{ Body?: { date?: string } }>(
    "/optimize",
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      const targetDate = request.body?.date ?? new Date().toISOString().split("T")[0] as string;

      // Fetch today's appointments with coordinates
      const startOfDay = new Date(`${targetDate}T00:00:00Z`);
      const endOfDay = new Date(`${targetDate}T23:59:59Z`);

      const appointments = await fastify.db.appointment.findMany({
        where: {
          orgId,
          providerId: userId,
          scheduledStart: { gte: startOfDay, lte: endOfDay },
          status: { notIn: ["cancelled", "no_show"] },
          lat: { not: null },
          lng: { not: null },
        },
        orderBy: { scheduledStart: "asc" },
      });

      if (appointments.length === 0) {
        return reply.status(400).send({
          success: false,
          error: {
            code: "NO_APPOINTMENTS",
            message: "No appointments with location data found for this date",
          },
        });
      }

      const apiKey = process.env["NEXTBILLION_API_KEY"];
      if (!apiKey) {
        return reply.status(503).send({
          success: false,
          error: {
            code: "ROUTE_SERVICE_UNAVAILABLE",
            message: "Route optimization service not configured",
          },
        });
      }

      // Build the NextBillion.ai optimization request
      const stops = appointments.map((appt, i) => ({
        id: appt.id,
        location: { lat: appt.lat!, lng: appt.lng! },
        // Time windows based on scheduled time (±30 min flexibility)
        time_windows: [
          {
            start: Math.floor(new Date(appt.scheduledStart).getTime() / 1000) - 1800,
            end: Math.floor(new Date(appt.scheduledEnd).getTime() / 1000) + 1800,
          },
        ],
        service_time: 3600, // Assume 1 hour per visit (can be customized)
      }));

      let optimizedOrder: string[] = appointments.map((a) => a.id);
      let totalDistanceKm = 0;
      let totalDriveMin = 0;

      try {
        const nbResponse = await fetch(
          `${NEXTBILLION_API_BASE}/optimization/v2?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              vehicles: [
                {
                  id: userId,
                  start_index: 0, // Start from current location
                  end_index: 0,
                },
              ],
              jobs: stops,
              options: { traffic: "enabled" },
            }),
          }
        );

        if (nbResponse.ok) {
          const result = await nbResponse.json() as Record<string, unknown>;
          const routes = result["routes"] as Array<{ steps?: Array<{ id: string }>, distance?: number, duration?: number }>;
          const route = routes[0];
          if (route) {
            optimizedOrder = (route.steps ?? [])
              .filter((s) => s.id)
              .map((s) => s.id);
            totalDistanceKm = (route.distance ?? 0) / 1000;
            totalDriveMin = Math.round((route.duration ?? 0) / 60);
          }
        }
      } catch (err) {
        fastify.log.warn({ err }, "NextBillion.ai call failed, using scheduled order");
        // Graceful fallback: use original scheduled order
      }

      // Build waypoints in optimized order
      const appointmentMap = new Map(appointments.map((a) => [a.id, a]));
      const waypoints: Waypoint[] = await Promise.all(
        optimizedOrder.map(async (apptId, index) => {
          const appt = appointmentMap.get(apptId)!;
          const address = (await decryptFromDb(appt.addressEncrypted)) ?? "";
          return {
            appointmentId: appt.id,
            sequence: index + 1,
            lat: appt.lat!,
            lng: appt.lng!,
            address,
            estimatedArrival: appt.scheduledStart.toISOString(),
            estimatedDeparture: appt.scheduledEnd.toISOString(),
            drivingMinutesFromPrevious: index === 0 ? 0 : Math.round(totalDriveMin / optimizedOrder.length),
          };
        })
      );

      // Update route_sequence on each appointment
      await Promise.all(
        waypoints.map((wp) =>
          fastify.db.appointment.update({
            where: { id: wp.appointmentId },
            data: { routeSequence: wp.sequence },
          })
        )
      );

      // Save/update the route plan
      const plan = await fastify.db.routePlan.upsert({
        where: {
          orgId_providerId_planDate: {
            orgId,
            providerId: userId,
            planDate: targetDate,
          },
        },
        update: {
          waypoints: waypoints as unknown as Prisma.InputJsonValue,
          totalDistanceKm,
          totalDriveMin,
          optimizedAt: new Date(),
        },
        create: {
          orgId,
          providerId: userId,
          planDate: targetDate,
          waypoints: waypoints as unknown as Prisma.InputJsonValue,
          totalDistanceKm,
          totalDriveMin,
          optimizedAt: new Date(),
        },
      });

      await fastify.audit.logPhiAccess({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "route.optimize",
        resourceType: "route_plan",
        metadata: { date: targetDate, stopCount: waypoints.length },
      });

      return reply.send({
        success: true,
        data: {
          id: plan.id,
          planDate: plan.planDate,
          waypoints,
          totalDistanceKm,
          totalDriveMin,
          optimizedAt: plan.optimizedAt.toISOString(),
        },
      });
    }
  );
}

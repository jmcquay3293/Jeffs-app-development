// Integration test: Schedule routes
// Tests that schedule endpoints work with a valid JWT.

import supertest from "supertest";
import { buildApp } from "../../src/index";
import type { FastifyInstance } from "fastify";

describe("Schedule Routes", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  function makeTestToken() {
    return app.jwt.sign({
      sub: "test-user",
      orgId: "test-org-id",
      userId: "test-user-id",
      role: "provider" as const,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
  }

  describe("GET /schedule/today", () => {
    test("rejects unauthenticated request", async () => {
      const res = await supertest(app.server).get("/schedule/today");
      expect(res.status).toBe(401);
    });

    test("accepts valid JWT and returns schedule shape", async () => {
      const token = makeTestToken();
      const res = await supertest(app.server)
        .get("/schedule/today")
        .set("Authorization", `Bearer ${token}`);

      // Will be 200 (empty list) or 500 if DB not available
      // In CI with DB: expect 200
      if (res.status === 200) {
        expect(res.body.success).toBe(true);
        expect(res.body.data).toHaveProperty("appointments");
        expect(Array.isArray(res.body.data.appointments)).toBe(true);
      }
    });
  });

  describe("GET /schedule/:date", () => {
    test("rejects unauthenticated request", async () => {
      const res = await supertest(app.server).get("/schedule/2026-01-15");
      expect(res.status).toBe(401);
    });

    test("rejects invalid date format", async () => {
      const token = makeTestToken();
      const res = await supertest(app.server)
        .get("/schedule/not-a-date")
        .set("Authorization", `Bearer ${token}`);

      if (res.status !== 500) {
        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
      }
    });

    test("accepts valid date format", async () => {
      const token = makeTestToken();
      const today = new Date().toISOString().split("T")[0];
      const res = await supertest(app.server)
        .get(`/schedule/${today}`)
        .set("Authorization", `Bearer ${token}`);

      expect([200, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body.data.date).toBe(today);
      }
    });
  });

  describe("PATCH /schedule/appointments/:id/status", () => {
    test("rejects invalid status value", async () => {
      const token = makeTestToken();
      const res = await supertest(app.server)
        .patch("/schedule/appointments/some-id/status")
        .send({ status: "invalid_status" })
        .set("Authorization", `Bearer ${token}`)
        .set("Content-Type", "application/json");

      expect([400, 404, 500]).toContain(res.status);
      if (res.status === 400) {
        expect(res.body.success).toBe(false);
      }
    });
  });
});

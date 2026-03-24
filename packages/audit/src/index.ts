// ============================================================
// HIPAA Audit Logging Package
//
// HIPAA requires logging every access to Protected Health
// Information (PHI). This package provides a structured
// audit event emitter used by the API server.
//
// Every time a provider views a patient record, sends a message,
// or accesses a schedule, we record: who, what, when, from where.
// Audit logs are append-only and retained for 6+ years.
// ============================================================

import type { UserRole } from "@emr/types";

// ── Audit Event Types ─────────────────────────────────────────

export type AuditAction =
  // Auth events
  | "auth.login"
  | "auth.logout"
  | "auth.login_failed"
  | "auth.mfa_challenge"
  | "auth.session_expired"
  // Schedule events
  | "schedule.view_today"
  | "schedule.view_date"
  | "schedule.sync"
  | "appointment.view"
  | "appointment.status_update"
  // Patient events
  | "patient.view"
  | "patient.search"
  // Route events
  | "route.view"
  | "route.optimize"
  // Messaging events
  | "message.send"
  | "message.view_thread"
  | "thread.create"
  // FHIR events
  | "fhir.connect"
  | "fhir.sync"
  | "fhir.patient_read"
  | "fhir.appointment_read"
  // Admin events
  | "admin.view_audit_logs"
  | "admin.invite_provider"
  | "admin.deactivate_user"
  | "admin.view_fhir_status";

export interface AuditEvent {
  /** The organization this action belongs to */
  orgId: string;
  /** The user who performed the action */
  actorId: string;
  /** Their role at time of action */
  actorRole: UserRole;
  /** The client's IP address */
  actorIp: string;
  /** What action was performed */
  action: AuditAction;
  /** What type of resource was accessed (e.g., "patient", "appointment") */
  resourceType: string;
  /** The ID of the specific resource (if applicable) */
  resourceId?: string;
  /** Whether this action accessed Protected Health Information */
  phiAccessed: boolean;
  /** Additional context (e.g., FHIR resource type, search parameters) */
  metadata?: Record<string, unknown>;
}

// ── Audit Writer Interface ────────────────────────────────────
// The actual database writing is done in the API app.
// This package defines the contract.

export type AuditWriter = (event: AuditEvent) => Promise<void>;

// ── Default console writer (for development) ─────────────────
export const consoleAuditWriter: AuditWriter = async (event) => {
  const emoji = event.phiAccessed ? "🔒" : "📋";
  console.log(
    `${emoji} AUDIT | ${event.action} | org=${event.orgId} | actor=${event.actorId} | ip=${event.actorIp} | resource=${event.resourceType}${event.resourceId ? `/${event.resourceId}` : ""}`
  );
};

// ── Audit Logger class ────────────────────────────────────────

export class AuditLogger {
  private writer: AuditWriter;

  constructor(writer: AuditWriter) {
    this.writer = writer;
  }

  async log(event: AuditEvent): Promise<void> {
    try {
      await this.writer(event);
    } catch (err) {
      // Audit log failures must never silently fail.
      // In production, this should page the on-call team.
      console.error("CRITICAL: Audit log write failed", err, event);
    }
  }

  // Convenience method for PHI access events
  async logPhiAccess(
    params: Omit<AuditEvent, "phiAccessed"> & { phiAccessed?: boolean }
  ): Promise<void> {
    await this.log({ ...params, phiAccessed: params.phiAccessed ?? true });
  }
}

// ── PHI field registry ────────────────────────────────────────
// Documents which API routes access PHI.
// Used by the audit:phi script to verify coverage.

export const PHI_ROUTES = [
  "GET /schedule/today",
  "GET /schedule/:date",
  "GET /appointments/:id",
  "GET /patients/:id",
  "GET /patients/:id/appointments",
  "GET /threads",
  "GET /threads/:id/messages",
  "POST /threads/:id/messages",
  "GET /fhir/Patient/:id",
  "GET /fhir/Appointment",
  "GET /admin/audit-logs",
] as const;

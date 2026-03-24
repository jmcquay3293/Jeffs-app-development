// ============================================================
// Shared TypeScript Types
// Used by: API, web app, mobile app, Chrome extension
// ============================================================

// ── Roles ────────────────────────────────────────────────────
export type UserRole = "provider" | "admin" | "patient";

export type VisitType =
  | "wound_care"
  | "home_visit_physician"
  | "physical_therapy"
  | "occupational_therapy"
  | "speech_therapy"
  | "nursing"
  | "other";

export type AppointmentStatus =
  | "scheduled"
  | "confirmed"
  | "en_route"
  | "arrived"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show";

export type MessageType = "in_app" | "system";

export type ThreadType = "provider_patient" | "provider_provider";

// ── Organization (Practice/Clinic) ───────────────────────────
export interface Organization {
  id: string;
  name: string;
  fhirBaseUrl: string | null;
  smartClientId: string | null;
  planTier: "starter" | "professional" | "enterprise";
  createdAt: string;
}

// ── User / Provider ───────────────────────────────────────────
export interface User {
  id: string;
  orgId: string;
  email: string;
  role: UserRole;
  firstName: string;
  lastName: string;
  specialty: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

// ── Patient (minimal — full data pulled from FHIR) ───────────
export interface Patient {
  id: string;
  orgId: string;
  fhirPatientId: string;
  displayName: string;
  mrn: string | null;
  timezone: string;
  createdAt: string;
}

// ── Appointment ───────────────────────────────────────────────
export interface Appointment {
  id: string;
  orgId: string;
  fhirAppointmentId: string | null;
  providerId: string;
  patientId: string;
  scheduledStart: string; // ISO 8601
  scheduledEnd: string;
  visitType: VisitType;
  status: AppointmentStatus;
  address: string;
  lat: number | null;
  lng: number | null;
  visitNotes: string | null;
  routeSequence: number | null;
  syncedAt: string | null;
  createdAt: string;
}

// ── Route Plan ────────────────────────────────────────────────
export interface Waypoint {
  appointmentId: string;
  sequence: number;
  lat: number;
  lng: number;
  address: string;
  estimatedArrival: string;
  estimatedDeparture: string;
  drivingMinutesFromPrevious: number;
}

export interface RoutePlan {
  id: string;
  orgId: string;
  providerId: string;
  planDate: string; // YYYY-MM-DD
  waypoints: Waypoint[];
  totalDistanceKm: number;
  totalDriveMin: number;
  optimizedAt: string;
  createdAt: string;
}

// ── Messaging ─────────────────────────────────────────────────
export interface Thread {
  id: string;
  orgId: string;
  threadType: ThreadType;
  participantIds: string[];
  lastMessageAt: string | null;
  createdAt: string;
  // Enriched fields (not stored, joined on fetch)
  participants?: User[];
  lastMessage?: Message;
}

export interface Message {
  id: string;
  orgId: string;
  threadId: string;
  senderId: string;
  recipientId: string | null;
  body: string;
  messageType: MessageType;
  sentAt: string;
  readAt: string | null;
}

// ── Audit Log ─────────────────────────────────────────────────
export interface AuditLog {
  id: string;
  orgId: string;
  actorId: string;
  actorIp: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  phiAccessed: boolean;
  metadata: Record<string, unknown>;
  createdAt: string;
}

// ── FHIR Connection ───────────────────────────────────────────
export interface FhirConnection {
  id: string;
  orgId: string;
  emrName: string;
  scopes: string[];
  tokenExpiresAt: string | null;
  lastSyncAt: string | null;
  createdAt: string;
  // Note: tokens are never returned to clients — server-side only
}

// ── API Request/Response Types ────────────────────────────────
export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

// ── WebSocket Event Types ─────────────────────────────────────
export interface WsMessageEvent {
  type: "message:new";
  payload: Message;
}

export interface WsReadReceiptEvent {
  type: "message:read";
  payload: {
    threadId: string;
    messageId: string;
    readAt: string;
  };
}

export type WsEvent = WsMessageEvent | WsReadReceiptEvent;

// ── Auth ──────────────────────────────────────────────────────
export interface AuthTokenPayload {
  sub: string;       // Cognito user ID
  orgId: string;
  userId: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface FhirSmartConfig {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  scopes: string[];
}

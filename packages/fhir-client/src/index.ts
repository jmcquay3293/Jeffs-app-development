// ============================================================
// FHIR R4 Client Package
//
// FHIR (Fast Healthcare Interoperability Resources) is the
// standard API format used by Epic, Cerner, and other EMRs.
// This client handles authenticating with any FHIR-compliant
// EMR and fetching patient/appointment data.
//
// SMART on FHIR = the OAuth2 login flow used to get permission
// from the EMR to access patient data.
// ============================================================

import type { Appointment, Patient, FhirSmartConfig } from "@emr/types";

// ── FHIR Resource Types (subset of R4) ───────────────────────
// These mirror the FHIR specification's JSON structure

interface FhirPatient {
  resourceType: "Patient";
  id: string;
  name?: Array<{ family?: string; given?: string[] }>;
  telecom?: Array<{ system: string; value: string }>;
  address?: Array<{
    line?: string[];
    city?: string;
    state?: string;
    postalCode?: string;
  }>;
  birthDate?: string;
}

interface FhirAppointment {
  resourceType: "Appointment";
  id: string;
  status: string;
  start?: string;
  end?: string;
  serviceType?: Array<{ coding?: Array<{ code: string; display?: string }> }>;
  participant?: Array<{
    actor?: { reference: string; display?: string };
    status: string;
  }>;
  extension?: Array<{ url: string; valueString?: string }>;
}

interface FhirBundle<T> {
  resourceType: "Bundle";
  total?: number;
  entry?: Array<{ resource: T }>;
}

// ── SMART on FHIR Discovery ───────────────────────────────────

/**
 * Fetches the EMR's SMART configuration from its well-known endpoint.
 * Every FHIR-compliant EMR publishes this at:
 * {fhirBaseUrl}/.well-known/smart-configuration
 */
export async function discoverSmartConfig(
  fhirBaseUrl: string
): Promise<FhirSmartConfig> {
  const url = `${fhirBaseUrl.replace(/\/$/, "")}/.well-known/smart-configuration`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `Failed to fetch SMART config from ${url}: ${res.status} ${res.statusText}`
    );
  }
  const config = await res.json() as Record<string, unknown>;
  return {
    authorizationEndpoint: config["authorization_endpoint"] as string,
    tokenEndpoint: config["token_endpoint"] as string,
    scopes: (config["scopes_supported"] as string[] | undefined) ?? [
      "patient/Patient.read",
      "patient/Appointment.read",
      "launch",
      "openid",
      "offline_access",
    ],
  };
}

/**
 * Builds the OAuth2 authorization URL for the user to visit in their browser.
 * The user will be asked to log in to their EMR and grant access.
 */
export function buildSmartAuthUrl(params: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string; // random string to prevent CSRF attacks
}): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", params.scopes.join(" "));
  url.searchParams.set("state", params.state);
  url.searchParams.set("aud", params.authorizationEndpoint.split("/oauth")[0] ?? "");
  return url.toString();
}

/**
 * Exchanges the authorization code (from the EMR redirect) for access tokens.
 */
export async function exchangeSmartCode(params: {
  tokenEndpoint: string;
  code: string;
  clientId: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  patientId: string | null;
}> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
  });

  const res = await fetch(params.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }

  const data = await res.json() as Record<string, unknown>;
  return {
    accessToken: data["access_token"] as string,
    refreshToken: (data["refresh_token"] as string | undefined) ?? null,
    expiresIn: (data["expires_in"] as number | undefined) ?? 3600,
    patientId: (data["patient"] as string | undefined) ?? null,
  };
}

// ── FHIR Data Fetcher ─────────────────────────────────────────

export class FhirClient {
  private baseUrl: string;
  private accessToken: string;

  constructor(baseUrl: string, accessToken: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.accessToken = accessToken;
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        Accept: "application/fhir+json",
      },
    });
    if (!res.ok) {
      throw new Error(`FHIR request failed: ${res.status} ${res.statusText} — ${path}`);
    }
    return res.json() as Promise<T>;
  }

  /**
   * Fetches today's and tomorrow's appointments for a provider.
   * @param practitionerId - The FHIR Practitioner resource ID for the provider
   */
  async getAppointmentsForDate(
    practitionerId: string,
    date: string // YYYY-MM-DD
  ): Promise<FhirAppointment[]> {
    const bundle = await this.get<FhirBundle<FhirAppointment>>(
      `/Appointment?actor=Practitioner/${practitionerId}&date=${date}&_sort=date&_count=50`
    );
    return bundle.entry?.map((e) => e.resource) ?? [];
  }

  /**
   * Fetches a patient's basic demographic info.
   * @param patientId - The FHIR Patient resource ID
   */
  async getPatient(patientId: string): Promise<FhirPatient> {
    return this.get<FhirPatient>(`/Patient/${patientId}`);
  }
}

// ── Data Mappers ──────────────────────────────────────────────
// Convert FHIR resources into our internal types

export function mapFhirPatient(fhir: FhirPatient): Partial<Patient> {
  const name = fhir.name?.[0];
  const given = name?.given?.join(" ") ?? "";
  const family = name?.family ?? "";
  return {
    fhirPatientId: fhir.id,
    displayName: `${given} ${family}`.trim() || "Unknown Patient",
  };
}

export function mapFhirAppointment(
  fhir: FhirAppointment,
  orgId: string
): Partial<Appointment> {
  const serviceCode = fhir.serviceType?.[0]?.coding?.[0]?.code ?? "other";
  return {
    orgId,
    fhirAppointmentId: fhir.id,
    scheduledStart: fhir.start ?? new Date().toISOString(),
    scheduledEnd: fhir.end ?? new Date().toISOString(),
    status: mapFhirStatus(fhir.status),
    visitType: mapServiceCode(serviceCode),
  };
}

function mapFhirStatus(
  status: string
): Appointment["status"] {
  const map: Record<string, Appointment["status"]> = {
    proposed: "scheduled",
    pending: "scheduled",
    booked: "confirmed",
    "checked-in": "arrived",
    fulfilled: "completed",
    cancelled: "cancelled",
    noshow: "no_show",
    "entered-in-error": "cancelled",
  };
  return map[status] ?? "scheduled";
}

function mapServiceCode(code: string): Appointment["visitType"] {
  if (code.includes("wound")) return "wound_care";
  if (code.includes("PT") || code.includes("physical")) return "physical_therapy";
  if (code.includes("OT") || code.includes("occupational")) return "occupational_therapy";
  if (code.includes("SLP") || code.includes("speech")) return "speech_therapy";
  if (code.includes("physician") || code.includes("MD")) return "home_visit_physician";
  if (code.includes("nurs")) return "nursing";
  return "other";
}

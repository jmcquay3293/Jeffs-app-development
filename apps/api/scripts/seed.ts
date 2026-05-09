// ============================================================
// Database Seed Script
// Creates test data so you can log in and see a working app.
//
// Run: pnpm --filter api seed
//
// Creates:
//   - 1 organization: "Demo Home Health Agency"
//   - 3 users: admin, provider (Dr. Jane Smith), provider (Dr. Bob Johnson)
//   - 5 patients
//   - 8 appointments for today (mixed visit types)
//   - 2 message threads
// ============================================================

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { encryptForDb, getKmsKeyArn } from "../src/lib/crypto-helpers";

const prisma = new PrismaClient();
const kmsKey = getKmsKeyArn();

async function main() {
  console.log("🌱 Seeding database...\n");

  // ── Clean existing data ───────────────────────────────────
  await prisma.message.deleteMany();
  await prisma.thread.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.routePlan.deleteMany();
  await prisma.fhirConnection.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organization.deleteMany();
  console.log("  ✓ Cleared existing data");

  // ── Organization ──────────────────────────────────────────
  const org = await prisma.organization.create({
    data: {
      name: "Demo Home Health Agency",
      planTier: "professional",
    },
  });
  console.log(`  ✓ Organization: ${org.name}`);

  // ── Users ─────────────────────────────────────────────────
  const adminUser = await prisma.user.create({
    data: {
      orgId: org.id,
      cognitoSub: "dev-admin-001",
      emailEncrypted: await encryptForDb("admin@demohomehealth.com", kmsKey) ?? "",
      role: "admin",
      firstName: "Admin",
      lastName: "User",
    },
  });

  const provider1 = await prisma.user.create({
    data: {
      orgId: org.id,
      cognitoSub: "dev-provider-001",
      emailEncrypted: await encryptForDb("jane.smith@demohomehealth.com", kmsKey) ?? "",
      role: "provider",
      firstName: "Jane",
      lastName: "Smith",
      specialty: "Wound Care",
    },
  });

  const provider2 = await prisma.user.create({
    data: {
      orgId: org.id,
      cognitoSub: "dev-provider-002",
      emailEncrypted: await encryptForDb("bob.johnson@demohomehealth.com", kmsKey) ?? "",
      role: "provider",
      firstName: "Bob",
      lastName: "Johnson",
      specialty: "Home Visit Physician",
    },
  });

  console.log("  ✓ Users:");
  console.log("      admin@demohomehealth.com  (role: admin)");
  console.log("      jane.smith@demohomehealth.com  (role: provider, specialty: Wound Care)");
  console.log("      bob.johnson@demohomehealth.com (role: provider, specialty: Home Visit Physician)");

  // ── Patients ──────────────────────────────────────────────
  const patientData = [
    { fhirId: "pt-001", name: "Margaret Thompson", mrn: "MRN-10001" },
    { fhirId: "pt-002", name: "Robert Davis",      mrn: "MRN-10002" },
    { fhirId: "pt-003", name: "Patricia Wilson",   mrn: "MRN-10003" },
    { fhirId: "pt-004", name: "Charles Martinez",  mrn: "MRN-10004" },
    { fhirId: "pt-005", name: "Dorothy Anderson",  mrn: "MRN-10005" },
  ];

  const createdPatients = [];
  for (const p of patientData) {
    const patient = await prisma.patient.create({
      data: {
        orgId: org.id,
        fhirPatientId: p.fhirId,
        displayNameEncrypted: (await encryptForDb(p.name, kmsKey)) ?? "",
        mrnEncrypted: await encryptForDb(p.mrn, kmsKey),
        timezone: "America/New_York",
      },
    });
    createdPatients.push(patient);
  }
  console.log(`  ✓ ${createdPatients.length} patients`);

  // ── Appointments (today's schedule) ───────────────────────
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  function makeTime(hour: number, minute = 0) {
    const d = new Date(today);
    d.setHours(hour, minute, 0, 0);
    return d;
  }

  const appointmentData = [
    // Dr. Jane Smith's schedule
    {
      providerId: provider1.id,
      patientId: createdPatients[0]!.id,
      start: makeTime(8, 0),
      end: makeTime(9, 0),
      type: "wound_care",
      address: "123 Maple Street, Springfield, IL 62701",
      lat: 39.8011, lng: -89.6447,
      sequence: 1,
      status: "completed",
    },
    {
      providerId: provider1.id,
      patientId: createdPatients[1]!.id,
      start: makeTime(10, 0),
      end: makeTime(11, 0),
      type: "wound_care",
      address: "456 Oak Avenue, Springfield, IL 62702",
      lat: 39.8083, lng: -89.6540,
      sequence: 2,
      status: "in_progress",
    },
    {
      providerId: provider1.id,
      patientId: createdPatients[2]!.id,
      start: makeTime(12, 30),
      end: makeTime(13, 30),
      type: "wound_care",
      address: "789 Elm Drive, Springfield, IL 62703",
      lat: 39.7954, lng: -89.6601,
      sequence: 3,
      status: "scheduled",
    },
    {
      providerId: provider1.id,
      patientId: createdPatients[3]!.id,
      start: makeTime(14, 30),
      end: makeTime(15, 30),
      type: "wound_care",
      address: "321 Pine Street, Springfield, IL 62704",
      lat: 39.8156, lng: -89.6382,
      sequence: 4,
      status: "scheduled",
    },
    // Dr. Bob Johnson's schedule
    {
      providerId: provider2.id,
      patientId: createdPatients[4]!.id,
      start: makeTime(9, 0),
      end: makeTime(10, 0),
      type: "home_visit_physician",
      address: "654 Cedar Lane, Springfield, IL 62705",
      lat: 39.7902, lng: -89.6720,
      sequence: 1,
      status: "confirmed",
    },
    {
      providerId: provider2.id,
      patientId: createdPatients[0]!.id,
      start: makeTime(11, 0),
      end: makeTime(12, 0),
      type: "home_visit_physician",
      address: "123 Maple Street, Springfield, IL 62701",
      lat: 39.8011, lng: -89.6447,
      sequence: 2,
      status: "scheduled",
    },
    {
      providerId: provider2.id,
      patientId: createdPatients[2]!.id,
      start: makeTime(13, 0),
      end: makeTime(14, 0),
      type: "home_visit_physician",
      address: "789 Elm Drive, Springfield, IL 62703",
      lat: 39.7954, lng: -89.6601,
      sequence: 3,
      status: "scheduled",
    },
    {
      providerId: provider2.id,
      patientId: createdPatients[1]!.id,
      start: makeTime(15, 0),
      end: makeTime(16, 0),
      type: "physical_therapy",
      address: "456 Oak Avenue, Springfield, IL 62702",
      lat: 39.8083, lng: -89.6540,
      sequence: 4,
      status: "scheduled",
    },
  ];

  for (const appt of appointmentData) {
    await prisma.appointment.create({
      data: {
        orgId: org.id,
        providerId: appt.providerId,
        patientId: appt.patientId,
        scheduledStart: appt.start,
        scheduledEnd: appt.end,
        visitType: appt.type,
        status: appt.status,
        addressEncrypted: (await encryptForDb(appt.address, kmsKey)) ?? "",
        lat: appt.lat,
        lng: appt.lng,
        routeSequence: appt.sequence,
      },
    });
  }
  console.log(`  ✓ ${appointmentData.length} appointments for today`);

  // ── Message Threads ───────────────────────────────────────
  const thread1 = await prisma.thread.create({
    data: {
      orgId: org.id,
      threadType: "provider_provider",
      participantIds: [provider1.id, provider2.id],
      lastMessageAt: new Date(),
    },
  });

  const messageBody1 = "Hey Bob, just finished the wound care visit at 123 Maple. The wound is healing well — left notes in the chart.";
  await prisma.message.create({
    data: {
      orgId: org.id,
      threadId: thread1.id,
      senderId: provider1.id,
      bodyEncrypted: (await encryptForDb(messageBody1, kmsKey)) ?? "",
      messageType: "in_app",
    },
  });

  const messageBody2 = "Thanks Jane! I'll check the chart before my 11am visit. See you at the team meeting tomorrow.";
  await prisma.message.create({
    data: {
      orgId: org.id,
      threadId: thread1.id,
      senderId: provider2.id,
      bodyEncrypted: (await encryptForDb(messageBody2, kmsKey)) ?? "",
      messageType: "in_app",
    },
  });

  const thread2 = await prisma.thread.create({
    data: {
      orgId: org.id,
      threadType: "provider_provider",
      participantIds: [adminUser.id, provider1.id],
      lastMessageAt: new Date(Date.now() - 3600000),
    },
  });

  const messageBody3 = "Jane, your schedule for next week has been updated. Please check and confirm your availability.";
  await prisma.message.create({
    data: {
      orgId: org.id,
      threadId: thread2.id,
      senderId: adminUser.id,
      bodyEncrypted: (await encryptForDb(messageBody3, kmsKey)) ?? "",
      messageType: "in_app",
    },
  });

  console.log("  ✓ 2 message threads with sample messages");

  // ── Summary ───────────────────────────────────────────────
  console.log("\n✅ Seed complete! Test credentials:\n");
  console.log("  POST http://localhost:3001/auth/dev-login");
  console.log('  Body: { "email": "jane.smith@demohomehealth.com" }');
  console.log('     or { "email": "bob.johnson@demohomehealth.com" }');
  console.log('     or { "email": "admin@demohomehealth.com" }\n');
  console.log("  API docs: http://localhost:3001/docs");
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

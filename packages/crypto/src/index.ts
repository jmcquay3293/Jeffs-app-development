// ============================================================
// HIPAA-Compliant Encryption Package
//
// Uses AWS KMS (Key Management Service) to generate and manage
// encryption keys. Patient data (PHI) is encrypted with
// AES-256-GCM before being stored in the database.
//
// How it works:
// 1. AWS KMS generates a "data key" (random AES-256 key)
// 2. We use that key to encrypt the PHI text locally (fast)
// 3. We store the encrypted text + the encrypted copy of the key
// 4. To decrypt, we ask KMS to decrypt the key, then decrypt text
//
// This pattern is called "envelope encryption" and is the AWS
// recommended approach for HIPAA-compliant data storage.
// ============================================================

import {
  KMSClient,
  GenerateDataKeyCommand,
  DecryptCommand,
} from "@aws-sdk/client-kms";
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

// ── Constants ─────────────────────────────────────────────────
const ALGORITHM = "aes-256-gcm";
const KEY_SPEC = "AES_256";
const AUTH_TAG_LENGTH = 16; // bytes
const IV_LENGTH = 12; // bytes (recommended for GCM)

// ── KMS Client ────────────────────────────────────────────────
let kmsClient: KMSClient | null = null;

function getKmsClient(): KMSClient {
  if (!kmsClient) {
    kmsClient = new KMSClient({ region: process.env["AWS_REGION"] ?? "us-east-1" });
  }
  return kmsClient;
}

// ── Types ─────────────────────────────────────────────────────

/**
 * The format stored in the database for encrypted PHI.
 * All fields are base64-encoded strings.
 */
export interface EncryptedField {
  /** AES-256-GCM encrypted ciphertext (base64) */
  ciphertext: string;
  /** Initialization vector used for encryption (base64) */
  iv: string;
  /** GCM authentication tag — verifies data integrity (base64) */
  authTag: string;
  /** The AES-256 data key, itself encrypted by KMS (base64) */
  encryptedDataKey: string;
}

// ── Encrypt ───────────────────────────────────────────────────

/**
 * Encrypts a string value containing PHI using AES-256-GCM.
 *
 * @param plaintext - The sensitive data to encrypt (e.g., patient address)
 * @param kmsKeyArn - The ARN of your AWS KMS Customer Managed Key
 * @returns EncryptedField object to store in the database
 *
 * @example
 * const encrypted = await encrypt("123 Main St, Anytown USA", process.env.KMS_KEY_ARN);
 * // Store encrypted in database
 */
export async function encrypt(
  plaintext: string,
  kmsKeyArn: string
): Promise<EncryptedField> {
  const client = getKmsClient();

  // Step 1: Ask KMS to generate a fresh AES-256 data key
  const { Plaintext: dataKey, CiphertextBlob: encryptedDataKey } =
    await client.send(
      new GenerateDataKeyCommand({
        KeyId: kmsKeyArn,
        KeySpec: KEY_SPEC,
      })
    );

  if (!dataKey || !encryptedDataKey) {
    throw new Error("KMS failed to generate data key");
  }

  // Step 2: Generate a random IV (initialization vector)
  // IV must be unique for every encryption operation
  const iv = randomBytes(IV_LENGTH);

  // Step 3: Encrypt the plaintext with the data key
  const cipher = createCipheriv(ALGORITHM, Buffer.from(dataKey), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  // Step 4: Zero out the plaintext data key from memory
  dataKey.fill(0);

  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    encryptedDataKey: Buffer.from(encryptedDataKey).toString("base64"),
  };
}

// ── Decrypt ───────────────────────────────────────────────────

/**
 * Decrypts an EncryptedField back to its original plaintext.
 *
 * @param field - The EncryptedField object retrieved from the database
 * @returns The original plaintext string
 *
 * @example
 * const address = await decrypt(patient.address_encrypted);
 * // "123 Main St, Anytown USA"
 */
export async function decrypt(field: EncryptedField): Promise<string> {
  const client = getKmsClient();

  // Step 1: Ask KMS to decrypt the data key
  const { Plaintext: dataKey } = await client.send(
    new DecryptCommand({
      CiphertextBlob: Buffer.from(field.encryptedDataKey, "base64"),
    })
  );

  if (!dataKey) {
    throw new Error("KMS failed to decrypt data key");
  }

  // Step 2: Decrypt the ciphertext using the recovered data key
  const decipher = createDecipheriv(
    ALGORITHM,
    Buffer.from(dataKey),
    Buffer.from(field.iv, "base64"),
    { authTagLength: AUTH_TAG_LENGTH }
  );
  decipher.setAuthTag(Buffer.from(field.authTag, "base64"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(field.ciphertext, "base64")),
    decipher.final(),
  ]);

  // Step 3: Zero out the data key from memory
  dataKey.fill(0);

  return decrypted.toString("utf8");
}

// ── Serialization helpers ─────────────────────────────────────
// These convert between EncryptedField object and a single
// JSON string that can be stored in a database column.

export function serializeEncrypted(field: EncryptedField): string {
  return JSON.stringify(field);
}

export function deserializeEncrypted(raw: string): EncryptedField {
  return JSON.parse(raw) as EncryptedField;
}

// ── Convenience: encrypt for DB storage ──────────────────────

/**
 * Encrypts a value and returns a JSON string ready to store in a DB column.
 * Returns null if the value is null/undefined (no encryption needed).
 */
export async function encryptForDb(
  value: string | null | undefined,
  kmsKeyArn: string
): Promise<string | null> {
  if (value == null || value === "") return null;
  const encrypted = await encrypt(value, kmsKeyArn);
  return serializeEncrypted(encrypted);
}

/**
 * Decrypts a JSON string from a DB column back to plaintext.
 * Returns null if the stored value is null.
 */
export async function decryptFromDb(
  stored: string | null
): Promise<string | null> {
  if (!stored) return null;
  const field = deserializeEncrypted(stored);
  return decrypt(field);
}

// ── For local development (no AWS KMS) ───────────────────────
// When NODE_ENV=development and no KMS key is set,
// we use a simple XOR "encryption" so the app still runs locally
// WITHOUT real encryption. This MUST NEVER be used in production.

export function isDevMode(): boolean {
  return (
    process.env["NODE_ENV"] === "development" &&
    !process.env["KMS_KEY_ARN"]
  );
}

const DEV_KEY = Buffer.from(
  "dev-only-not-hipaa-compliant-key-32bytes!",
  "utf8"
).slice(0, 32);

export async function encryptDev(plaintext: string): Promise<EncryptedField> {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", DEV_KEY, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    encryptedDataKey: "DEV_MODE_NO_KMS",
  };
}

export async function decryptDev(field: EncryptedField): Promise<string> {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    DEV_KEY,
    Buffer.from(field.iv, "base64"),
    { authTagLength: AUTH_TAG_LENGTH }
  );
  decipher.setAuthTag(Buffer.from(field.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(field.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

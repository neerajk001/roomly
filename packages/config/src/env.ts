import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/** Optional URL that tolerates an empty value (common in .env files). */
const optionalUrl = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.url().optional(),
);

/** Optional string that tolerates an empty value. */
const optionalString = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().optional(),
);

let rootEnvLoaded = false;

/**
 * Loads the repo-root `.env` (if present) using Node's built-in env file
 * support. Next.js only reads `.env` from the app directory, but the spec
 * keeps a single `.env` at the repo root for web and worker. Never overrides
 * variables that are already set.
 */
export function loadRootEnvFile(): void {
  if (rootEnvLoaded) return;
  rootEnvLoaded = true;
  let dir = process.cwd();
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(dir, ".env");
    if (fs.existsSync(candidate)) {
      try {
        process.loadEnvFile(candidate);
      } catch {
        // Malformed .env: let the zod schema report missing/invalid values.
      }
      return;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

/**
 * Server environment variables. Parsed once at import time; the app fails to
 * boot with a readable error if anything is missing or malformed.
 */
export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

    // core
    APP_URL: z.url().default("http://localhost:3000"),
    DATABASE_URL: z
      .string()
      .min(1, "DATABASE_URL is required")
      .startsWith("postgresql://", "DATABASE_URL must be a postgresql:// URL"),
    // Optional direct (non-pooled) Postgres URL for pg-boss. Only needed when
    // DATABASE_URL points at a transaction pooler; otherwise it falls back.
    QUEUE_DATABASE_URL: optionalUrl,
    QUEUE_SCHEMA: z
      .string()
      .regex(/^[a-z_][a-z0-9_]{0,49}$/)
      .default("pgboss"),

    // auth
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: optionalUrl,
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    AUTH_REQUIRE_EMAIL_VERIFICATION: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    // Dev-only convenience: signs every request in as a local dev user.
    // Ignored unless NODE_ENV !== "production" (enforced in server code).
    DEV_AUTH_BYPASS: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),

    // storage
    // `s3` keeps local MinIO/CI working; `cloudinary` is the production provider.
    STORAGE_PROVIDER: z.enum(["s3", "cloudinary"]).default("s3"),
    S3_ENDPOINT: z.url().default("http://localhost:9000"),
    S3_REGION: z.string().default("auto"),
    S3_BUCKET: z.string().default("roomdesigner"),
    S3_ACCESS_KEY_ID: z.string().default(""),
    S3_SECRET_ACCESS_KEY: z.string().default(""),
    S3_PUBLIC_BASE_URL: optionalUrl,

    // Cloudinary (STORAGE_PROVIDER=cloudinary). Keep these server-side only.
    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,

    // rendered image previews (lower in dev to save bandwidth/time)
    WEB_RENDER_MAX_PX: z.coerce.number().int().positive().max(4096).default(2048),

    // ai
    IMAGE_PROVIDER: z.enum(["fake", "openai"]).default("fake"),
    OPENAI_API_KEY: optionalString,
    OPENAI_IMAGE_MODEL: optionalString,
    ADVICE_PROVIDER: z.enum(["fake", "openai"]).default("fake"),
    OPENAI_ADVICE_MODEL: optionalString,
    // Conservative per-request accounting allowance, not a provider-enforced billing cap.
    ADVICE_CALL_BUDGET_MICROS: z.coerce.number().int().positive().max(10_000_000).default(250_000),
    MAX_DAILY_SPEND_USD: z.coerce.number().positive().default(5),
    SIGNUP_FREE_CREDITS: z.coerce.number().int().positive().default(3),

    // email
    EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
    RESEND_API_KEY: optionalString,
    EMAIL_FROM: optionalString,

    // billing (V5)
    BILLING_ENFORCEMENT: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    BILLING_PROVIDER: optionalString.refine(
      (v) => v === undefined || v === "dodo",
      "Choose dodo or leave billing disabled.",
    ),
    BILLING_API_KEY: optionalString,
    BILLING_WEBHOOK_SECRET: optionalString,
    BILLING_MODE: z.enum(["test", "live"]).default("test"),
    DODO_BUSINESS_ID: optionalString,
    DODO_HOME_PRODUCT_ID: optionalString,
    DODO_PRO_PRODUCT_ID: optionalString,
    DODO_TOPUP_PRODUCT_ID: optionalString,

    // worker health probe (0 disables the listener)
    WORKER_HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(3002),

    // observability (V6)
    SENTRY_DSN: optionalString,
  })
  .superRefine((env, ctx) => {
    if (env.BILLING_PROVIDER === "dodo") {
      if (env.BILLING_MODE === "live" && !env.BILLING_ENFORCEMENT)
        ctx.addIssue({
          code: "custom",
          path: ["BILLING_ENFORCEMENT"],
          message: "Live billing requires enabled subscription enforcement.",
        });
      for (const key of [
        "BILLING_API_KEY",
        "BILLING_WEBHOOK_SECRET",
        "DODO_BUSINESS_ID",
        "DODO_HOME_PRODUCT_ID",
        "DODO_PRO_PRODUCT_ID",
        "DODO_TOPUP_PRODUCT_ID",
      ] as const)
        if (!env[key])
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: "Required when Dodo billing is enabled.",
          });
      const ids = [
        env.DODO_HOME_PRODUCT_ID,
        env.DODO_PRO_PRODUCT_ID,
        env.DODO_TOPUP_PRODUCT_ID,
      ].filter(Boolean);
      for (const key of [
        "DODO_BUSINESS_ID",
        "DODO_HOME_PRODUCT_ID",
        "DODO_PRO_PRODUCT_ID",
        "DODO_TOPUP_PRODUCT_ID",
      ] as const)
        if (env[key] && !/^[a-zA-Z0-9_-]{1,160}$/.test(env[key]))
          ctx.addIssue({ code: "custom", path: [key], message: "Invalid Dodo identifier." });
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({
          code: "custom",
          path: ["DODO_HOME_PRODUCT_ID"],
          message: "Each billing offer needs a distinct product ID.",
        });
      if (env.BILLING_MODE === "live" && !env.APP_URL.startsWith("https://"))
        ctx.addIssue({
          code: "custom",
          path: ["APP_URL"],
          message: "Live billing requires HTTPS.",
        });
    }
    if (env.NODE_ENV === "production" && env.SIGNUP_FREE_CREDITS !== 3)
      ctx.addIssue({
        code: "custom",
        path: ["SIGNUP_FREE_CREDITS"],
        message: "Production trial allowance must be 3 credits.",
      });
    if (env.ADVICE_PROVIDER === "openai" && (!env.OPENAI_API_KEY || !env.OPENAI_ADVICE_MODEL))
      ctx.addIssue({
        code: "custom",
        path: ["OPENAI_ADVICE_MODEL"],
        message:
          "OpenAI advice requires OPENAI_API_KEY and an explicitly chosen OPENAI_ADVICE_MODEL.",
      });
  });

/**
 * Client environment variables (NEXT_PUBLIC_*). Everything the browser needs
 * must be listed here; the server schema must never leak into the client.
 */
export const clientEnvSchema = z.object({});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;

function parse<TSchema extends z.ZodType>(
  schema: TSchema,
  source: Record<string, string | undefined>,
  label: string,
): z.output<TSchema> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid ${label} environment variables:\n${issues}`);
  }
  return result.data;
}

let cachedServerEnv: ServerEnv | undefined;
export function getServerEnv(): ServerEnv {
  if (!cachedServerEnv) {
    loadRootEnvFile();
    cachedServerEnv = parse(serverEnvSchema, process.env, "server");
  }
  return cachedServerEnv;
}

let cachedClientEnv: ClientEnv | undefined;
export function getClientEnv(): ClientEnv {
  if (!cachedClientEnv) {
    loadRootEnvFile();
    cachedClientEnv = parse(clientEnvSchema, process.env, "client");
  }
  return cachedClientEnv;
}

import { describe, expect, it } from "vitest";
import { serverEnvSchema } from "./env";

const validEnv = {
  NODE_ENV: "test",
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/roomdesigner",
  BETTER_AUTH_SECRET: "a-very-long-secret-value-for-tests-1234",
  AUTH_REQUIRE_EMAIL_VERIFICATION: "false",
};

describe("serverEnvSchema", () => {
  it("requires a complete distinct Dodo catalog and explicit safe live rollout", () => {
    expect(serverEnvSchema.safeParse({ ...validEnv, BILLING_PROVIDER: "dodo" }).success).toBe(
      false,
    );
    const billing = {
      ...validEnv,
      BILLING_PROVIDER: "dodo",
      BILLING_API_KEY: "fixture",
      BILLING_WEBHOOK_SECRET: "fixture",
      DODO_BUSINESS_ID: "bus_fixture",
      DODO_HOME_PRODUCT_ID: "pdt_home",
      DODO_PRO_PRODUCT_ID: "pdt_pro",
      DODO_TOPUP_PRODUCT_ID: "pdt_topup",
    };
    expect(serverEnvSchema.safeParse(billing).success).toBe(true);
    expect(serverEnvSchema.safeParse({ ...billing, DODO_PRO_PRODUCT_ID: "pdt_home" }).success).toBe(
      false,
    );
    expect(serverEnvSchema.safeParse({ ...billing, DODO_PRO_PRODUCT_ID: "bad/id" }).success).toBe(
      false,
    );
    expect(serverEnvSchema.safeParse({ ...billing, BILLING_MODE: "live" }).success).toBe(false);
    expect(
      serverEnvSchema.safeParse({
        ...billing,
        BILLING_MODE: "live",
        BILLING_ENFORCEMENT: "true",
        APP_URL: "https://room.example",
      }).success,
    ).toBe(true);
  });
  it("requires the approved production trial allowance and validates the rollout switch", () => {
    expect(serverEnvSchema.parse(validEnv).BILLING_ENFORCEMENT).toBe(false);
    expect(
      serverEnvSchema.parse({ ...validEnv, BILLING_ENFORCEMENT: "true" }).BILLING_ENFORCEMENT,
    ).toBe(true);
    expect(
      serverEnvSchema.safeParse({ ...validEnv, NODE_ENV: "production", SIGNUP_FREE_CREDITS: "12" })
        .success,
    ).toBe(false);
    expect(
      serverEnvSchema.safeParse({ ...validEnv, NODE_ENV: "production", SIGNUP_FREE_CREDITS: "3" })
        .success,
    ).toBe(true);
    expect(serverEnvSchema.safeParse({ ...validEnv, BILLING_ENFORCEMENT: "yes" }).success).toBe(
      false,
    );
  });
  it("isolates queues using a validated schema identifier", () => {
    expect(serverEnvSchema.parse(validEnv).QUEUE_SCHEMA).toBe("pgboss");
    expect(serverEnvSchema.parse({ ...validEnv, QUEUE_SCHEMA: "pgboss_e2e" }).QUEUE_SCHEMA).toBe(
      "pgboss_e2e",
    );
    for (const schema of ["", "bad-schema", "public.jobs", "x;drop", "a".repeat(51)])
      expect(serverEnvSchema.safeParse({ ...validEnv, QUEUE_SCHEMA: schema }).success).toBe(false);
  });
  it("requires explicit advice model configuration only when enabling the real provider", () => {
    expect(serverEnvSchema.parse(validEnv).ADVICE_PROVIDER).toBe("fake");
    expect(serverEnvSchema.safeParse({ ...validEnv, ADVICE_PROVIDER: "openai" }).success).toBe(
      false,
    );
    expect(
      serverEnvSchema.safeParse({
        ...validEnv,
        ADVICE_PROVIDER: "openai",
        OPENAI_API_KEY: "test-key",
        OPENAI_ADVICE_MODEL: "chosen-model",
      }).success,
    ).toBe(true);
    expect(serverEnvSchema.safeParse({ ...validEnv, ADVICE_CALL_BUDGET_MICROS: "0" }).success).toBe(
      false,
    );
  });
  it("accepts a valid environment and applies defaults", () => {
    const parsed = serverEnvSchema.parse(validEnv);

    expect(parsed.AUTH_REQUIRE_EMAIL_VERIFICATION).toBe(false);
    expect(parsed.SIGNUP_FREE_CREDITS).toBe(3);
    expect(parsed.IMAGE_PROVIDER).toBe("fake");
    expect(parsed.EMAIL_PROVIDER).toBe("console");
  });

  it("coerces numeric strings", () => {
    const parsed = serverEnvSchema.parse({
      ...validEnv,
      SIGNUP_FREE_CREDITS: "5",
      MAX_DAILY_SPEND_USD: "12.5",
    });
    expect(parsed.SIGNUP_FREE_CREDITS).toBe(5);
    expect(parsed.MAX_DAILY_SPEND_USD).toBe(12.5);
  });

  it("fails when DATABASE_URL is missing", () => {
    const result = serverEnvSchema.safeParse({ ...validEnv, DATABASE_URL: undefined });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "DATABASE_URL")).toBe(true);
    }
  });

  it("fails on a malformed DATABASE_URL", () => {
    const result = serverEnvSchema.safeParse({
      ...validEnv,
      DATABASE_URL: "mysql://user:pass@localhost:3306/db",
    });
    expect(result.success).toBe(false);
  });

  it("fails on a short auth secret", () => {
    const result = serverEnvSchema.safeParse({ ...validEnv, BETTER_AUTH_SECRET: "short" });
    expect(result.success).toBe(false);
  });

  it("tolerates empty optional values", () => {
    const parsed = serverEnvSchema.parse({
      ...validEnv,
      BETTER_AUTH_URL: "",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      EMAIL_FROM: "",
    });
    expect(parsed.BETTER_AUTH_URL).toBeUndefined();
    expect(parsed.GOOGLE_CLIENT_ID).toBeUndefined();
  });

  it("rejects an unknown EMAIL_PROVIDER", () => {
    const result = serverEnvSchema.safeParse({ ...validEnv, EMAIL_PROVIDER: "sendgrid" });
    expect(result.success).toBe(false);
  });
});

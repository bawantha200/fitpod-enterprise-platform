-- REVIEW ONLY: generated from the installed Better Auth 1.7.29
-- getAuthTables({ plugins: [expo()] }) metadata and compiled with Kysely's
-- PostgreSQL dialect. This was not produced by the Better Auth CLI because
-- its Kysely generate path introspects the configured database.
--
-- Scope: creates only the Better Auth schema and its four configured core
-- tables: user, session, account, and verification. Expo and Google add no
-- extra tables in the installed configuration. IDs are text because this
-- Better Auth configuration does not request UUID ID generation.
--
-- Indexes: unique user.email; unique session.token; session.userId;
-- account.userId; verification.identifier.
-- Foreign keys: session.userId and account.userId reference auth.user(id)
-- with ON DELETE CASCADE. No public or neon_auth objects are touched.
--
-- Review the generated schema, permissions, and target database before any
-- separately approved execution. This file has not been executed.
BEGIN;

CREATE SCHEMA IF NOT EXISTS "auth";

CREATE TABLE "auth"."user" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "emailVerified" BOOLEAN DEFAULT FALSE NOT NULL,
  "image" TEXT,
  "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX "user_email_uidx" ON "auth"."user" ("email");

CREATE TABLE "auth"."session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "token" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "auth"."user" ("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "session_token_uidx" ON "auth"."session" ("token");
CREATE INDEX "session_userId_idx" ON "auth"."session" ("userId");

CREATE TABLE "auth"."account" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "auth"."user" ("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ,
  "refreshTokenExpiresAt" TIMESTAMPTZ,
  "scope" TEXT,
  "password" TEXT,
  "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL
);

CREATE INDEX "account_userId_idx" ON "auth"."account" ("userId");

CREATE TABLE "auth"."verification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE INDEX "verification_identifier_idx" ON "auth"."verification" ("identifier");

COMMIT;

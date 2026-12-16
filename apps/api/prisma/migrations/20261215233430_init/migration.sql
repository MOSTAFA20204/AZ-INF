-- CreateEnum
CREATE TYPE "CostKind" AS ENUM ('actual', 'estimated', 'forecast');

-- CreateEnum
CREATE TYPE "DataSource" AS ENUM ('provider_api', 'invoice_import', 'manual', 'agent', 'derived');

-- CreateEnum
CREATE TYPE "EnvKind" AS ENUM ('development', 'staging', 'production', 'testing');

-- CreateEnum
CREATE TYPE "AllocMethod" AS ENUM ('equal', 'fixed_percent', 'cpu', 'ram', 'storage', 'bandwidth', 'weighted', 'manual');

-- CreateEnum
CREATE TYPE "IdlePolicy" AS ENUM ('spread', 'overhead');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('connected', 'disconnected', 'auth_failed', 'syncing', 'sync_failed', 'manual');

-- CreateEnum
CREATE TYPE "BillingModel" AS ENUM ('fixed_monthly', 'annual', 'hourly', 'per_second', 'per_request', 'per_gb', 'per_transaction', 'tiered', 'usage');

-- CreateEnum
CREATE TYPE "ClientStatus" AS ENUM ('prospect', 'active', 'paused', 'churned');

-- CreateEnum
CREATE TYPE "RevenueKind" AS ENUM ('recurring', 'one_time', 'annual_prepaid', 'usage');

-- CreateEnum
CREATE TYPE "CostCategory" AS ENUM ('infrastructure', 'third_party', 'labor', 'overhead', 'one_time', 'credit');

-- CreateEnum
CREATE TYPE "PaidBy" AS ENUM ('azteac', 'client');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "mfa_secret_enc" TEXT,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_logins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" TEXT[],

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "user_client_scopes" (
    "user_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,

    CONSTRAINT "user_client_scopes_pkey" PRIMARY KEY ("user_id","client_id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "mfa_verified" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "request_id" TEXT,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "status" "ClientStatus" NOT NULL DEFAULT 'active',
    "billing_currency" CHAR(3) NOT NULL,
    "contact_name" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "contract_ref" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revenue_lines" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "project_id" UUID,
    "kind" "RevenueKind" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(20,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE,
    "source" "DataSource" NOT NULL DEFAULT 'manual',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revenue_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "project_type" TEXT NOT NULL,
    "tech_stack" TEXT[],
    "repo_url" TEXT,
    "deployment_notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "environments" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "kind" "EnvKind" NOT NULL,
    "name" TEXT NOT NULL,
    "domains" TEXT[],

    CONSTRAINT "environments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "providers" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "capabilities" JSONB NOT NULL,
    "docs_url" TEXT,

    CONSTRAINT "providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_accounts" (
    "id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "external_account_id" TEXT,
    "paid_by" "PaidBy" NOT NULL DEFAULT 'azteac',
    "client_id" UUID,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'manual',
    "last_synced_at" TIMESTAMP(3),
    "last_error" TEXT,

    CONSTRAINT "provider_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "encrypted_credentials" (
    "provider_account_id" UUID NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "auth_tag" BYTEA NOT NULL,
    "wrapped_dek" BYTEA NOT NULL,
    "kek_version" INTEGER NOT NULL,
    "scopes" TEXT[],
    "rotated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "encrypted_credentials_pkey" PRIMARY KEY ("provider_account_id")
);

-- CreateTable
CREATE TABLE "infrastructure_resources" (
    "id" UUID NOT NULL,
    "provider_account_id" UUID,
    "parent_id" UUID,
    "resource_type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "external_id" TEXT,
    "region" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "spec" JSONB NOT NULL DEFAULT '{}',
    "capacity_cpu" DECIMAL(12,3),
    "capacity_ram_mb" DECIMAL(14,2),
    "capacity_disk_gb" DECIMAL(14,2),
    "capacity_bw_gb" DECIMAL(14,2),
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "source" "DataSource" NOT NULL DEFAULT 'manual',
    "active_from" DATE NOT NULL,
    "active_to" DATE,
    "renewal_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "infrastructure_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_plans" (
    "id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "billing_model" "BillingModel" NOT NULL,
    "currency" CHAR(3) NOT NULL,

    CONSTRAINT "pricing_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_history" (
    "id" UUID NOT NULL,
    "pricing_plan_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "unit_price" DECIMAL(20,6) NOT NULL,
    "unit_size" DECIMAL(20,6) NOT NULL DEFAULT 1,
    "unit" TEXT NOT NULL DEFAULT 'month',
    "included_quantity" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "tiers" JSONB,
    "monthly_cap" DECIMAL(20,6),
    "tax_rate" DECIMAL(8,6) NOT NULL DEFAULT 0,
    "discount_rate" DECIMAL(8,6) NOT NULL DEFAULT 0,
    "fixed_fee" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "source" "DataSource" NOT NULL DEFAULT 'manual',
    "evidence_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "pricing_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "base" CHAR(3) NOT NULL,
    "quote" CHAR(3) NOT NULL,
    "rate_date" DATE NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "source" TEXT NOT NULL,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("base","quote","rate_date","source")
);

-- CreateTable
CREATE TABLE "cost_entries" (
    "id" UUID NOT NULL,
    "resource_id" UUID,
    "provider_account_id" UUID,
    "environment_id" UUID,
    "category" "CostCategory" NOT NULL DEFAULT 'infrastructure',
    "kind" "CostKind" NOT NULL,
    "source" "DataSource" NOT NULL,
    "confidence" DECIMAL(3,2) NOT NULL DEFAULT 1,
    "description" TEXT,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "quantity" DECIMAL(20,6),
    "unit" TEXT,
    "amount" DECIMAL(20,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "fx_rate" DECIMAL(20,10) NOT NULL,
    "fx_fallback" BOOLEAN NOT NULL DEFAULT false,
    "amount_base" DECIMAL(20,6) NOT NULL,
    "pricing_history_id" UUID,
    "invoice_ref" TEXT,
    "superseded_by" UUID,
    "is_adjustment" BOOLEAN NOT NULL DEFAULT false,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "cost_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_periods" (
    "month" TEXT NOT NULL,
    "closed_at" TIMESTAMP(3),
    "closed_by" UUID,

    CONSTRAINT "billing_periods_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "allocation_rules" (
    "id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "method" "AllocMethod" NOT NULL,
    "idle_policy" "IdlePolicy" NOT NULL DEFAULT 'spread',
    "weights" JSONB,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "version" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "allocation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_rule_shares" (
    "rule_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "percent" DECIMAL(9,6),
    "fixed_amount" DECIMAL(20,6),

    CONSTRAINT "allocation_rule_shares_pkey" PRIMARY KEY ("rule_id","environment_id")
);

-- CreateTable
CREATE TABLE "resource_usage_snapshots" (
    "id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" DECIMAL(20,6) NOT NULL,
    "source" "DataSource" NOT NULL DEFAULT 'manual',

    CONSTRAINT "resource_usage_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_runs" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "is_adjustment" BOOLEAN NOT NULL DEFAULT false,
    "triggered_by" UUID,
    "warnings" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "allocation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_allocations" (
    "id" UUID NOT NULL,
    "allocation_run_id" UUID NOT NULL,
    "cost_entry_id" UUID NOT NULL,
    "environment_id" UUID,
    "rule_id" UUID,
    "share" DECIMAL(14,12) NOT NULL,
    "amount_base" DECIMAL(20,6) NOT NULL,
    "basis" JSONB NOT NULL,

    CONSTRAINT "cost_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "entity" TEXT,
    "entity_id" TEXT,
    "dedup_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acked_at" TIMESTAMP(3),
    "acked_by" UUID,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_at_idx" ON "audit_logs"("entity", "entity_id", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "clients_code_key" ON "clients"("code");

-- CreateIndex
CREATE INDEX "revenue_lines_client_id_period_start_idx" ON "revenue_lines"("client_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "projects_client_id_name_key" ON "projects"("client_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "environments_project_id_name_key" ON "environments"("project_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "providers_slug_key" ON "providers"("slug");

-- CreateIndex
CREATE INDEX "infrastructure_resources_resource_type_status_idx" ON "infrastructure_resources"("resource_type", "status");

-- CreateIndex
CREATE INDEX "infrastructure_resources_renewal_date_idx" ON "infrastructure_resources"("renewal_date");

-- CreateIndex
CREATE UNIQUE INDEX "infrastructure_resources_provider_account_id_external_id_key" ON "infrastructure_resources"("provider_account_id", "external_id");

-- CreateIndex
CREATE INDEX "pricing_history_pricing_plan_id_effective_from_idx" ON "pricing_history"("pricing_plan_id", "effective_from" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "cost_entries_idempotency_key_key" ON "cost_entries"("idempotency_key");

-- CreateIndex
CREATE INDEX "cost_entries_period_start_kind_idx" ON "cost_entries"("period_start", "kind");

-- CreateIndex
CREATE INDEX "cost_entries_resource_id_period_start_idx" ON "cost_entries"("resource_id", "period_start");

-- CreateIndex
CREATE INDEX "cost_entries_provider_account_id_period_start_idx" ON "cost_entries"("provider_account_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_rules_resource_id_version_key" ON "allocation_rules"("resource_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "resource_usage_snapshots_resource_id_environment_id_month_m_key" ON "resource_usage_snapshots"("resource_id", "environment_id", "month", "metric", "source");

-- CreateIndex
CREATE INDEX "allocation_runs_month_started_at_idx" ON "allocation_runs"("month", "started_at" DESC);

-- CreateIndex
CREATE INDEX "cost_allocations_environment_id_allocation_run_id_idx" ON "cost_allocations"("environment_id", "allocation_run_id");

-- CreateIndex
CREATE INDEX "cost_allocations_allocation_run_id_cost_entry_id_idx" ON "cost_allocations"("allocation_run_id", "cost_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "alerts_dedup_key_key" ON "alerts"("dedup_key");

-- CreateIndex
CREATE INDEX "alerts_status_created_at_idx" ON "alerts"("status", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_client_scopes" ADD CONSTRAINT "user_client_scopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_client_scopes" ADD CONSTRAINT "user_client_scopes_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_lines" ADD CONSTRAINT "revenue_lines_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revenue_lines" ADD CONSTRAINT "revenue_lines_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "environments" ADD CONSTRAINT "environments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_accounts" ADD CONSTRAINT "provider_accounts_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_accounts" ADD CONSTRAINT "provider_accounts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encrypted_credentials" ADD CONSTRAINT "encrypted_credentials_provider_account_id_fkey" FOREIGN KEY ("provider_account_id") REFERENCES "provider_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "infrastructure_resources" ADD CONSTRAINT "infrastructure_resources_provider_account_id_fkey" FOREIGN KEY ("provider_account_id") REFERENCES "provider_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "infrastructure_resources" ADD CONSTRAINT "infrastructure_resources_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "infrastructure_resources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_plans" ADD CONSTRAINT "pricing_plans_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "infrastructure_resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_history" ADD CONSTRAINT "pricing_history_pricing_plan_id_fkey" FOREIGN KEY ("pricing_plan_id") REFERENCES "pricing_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "infrastructure_resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_provider_account_id_fkey" FOREIGN KEY ("provider_account_id") REFERENCES "provider_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_pricing_history_id_fkey" FOREIGN KEY ("pricing_history_id") REFERENCES "pricing_history"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_superseded_by_fkey" FOREIGN KEY ("superseded_by") REFERENCES "cost_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rules" ADD CONSTRAINT "allocation_rules_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "infrastructure_resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule_shares" ADD CONSTRAINT "allocation_rule_shares_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "allocation_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule_shares" ADD CONSTRAINT "allocation_rule_shares_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_usage_snapshots" ADD CONSTRAINT "resource_usage_snapshots_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "infrastructure_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_allocations" ADD CONSTRAINT "cost_allocations_allocation_run_id_fkey" FOREIGN KEY ("allocation_run_id") REFERENCES "allocation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_allocations" ADD CONSTRAINT "cost_allocations_cost_entry_id_fkey" FOREIGN KEY ("cost_entry_id") REFERENCES "cost_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_allocations" ADD CONSTRAINT "cost_allocations_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "PlanTier" AS ENUM ('FREE', 'PRO', 'TEAM');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "AiProvider" AS ENUM ('GROQ', 'GEMINI', 'OPENROUTER', 'OLLAMA_CLOUD');

-- CreateEnum
CREATE TYPE "ModelAccessTier" AS ENUM ('FREE', 'PRO');

-- CreateEnum
CREATE TYPE "SttProvider" AS ENUM ('DEEPGRAM_NOVA3', 'GROQ_WHISPER', 'LOCAL_WHISPER');

-- CreateEnum
CREATE TYPE "TtsProvider" AS ENUM ('HEYGEN_TURBO', 'ELEVENLABS_FLASH', 'SARVAM_AI');

-- CreateEnum
CREATE TYPE "FeatureType" AS ENUM ('CHAT', 'AGENT_EDIT', 'VOICE_STT', 'VOICE_TTS', 'WEB_SEARCH');

-- CreateEnum
CREATE TYPE "UsageStatus" AS ENUM ('SUCCESS', 'RATE_LIMITED', 'ERROR');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT,
    "planTier" "PlanTier" NOT NULL DEFAULT 'FREE',
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "customDailyChatBonus" INTEGER NOT NULL DEFAULT 0,
    "customDailyVoiceBonus" INTEGER NOT NULL DEFAULT 0,
    "quotaResetAt" TIMESTAMP(3),
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiModel" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "provider" "AiProvider" NOT NULL,
    "minPlan" "ModelAccessTier" NOT NULL DEFAULT 'FREE',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isAutoModeCandidate" BOOLEAN NOT NULL DEFAULT false,
    "priorityOrder" INTEGER NOT NULL DEFAULT 0,
    "fallbackSlug" TEXT,
    "inputCostPer1M" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "outputCostPer1M" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanConfig" (
    "tier" "PlanTier" NOT NULL,
    "dailyChatLimit" INTEGER NOT NULL,
    "dailyProModelLimit" INTEGER NOT NULL,
    "dailyVoiceSecondsLimit" INTEGER NOT NULL,
    "maxContextChars" INTEGER NOT NULL,
    "webSearchEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanConfig_pkey" PRIMARY KEY ("tier")
);

-- CreateTable
CREATE TABLE "VoiceConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "sttProvider" "SttProvider" NOT NULL DEFAULT 'GROQ_WHISPER',
    "ttsProvider" "TtsProvider" NOT NULL DEFAULT 'HEYGEN_TURBO',
    "maxRecordSeconds" INTEGER NOT NULL DEFAULT 30,
    "vadSilenceMs" INTEGER NOT NULL DEFAULT 1200,
    "enabledLanguages" JSONB NOT NULL DEFAULT '[]',
    "sttCostPerMinuteUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.000667,
    "ttsCostPerMinuteUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.03,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "dailySpendCapUsd" DOUBLE PRECISION NOT NULL DEFAULT 25,
    "circuitBreakerTriggered" BOOLEAN NOT NULL DEFAULT false,
    "minSupportedIdeVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "forceUpdate" BOOLEAN NOT NULL DEFAULT false,
    "announcementBanner" TEXT,
    "featureFlags" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "featureType" "FeatureType" NOT NULL,
    "modelSlug" TEXT,
    "isProModel" BOOLEAN NOT NULL DEFAULT false,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "audioSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "latencyMs" INTEGER,
    "status" "UsageStatus" NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "changes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE INDEX "User_planTier_idx" ON "User"("planTier");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");

-- CreateIndex
CREATE INDEX "User_lastActiveAt_idx" ON "User"("lastActiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiModel_slug_key" ON "AiModel"("slug");

-- CreateIndex
CREATE INDEX "AiModel_isEnabled_priorityOrder_idx" ON "AiModel"("isEnabled", "priorityOrder");

-- CreateIndex
CREATE INDEX "AiModel_provider_idx" ON "AiModel"("provider");

-- CreateIndex
CREATE INDEX "UsageLog_userId_createdAt_idx" ON "UsageLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UsageLog_createdAt_idx" ON "UsageLog"("createdAt");

-- CreateIndex
CREATE INDEX "UsageLog_status_createdAt_idx" ON "UsageLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "UsageLog_featureType_createdAt_idx" ON "UsageLog"("featureType", "createdAt");

-- CreateIndex
CREATE INDEX "UsageLog_modelSlug_createdAt_idx" ON "UsageLog"("modelSlug", "createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_actorId_createdAt_idx" ON "AdminAuditLog"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "UsageLog" ADD CONSTRAINT "UsageLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAuditLog" ADD CONSTRAINT "AdminAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

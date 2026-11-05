-- 健美操 AI 动作识别模块（试验性）
-- 与国标成绩表完全独立：不写 ScoreRecord / BatchResult

-- CreateEnum
CREATE TYPE "AerobicRoutineStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateTable
CREATE TABLE "AerobicRoutine" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "level" TEXT NOT NULL DEFAULT 'LEVEL_1',
    "frameData" BYTEA NOT NULL,
    "frameCount" INTEGER NOT NULL,
    "sampleFps" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "durationMs" INTEGER NOT NULL,
    "meta" JSONB NOT NULL,
    "segments" JSONB,
    "createdById" TEXT NOT NULL,
    "status" "AerobicRoutineStatus" NOT NULL DEFAULT 'ACTIVE',
    "templateVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AerobicRoutine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AerobicSession" (
    "id" TEXT NOT NULL,
    "routineId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "totalScore" DOUBLE PRECISION,
    "dimensionScores" JSONB NOT NULL,
    "segmentScores" JSONB,
    "feedback" JSONB NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "validFrameRatio" DOUBLE PRECISION NOT NULL,
    "avgInferFps" DOUBLE PRECISION NOT NULL,
    "sampleFps" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'CLIENT',
    "scoringVersion" TEXT NOT NULL DEFAULT 'exp-v1',
    "templateVersion" INTEGER NOT NULL,
    "deviceInfo" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AerobicSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AerobicRoutine_status_createdAt_idx" ON "AerobicRoutine"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AerobicRoutine_createdById_idx" ON "AerobicRoutine"("createdById");

-- CreateIndex
CREATE INDEX "AerobicSession_studentId_createdAt_idx" ON "AerobicSession"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "AerobicSession_classId_createdAt_idx" ON "AerobicSession"("classId", "createdAt");

-- CreateIndex
CREATE INDEX "AerobicSession_routineId_idx" ON "AerobicSession"("routineId");

-- AddForeignKey
ALTER TABLE "AerobicSession" ADD CONSTRAINT "AerobicSession_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "AerobicRoutine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AerobicSession" ADD CONSTRAINT "AerobicSession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

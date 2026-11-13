/*
  Warnings:

  - You are about to drop the column `classId` on the `ExamMaterial` table. All the data in the column will be lost.
  - You are about to drop the column `classId` on the `QuestionBank` table. All the data in the column will be lost.
  - You are about to drop the column `materialId` on the `QuestionBank` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "GenerationJobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- DropForeignKey
ALTER TABLE "ExamMaterial" DROP CONSTRAINT "ExamMaterial_classId_fkey";

-- DropForeignKey
ALTER TABLE "QuestionBank" DROP CONSTRAINT "QuestionBank_classId_fkey";

-- DropForeignKey
ALTER TABLE "QuestionBank" DROP CONSTRAINT "QuestionBank_materialId_fkey";

-- AlterTable
ALTER TABLE "ExamMaterial" DROP COLUMN "classId",
ALTER COLUMN "relPath" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "materialId" TEXT;

-- 历史题目补上来源资料（旧模型下一个题库只挂一份资料）
UPDATE "Question" AS q
SET "materialId" = qb."materialId"
FROM "QuestionBank" AS qb
WHERE q."bankId" = qb."id"
  AND qb."materialId" IS NOT NULL
  AND q."materialId" IS NULL;

-- AlterTable
ALTER TABLE "QuestionBank" DROP COLUMN "classId";

-- CreateTable
CREATE TABLE "QuestionBankMaterial" (
    "bankId" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionBankMaterial_pkey" PRIMARY KEY ("bankId","materialId")
);

-- 旧的单资料关系迁到多对多表（必须在 DROP COLUMN materialId 之前）
INSERT INTO "QuestionBankMaterial" ("bankId", "materialId", "createdAt")
SELECT "id", "materialId", CURRENT_TIMESTAMP
FROM "QuestionBank"
WHERE "materialId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- 旧列在关系迁移完成后才删
ALTER TABLE "QuestionBank" DROP COLUMN "materialId";

-- CreateTable
CREATE TABLE "GenerationJob" (
    "id" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "status" "GenerationJobStatus" NOT NULL DEFAULT 'PENDING',
    "params" JSONB NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "batches" INTEGER NOT NULL DEFAULT 0,
    "doneBatches" INTEGER NOT NULL DEFAULT 0,
    "round" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GenerationJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuestionBankMaterial_materialId_idx" ON "QuestionBankMaterial"("materialId");

-- CreateIndex
CREATE INDEX "GenerationJob_bankId_status_idx" ON "GenerationJob"("bankId", "status");

-- AddForeignKey
ALTER TABLE "QuestionBankMaterial" ADD CONSTRAINT "QuestionBankMaterial_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "QuestionBank"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionBankMaterial" ADD CONSTRAINT "QuestionBankMaterial_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "ExamMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "QuestionBank"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "ExamMaterial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

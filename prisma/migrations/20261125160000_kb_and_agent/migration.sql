-- 独立共享知识库（pgvector）+ 多角色智能体会话表，零丢失迁移历史 ExamMaterial

-- 启用 pgvector 扩展
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "KbScope" AS ENUM ('PUBLIC', 'TEACHER_PRIVATE');

-- CreateEnum
CREATE TYPE "KbIndexStatus" AS ENUM ('PENDING', 'INDEXING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentSender" AS ENUM ('USER', 'ASSISTANT');

-- CreateTable
CREATE TABLE "KbDocument" (
    "id" TEXT NOT NULL,
    "scope" "KbScope" NOT NULL DEFAULT 'TEACHER_PRIVATE',
    "ownerId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "relPath" TEXT,
    "textContent" TEXT,
    "charCount" INTEGER NOT NULL DEFAULT 0,
    "status" "MaterialStatus" NOT NULL DEFAULT 'UPLOADING',
    "parseError" TEXT,
    "indexStatus" "KbIndexStatus" NOT NULL DEFAULT 'PENDING',
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "indexError" TEXT,
    "embeddingModel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KbDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KbChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "section" TEXT,
    "content" TEXT NOT NULL,
    "charCount" INTEGER NOT NULL DEFAULT 0,
    "embedding" vector(1024),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KbChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KbClassGrant" (
    "documentId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KbClassGrant_pkey" PRIMARY KEY ("documentId","classId")
);

-- CreateTable
CREATE TABLE "AgentConversation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "sender" "AgentSender" NOT NULL,
    "content" TEXT NOT NULL,
    "toolCalls" JSONB,
    "citations" JSONB,
    "cards" JSONB,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentMessage_pkey" PRIMARY KEY ("id")
);

-- 无损迁移历史 ExamMaterial -> KbDocument（保留原 id，保持题库与题目关联不变）
INSERT INTO "KbDocument" (
    "id", "scope", "ownerId", "fileName", "mime", "sizeBytes",
    "relPath", "textContent", "charCount", "status", "parseError",
    "indexStatus", "chunkCount", "createdAt", "updatedAt"
)
SELECT
    "id", 'TEACHER_PRIVATE'::"KbScope", "teacherId", "fileName", "mime", "sizeBytes",
    "relPath", "textContent", "charCount", "status", "parseError",
    'PENDING'::"KbIndexStatus", 0, "createdAt", "createdAt"
FROM "ExamMaterial";

-- DropForeignKey (指向旧 ExamMaterial)
ALTER TABLE "QuestionBankMaterial" DROP CONSTRAINT "QuestionBankMaterial_materialId_fkey";
ALTER TABLE "Question" DROP CONSTRAINT "Question_materialId_fkey";

-- DropTable
DROP TABLE "ExamMaterial";

-- CreateIndex
CREATE INDEX "KbDocument_ownerId_createdAt_idx" ON "KbDocument"("ownerId", "createdAt");
CREATE INDEX "KbDocument_scope_status_idx" ON "KbDocument"("scope", "status");
CREATE UNIQUE INDEX "KbChunk_documentId_chunkIndex_key" ON "KbChunk"("documentId", "chunkIndex");
CREATE INDEX "KbChunk_documentId_idx" ON "KbChunk"("documentId");
CREATE INDEX "KbChunk_embedding_hnsw_idx" ON "KbChunk" USING hnsw ("embedding" vector_cosine_ops);
CREATE INDEX "KbClassGrant_classId_idx" ON "KbClassGrant"("classId");
CREATE INDEX "AgentConversation_userId_updatedAt_idx" ON "AgentConversation"("userId", "updatedAt");
CREATE INDEX "AgentMessage_conversationId_createdAt_idx" ON "AgentMessage"("conversationId", "createdAt");

-- AddForeignKey
ALTER TABLE "KbDocument" ADD CONSTRAINT "KbDocument_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "KbChunk" ADD CONSTRAINT "KbChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KbDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KbClassGrant" ADD CONSTRAINT "KbClassGrant_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KbDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KbClassGrant" ADD CONSTRAINT "KbClassGrant_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QuestionBankMaterial" ADD CONSTRAINT "QuestionBankMaterial_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "KbDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Question" ADD CONSTRAINT "Question_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "KbDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AgentConversation" ADD CONSTRAINT "AgentConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentMessage" ADD CONSTRAINT "AgentMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AgentConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

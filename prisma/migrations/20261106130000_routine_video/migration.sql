-- 健美操标准动作：教师真人示范视频（文件存本地磁盘 MEDIA_DIR，库里只记元信息）
-- 全部可空 / 有默认值，旧镜像在新表结构上照常运行，可先迁移再换镜像。

-- AlterTable
ALTER TABLE "AerobicRoutine" ADD COLUMN "videoPath" TEXT;
ALTER TABLE "AerobicRoutine" ADD COLUMN "videoMime" TEXT;
ALTER TABLE "AerobicRoutine" ADD COLUMN "videoBytes" INTEGER;
ALTER TABLE "AerobicRoutine" ADD COLUMN "videoOffsetMs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AerobicRoutine" ADD COLUMN "videoUploadedAt" TIMESTAMP(3);

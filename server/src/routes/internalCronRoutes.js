import { Router } from 'express';
import crypto from 'node:crypto';
import Document from '../models/Document.js';
import DocumentStorageCleanup from '../models/DocumentStorageCleanup.js';
import DocumentStorageCleanupLock from '../models/DocumentStorageCleanupLock.js';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { createDocumentStorageCleanupProcessor } from '../services/documentStorageCleanupService.js';
import { createDocumentStorageCleanupJob } from '../services/documentStorageCleanupJobService.js';
import { deleteDocumentStorage } from '../services/documentStorageService.js';

export function verifyCronSecret(req, res, next) {
  const expected = process.env.CRON_SECRET;
  const supplied = req.get('authorization') || '';
  if (!expected || Buffer.byteLength(expected) < 32) return res.status(503).json({ message: 'Scheduled operation is not configured.' });
  const expectedBuffer = Buffer.from(`Bearer ${expected}`);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return res.status(401).json({ message: 'Unauthorized.' });
  }
  return next();
}

const router = Router();
router.get('/document-storage-cleanup', verifyCronSecret, ensureDatabase, async (_req, res) => {
  try {
    const processor = createDocumentStorageCleanupProcessor({ cleanupModel: DocumentStorageCleanup, documentModel: Document, deleteDocumentStorage });
    const run = createDocumentStorageCleanupJob({ cleanupModel: DocumentStorageCleanup, lockModel: DocumentStorageCleanupLock, processor });
    const result = await run();
    return res.json(result);
  } catch {
    return res.status(503).json({ message: 'Scheduled cleanup could not be completed.' });
  }
});

export default router;

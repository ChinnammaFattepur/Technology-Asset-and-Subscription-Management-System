import crypto from 'node:crypto';

const LOCK_ID = 'document-storage-cleanup';
const BATCH_SIZE = 20;
const LEASE_MS = 4 * 60 * 1000;

export function createDocumentStorageCleanupJob({ cleanupModel, lockModel, processor, clock = () => new Date() }) {
  return async function runCleanupJob() {
    const leaseId = crypto.randomUUID();
    const now = clock();
    try {
      await lockModel.updateOne({ _id: LOCK_ID }, { $setOnInsert: { leaseId: '', leaseUntil: new Date(0) } }, { upsert: true });
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
    const lock = await lockModel.findOneAndUpdate(
      { _id: LOCK_ID, leaseUntil: { $lte: now } },
      { $set: { leaseId, leaseUntil: new Date(now.getTime() + LEASE_MS) } },
      { returnDocument: 'after' }
    );
    if (!lock) return { status: 'already_running', selected: 0, completed: 0, failed: 0, skipped: 0 };
    const counts = { status: 'completed', selected: 0, completed: 0, failed: 0, skipped: 0 };
    try {
      const rows = await cleanupModel.find({ $or: [{ status: 'pending' }, { status: 'processing', leaseUntil: { $lte: now } }] })
        .sort({ createdAt: 1 }).limit(BATCH_SIZE).select('_id').lean();
      counts.selected = rows.length;
      for (const row of rows) {
        const result = await processor.process(row._id);
        if (result.status === 'complete') counts.completed += 1;
        else if (result.status === 'delete-failed') counts.failed += 1;
        else counts.skipped += 1;
      }
      return counts;
    } finally {
      await lockModel.updateOne({ _id: LOCK_ID, leaseId }, { $set: { leaseId: '', leaseUntil: new Date(0) } });
    }
  };
}

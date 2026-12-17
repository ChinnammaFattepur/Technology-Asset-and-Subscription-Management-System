import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  leaseId: { type: String, default: '' },
  leaseUntil: { type: Date, default: () => new Date(0) }
}, { versionKey: false });

export default mongoose.models.DocumentStorageCleanupLock || mongoose.model('DocumentStorageCleanupLock', schema);

import mongoose from 'mongoose';
import connectDB from '../config/db.js';

const TEST_DATABASE = 'primepro_test';

export async function ensureDatabase(req, res, next) {
  try {
    if (process.env.NODE_ENV === 'test') {
      if (mongoose.connection.readyState !== 1 || mongoose.connection.name !== TEST_DATABASE) {
        return res.status(503).json({ message: 'The isolated test database is not connected.' });
      }
    } else {
      await connectDB();
    }
    next();
  } catch (error) {
    next(error);
  }
}

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connectConfiguredTestDB } from './src/config/testDb.js';
import User from './src/models/User.js';
import { USERS } from './src/seed/seedConfig.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '.env.test'), quiet: true });
const connection = await connectConfiguredTestDB();
console.log(JSON.stringify({ database: connection.database, host: connection.host }));
const fixtures = await User.find({ email: { $in: USERS.map(user => user.email) } })
  .select('email role active department').lean();
console.log(JSON.stringify({ fixtureCount: fixtures.length, fixtures: fixtures.map(({ role, active, department }) => ({ role, active, department })) }));
await mongoose.disconnect();

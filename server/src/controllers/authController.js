import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { writeAudit } from '../utils/audit.js';

const tokenFor = user => jwt.sign({ id: user._id, tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1d' });
const safe = user => ({ id: user._id, name: user.name, email: user.email, role: user.role, department: user.department });

export function isPublicRegistrationEnabled(env = process.env) {
  return env.NODE_ENV === 'production' ? env.ALLOW_PUBLIC_REGISTRATION === 'true' : env.ALLOW_PUBLIC_REGISTRATION !== 'false';
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const normalized = String(email || '').trim().toLowerCase();
    const user = await User.findOne({ email: normalized }).select('+password +tokenVersion');
    if (!user || !user.active || !(await bcrypt.compare(password || '', user.password))) {
      await writeAudit({ req, actor: user || null, action: 'Login Failed', module: 'Authentication', entityType: 'User', entityId: user?._id || '', description: 'A login attempt was unsuccessful.', result: 'Failed', severity: 'Warning', metadata: { email: normalized } });
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    user.lastLoginAt = new Date();
    await user.save();
    await writeAudit({ req, actor: user, action: 'Login', module: 'Authentication', entityType: 'User', entityId: user._id, description: 'User signed in successfully.' });
    return res.json({ token: tokenFor(user), user: safe(user) });
  } catch (error) { return next(error); }
}

export async function register(req, res, next) {
  if (!isPublicRegistrationEnabled()) return res.status(403).json({ message: 'Public registration is disabled. Contact your PrimePro administrator.' });
  try {
    const { name, email, password } = req.body;
    const normalized = String(email || '').trim().toLowerCase();
    if (!name || !/^\S+@\S+\.\S+$/.test(normalized) || !password || password.length < 8) return res.status(400).json({ message: 'Name, valid email and password (8+ characters) are required' });
    if (await User.exists({ email: normalized })) return res.status(409).json({ message: 'Email is already registered' });
    const user = await User.create({ name: String(name).trim(), email: normalized, password: await bcrypt.hash(password, 12), role: 'Employee' });
    await writeAudit({ req, actor: user, action: 'User Registered', module: 'User Management', entityType: 'User', entityId: user._id, description: 'A new account was registered.' });
    return res.status(201).json({ token: tokenFor(user), user: safe(user) });
  } catch (error) { return next(error); }
}

export async function me(req, res) { return res.json({ user: safe(req.user) }); }

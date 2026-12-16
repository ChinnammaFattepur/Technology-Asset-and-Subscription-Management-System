import {Router} from 'express';import {login,register,me} from '../controllers/authController.js';import {protect} from '../middleware/auth.js';
import {loginRateLimit,registrationRateLimit} from '../middleware/authRateLimit.js';
const r=Router();r.post('/login',loginRateLimit,login);r.post('/register',registrationRateLimit,register);r.get('/me',protect,me);export default r;

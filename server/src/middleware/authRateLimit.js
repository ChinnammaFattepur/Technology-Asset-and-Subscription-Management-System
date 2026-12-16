import rateLimit from 'express-rate-limit';

export function createAuthRateLimiter({windowMs=15*60*1000,max=10,skipSuccessfulRequests=true}={}){
 return rateLimit({
  windowMs,
  max,
  standardHeaders:true,
  legacyHeaders:false,
  skipSuccessfulRequests,
  handler(_req,res){
   return res.status(429).json({message:'Too many authentication attempts. Please try again later.'});
  }
 });
}

export const loginRateLimit=createAuthRateLimiter({max:10,skipSuccessfulRequests:true});
export const registrationRateLimit=createAuthRateLimiter({max:10,skipSuccessfulRequests:false});
export const passwordResetRateLimit=createAuthRateLimiter({max:20,skipSuccessfulRequests:false});

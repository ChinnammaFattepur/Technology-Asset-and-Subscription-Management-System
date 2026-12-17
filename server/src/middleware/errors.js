export function notFound(req,res,next){res.status(404);next(new Error(`Route not found: ${req.path}`));}

function redactDiagnostic(value){
 return String(value||'')
  .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi,'[REDACTED_MONGODB_URI]')
  .replace(/https?:\/\/[^\s"'<>]*\.(?:private|public)\.blob\.vercel-storage\.com[^\s"'<>]*/gi,'[REDACTED_BLOB_URL]')
  .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,'Bearer [REDACTED]')
  .replace(/\b(password|passwd|token|secret|authorization|credential)\s*([=:])\s*[^\s,;]+/gi,'$1$2[REDACTED]');
}

export function errorHandler(err,req,res,next){
 if(err?.name==='CastError')return res.status(400).json({message:'Invalid identifier format.'});
 const candidate=Number(err?.statusCode||err?.status);
 const status=Number.isInteger(candidate)&&candidate>=400&&candidate<=599
  ?candidate
  :res.statusCode&&res.statusCode!==200?res.statusCode:500;
 if(status>=500){
  console.error('Unhandled API error',{name:String(err?.name||'Error').slice(0,120),message:redactDiagnostic(err?.message).slice(0,1000),stack:redactDiagnostic(err?.stack).slice(0,6000)});
 }
 const productionError=status>=500&&process.env.NODE_ENV==='production';
 return res.status(status).json({
  message:productionError?'Internal server error':err?.message||'Server error',
  ...(process.env.NODE_ENV==='development'?{stack:err?.stack}: {})
 });
}

import 'dotenv/config';import app from './app.js';import connectDB from './config/db.js';
const port=process.env.PORT||5000;connectDB().then(()=>app.listen(port,()=>console.log(`PrimePro API running on ${port}`))).catch(e=>{console.error(e);process.exit(1)});

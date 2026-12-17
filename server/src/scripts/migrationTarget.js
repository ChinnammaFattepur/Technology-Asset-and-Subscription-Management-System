import ConnectionString from 'mongodb-connection-string-url';
import { validateTestMongoUri } from '../config/testDb.js';
import { resolveMongoDatabaseName } from '../config/db.js';

const LOCAL_HOSTS=new Set(['127.0.0.1','localhost','::1']);
const forbidden=new Set(['primepro','primepro_test','expense_management']);
function parseUri(uri){let parsed;try{parsed=new ConnectionString(uri);}catch{throw new Error('The configured migration database URI is invalid.');}if(!['mongodb:','mongodb+srv:'].includes(parsed.protocol))throw new Error('Migration URI must use MongoDB protocol.');const database=resolveMongoDatabaseName(uri);return {parsed,database};}
export function resolveMigrationTarget(target,environment=process.env){
 if(!['test','production','local'].includes(target))throw new Error('Specify an explicit --target=test, --target=local or --target=production.');
 const variable=target==='test'?'MONGO_TEST_URI':target==='production'?'MONGO_URI':'MONGO_MIGRATION_URI';const uri=environment[variable]?.trim();if(!uri)throw new Error(`${variable} is required for the selected target.`);
 const {parsed,database}=parseUri(uri);
 if(target==='test'){validateTestMongoUri(uri);return {uri,database,target};}
 if(target==='production'&&database!=='primepro')throw new Error('Production migration is restricted to the primepro database.');
 if(target==='local'){
  if(forbidden.has(database))throw new Error('Local migration cannot target a protected database.');
  const approved=environment.DOCUMENT_MIGRATION_LOCAL_DATABASE?.trim();if(!approved||approved!==database)throw new Error('Set DOCUMENT_MIGRATION_LOCAL_DATABASE to explicitly approve the local target database name.');
  const hosts=parsed.hosts.map(host=>host.replace(/:\d+$/,''));if(parsed.isSRV||hosts.some(host=>!LOCAL_HOSTS.has(host)))throw new Error('Local migration URI must use localhost, 127.0.0.1 or ::1 only.');
 }
 return {uri,database,target};
}
export async function connectMigrationTarget(target,environment=process.env,mongoose){const identity=resolveMigrationTarget(target,environment);await mongoose.connect(identity.uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000});if(mongoose.connection.name!==identity.database){await mongoose.disconnect();throw new Error('Connected database name does not match the explicit migration target.');}return identity;}

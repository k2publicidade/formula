import {readFileSync} from 'node:fs';
import {createPostgres} from './postgres.js';
import {createPostgresEngine} from './engine-postgres.js';
import {createSupabaseAuth} from './supabase-auth.js';

const value=(env,key)=>{
  if(env[key+'_FILE']) return readFileSync(env[key+'_FILE'],'utf8').trim();
  if(env[key]) return String(env[key]).trim();
  throw new Error('Configuracao ausente: '+key);
};
export async function createSupabaseAppFromEnv(env=process.env,appFactory,{sandbox=true,pixClient=null,webhookSecret=null,publicBaseUrl=null,jobs=false,allowAutomaticPayouts=false,payoutFee={bps:0,fixedCents:0}}={}){
 if(typeof appFactory!=='function')throw new Error('Fabrica HTTP necessaria.');
 if(!env.SUPABASE_URL)throw new Error('Configuracao ausente: SUPABASE_URL');
 const origin=publicBaseUrl||env.PUBLIC_BASE_URL;
 if(!origin)throw new Error('Configuracao ausente: PUBLIC_BASE_URL');
 const publishableKey=(env.SUPABASE_PUBLISHABLE_KEY||'').trim()||value(env,'SUPABASE_PUBLISHABLE_KEY');
 const sessionKey=value(env,'F1W_SESSION_KEY');if(!/^[0-9a-f]{64}$/i.test(sessionKey))throw new Error('Arquivo de chave de sessao deve conter 64 caracteres hex.');
 const local=env.F1W_DATABASE_LOCAL==='true';
 const ca=env.F1W_DATABASE_CA?String(env.F1W_DATABASE_CA).replace(/\\n/g,'\n').trim():null;
 const db=createPostgres({connectionString:value(env,'F1W_DATABASE_URL'),caFile:env.F1W_DATABASE_CA_FILE,ca,local});
 try{
   await db.verify();
   const mode=await db.one("SELECT value FROM settings WHERE key='runtime_mode'");
   if(!['supabase_sandbox','supabase_consolidated_sandbox','supabase_live'].includes(mode?.value))throw new Error('Banco sem marcador de modo Supabase reconhecido; nao conectar.');
   if(mode.value==='supabase_live'&&sandbox)throw new Error('Banco marcado como producao recusou iniciar em sandbox.');
   if(mode.value!=='supabase_live'&&!sandbox)throw new Error('Banco de homologacao recusou Pix real; publique o marcador supabase_live.');
   const engine=createPostgresEngine({db,sandbox});
   const auth=createSupabaseAuth({db,engine,url:env.SUPABASE_URL,publishableKey,sessionKey,local});
   return appFactory({backend:'supabase',engine,auth,sandbox,jobs,pixClient,webhookSecret,allowAutomaticPayouts,payoutFee,publicBaseUrl:new URL(origin).href});
 }catch(error){await db.close();throw error;}
}

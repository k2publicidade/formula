import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createPostgres} from '../lib/postgres.js';
import {createPostgresEngine} from '../lib/engine-postgres.js';

export async function pgFixture(t,{extra=['008_pix_live.sql','010_payout_fee.sql','012_admin_capabilities.sql']}={}){
 const p=new PGlite();
 await p.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;`);
 const root=new URL('../../supabase/',import.meta.url);
 for(const name of ['001_structure.sql','002_catalog.sql','004_backend.sql',...extra])await p.exec(readFileSync(new URL(name,root),'utf8'));
 let tail=Promise.resolve();
 const acquire=async()=>{let release;const wait=tail;tail=new Promise(r=>release=r);await wait;return release;};
 const pool={async connect(){const release=await acquire();await p.exec('SET ROLE f1w_app');return {query:(sql,args)=>p.query(sql,args),release:()=>{release();}};},
   async query(sql,args){const release=await acquire();try{await p.exec('SET ROLE f1w_app');return await p.query(sql,args);}finally{release();}},end:()=>p.close()};
 const db=createPostgres({pool});
 let time=new Date('2026-11-05T15:00:00Z');
 const engine=createPostgresEngine({db,now:()=>time});
 const adminQuery=async(sql,args)=>{const release=await acquire();try{await p.exec('RESET ROLE');return await p.query(sql,args);}finally{release();}};
 const adminExec=async(sql)=>{const release=await acquire();try{await p.exec('RESET ROLE');return await p.exec(sql);}finally{release();}};
 const user=async(email='user@example.invalid',role='user',referralCode)=>{
   const id=randomUUID();await adminQuery('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[id,email]);
   const profile=await engine.provisionUser({id,email,email_confirmed_at:new Date().toISOString(),user_metadata:{name:'Fixture User',phone:'11912345678',referralCode}});
   if(role==='admin')await adminQuery('SELECT f1w.provision_admin($1,$2)',[id,'Administrador explicito do teste local']);
   return engine.getUser(profile.id);
 };
 t.after(()=>p.close());
 return {p,db,engine,user,adminQuery,adminExec,setTime:value=>{time=new Date(value);}};
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {pgFixture} from './pg-fixture.js';
import {createSupabaseAuth} from '../lib/supabase-auth.js';
import {createApp} from '../server.js';
import {createPostgres} from '../lib/postgres.js';

async function authFixture(t,{confirmation=false,signupError=null}={}){
 const f=await pgFixture(t),identities=new Map(),access=new Map(),refresh=new Map(),calls=[];
 const key=randomBytes(32);let time=Date.now();
 const tokens=user=>{const a='access-'+randomUUID(),r='refresh-'+randomUUID();access.set(a,user);refresh.set(r,user);return {access_token:a,refresh_token:r,expires_at:Math.floor(time/1000)+3600,user};};
 const respond=(body,status=200)=>new Response(JSON.stringify(body),{status});
 const fake=async(url,init)=>{
   const u=new URL(url),body=init.body?JSON.parse(init.body):{},bearer=init.headers.Authorization?.slice(7);calls.push({path:u.pathname,method:init.method,body});
   if(u.pathname.endsWith('/signup')){
     if(signupError)return respond({code:signupError.status,error_code:signupError.code,msg:'fixture'},signupError.status);
     const id=randomUUID(),user={id,email:body.email,email_confirmed_at:confirmation?null:new Date().toISOString(),user_metadata:body.data};
     identities.set(body.email,{user,password:body.password});
     await f.adminQuery('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)',[id,user.email,user.email_confirmed_at]);
     return respond(confirmation?{user}:tokens(user));
   }
   if(u.pathname.endsWith('/token')){
     if(u.searchParams.get('grant_type')==='refresh_token'){const user=refresh.get(body.refresh_token);return user?respond(tokens(user)):respond({},401);}
     const entry=identities.get(body.email);return entry?.password===body.password&&entry.user.email_confirmed_at?respond(tokens(entry.user)):respond({},401);
   }
   if(u.pathname.endsWith('/verify')){
     const entry=[...identities.values()][0];if(body.token_hash!=='valid-fixture-hash')return respond({},401);
     entry.user.email_confirmed_at=new Date().toISOString();await f.adminQuery('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1',[entry.user.id]);return respond(tokens(entry.user));
   }
   if(u.pathname.endsWith('/user')){
     const user=access.get(bearer);if(!user)return respond({},401);
     if(init.method==='PUT')identities.get(user.email).password=body.password;
     return respond(user);
   }
   if(u.pathname.endsWith('/recover'))return respond({});
   if(u.pathname.endsWith('/logout'))return respond({});
   throw Error('Unexpected mocked endpoint');
 };
 const make=()=>createSupabaseAuth({db:f.db,engine:f.engine,url:'https://fixture.supabase.co',publishableKey:'sb_publishable_fixture',sessionKey:key,fetchImpl:fake,now:()=>time});
 const auth=make();
 const app=createApp({backend:'supabase',engine:{...f.engine,close:()=>{}},auth,publicBaseUrl:'http://127.0.0.1/',jobs:false});
 app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.close();});
 const base='http://127.0.0.1:'+app.server.address().port;
 const request=async(path,body,cookie,headers={})=>{const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0],headers:response.headers};};
 return {...f,auth,make,request,calls,identities,advance:()=>{time+=3700000;}};
}
const signup={cpf:'52998224725',phone:'11912345678',password:'Test-password-only-2026',role:'admin'};
const accountEmail='52998224725@f1world.online';
test('Supabase HTTP Auth: cadastro, sessao opaca cifrada, refresh, reinicio e logout',async t=>{
 const f=await authFixture(t);
 assert.equal((await f.request('/api/setup',signup)).status,403);
 const registration=await f.request('/api/register',signup);assert.equal(registration.status,201,JSON.stringify(registration.data));
 assert.equal(registration.data.user.role,'user');assert.ok(registration.headers.get('set-cookie').includes('HttpOnly'));
 assert.equal((await f.adminQuery('SELECT cpf,name FROM f1w.users')).rows[0].cpf,'52998224725');
 assert.equal((await f.adminQuery('SELECT cpf,name FROM f1w.users')).rows[0].name,'Participante');
 assert.equal(JSON.stringify(registration.data).includes('access_token'),false);
 const stored=(await f.adminQuery('SELECT * FROM f1w.web_sessions')).rows[0];
 assert.equal(stored.encrypted_tokens.includes('access-'),false);
 const cookie=registration.cookie,opaque=cookie.split('=')[1];
 assert.equal(await f.make().lookup(opaque),registration.data.user.id);
 f.advance();assert.equal((await f.request('/api/session',undefined,cookie)).data.user.id,registration.data.user.id);
 assert.ok(f.calls.some(c=>c.body.refresh_token));
 const state=await f.request('/api/state',undefined,cookie);assert.equal(state.data.backend,'supabase');assert.equal(state.data.sandbox,true);
 assert.equal(state.data.wallets.purchase,0);
 assert.equal((await f.request('/api/action',{action:'admin_adjust',targetUserId:registration.data.user.id,wallet:'purchase',amountCents:100,reason:'forbidden'},cookie)).status,403);
 assert.equal((await f.request('/api/action',{action:'ticket',subject:'Teste',message:'Teste suporte'},cookie,{'Origin':'https://foreign.example'})).status,403);
 assert.equal((await f.request('/api/logout',{},cookie)).status,200);
 assert.equal((await f.request('/api/state',undefined,cookie)).status,401);
});
test('Supabase confirmacao e reset por token hash nao usam senha nem saldo SQLite',async t=>{
 const f=await authFixture(t,{confirmation:true});
 const registration=await f.request('/api/register',signup);assert.equal(registration.data.requiresEmailConfirmation,true);assert.equal(registration.cookie,undefined);
 assert.equal((await f.adminQuery('SELECT count(*) n FROM f1w.users')).rows[0].n,0);
 const confirmed=await f.request('/api/confirm',{token:'valid-fixture-hash'});assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
 const recovered=await f.request('/api/recover',{email:accountEmail});assert.deepEqual(recovered.data,{ok:true});
 assert.equal((await f.request('/api/reset',{token:'wrong',password:'New-password-fixture-2026'})).status,401);
 assert.equal((await f.request('/api/reset',{token:'valid-fixture-hash',password:'New-password-fixture-2026'})).status,200);
 assert.equal((await f.request('/api/state',undefined,confirmed.cookie)).status,401);
 assert.equal((await f.request('/api/login',{identifier:signup.cpf,password:signup.password})).status,401);
 assert.equal((await f.request('/api/login',{identifier:signup.cpf,password:'New-password-fixture-2026'})).status,200);
});
test('Supabase cadastro desativado devolve mensagem acionavel',async t=>{
 const f=await authFixture(t,{signupError:{status:422,code:'signup_disabled'}});
 const response=await f.request('/api/register',signup);
 assert.equal(response.status,401);
 assert.match(response.data.error,/desativado/);
});
test('Supabase cadastro de CPF existente conclui o perfil pela senha',async t=>{
 const f=await authFixture(t,{signupError:{status:422,code:'user_already_exists'}});
 const id=randomUUID(),user={id,email:accountEmail,email_confirmed_at:new Date().toISOString(),user_metadata:{name:'Participante',phone:signup.phone,cpf:signup.cpf}};
 f.identities.set(accountEmail,{user,password:signup.password});
 await f.adminQuery('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)',[id,user.email,user.email_confirmed_at]);
 const registration=await f.request('/api/register',signup);
 assert.equal(registration.status,201,JSON.stringify(registration.data));
 assert.equal(registration.data.user.cpf,signup.cpf);
 assert.equal((await f.adminQuery('SELECT count(*) n FROM f1w.users')).rows[0].n,1);
});
test('Supabase recusa chave privilegiada, Auth inseguro e Pix real',async()=>{
 const options={url:'https://fixture.supabase.co',publishableKey:'sb_secret_forbidden',sessionKey:randomBytes(32)};
 assert.throws(()=>createSupabaseAuth(options),/publicavel/);
 assert.throws(()=>createSupabaseAuth({...options,publishableKey:'sb_publishable_fixture',url:'http://example.com'}),/HTTPS/);
 assert.throws(()=>createApp({backend:'supabase',sandbox:false}),/Pix real/);
 assert.throws(()=>createPostgres({connectionString:'not-a-uri-sensitive-fixture'}),error=>!JSON.stringify(error).includes('sensitive-fixture')&&!error.message.includes('sensitive-fixture'));
});

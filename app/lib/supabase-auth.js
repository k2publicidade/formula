import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const hash=value=>createHash('sha256').update(value).digest('hex');
export const passwordPattern=/^(?=.*[a-z])(?=.*[A-Z])(?=.*[^A-Za-z0-9]).{6,256}$/;
export function validatePassword(value){if(typeof value!=='string'||!passwordPattern.test(value))throw fail('A senha precisa de no minimo 6 caracteres, com letra maiuscula, minuscula e caractere especial.');return value;}
export const cpfAccountEmail=cpf=>String(cpf).replace(/\D/g,'')+'@f1world.online';
export function createSupabaseAuth({db,engine,url,publishableKey,sessionKey,fetchImpl=fetch,local=false,now=()=>Date.now()}={}){
 const base=new URL(url);
 if(base.username||base.password||base.search||base.hash||base.pathname!=='/'||!(base.protocol==='https:'||local&&base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname)))throw fail('SUPABASE_URL deve ser origem HTTPS valida.');
 publishableKey=publishableKey?.trim();
 if(!publishableKey||publishableKey.startsWith('sb_secret_'))throw fail('Use chave publicavel, nunca secret/service_role.');
 if(publishableKey.startsWith('eyJ')){
   try{if(JSON.parse(Buffer.from(publishableKey.split('.')[1],'base64url')).role!=='anon')throw Error();}catch{throw fail('Chave legada deve ser anon, nunca service_role.');}
 }
 const key=Buffer.isBuffer(sessionKey)?sessionKey:Buffer.from(sessionKey||'','hex');if(key.length!==32)throw fail('Chave de sessao requer 32 bytes.');
 const encrypt=value=>{const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');};
 const decrypt=value=>{const b=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));cipher.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString('utf8'));};
 async function request(path,{method='POST',body,access}={}){
   let response;
   try{response=await fetchImpl(new URL('/auth/v1/'+path,base),{method,redirect:'error',signal:AbortSignal.timeout(10000),headers:{apikey:publishableKey,'Content-Type':'application/json',...(access?{Authorization:'Bearer '+access}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch{throw fail('Supabase Auth indisponivel. Tente novamente.',503);}
   if(!response.ok)throw fail(response.status===429?'Limite de autenticacao atingido. Aguarde.':response.status>=500?'Supabase Auth indisponivel.':'Dados de autenticacao invalidos ou expirados.',response.status>=500?503:response.status===429?429:401);
   if(response.status===204)return {};
   try{return await response.json();}catch{throw fail('Resposta Auth invalida.',503);}
 }
 async function issue(tokens){
   if(!tokens.access_token||!tokens.refresh_token)throw fail('Sessao Auth ausente.',401);
   const user=await request('user',{method:'GET',access:tokens.access_token});
   const profile=await engine.provisionUser(user);
   const token=randomBytes(32).toString('hex');
   await db.query('INSERT INTO f1w.web_sessions(token_hash,user_id,encrypted_tokens,expires_at) VALUES($1,$2,$3,$4)',[hash(token),user.id,encrypt(tokens),new Date(now()+12*3600000).toISOString()]);
   return {token,user:profile};
 }
 async function login(identifier,password){
   if(typeof password!=='string'||password.length<1||password.length>256)throw fail('Senha invalida.');
   const value=String(identifier||'').trim(),digits=value.replace(/\D/g,'');
   const email=!/@/.test(value)&&/^\d{11}$/.test(digits)?cpfAccountEmail(digits):value.toLowerCase();
   return issue(await request('token?grant_type=password',{body:{email,password}}));
 }
 async function signup(input){
   validatePassword(input.password);
   const cpf=String(input.cpf||'').replace(/\D/g,''),phone=String(input.phone||'').trim(),name=String(input.name||'Participante').trim();
   if(!/^\d{11}$/.test(cpf)||phone.length<8||phone.length>30||name.length<2||name.length>100)throw fail('Informe CPF, telefone e senha validos.');
   const email=cpfAccountEmail(cpf);
   if(input.referralCode&&!await db.one('SELECT id FROM users WHERE referralCode=?',String(input.referralCode)))throw fail('Indicador inexistente.');
   const tokens=await request('signup',{body:{email,password:input.password,data:{name,phone,cpf,...(input.referralCode?{referralCode:String(input.referralCode)}:{})}}});
   if(!tokens.access_token)return {user:null,requiresEmailConfirmation:true};
   return issue(tokens);
 }
 async function lookup(token){
   if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))return null;
   return db.transaction(async()=>{
     const row=(await db.query('SELECT * FROM f1w.web_sessions WHERE token_hash=$1 FOR UPDATE',[hash(token)])).rows[0];
     if(!row)return null;
     if(Date.parse(row.expiresAt)<=now()){await db.query('DELETE FROM f1w.web_sessions WHERE token_hash=$1',[hash(token)]);return null;}
     let tokens;
     try{tokens=decrypt(row.encryptedTokens);}catch{await db.query('DELETE FROM f1w.web_sessions WHERE token_hash=$1',[hash(token)]);return null;}
     try{
       if((tokens.expires_at||0)*1000<now()+60000){tokens=await request('token?grant_type=refresh_token',{body:{refresh_token:tokens.refresh_token}});await db.query('UPDATE f1w.web_sessions SET encrypted_tokens=$1 WHERE token_hash=$2',[encrypt(tokens),hash(token)]);}
       const user=await request('user',{method:'GET',access:tokens.access_token});
       if(user.id!==row.userId)throw fail('Identidade da sessao divergente.',401);
       return (await engine.provisionUser(user)).id;
     }catch(error){if(error.status===401){await db.query('DELETE FROM f1w.web_sessions WHERE token_hash=$1',[hash(token)]);return null;}throw error;}
   });
 }
 async function revoke(token){
   if(!token||!/^[0-9a-f]{64}$/.test(token))return;
   const row=(await db.query('DELETE FROM f1w.web_sessions WHERE token_hash=$1 RETURNING encrypted_tokens',[hash(token)])).rows[0];
   if(row){let tokens;try{tokens=decrypt(row.encryptedTokens);}catch{return;}await request('logout?scope=local',{access:tokens.access_token}).catch(()=>{});}
 }
 async function recover(email){await request('recover',{body:{email:String(email||'').trim().toLowerCase()}});return {ok:true};}
 async function confirm(token){if(typeof token!=='string'||token.length>1024)throw fail('Token invalido.');return issue(await request('verify',{body:{token_hash:token,type:'signup'}}));}
 async function reset(token,password){
   validatePassword(password);if(typeof token!=='string'||!token||token.length>1024)throw fail('Link de recuperacao invalido.');
   const tokens=await request('verify',{body:{token_hash:token,type:'recovery'}});
   const user=await request('user',{method:'GET',access:tokens.access_token});
   await db.query('DELETE FROM f1w.web_sessions WHERE user_id=$1',[user.id]);
   await request('user',{method:'PUT',access:tokens.access_token,body:{password}});
   await request('logout?scope=global',{access:tokens.access_token}).catch(()=>{});
   return {ok:true};
 }
 return {login,signup,lookup,revoke,recover,confirm,reset,
   prune:()=>db.query('DELETE FROM f1w.web_sessions WHERE expires_at<now()'),close:()=>{}};
}

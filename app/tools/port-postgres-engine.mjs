// Ferramenta de manutencao: porta somente o motor SQLite v0.2.1 para async.
// O resultado e codigo estatico revisavel; nunca executa SQL nem acessa um banco.
import {readFileSync,writeFileSync} from 'node:fs';
import {parse} from 'acorn';
import {generate} from 'astring';
const root=new URL('../',import.meta.url);
let s=readFileSync(new URL('lib/engine.js',root),'utf8');
s=s.replaceAll('\r\n','\n');
s=s.slice(s.indexOf('const DAY'));
const begin=s.indexOf('export function createEngine');
const start=s.indexOf('  const clock =',begin);
s=s.slice(0,begin)+`export function createPostgresEngine({db,now=()=>new Date(),sandbox=true,maxDueEvents=10000}={}) {
  const {one,all,run,transaction}=db;
  integer(maxDueEvents,1,10000);
`+s.slice(start);
s="import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';\n"+s;
s=s.replace(/  const productSeeds =[\s\S]*?  function consumeCap/, '  function consumeCap');
s=s.replace(/for\(const pkg of db\.prepare\((.*?)\)\.iterate\(iso\(end\)\)\)/, 'for(const pkg of all($1,iso(end)))');
const columns={ledger:'id,userId,kind,wallet,amountCents,createdAt,description,eventKey,counterAccount,counterAmountCents',
 packages:'id,userId,productId,productName,priceCents,paidCents,dailyRateBps,discountBps,capCents,earnedCents,status,activatedAt,nextAccrualAt,nextReleaseAt,paymentSource,chargeId',
 cap_allocations:'id,packageId,kind,amountCents,eventKey,createdAt',accruals:'id,packageId,userId,amountCents,releaseAt,released,eventKey,createdAt',
 commissions:'id,receiverId,sourcePackageId,kind,level,requestedCents,paidCents,lostCents,fractionNumerator,reason,eventKey,createdAt',
 redemptions:'id,codeId,userId,createdAt,amountCents',tickets:'id,userId,subject,message,status,reply,createdAt,updatedAt',codes:'id,code,amountCents,maxUses,expiresAt,enabled,createdAt',
 audit:'id,actorId,action,payload,createdAt',requests:'userId,requestId,action,payloadHash,result'};
for(const [t,cols] of Object.entries(columns))s=s.replaceAll(`INSERT INTO ${t} VALUES`,`INSERT INTO ${t}(${cols}) VALUES`);
s=s.replace('function activate(userId,snapshot,paymentSource,at,key)', 'function activate(userId,snapshot,paymentSource,at,key,chargeId=null)');
s=s.replace('VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', 'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
s=s.replace('iso(time+5*DAY),paymentSource);','iso(time+5*DAY),paymentSource,chargeId);');
s=s.replaceAll('amountCents,status,productSnapshot,createdAt,expiresAt,confirmedAt) VALUES (?,?,?,?,?,?,?,?,?)','amountCents,status,productSnapshot,createdAt,expiresAt,confirmedAt,productId) VALUES (?,?,?,?,?,?,?,?,?,?)');
s=s.replace("iso(Number(at)+3600000),null);", "iso(Number(at)+3600000),null,snapshot.id);");
s=s.replace("'deposit',amount,'pending',null,iso(at),iso(Number(at)+3600000),null,snapshot.id)","'deposit',amount,'pending',null,iso(at),iso(Number(at)+3600000),null,null)");
s=s.replace("'deposit',amount,'pending',null,iso(at),iso(Number(at)+3600000),null);", "'deposit',amount,'pending',null,iso(at),iso(Number(at)+3600000),null,null);");
s=s.replace("'charge:'+charge.id);","'charge:'+charge.id,charge.id);");
s=s.replace("VALUES (?,?,?,?)',id,code.id,userId,iso(at)","VALUES (?,?,?,?,?)',id,code.id,userId,iso(at),code.amountCents");
s=s.replaceAll('payload.available===undefined?product.available:Number(payload.available)','payload.available===undefined?product.available:payload.available');
s=s.replaceAll('Number(payload.enabled)','payload.enabled');
s=s.replace("iso(at));\n        if(paid) entry", "iso(at));\n        if(paid) entry");
s=s.replace('paid,releaseAt,0,key','paid,releaseAt,false,key');
s=s.replaceAll('previous.payload!==serialized','previous.payloadHash!==serialized');
s=s.replace('JSON.stringify(redact(payload));',"createHash('sha256').update(JSON.stringify(canonical(payload))).digest('hex');");
s=s.replace("INSERT INTO settings VALUES ('offset',?)", "INSERT INTO settings(key,value) VALUES ('offset',?::jsonb)");
s=s.replace(/at\s*=\s*clock\(\)/g, 'at=null');
s=s.replace('const actor=requireUser(userId), at=null;', 'const actor=requireUser(userId), at=clock();');
s=s.replace('const user=requireUser(userId), at=null;', 'const user=requireUser(userId), at=clock();');
// Nao editar e-mail Auth com uma alteracao isolada no perfil de negocio.
s=s.replace("const email=payload.email===undefined?target.email:text(payload.email,3,200).toLowerCase();", "if(payload.email!==undefined && payload.email!==target.email) error('Altere e confirme o email pelo Supabase Auth; o perfil sincroniza no login.',409);\n          const email=target.email;");
const providerStart=s.indexOf('  // Provider methods');
const stateStart=s.indexOf('  function state(userId)',providerStart);
s=s.slice(0,providerStart)+readFileSync(new URL('tools/postgres-provider.fragment',root),'utf8')+'\n'+s.slice(stateStart);
s=s.replace(/  return \{register,bootstrapAdmin,[\s\S]*?\n\}/, `  return {provisionUser,hasAdmin:async()=>Boolean(await one("SELECT id FROM users WHERE role='admin' LIMIT 1")),getUser,
    state:async id=>transaction(()=>state(id)),execute,processDue,...providerMethods,health:()=>db.verify(),close:()=>db.close()};\n}`);
// Dados da rede: somente estrutura e atividade, sem nomes/telefones de terceiros.
s=s.replace('u.id,u.name,u.phone,u.parentId,t.depth','u.id,u.parentId,t.depth');
s=s.slice(0,s.indexOf('  function state(userId)'))+s.slice(s.indexOf('  function state(userId)')).replaceAll('FROM charges','FROM charge_details').replaceAll('FROM withdrawals','FROM withdrawal_details');
s=s.replace('/password|token|secret|credential|authorization/i','/password|token|secret|credential|authorization|cpf|email|phone/i');
s=s.replace('.map(m=>({...m,active:Boolean(m.active)}))',".map(m=>({...m,name:'Participante',phone:'',active:Boolean(m.active)}))");
s=s.replace("'sandbox_confirm': {", "'sandbox_confirm': {");
s=s.replace('    requireUser(userId);\n    processDue();', "    if(['purchase','deposit','withdraw','redeem'].includes(action))text(payload.requestId,1,100);\n    requireUser(userId);\n    processDue();");
s=s.replace('    integer(amountCents,-100000000000,100000000000);', '    integer(amountCents,-100000000000,100000000000); if(amountCents===0) return;');
s=s.replace("function register", "function register");
const provision=readFileSync(new URL('tools/postgres-profile.fragment',root),'utf8');
s=s.replace('  function consumeCap',provision+'\n  function consumeCap');
const asyncNames=new Set(['one','all','run','transaction','clock','getRaw','getUser','requireUser','audit','balance','entry','debit','consumeCap','commission','activate','releaseDue','validateDueWork','processDue','execute','state','packageView','provisionUser',
  'providerRow','verifyProviderWebhook','claimProviderSubmission','attachProviderTransaction','recordProvider','markProviderSubmission','applyProviderResult']);
let tree=parse(s,{ecmaVersion:'latest',sourceType:'module'});
function walk(node,parent=null,key=null,index=null){
 if(!node||typeof node!=='object')return;
 for(const k of Object.keys(node)){
   const v=node[k];if(Array.isArray(v))v.forEach((n,i)=>{if(n?.type)walk(n,node,k,i)});else if(v?.type)walk(v,node,k,null);
 }
 let replacement=node;
 if(node.type==='CallExpression' && node.callee.type==='Identifier' && asyncNames.has(node.callee.name) && parent?.type!=='AwaitExpression')replacement={type:'AwaitExpression',argument:node};
 if(node.type==='CallExpression' && node.callee.type==='MemberExpression' && node.callee.property.name==='map' && node.arguments.some(a=>a.async || (a.type==='Identifier'&&asyncNames.has(a.name)))){
   replacement={type:'AwaitExpression',argument:{type:'CallExpression',callee:{type:'MemberExpression',object:{type:'Identifier',name:'Promise'},property:{type:'Identifier',name:'all'},computed:false},arguments:[node]}};
 }
 if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(node.type)){
   let has=false;
   function awaits(n){if(!n||typeof n!=='object')return;if(n!==node&&/Function/.test(n.type))return;if(n.type==='AwaitExpression')has=true;for(const v of Object.values(n))if(Array.isArray(v))v.forEach(awaits);else if(v?.type)awaits(v);}
   awaits(node.body); if(has)node.async=true;
   if(node.params.some(p=>p.type==='AssignmentPattern'&&p.left.name==='at'&&p.right.type==='Literal'&&p.right.value===null)){
     node.async=true;
     if(node.body.type!=='BlockStatement'){node.body={type:'BlockStatement',body:[{type:'ReturnStatement',argument:node.body}]};node.expression=false;}
     node.body.body.unshift(parse('at ??= await clock();',{ecmaVersion:'latest',allowAwaitOutsideFunction:true}).body[0]);
   }
 }
 if(parent){if(index===null)parent[key]=replacement;else parent[key][index]=replacement;}
}
walk(tree);
writeFileSync(new URL('engine-postgres.generated.js',import.meta.url),'// Port async revisavel do motor 0.2.1. Consulte tools/port-postgres-engine.mjs.\n'+generate(tree),{flag:'wx'});

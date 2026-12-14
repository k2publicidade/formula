import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';

const tables = new Set(['settings','users','products','packages','ledger','cap_allocations','accruals','commissions','charges','withdrawals','codes','redemptions','tickets','audit','requests','provider_events','pix_operations','charge_details','withdrawal_details','cycle_pauses','compensations']);
export const camel = value => value.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const snake = value => value.replace(/[A-Z]/g, c => '_'+c.toLowerCase());
export function normalizeRow(row) {
  return row && Object.fromEntries(Object.entries(row).map(([key, value]) => {
    if (value instanceof Date) value=value.toISOString();
    if (typeof value==='bigint' || (typeof value==='string' && /^-?\d+$/.test(value) && /(?:_cents|_bps|^n$|^uses$|^count$|_numerator$)/.test(key))) {
      const n=BigInt(value); if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER)) throw new Error('Valor inteiro fora do limite seguro da API.');
      value=Number(n);
    }
    if (['product_snapshot','result','payload'].includes(key) && value!==null && typeof value==='object') value=JSON.stringify(value);
    return [camel(key),value];
  }));
}
// Dialeto restrito das queries parametrizadas do motor portado. Nao aceita SQL do cliente.
export function domainSQL(sql) {
  let i=0;
  return sql.replace(/\b[a-z]+[A-Z][A-Za-z]*\b/g, snake)
    .replace(/\b(FROM|JOIN|INTO|UPDATE)\s+([a-z_]+)\b/gi, (m,kw,t)=>tables.has(t)?`${kw} f1w.${t}`:m)
    .replace(/\breleased\s*=\s*0\b/g,'released=false').replace(/\breleased\s*=\s*1\b/g,'released=true')
    .replace(/\browid\b/g,'id').replace(/\?/g,()=>'$'+(++i));
}
export function createPostgres({pool,connectionString,caFile,ca,local=false}={}) {
  if (!pool) {
    let parsed;
    try{parsed=new URL(connectionString);}catch{throw new Error('URI PostgreSQL invalida; confira o arquivo seguro.');}
    if (!['postgres:','postgresql:'].includes(parsed.protocol)) throw new Error('Conexao PostgreSQL invalida.');
    if (['postgres','service_role','supabase_admin'].includes(decodeURIComponent(parsed.username).split('.')[0])) throw new Error('Use somente o papel dedicado f1w_app.');
    if(decodeURIComponent(parsed.username).split('.')[0]!=='f1w_app') throw new Error('Papel PostgreSQL deve ser f1w_app.');
    if(parsed.searchParams.has('sslmode')||parsed.searchParams.has('sslrootcert')) throw new Error('Configure TLS pelo adapter; remova sslmode/sslrootcert da URI.');
    if(local&&!['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)) throw new Error('Sem TLS permitido apenas em localhost.');
    pool=new pg.Pool({connectionString,max:5,connectionTimeoutMillis:10000,idleTimeoutMillis:30000,
      ssl:local?false:{rejectUnauthorized:true,...(ca?{ca}:caFile?{ca:readFileSync(caFile,'utf8')}: {})}});
    pool.on('error',()=>console.error('Conexao PostgreSQL indisponivel.'));
  }
  const storage=new AsyncLocalStorage();
  const query=async(sql,args=[])=>{
    const client=storage.getStore();
    const r=await(client||pool).query(sql,args);return {...r,rows:r.rows.map(normalizeRow)};
  };
  const transaction=async(fn)=>{
    if(storage.getStore()) return fn();
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout='30s'");
      await client.query("SET LOCAL lock_timeout='10s'");
      await client.query('SELECT f1w.begin_domain_operation()');
      const result=await storage.run(client,fn);
      await client.query('COMMIT');return result;
    } catch(e) {await client.query('ROLLBACK').catch(()=>{});throw e;} finally {client.release();}
  };
  return {query,transaction,one:async(sql,...args)=>(await query(domainSQL(sql),args)).rows[0],
    all:async(sql,...args)=>(await query(domainSQL(sql),args)).rows,
    run:async(sql,...args)=>query(domainSQL(sql),args),
    async verify(){const r=await query('SELECT version FROM f1w.schema_migrations ORDER BY version');if(!r.rows.some(r=>r.version===4))throw new Error('Execute migrations 001,002,004 antes de iniciar.');},
    close:()=>pool.end()};
}

// Teste de logica/renderizacao de Auth em VM; nao e inspecao visual no navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
async function fixture(query=''){
 const app={innerHTML:'',querySelector:()=>({addEventListener(){}})},dialog={addEventListener(){}};
 const location=new URL('http://localhost/'+query),history={replaceState(a,b,url){location.href=new URL(url,location).href;}};
 const context=vm.createContext({document:{querySelector:q=>q==='#app'?app:dialog,addEventListener(){}},window:{addEventListener(){}},location,history,URL,URLSearchParams,Intl,Date,console,setInterval(){},clearTimeout(){},setTimeout(){},fetch:async()=>({ok:true,json:async()=>({user:null,sandbox:true,backend:'supabase',needsSetup:false})})});
 vm.runInContext(source,context);await new Promise(setImmediate);return {context,app,location};
}
test('UI Supabase identifica backend, confirma email por acao e guarda reset somente em memoria',async()=>{
 const login=await fixture();assert.match(login.app.innerHTML,/data-form="login"/);assert.doesNotMatch(login.app.innerHTML,/Criar administrador local/);assert.doesNotMatch(login.app.innerHTML,/HOMOLOGACAO|SIMULACAO|DEMONSTRACAO/);
 vm.runInContext("authMode='recover';renderAuth();",login.context);assert.match(login.app.innerHTML,/Supabase enviará/);assert.doesNotMatch(login.app.innerHTML,/Nenhum e-mail real/);
 const confirmation=await fixture('?confirm=fixture-confirm');assert.match(confirmation.app.innerHTML,/confirm-email/);assert.equal(confirmation.location.search,'');
 const recovery=await fixture('?reset=fixture-reset');assert.match(recovery.app.innerHTML,/data-form="reset"/);assert.equal(recovery.location.search,'');assert.equal(vm.runInContext('recoveryToken',recovery.context),'fixture-reset');
});

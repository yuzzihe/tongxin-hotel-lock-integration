import {exercise} from './browser.mjs'
Date.now=()=>1800000000000
let nextId=0
const randomUUID=()=> '00000000-0000-4000-8000-'+String(++nextId).padStart(12,'0')
import {createAccountScopePersistence as create} from './local/local-only-R538/账号范围真实持久来源_待审核_20261218.mjs'
import {previewOnly} from './local/local-only-R538/preview-only.mjs'
import {createApp} from './local/local-only-R538/候选只读副本/app/src/api/server.ts'
import {TongxinCardDesk} from './local/local-only-R538/候选只读副本/app/src/application/tongxinCardDesk.ts'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'
const read=p=>readFileSync(new URL('./local/local-only-R538/'+p,import.meta.url),'utf8')
const startup=read('startup.mjs')
assert.match(startup,/import .*previewOnly/)
assert.match(startup,/businessHandler:previewOnly\(hotelId,/)
assert.match(startup,/allowPhysicalExecution:false/)
const client=read('候选只读副本/web/software-connection.js')
new Script(client)
assert.match(client,/该房间没有有效住单/)
import {createOriginalSoftwareCardComposition as compose} from './local/local-only-R538/原软件实际发卡运行组合_待审核_20261218.mjs'
import {pinPreparationLease} from './local/local-only-R538/原软件实际发卡运行组合_待审核_20261218.mjs'
for(const change of ['expiry','switch','relogin','logout','revoke','valid']){
 let now=10,lease={active:true,epoch:1}
 const state={authenticated:true,scopeDeclared:true,loginGeneration:Symbol(),authenticationLeaseEpoch:1,authenticationExpiresAt:20}
 const check=pinPreparationLease(state,{},()=>lease,()=>now,()=>true)
 if(change==='expiry')now=20
 if(change==='switch')lease.epoch++
 if(change==='relogin')state.loginGeneration=Symbol()
 if(change==='logout')state.authenticated=false
 if(change==='revoke')lease.active=false
 if(change==='valid')check();else assert.throws(check,/local-manufacturer-login-required/)
}
console.log('preparation lease x6 passed')
let externalCalls=0;const forbidden=()=>{externalCalls++;throw Error("unexpected external")}
const opts={procedureHashes:Object.fromEntries('acquire sendIntent result capture cancel recordReadback closeVerified persistRead'.split(' ').map(k=>[k,'a'.repeat(64)])),linkReceiptInTransaction:forbidden,hotelId:53,roomId:176,localIssuerId:29,enableBindingRead:true,bindingOnly:true,allowPhysicalExecution:false,sql:{Transaction:forbidden,Request:forbidden,ISOLATION_LEVEL:{SERIALIZABLE:1}},pool:{},makeReadDevice:forbidden,readConfirmedMapping:forbidden,loginWithLocalMaskedInput:forbidden,request:forbidden,writeRequest:forbidden,onBindingObservation:forbidden}
for(const physical of [false,true]){
 const h=compose({...opts,bindingOnly:!physical,allowPhysicalExecution:physical})
 const adapter=h.issueHostFactory({currentEmployee:forbidden,currentEmployeeLease:forbidden})
 const expected=physical?'prewrite-scope-contract-unverified-no-send':'physical-card-execution-disabled'
 await assert.rejects(adapter.prepare({hotelId:53,roomId:176,actorId:2,sessionId:3,operationId:randomUUID()}),e=>e.message===expected)
 assert.equal(externalCalls,0)
 console.log('host prepare=1',expected,'external=0')
 h.close()
}
const off=compose(opts)
assert.ok(off.previewBlock('prepare',176));await assert.rejects(off.evidencePreparation.prepare({hotelId:53,roomId:176,mode:'PREPARE_ONLY'}),/preparation-only-denied/);off.close()
const composition=compose({...opts,enablePreparationOnly:true})
for(const mode of ['CONFIRM',undefined,'unknown'])await assert.rejects(composition.evidencePreparation.prepare({hotelId:53,roomId:176,mode}),/preparation-only-denied/)
await assert.rejects(composition.evidencePreparation.confirm({},'PREPARE_ONLY'),/binding-confirm-disabled/)
console.log('direct composition phase checks passed')
composition.issueHostFactory({currentEmployee:async()=>({authenticated:true}),currentEmployeeLease:()=>({active:true,epoch:1})})
const ident={hotelId:53,roomId:176,actorId:2,sessionId:3,operationId:randomUUID(),mode:'PREPARE_ONLY'}
await assert.rejects(composition.evidencePreparation.prepare(ident),e=>{console.log("context",e.message);return /login-required|account-scope-unavailable/.test(e.message)})
const block=composition.previewBlock
assert.equal(block('prepare',176),undefined)
for(const phase of [undefined,'confirm','unknown'])assert.ok(block(phase,176))
assert.ok(block('prepare',177))

const row={hotel_id:53,credential_id:2,session_id:3,staff_no:'fixture',expires_at:new Date(Date.now()+600000).toISOString(),cred_status:'active',must_change:false}
import {createTongxinProductApp} from './local/local-only-R538/候选只读副本/app/src/application/createTongxinProduct.ts'
import {makeInspection} from './local/local-only-R538/inspection/R537/compose.mjs'
let mode,reason,checked=0,blocked=0,prepared=0,stays=0
const db={query:async(s,p)=>{
 if(p?.tokenHash)return [row]
 if(s.includes('FROM dbo.credential AS c')){
 checked++
 if(mode==='unavailable')throw Error('fixture-offline')
 return [{...row,status:'active',cred_hotel_id:53,card_type:'guest',role_template_id:4,allowed_ops:mode!=='revoked'?'["issue_card"]':'[]',need_approval:'[]'}]}
 if(s.includes('FROM dbo.room AS r'))return [{room_id:176,room_no:'101',room_status:'normal'}]
 if(s.includes('FROM dbo.room_stay')){stays++;return [{frontdesk_revision:testCase==='swap'?2:1,stay_id:testCase==='badStay'?badStay:'fixture',departure_at:mode==='expired'?'2000-01-01T00:00:00Z':row.expires_at}]}
 throw Error('unexpected-query')
},run:async()=>1}
const stop=async()=>{prepared++;throw Error('forbidden')}
let badStay;let testCase='configured',selected=0,issued=0,reviewed=0,host=0,operation,record

import {createRoomPolicyEvidenceService} from './local/local-only-R538/候选只读副本/room-policy-evidence-service.mjs'
import {createRoomPolicyPreparationPort} from './local/local-only-R538/候选只读副本/room-policy-preparation-port.mjs'
let tick=Date.now(),commits=0,tx=0,writes=0;const pairs=[];const s={manufacturerTenantIdVerified:false,scopeKind:'authenticated-account-bound-issuer-single-room',detailDigest:'a'.repeat(64),accountRef:'a',vendorIssuerId:'b',roomDetailLockMac:'000000000000',get deviceSeq(){return testCase==='drift'?'D':'c'},get issuerRevision(){return testCase==="missing"?undefined:1},localDeviceId:7,detailSourceRef:randomUUID(),epoch:1,expiresAt:Date.now()+60000,observedAt:90,vendorRoomId:'fixture'}
const fakeDb={run:async q=>{if(q.includes("tongxin_account_issuer_scope")){order.push("write");writes++;if(testCase==="during")tick+=60}return 1},query:async q=>{
 if(q.includes('SELECT r.vendor'))return [{vendor_tenant_ref:'a',vendor_issuer_id:'b',device_seq:s.deviceSeq,revision:testCase==='revision'?2:1}]
 if(q.includes('SELECT device_id'))return [{device_id:7}]
 if(q.includes('SELECT audit_id'))return [{audit_id:1}]
 if(q.includes('MAX(revision)')&&testCase==='before')tick+=60;if(q.includes('MAX(revision)'))return [{revision:1}]
 throw Error('unexpected')
}}
assert.throws(()=>create({hostFor:()=>{},runTransaction:()=>{}}),/private-ports-required/)
import {createC02TransactionRunner} from './local/local-only-R538/本机C02提交确认事务_待审核_20261218.mjs'
let order=[],rollbacks=0
const actualRunner=createC02TransactionRunner({pool:{},sql:{ISOLATION_LEVEL:{SERIALIZABLE:1},DateTime2:()=>0,BigInt:1,
 Transaction:class{on(_,cb){this.cb=cb}async begin(){tx++}async rollback(){rollbacks++;this.cb()}async commit(){commits++;order.push("commit");if(testCase==="lost")throw Error("lost")}},
 Request:class{input(){}async query(q){
 if(q.startsWith("SET LOCK_TIMEOUT"))return {recordset:[{db:"FixtureLab",guid:"11111111-1111-4111-8111-111111111111",bad:0}]}
 if(q.includes("operation_finished")){await fakeDb.run(q);return {recordset:[{operation_finished:1}]}}
 return {recordset:await fakeDb.query(q)}
 }}}})
const c=create({assertScope:(i,s)=>{order.push("guard");if(testCase==="pre"||testCase==="commit"&&writes||testCase==="post"&&commits)throw Error("fixture-reject");return checkedSelection.assertScope(i,s)},clock:()=>tick,hostFor:async()=>({getTrustedResponseSession:async()=>{},withScopeEvidence:async()=>s,assertScopeCurrent(){}}),authorize:async()=>({expiresAt:testCase==='during'?tick+50:tick+45000,assertCurrent(){}}),runTransaction:actualRunner})
const evidence=createRoomPolicyEvidenceService({enabled:true,authorize:async()=>({staffNo:'fixture',providerId:'fixture',expiresAt:Date.now()+60000,assertCurrent(){}}),
 readTrustedRoomEvidence:c.readTrustedRoomEvidence,
 runTransaction:async(work,guard)=>{const r=await work({transactionRef:Symbol(),run:stop,query:async q=>{
 if(q.includes('@@TRANCOUNT'))return [{transaction_count:1,transaction_state:1}]
 if(q.startsWith('SELECT r.room_no'))return [{room_no:'101',stay_id:randomUUID(),frontdesk_revision:1,departure_at:testCase==='bad-time'?'invalid':row.expires_at}]
 throw Error('unknown fixture')}});guard();return r}})
const prep=createRoomPolicyPreparationPort({enabled:true,prepareEvidence:evidence.prepare,confirmEvidence:stop,resolveTrustedEvidence:stop,resolveIssuerSelection:async()=>({localIssuerId:testCase==='mismatch'?30:29,currentPrivateBinding:stop}),clock:Date.now})
import {attach} from './local/R1124/plan.mjs'
let reads=0
const checkedSelection=attach({selectedFor:async(s,i)=>{selected++;operation=i.operationId;return 29}},async i=>Object.freeze({...i,localDeviceId:7,revision:++reads===2&&testCase==='changed'?2:1,vendorRoomId:'fixture',vendorIssuerId:'b',deviceSeq:'c',lockMac:'000000000000'}),async i=>assert.equal(i.sessionId,3),Date.now)
import {journal} from './local/local-only-R538/preview-journal.mjs'
import {mkdtempSync} from 'node:fs'
const log=journal(mkdtempSync(decodeURIComponent(new URL('./journal-',import.meta.url).pathname.slice(1))))
const product=createTongxinProductApp(db,{hotelId:53,hotelCode:'fixture',makeInspection:access=>makeInspection({access,hotelId:53,roomId:176,localIssuerId:29,live:()=>false}),
 issuerSelectionRead:checkedSelection.selection,
 issueHost:{prepare:async()=>{host++;throw Error('no reservation')}},
 previewLedger:{consumeOnce:stop,registerIssued:async r=>{issued++;record=r;return log.registerIssued(r)},markReviewed:async r=>{reviewed++;return log.markReviewed(r)}},
 issueReconciliation:{readback:stop},evidencePreparation:{prepare:async i=>{prepared++;assert.equal(i.mode,'PREPARE_ONLY');assert.equal(i.operationId,operation);return {...await prep.prepare(i),assertCurrent(){if(testCase==="late"&&issued)throw Error("logout")}}}},
 previewBlock:(...a)=>{assert.deepEqual(a,["prepare",176]);return block(...a)}})
const {cardDesk}=product
const original=cardDesk.issueEvidencePreview.bind(cardDesk);cardDesk.issueEvidencePreview=async(...a)=>{try{return await original(...a)}catch(e){reason=e.reason??e.message;console.log('desk',reason);throw e}};import {scopedHandler} from './local/local-only-R538/R52-BC/context13/context.mjs'
import {queryOnly} from './local/local-only-R538/query-only.mjs'
const inner=scopedHandler(product.inspectionWrap(product.handler))
const binding=queryOnly(53,inner),preview=previewOnly(53,inner)
let bindingMode=false
const server=createServer((req,res)=>(bindingMode?binding:preview)(req,res))
await new Promise(r=>server.listen(0,'127.0.0.1',r))
try{
const api=client.slice(client.indexOf('function classify49('),client.indexOf('function clearSession()'))
const path=client.match(/const 卡路径=.*?;/)[0]
let count=0
const run=Function('fetch',`let auth={hotelId:53},sessionEpoch52=1,拒绝错误=m=>Object.assign(Error(m),{已拒绝:true}),卡提示=()=>"fixture",originalProductRequestTimeout=()=>3000;${path}\n${api}\nreturn api`)(async(p,o)=>{
 count++
 const origin='http://127.0.0.1:'+server.address().port
 return fetch(origin+p,{method:o.method,body:o.body,signal:o.signal,redirect:'error',headers:{Origin:origin,Authorization:'Bearer synthetic_only_fixture','Content-Type':'application/json'}})
})
mode='allow'

for(badStay of [null,undefined,' ',' x',{}]){
 testCase='badStay'
 const r=await run('/api/hotels/53/room-card/evidence-preview',{roomId:176,expectedStayId:'fixture',expectedRevision:1,requestRef:randomUUID()}).catch(e=>e)
 assert.equal(reason,'active-stay-id-unconfirmed');assert.notEqual(r.phase,'prepared');assert.deepEqual([selected,tx,issued,host],[0,0,0,0])
}
console.log('invalid stay x5 zero selection')
testCase='swap'
for(const revision of [undefined,1]){
 const r=await run('/api/hotels/53/room-card/evidence-preview',{roomId:176,expectedStayId:'fixture',expectedRevision:revision,requestRef:randomUUID()}).catch(e=>e)
 assert.notEqual(r.phase,'prepared');assert.deepEqual([selected,tx,issued,host],[0,0,0,0])
 if(revision)assert.equal(reason,'evidence_context_changed')
}
console.log("missing and stale revision denied")
testCase='sameRevision'
for(const expectedStayId of [undefined,'other']){
 const r=await run('/api/hotels/53/room-card/evidence-preview',{roomId:176,expectedStayId,expectedRevision:1,requestRef:randomUUID()}).catch(e=>e)
 assert.notEqual(r.phase,'prepared');assert.deepEqual([selected,tx,issued,host],[0,0,0,0])
 if(expectedStayId)assert.equal(reason,'evidence_context_changed')
}
console.log('missing and different stay same revision denied')
for(const k of ['late','pre','commit','post','lost','valid','drift']){
 rollbacks=0;order=[];testCase=k;tick=Math.max(tick,100);commits=reads=writes=issued=tx=0
 const result=await run('/api/hotels/53/room-card/evidence-preview',{roomId:176,expectedStayId:'fixture',expectedRevision:1,requestRef:randomUUID()}).catch(e=>e)
 console.log(k,order,rollbacks,{reads,writes,commits,issued,host})
 assert.deepEqual([reads,writes,commits,issued,host],[2,+!['pre','drift'].includes(k),+['valid','post','lost','late'].includes(k),+['valid','late'].includes(k),0])
 assert.equal(tx,1);assert.equal(rollbacks,+(commits===0));if(['late','valid'].includes(k)){const state=log.lookup(record.operationId).state;console.log(k,state);assert.equal(state,k==='late'?'pending':'reviewed')}
 assert.equal(result.phase==='prepared',k==='valid')
 if(k==='valid'){await exercise(client,run,row,()=>host);
 const source=client.slice(client.indexOf('async function 同欣单房准备()'),client.indexOf('async function 同欣单房证据确认()'))
 for(const scene of ['checkin','room']){
 const body={}
 const active=Function('api','body','scene','target',`let busy=false,auth={},发卡={roomId:176,roomNo:'101',预期入住:'fixture',预期版本:1,预期离店:target,目标:target,场景:scene}
 const roomReviewPending=new Set(),发卡有效=()=>true,同欣单房当前=()=>true,锁对话=()=>{},解锁对话=()=>{},绘制发卡=()=>{},document={getElementById:()=>body},卡路径=()=>'/api/hotels/53/room-card'
 globalThis.当前卡务厂商='tongxin'
 ${client.match(/function 卡时刻.*$/m)[0]}
 ${client.match(/function 同欣有效期限.*$/m)[0]}
 ${client.match(/function distinctPreviewRef.*$/m)[0]}
 ${source}
 return 同欣单房准备().then(()=>发卡)`)
 const before=count;const card=await active(run,body,scene,row.expires_at);assert.equal(count-before,1)
  const render=Function('发卡','体',`const esc=String,时刻=String,busy=false,document={getElementById:()=>null},同欣结算挂载=()=>{},同欣客卡状态挂载=()=>{}
 ${client.slice(client.indexOf('function 同欣有效期限('),client.indexOf('function distinctPreviewRef('))}
 绘制同欣发卡(体)`)
 card.结果=new Map()
 const panel={insertAdjacentHTML(){}}
 render(card,panel)
 assert.match(panel.innerHTML,/<button disabled>确认房锁与单房策略/)
 assert.doesNotMatch(panel.innerHTML,/id="db-evidence-confirm"/)
 assert.equal(host,0)
 console.log(scene,card.提示,'confirm=disabled host=0')
 assert.equal(card.房锁证据?.executionEnabled,false)
 const wrong=await active(async(p,o)=>({...await run(p,o),expiresAt:new Date(Date.parse(row.expires_at)+1).toISOString()}),body,scene,row.expires_at)
 assert.match(wrong.提示,/有效期与当前住单不一致/)
 assert.equal(wrong.房锁证据,undefined)
 console.log(scene,'1ms denied')
 }
 }
}
}finally{composition.close();assert.ok(block("prepare",176));server.close();server.closeAllConnections()}



















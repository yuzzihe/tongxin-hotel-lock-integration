// Offline only. The application/HTTP boundary is real. No product launcher,
// vendor client, database, desktop bridge or physical device is instantiated.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createTongxinProductApp} from './local/local-only-R538/候选只读副本/app/src/application/createTongxinProduct.ts'
import {makeInspection} from './local/local-only-R538/inspection/R537/compose.mjs'
import {createDeferredCardHost} from './local/local-only-R538/延迟准备读卡发卡桥_隔离草案_20261217.mjs'
import {describeObservedPrewriteScope} from './local/local-only-R538/写前授权范围待证_隔离草案_20261218/写前范围待证门禁_未接线.mjs'
import {previewOnly} from './local/local-only-R538/preview-only.mjs'

const now=1800000000000
Date.now=()=>now
const from=now-3600000,to=now+3600000
const arrival=new Date(from).toISOString(),departure=new Date(to).toISOString()
const root='/api/hotels/53/room-card/'
const board='/api/hotels/53/frontdesk/'
const checkin={roomId:176,revision:3,action:'checkin',confirmed:true,stay:{guestLabel:'合成',arrival,departure}}
const source=readFileSync(new URL('./local/local-only-R538/候选只读副本/web/software-connection.js',import.meta.url),'utf8')
const between=(left,right)=>{
 const a=source.indexOf(left),b=source.indexOf(right,a+left.length)
 assert.ok(a>=0&&b>a,'missing source: '+left)
 return source.slice(a,b)
}
const checkPolicy='CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY'
const requestPreview=()=>({roomId:176,requestRef:randomUUID(),expectedStayId:'test-stay',expectedRevision:4})
const policy=p=>({requestRef:p.requestRef,previewRef:p.previewRef,operationId:p.operationId,confirmation:checkPolicy})
const read=id=>({operationId:id,confirmation:'READ_CURRENT_GUEST_CARD'})
const submit=id=>({operationId:id,confirmReplace:true})
const receipt=(op)=>({
 vendor:'tongxin',operationId:op,roomId:176,roomNo:'101',
 state:'authorization-readback-verified',readbackPersisted:true,authorizationReadbackVerified:true,
 cardNumberOmitted:true,automaticRetry:false,writeAuthorized:false,releaseAuthorized:false,
 physicalDoorOpenedVerified:false,beginTime:from/1000,endTime:to/1000,operationCloseEligible:true
})
// Each case gets fresh state. The readiness snapshot is a test double only.
async function fixture(change,exercise){
 const config={...change}
 const count={preview:0,consume:0,policy:0,host:0,read:0,submit:0,readback:0}
 const order=[],audit=[],requests=[]
 let occupied=config.entry!=='checkin'
 const stay={frontdesk_revision:4,stay_id:'test-stay',arrival_at:arrival,departure_at:departure}
 const handle=Object.freeze({})
 let record,stage,op
 const row={hotel_id:53,credential_id:2,session_id:3,staff_no:'fixture',expires_at:departure,cred_status:'active',must_change:false}
 const db={
  query:async(sql,params)=>{
   if(params?.tokenHash)return [row]
   if(sql.includes('FROM dbo.credential AS c'))return [{...row,status:'active',cred_hotel_id:53,card_type:'guest',role_template_id:4,allowed_ops:config.noPermission?'["view_frontdesk","checkin_guest"]':'["issue_card","view_frontdesk","checkin_guest"]',need_approval:'[]'}]
   if(sql.includes('FROM dbo.room AS r'))return [{room_id:176,room_no:config.room??'101',room_status:'normal'}]
   if(sql.includes('INSERT dbo.room_stay(')){
    assert.equal(occupied,false)
    assert.deepEqual([params.hotelId,params.roomId,params.actorId,params.revision,params.action],[53,176,2,3,'checkin'])
    assert.deepEqual([params.guestLabel,params.arrival,params.departure],['合成',arrival,departure])
    occupied=true;stay.stay_id=params.stayId
    return [{event_id:params.eventId}]
   }
   if(sql.includes('FROM dbo.room r JOIN dbo.floor')){
    assert.equal(params.hotelId,53)
    return [{room_id:176,room_no:'101',room_status:'normal',housekeeping:'clean',revision:occupied?4:3,
     building_name:'A',floor_name:'1',type_name:'fixture',...(occupied?{...stay,guest_label:'合成'}:{})}]
   }
   if(sql.includes('FROM dbo.room_stay'))return occupied?[{...stay,frontdesk_revision:config.revision??4,
    stay_id:config.stayId??stay.stay_id,arrival_at:config.arrival===undefined?arrival:config.arrival,
    departure_at:config.expired?arrival:departure}]:[]
   throw Error('unexpected database call')
  },
  run:async(_sql,params)=>{
   if(String(params?.action).startsWith('card.issue_')){
    audit.push(params.action)
    if(config.auditDown||config.resultAuditDown&&params.action==='card.issue_needs_review')throw Error('offline audit unavailable')
     if(config.afterAudit&&params.action==='card.issue_started')Object.assign(config,config.afterAudit)
   }
   return 1
  }
 }
 const product=createTongxinProductApp(db,{
  hotelId:53,hotelCode:'fixture',
  makeInspection:access=>makeInspection({access,hotelId:53,roomId:176,localIssuerId:29,live:()=>false}),
  issueReadinessFor:config.noReadiness?undefined:identity=>{
   if(config.readinessError)throw Error('readiness unknown')
   return Object.freeze({identity:config.otherSession?{...identity,sessionId:10}:identity,
    reservationGate:true,writeScopeGate:true,prewriteBlock:null,bindingOnly:false,
    hostConfigured:true,physicalExecutionConfigured:true,manufacturerAuthenticated:true,
    hardwareConnectionVerified:true,cardExecutionEnabled:true,automaticCardActions:false,...config.flags})
  },
  previewBlock:config.noGate?undefined:phase=>phase==='prepare'?undefined:config.hold,
  issuerSelectionRead:{selectedFor:async()=>29,grantSelectedFor:async()=>config.moved?30:29},
  evidencePreparation:{
   prepare:async i=>{
    assert.equal(i.mode,'PREPARE_ONLY');op=i.operationId;count.preview++;order.push('preview')
    return {mode:'PREPARE_ONLY',assertCurrent(){},handle,localDeviceId:7,localIssuerId:29,expiresAt:now+60000}
   },
   confirm:async(h,c)=>{assert.equal(h,handle);assert.equal(c,checkPolicy);count.policy++;order.push('policy')
    if(config.afterPolicy)Object.assign(config,config.afterPolicy)}
  },
  physicalEvidence:config.noProof?undefined:{confirmCurrent:async({identity,handle:h})=>{
   assert.equal(h,handle);assert.equal(identity.operationId,op)
   return {operationId:op,localIssuerId:29,localDeviceId:config.proofMismatch?8:7,sourceRef:'synthetic-source',nonceRef:'synthetic-nonce'}
  }},
  previewLedger:{
   registerIssued:async r=>{record=r;stage='pending';if(config.changeDuringPreview)config.revision=5;return true},
   markReviewed:async r=>{assert.equal(stage,'pending');assert.deepEqual(r,record);stage='reviewed';if(config.changeDuringReview)config.revision=5;Object.assign(config,config.afterReview);return true},
   consumeOnce:async r=>{assert.equal(stage,'reviewed');assert.deepEqual(r,record);stage='consumed';count.consume++;return true}
  },
  issueHost:config.omitHost?undefined:{prepare:async i=>{
   count.host++;order.push('host')
   assert.equal(i.operationId,op);assert.equal(i.stay.stayId,stay.stay_id)
   if(config.afterHost)Object.assign(config,config.afterHost)
   if(config.hostDown)throw Error('prewrite-scope-contract-unverified-no-send')
   return {hotelId:53,roomId:176,roomIds:[176],newEncryptedCard:false,cardEvidenceState:'read-required',validUntil:now+45000,
    readGuestCard:async(_c,recheck)=>{
     count.read++;order.push('read');await recheck()
     if(config.readTimeout)throw Error('no guest read receipt')
     return Object.freeze({state:'guest-card-read-current',validUntil:now+30000,cardNumberOmitted:true,automaticRetry:false})
    },
    execute:async(_c,recheck)=>{
     count.submit++;order.push('submit');await recheck()
     if(config.timeout)throw Error('offline response timeout')
     if(config.missingList||config.emptyList)return {state:'issue-prewrite-scope-unverified-not-sent',
      scopeObservation:config.emptyList?'explicit-empty-list-observed-completeness-unverified':'authorization-list-missing',
      requestNotSent:true,cardMayBeModified:false,businessAccepted:false,automaticRetry:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false}
     return {state:'issue-business-accepted',businessAccepted:true,automaticRetry:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false}
    }}
  }},
  issueReconciliation:{readback:async(_identity,id)=>{
   assert.equal(id,op);count.readback++;order.push('readback')
   return {...receipt(id),...config.readback}
  }}
 })
 const handler=product.inspectionWrap(product.handler)
 const server=createServer(config.public?previewOnly(53,handler):handler)
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
 const origin='http://127.0.0.1:'+server.address().port
 const post=async(path,body)=>{
  requests.push(path.split('/').at(-1))
  const response=await fetch(origin+(path.startsWith('/')?path:root+path),{method:body===undefined?'GET':'POST',body:JSON.stringify(body),
   headers:{origin,authorization:'Bearer synthetic_only_fixture','content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(3500)})
  return {status:response.status,body:await response.json()}
 }
 try{await exercise({post,count,config,order,audit,requests,desk:product.cardDesk})}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 return count
}
let passed=0
const responses=[]
async function test(name,fn){
 try{const counts=await fn();passed++;console.log('PASS',name,counts?Object.values(counts).join('/'):'')}
 catch(e){responses.push(name);console.error('FAIL',name,e.message.slice(0,188),e.stack.split('\n').find(l=>l.includes('frontdesk-flow'))?.trim())}
}
async function offered(post){
 const r=await post('evidence-preview',requestPreview())
 assert.equal(r.status,200,JSON.stringify(r.body))
 assert.equal(r.body.executionEnabled,true,'trusted application did not offer policy confirmation')
 return r.body
}
async function accepted(post){
 const p=await offered(post)
 const c=await post('evidence-confirm',policy(p))
 assert.equal(c.status,200,JSON.stringify(c.body))
 assert.equal(c.body.operationId,p.operationId);assert.equal(c.body.previewRef,p.previewRef)
 assert.equal(c.body.cardEvidence.explicitCardReadRequired,true)
 return c.body.operationId
}
console.log('SYNTHETIC ONLY. Counts: preview/consume/policy/host/read/submit/readback')
await test('public preview-only routing',()=>fixture({public:true,hold:'tongxin_preview_disabled'},async({post,count})=>{
 const b=await post('/api/hotels/53/frontdesk/transition',{action:'checkin'})
 assert.deepEqual(b,{status:403,body:{error:'query_only_route_disabled'}})
 const p=await post('evidence-preview',requestPreview())
 assert.equal(p.status,200);assert.equal(p.body.executionEnabled,false)
 assert.deepEqual(await post('evidence-confirm',policy(p.body)),b)
 assert.equal(count.host,0);assert.equal(count.consume,0)
}))
// Real transition + room board routes. The SQL boundary is synthetic.
for(const entry of ['checkin','room']){
 for(const mode of ['public','preview','ready']){
  await test(entry+' / '+mode,()=>fixture({entry,public:mode==='public',noReadiness:mode!=='ready'},
   async({post,count,requests,audit})=>{
    if(entry==='checkin'){
     const t=await post(board+'transition',checkin)
     if(mode==='public'){
      assert.deepEqual(t,{status:403,body:{error:'query_only_route_disabled'}})
      assert.deepEqual(requests,['transition']);return
     }
     assert.equal(t.status,200,JSON.stringify(t.body));assert.ok(t.body.eventId)
    }
    const rooms=await post(board+'rooms')
    assert.equal(rooms.status,200,JSON.stringify(rooms.body))
    const r=rooms.body.items[0]
    assert.deepEqual([r.roomId,r.roomNo,r.state,r.revision,r.arrival,r.departure],[176,'101','occupied',4,arrival,departure])
    const p=await post('evidence-preview',{roomId:r.roomId,expectedRevision:r.revision,expectedStayId:r.stayId,requestRef:randomUUID()})
    assert.equal(p.status,200);assert.equal(p.body.executionEnabled,mode==='ready')
    assert.deepEqual(Object.values(count),[1,0,0,0,0,0,0])
    if(mode!=='ready')return
    const id=p.body.operationId
    assert.equal((await post('evidence-confirm',policy(p.body))).status,200)
    assert.equal((await post('read-guest-card',read(id))).status,200)
    const result=await post('confirm',submit(id))
    assert.equal(result.body.state,'needs_review');assert.equal(result.body.physicalCardWrittenVerified,false)
    const back=await post('readback-issued-authorization',{operationId:id,confirmation:'READ_BACK_ISSUED_CARD_AUTHORIZATION'})
    assert.deepEqual(back,{status:200,body:receipt(id)})
    assert.deepEqual(Object.values(count),[1,1,1,1,1,1,1])
    assert.deepEqual(audit,['card.issue_started','card.issue_needs_review'])
   }))
 }
}
for(const [name,change] of Object.entries({
 'no runtime evidence':{noReadiness:true},'readiness unconfirmed':{readinessError:true},
 'no policy guard':{noGate:true},'no device proof provider':{noProof:true},
 'scope hold':{hold:'tongxin_preview_scope_hold'},'unknown hardware':{flags:{hardwareConnectionVerified:false}},
 'not authenticated':{flags:{manufacturerAuthenticated:false}},'execution disabled':{flags:{cardExecutionEnabled:false}},
 'automatic actions disallowed':{flags:{automaticCardActions:true}},'fixed refusal':{flags:{reservationGate:'fixed-denial'}},
 'unconfirmed gate':{flags:{writeScopeGate:'unknown'}},'invalid readiness shape':{flags:{cardExecutionEnabled:'true'}},
 'no host':{flags:{hostConfigured:false}},'unconfigured host':{flags:{physicalExecutionConfigured:false}},
 'prewrite hold':{flags:{prewriteBlock:'scope-contract-unverified'}},
 'no reservation verdict':{flags:{reservationGate:undefined}},
 'no scope verdict':{flags:{writeScopeGate:undefined}},
 'no block verdict':{flags:{prewriteBlock:undefined}},
 'unconfirmed reservation':{flags:{reservationGate:'ready'}},
 'different employee session':{otherSession:true},
 'binding only':{flags:{bindingOnly:true}},
 'fallback host only':{omitHost:true},'missing arrival':{arrival:null},'invalid stay dates':{arrival:departure}
})){
 await test(name,()=>fixture(change,async({post,count})=>{
  const p=await post('evidence-preview',requestPreview())
  assert.equal(p.status,200);assert.equal(p.body.executionEnabled,false)
  assert.deepEqual([count.consume,count.policy,count.host],[0,0,0])
 }))
}
for(const [name,change,update] of [
 ['wrong room',{}, {roomId:177}],['stay expired',{expired:true},{}],['revision mismatch',{revision:5},{}],
 ['unavailable permission',{noPermission:true},{}],['R127 field set',{},null],['different stay',{}, {expectedStayId:'other'}]
]){
 await test(name,()=>fixture(change,async({post,count})=>{
  const p=await post('evidence-preview',update?{...requestPreview(),...update}:{roomId:176})
  assert.equal(p.status,403);assert.equal(count.preview,0);assert.equal(count.host,0)
 }))
}
await test('revision changed during ledger acknowledgement',()=>fixture({changeDuringPreview:true},async({post,count})=>{
 const p=await post('evidence-preview',requestPreview())
 assert.equal(p.status,403);assert.equal(count.host,0)
}))
await test('revision changed while marking reviewed',()=>fixture({changeDuringReview:true},async({post,count})=>{
 const p=await post('evidence-preview',requestPreview())
 assert.equal(p.status,403);assert.equal(count.host,0)
}))
for(const [name,afterReview] of Object.entries({
 'room changed during review':{room:'102'},'permission lost during review':{noPermission:true},
 'stay expired during review':{expired:true},'arrival changed during review':{arrival:new Date(from-1).toISOString()}
})){
 await test(name,()=>fixture({afterReview},async({post,count})=>{
  const p=await post('evidence-preview',requestPreview())
  assert.equal(p.status,403);assert.equal(p.body.previewRef,undefined)
  assert.equal(count.host,0);assert.equal(count.consume,0)
 }))
}
await test('hold stays bound to preview',()=>fixture({flags:{cardExecutionEnabled:false}},async({post,config,count})=>{
 const p=(await post('evidence-preview',requestPreview())).body
 assert.equal(p.executionEnabled,false);config.flags={}
 const r=await post('evidence-confirm',policy(p))
 assert.equal(r.status,403);assert.equal(count.consume,0);assert.equal(count.host,0)
}))
await test('readiness withdrawn before confirmation',()=>fixture({},async({post,config,count})=>{
 const p=await offered(post);config.flags={manufacturerAuthenticated:false}
 assert.equal((await post('evidence-confirm',policy(p))).status,403)
 config.flags={}
 assert.equal((await post('evidence-confirm',policy(p))).status,403)
 assert.equal(count.consume,0);assert.equal(count.host,0)
}))
await test('room version changed after preview',()=>fixture({},async({post,config,count})=>{
 const p=await offered(post);config.revision=5
 assert.equal((await post('evidence-confirm',policy(p))).status,403)
 assert.equal(count.policy,0);assert.equal(count.host,0)
}))
await test('host refuses after application confirmation',()=>fixture({hostDown:true},async({post,count})=>{
 const p=await offered(post)
 const c=await post('evidence-confirm',policy(p));assert.equal(c.status,403)
 assert.equal(count.host,1);assert.equal(count.read,0);assert.equal(count.submit,0)
}))
for(const [name,change,policyCalls,hostCalls] of [
 ['issuer changed',{moved:true},0,0],['device changed',{proofMismatch:true},0,0],
 ['revision changed in policy',{afterPolicy:{revision:5}},1,0],
 ['readiness withdrawn in policy',{afterPolicy:{flags:{reservationGate:false}}},1,0],
 ['readiness withdrawn in host prepare',{afterHost:{flags:{writeScopeGate:false}}},1,1]
]){
 await test(name,()=>fixture(change,async({post,count})=>{
  const p=await offered(post), c=await post('evidence-confirm',policy(p))
  assert.ok([403,503].includes(c.status))
  assert.equal((await post('evidence-confirm',policy(p))).status,403)
  assert.deepEqual(Object.values(count),[1,1,policyCalls,hostCalls,0,0,0])
 }))
}
await test('requires original request and consumed preview',()=>fixture({},async({post,count,desk})=>{
 const p=await offered(post)
 const session={hotelId:53,credentialId:2,sessionId:3,expiresAt:new Date(to),mustChangePassword:false}
 await assert.rejects(desk.issueEvidenceConfirm(session,p.operationId,checkPolicy))
 for(const wrong of [{previewRef:randomUUID()},{requestRef:randomUUID()},{operationId:randomUUID()},{executionEnabled:true}]){
  assert.equal((await post('evidence-confirm',{...policy(p),...wrong})).status,403)
 }
 assert.deepEqual(Object.values(count),[1,0,0,0,0,0,0])
}))
await test('two simultaneous policy confirmations',()=>fixture({},async({post,count})=>{
 const p=await offered(post)
 const rr=await Promise.all([post('evidence-confirm',policy(p)),post('evidence-confirm',policy(p))])
 assert.deepEqual(rr.map(r=>r.status).sort(),[200,403])
 assert.deepEqual([count.consume,count.policy,count.host],[1,1,1])
}))
for(const mode of ['readTimeout','duplicateRead']){
 await test(mode,()=>fixture({[mode]:true},async({post,count})=>{
  const id=await accepted(post)
  assert.equal((await post('confirm',submit(id))).status,403)
  const rr=await Promise.all([post('read-guest-card',read(id)),post('read-guest-card',read(id))])
  assert.deepEqual(rr.map(r=>r.status).sort(),mode==='readTimeout'?[403,403]:[200,403])
  if(mode==='readTimeout')assert.equal((await post('confirm',submit(id))).status,403)
  assert.deepEqual(Object.values(count),[1,1,1,1,1,0,0])
 }))
}
for(const mode of ['normal','missingList','emptyList','timeout','auditDown','resultAuditDown','changedAfterRead','heldAfterRead','changedAfterAudit','changedStart']){
 await test('one operation: '+mode,()=>fixture({[mode]:true},async({post,count,config,audit,order})=>{
  const id=await accepted(post)
  const readResult=await post('read-guest-card',read(id))
  assert.equal(readResult.status,200,JSON.stringify(readResult.body));assert.equal(readResult.body.automaticRetry,false)
  if(config.changedAfterRead)config.revision=5
  if(config.changedAfterAudit)config.afterAudit={revision:5}
  if(config.changedStart)config.arrival=new Date(from-1).toISOString()
  if(config.heldAfterRead)config.flags={cardExecutionEnabled:false}
  const [a,b]=await Promise.all([post('confirm',submit(id)),post('confirm',submit(id))])
  if(config.changedAfterRead||config.heldAfterRead||config.auditDown||config.changedAfterAudit||config.changedStart){
   if(config.changedAfterAudit)assert.deepEqual(audit,['card.issue_started','card.issue_failed'])
   assert.equal(count.submit,0);assert.notEqual(a.status,200);assert.notEqual(b.status,200);return
  }
  const result=[a,b].find(r=>r.body.operationId===id)
  assert.ok(result,JSON.stringify([a,b]));assert.equal(result.status,config.missingList||config.emptyList?403:200);assert.equal([a,b].filter(r=>r.body.operationId===id).length,1)
  assert.equal(result.body.operationId,id);assert.equal(result.body.retryAllowed,false)
  assert.deepEqual([count.consume,count.policy,count.host,count.read,count.submit],[1,1,1,1,1])
  assert.equal(result.body.physicalCardWrittenVerified,false)
  if(config.missingList||config.emptyList){
   assert.equal(result.body.requestNotSent,true)
   assert.equal(result.body.scopeObservation,config.emptyList?'explicit-empty-list-observed-completeness-unverified':'authorization-list-missing')
   assert.equal(result.body.state,'failed');return
  }
  assert.equal(result.body.state,'needs_review')
  if(config.resultAuditDown){assert.equal(result.body.reason,'product-result-audit-unconfirmed-no-retry');return}
  if(config.timeout){assert.notEqual(result.body.businessAccepted,true);return}
  assert.equal(result.body.businessAccepted,true)
  const back=await post('readback-issued-authorization',{operationId:id,confirmation:'READ_BACK_ISSUED_CARD_AUTHORIZATION'})
  assert.equal(back.status,200,JSON.stringify(back.body));assert.deepEqual(back.body,receipt(id))
  assert.deepEqual(order,['preview','policy','host','read','submit','readback'])
  assert.deepEqual(audit,['card.issue_started','card.issue_needs_review'])
 }))
}
// Independent R1422 prewrite module, NOT a continuation of a UI request.
// Even a positive legacy flag in a synthetic plan must never create a writer.
console.log('Independent scope counts: prepare/read/execute/writer')
for(const [name,data] of [['missing',{}],['empty',{list:[]}],['entries',{list:[{}]}]]){
 await test('independent scope hold / '+name,async()=>{
  const view=describeObservedPrewriteScope({method:'apartmentReadCardNo',resultCode:0,data:{cardType:3,...data}})
  assert.equal(view.physicalBlankCardVerified,false);assert.equal(view.writeAuthorized,false)
  const events={prepare:0,read:0,execute:0,writer:0}
  const host=createDeferredCardHost({
   openSession:async()=>{events.prepare++;return {
    validUntil:now+60000,
    readGuestCard:async()=>{events.read++;return Object.freeze({state:'guest-card-read-current',validUntil:now+30000,cardNumberOmitted:true,automaticRetry:false})},
    resolvePrepared:async scope=>({...scope,validUntil:now+30000,dependencies:{},newEncryptedCard:true,
     scopeSummary:{kind:'guest',scope:view.state,count:view.observedEntryCount}})
   }},
   createWriter:async()=>{events.writer++;throw Error('writer must not be reached')}
  })
  const prepared=await host.prepare({hotelId:53,roomId:176,actorId:2,sessionId:3,operationId:randomUUID()})
  const check=async()=>{}
  await prepared.readGuestCard('READ_CURRENT_GUEST_CARD',check)
  events.execute++
  const outcome=await prepared.execute('WRITE_CARD',check)
  assert.equal(outcome.state,'issue-prewrite-scope-unverified-not-sent')
  assert.equal(outcome.scopeObservation,view.state)
  assert.equal(outcome.requestNotSent,true);assert.equal(outcome.automaticRetry,false)
  assert.deepEqual(events,{prepare:1,read:1,execute:1,writer:0})
  return events
 })
}
const {createTongxinIssueReconciliation:reconcile}=runInNewContext(
 between('function verifyPublicAuthorizationReadback(','function 同欣建立结算(')+'\n;({createTongxinIssueReconciliation})',{Date})
for(const [name,edits,allowed] of [
 ['exact',{},true],['different start',{beginTime:from/1000-1},false],['different end',{endTime:to/1000+1},false],
 ['other room',{roomNo:'102'},false],['other operation',{operationId:randomUUID()},false],
 ['missing start',{beginTime:undefined},false],['missing end',{endTime:undefined},false],
 ['not persisted',{readbackPersisted:false},false],['incomplete',{authorizationReadbackVerified:false},false],
 ['no closing approval',{operationCloseEligible:false},false]
]){
 await test('readback: '+name,async()=>{
  const id=randomUUID(),expected={roomId:176,roomNo:'101',operationId:id,arrivalAt:arrival,departureAt:departure}
  const actions=[]
  const ui=reconcile({expected,current:()=>true,post:async(path,body)=>{
   actions.push(path);assert.equal(body.operationId,id);return {...receipt(id),...edits}
  }})
  ui.markWriteAttempted()
  await ui.readback().catch(()=>{})
  assert.equal(ui.snapshot().canClose,allowed)
  assert.deepEqual(actions,['/readback-issued-authorization'])
 })
}
assert.equal(responses.length,0,'cases failed: '+responses.join(', '))
console.log(passed,'passed. No real vendor, device, guest or database used.')

// Optional one-shot browser run. Serve only the two test assets and pass
// permitted UI actions to the exact same synthetic fixtures as the CLI.
if(process.argv.includes('--ui'))await browserRun()
async function browserRun(){
 const cases={
  public:{public:true,noReadiness:true},preview:{noReadiness:true},ready:{},
  wrongRoom:{room:'102'},expiredStay:{expired:true},staleStay:{revision:5},
  authorityLost:{},readTimeout:{readTimeout:true},timeout:{timeout:true},
  missingList:{missingList:true},emptyList:{emptyList:true},
  badStart:{readback:{beginTime:from/1000+1}},badEnd:{readback:{endTime:to/1000+1}},
  noClosure:{readback:{operationCloseEligible:false}}
 }
 const prefix='/'+randomUUID()+'/'
 const html=readFileSync(new URL('./frontdesk-ui.test.html',import.meta.url),'utf8')
  .replace("connect-src 'none'","connect-src 'self'")
  .replace('const linkedCases=null','const linkedCases='+JSON.stringify(Object.keys(cases)))
  .replace('./local/local-only-R538/候选只读副本/web/software-connection.js','./client.js')
 const paths=new Set([board+'rooms',board+'transition',...['evidence-preview','evidence-confirm',
  'read-guest-card','confirm','readback-issued-authorization'].map(x=>root+x)])
 let origin,step
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  const send=(type,data)=>{res.setHeader('Content-Type',type+'; charset=utf-8');res.end(data)}
  try{
   assert.equal('http://'+req.headers.host,origin)
   if(req.method==='GET'&&req.url===prefix)return send('text/html',html)
   if(req.method==='GET'&&req.url===prefix+'client.js')return send('text/javascript',source)
   assert.equal(req.method,'POST');assert.equal(req.url,prefix+'action')
   assert.equal(req.headers.origin,origin);assert.equal(req.headers['content-type'],'application/json')
   let raw=''
   for await(const chunk of req){raw+=chunk;assert.ok(raw.length<=4096)}
   send('application/json',JSON.stringify(await step(JSON.parse(raw))))
  }catch{res.writeHead(400);res.end()}
 })
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
 origin='http://127.0.0.1:'+server.address().port
 console.log('Open once within 120s: '+origin+prefix)
 const expected={
  public:'1000000',preview:'1000000',wrongRoom:'0000000',expiredStay:'0000000',staleStay:'0000000',
  authorityLost:'1000000',readTimeout:'1111100',timeout:'1111110',emptyList:'1111110',missingList:'1111110'
 }
 let failed=false
 try{
  for(const entry of ['checkin','room'])for(const [mode,change] of Object.entries(cases)){
   await fixture({...change,entry},async({post,config,count,audit})=>{
    const done=Promise.withResolvers()
    const timer=setTimeout(()=>done.reject(Error('browser timeout')),120000)
    step=async msg=>{
     assert.equal(msg.tag,entry+'/'+mode)
     if(msg.end){
      const want=msg.tag==='checkin/public'?'0000000':expected[mode]??'1111111'
      const bad=msg.failed!==false||Object.values(count).join('')!==want
      failed||=bad
      console.log(bad?'FAIL':'PASS',msg.tag,Object.values(count).join('/'),audit.join('/'))
      done.resolve();return {done:true}
     }
     assert.ok(paths.has(msg.path))
     if(mode==='authorityLost'&&msg.path===root+'evidence-confirm')config.flags={writeScopeGate:false}
     return post(msg.path,msg.body)
    }
    try{await done.promise}finally{clearTimeout(timer)}
   })
  }
  assert.equal(failed,false,'check browser report')
 }finally{server.close();server.closeAllConnections()}
}

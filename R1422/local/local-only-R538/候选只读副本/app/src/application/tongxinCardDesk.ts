import {randomUUID} from 'node:crypto';
import {authorizeRoomCard,authorizeRoomCardSnapshot,RoomCardAccessError} from './authorizeRoomCard.ts';
import type {RoomCardAccessSources} from './authorizeRoomCard.ts';
import type {SessionContext} from '../repositories/sessionRepository.ts';
import type {CardDeskPort,IssueReconciliationPort} from './cardDeskPort.ts';
import type {CardReviewPort} from '../repositories/cardReviewRepository.ts';
import type {CardHistoryItem} from '../repositories/cardHistoryRepository.ts';
import type {TongxinIssueAuditEvent,TongxinIssueAuditStatus} from '../repositories/tongxinIssueAudit.ts';
type EvidenceIdentity={hotelId:number;roomId:number;actorId:number;sessionId:number;operationId:string};
export type EvidencePreparationPort={prepare(input:EvidenceIdentity&{mode:'PREPARE_ONLY'}):Promise<{mode:'PREPARE_ONLY';assertCurrent:()=>void;handle:object;expiresAt:number;localDeviceId:number;localIssuerId:number}>;confirm(handle:object,confirmation:'CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY'):Promise<void>};
/** Both dependencies are server-private. Physical confirmation must verify a
 * human-entered lock-body MAC against a fresh official RoomDetail and current
 * local device/tenant evidence; a caller-supplied boolean is never evidence. */
export type IssuerSelectionReadPort={selectedFor(session:SessionContext,identity:EvidenceIdentity):Promise<number>;grantSelectedFor?(session:SessionContext,identity:EvidenceIdentity):Promise<number>};
export type CurrentPhysicalEvidencePort={confirmCurrent(input:{session:SessionContext;identity:EvidenceIdentity;handle:object;selectedLocalIssuerId:number}):Promise<{operationId:string;localIssuerId:number;localDeviceId:number;sourceRef:string;nonceRef:string}>};
// Application contract for a trusted, operation-scoped server adapter.
// R1422's aggregate runtimeReadiness() is not an authorization for an employee.
// No affirmative vendor status is inferred from a missing or unfamiliar gate.
export type IssueReadinessFor=(subject:Readonly<EvidenceIdentity>)=>Readonly<{
 identity:Readonly<EvidenceIdentity>;bindingOnly:boolean;hostConfigured:boolean;
 physicalExecutionConfigured:boolean;manufacturerAuthenticated:boolean;
 hardwareConnectionVerified:boolean;cardExecutionEnabled:boolean;automaticCardActions:boolean;
 reservationGate:boolean;writeScopeGate:boolean;prewriteBlock:string|null;
}>;
type Stay={frontdeskRevision?:number;stayId:string;arrivalAt?:string;departureAt:string};
function sameIssueStay(current:Stay&{roomNo:string},expected:Stay,requireSnapshot=true){
 if(current.stayId!==expected.stayId||current.departureAt!==expected.departureAt)return false;
 return !requireSnapshot||(current.roomNo==='101'&&current.frontdeskRevision===expected.frontdeskRevision&&
  current.arrivalAt===expected.arrivalAt);
}
type PublicOutcome={state:string;requestNotSent?:boolean;cardMayBeModified?:boolean;automaticRetry?:boolean;retryAllowed?:boolean;scopeObservation?:string;businessAccepted?:boolean;physicalCardWrittenVerified:false;physicalDoorOpenedVerified:false};
/** Host creates a context-bound handle from the existing Tongxin executor and durable SQL audit.
 * No browser-supplied vendor IDs, card number, token or expiration enter this boundary. */
export type TongxinIssueHost={prepare(input:{hotelId:number;roomId:number;actorId:number;sessionId:number;operationId:string;stay:Stay;roomIds?:readonly number[]}):Promise<{
 hotelId:number;roomId:number;newEncryptedCard:boolean;cardEvidenceState?:'read-required';validUntil:number;roomIds?:readonly number[];
 execute(confirmation:'WRITE_CARD',recheck:()=>Promise<void>):Promise<PublicOutcome>;
 readGuestCard?(confirmation:'READ_CURRENT_GUEST_CARD',recheck:()=>Promise<void>):Promise<unknown>;
}>};
export class TongxinCardDesk implements CardDeskPort {
 readonly readback?:CardDeskPort['readback'];
 readonly close?:CardDeskPort['close'];
 readonly cancelUnsent?:CardDeskPort['cancelUnsent'];
 private evidencePending=new Map<string,{identity:EvidenceIdentity;stay:Stay;deadline:number;handle:object;localDeviceId?:number;localIssuerId?:number;confirmAttempted?:boolean}>();
 readonly requiresPreviewRef=true as const;readonly acceptsRoomSelection=true as const;
 private pending=new Map<string,{hotelId:number;roomId:number;sessionId:number;actorId:number;stay:Stay;roomIds:readonly number[];deadline:number;originalIssuer?:number;handle:Awaited<ReturnType<TongxinIssueHost['prepare']>>;attempted:boolean;readAttempted:boolean;readComplete:boolean}>();
 constructor(private options:{
  issueReadinessFor?:IssueReadinessFor;
  previewBlock?:(phase?:'prepare',room?:number)=> 'tongxin_preview_disabled'|'tongxin_preview_scope_hold'|undefined;
  previewLedger?:{markReviewed:(row:Readonly<EvidenceIdentity & Stay & {ref:string;until:number}>)=>Promise<boolean>;consumeOnce:(row:Readonly<EvidenceIdentity & Stay & {ref:string;until:number}>)=>Promise<boolean>;registerIssued:(row:Readonly<EvidenceIdentity & Stay & {ref:string;until:number}>)=>Promise<boolean>};issueReconciliation?:IssueReconciliationPort;access:RoomCardAccessSources;stayForRoom:(hotelId:number,roomId:number)=>Promise<Stay|null>;host:TongxinIssueHost;evidencePreparation?:EvidencePreparationPort;issuerSelection?:IssuerSelectionReadPort;physicalEvidence?:CurrentPhysicalEvidencePort;resolveIssueRooms?:(session:SessionContext,stayRoomId:number,requestedRoomIds?:readonly number[])=>Promise<readonly number[]>;renewalPreparation?:(session:SessionContext,roomId:number)=>Promise<unknown>;clock?:()=>number;issueAudit?:(event:TongxinIssueAuditEvent)=>Promise<void>;issueStatus?:(hotelId:number,actorId:number,id:string)=>Promise<TongxinIssueAuditStatus|null>;readHistory?:(hotelId:number,actorId:number)=>Promise<CardHistoryItem[]>;reviews?:Pick<CardReviewPort,'listOpen'|'findByOperation'>}){
 const port=options.issueReconciliation;
 if(port?.readback)this.readback=(session,id,confirmation)=>this.reconcile(session,id,confirmation,'READ_BACK_ISSUED_CARD_AUTHORIZATION',port.readback!.bind(port));
if(port?.close)this.close=(session,id,confirmation)=>this.reconcile(session,id,confirmation,'CONFIRM_ISSUE_OPERATION_ENDED',port.close!.bind(port));
if(port?.cancelUnsent)this.cancelUnsent=(session,id,confirmation)=>this.reconcile(session,id,confirmation,'CANCEL_EXPLICITLY_UNSENT_OPERATION',port.cancelUnsent!.bind(port));
 }
 private async reconcile(session:SessionContext,id:string,confirmation:string,expected:string,invoke:(identity:Readonly<{hotelId:number;actorId:number;sessionId:number}>,id:string,c:any)=>Promise<unknown>){
 if(!session||![session.hotelId,session.credentialId,session.sessionId].every(n=>Number.isSafeInteger(n)&&n>0)||session.mustChangePassword!==false||!(session.expiresAt instanceof Date)||!Number.isFinite(session.expiresAt.getTime())||session.expiresAt.getTime()<=this.now()||typeof id!=='string'||!/^([0-9a-f]{8}-)([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)||confirmation!==expected)throw new RoomCardAccessError('reconciliation_rejected');
 return invoke(Object.freeze({hotelId:session.hotelId,actorId:session.credentialId,sessionId:session.sessionId}),id.toLowerCase(),expected);
 }
 private now(){return this.options.clock?.()??Date.now();}
 private async stay(session:SessionContext,roomId:number){
  const room=await authorizeRoomCard(this.options.access,session,roomId,new Date(this.now()),480,'issue_card');
  const stay=await this.options.stayForRoom(session.hotelId,roomId);
  if(!stay||typeof stay.stayId!=='string'||!stay.stayId||!Number.isFinite(Date.parse(stay.departureAt))||Date.parse(stay.departureAt)<=this.now())throw new RoomCardAccessError('not_checked_in');
  return {...stay,roomNo:room.roomNo};
 }
 async listRooms(session:SessionContext,op:'issue_card'|'extend_stay'|'checkout'|'report_lost'|'either'='issue_card'){
  const [rooms,viewer]=await Promise.all([this.options.access.rooms.listRoomsByHotel(session.hotelId),this.options.access.templates.getCredentialWithTemplate(session.hotelId,session.credentialId)]),items=[];
  for(const room of rooms){let allowed=false;for(const operation of (op==='either'?['issue_card','extend_stay','checkout'] as const:[op])){try{authorizeRoomCardSnapshot(viewer,rooms,session,room.roomId,new Date(this.now()),480,operation);allowed=true;break;}catch(error){if(!(error instanceof RoomCardAccessError))throw error;}}if(allowed)items.push({roomId:room.roomId,roomNo:room.roomNo});}
  return {items};
 }
 private async issueRooms(session:SessionContext,roomId:number,requestedRoomIds?:readonly number[]){
  if(requestedRoomIds!==undefined&&(!Array.isArray(requestedRoomIds)||requestedRoomIds.length<1||requestedRoomIds.length>4||requestedRoomIds.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(requestedRoomIds).size!==requestedRoomIds.length||!requestedRoomIds.includes(roomId)))throw new RoomCardAccessError('invalid_issue_rooms');
  if(session.hotelId!==53||roomId!==176||requestedRoomIds===undefined||requestedRoomIds.length!==1)throw new RoomCardAccessError('invalid_issue_rooms');
const requested=requestedRoomIds===undefined?undefined:Object.freeze([...requestedRoomIds]);
  if(requested&&requested.length>1&&!this.options.resolveIssueRooms)throw new RoomCardAccessError('issue_room_selection_not_configured');
  const ids=this.options.resolveIssueRooms?await this.options.resolveIssueRooms(session,roomId,requested):[roomId];
  if(requested&&JSON.stringify(ids)!==JSON.stringify(requested))throw new RoomCardAccessError('issue_rooms_changed');
  if(!Array.isArray(ids)||ids.length<1||ids.length>4||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length||!ids.includes(roomId))throw new RoomCardAccessError('invalid_issue_rooms');
  if(ids.length!==1||ids[0]!==176)throw new RoomCardAccessError('issue_rooms_changed');
const captured=Object.freeze([...ids]);
  for(const id of captured){const room=await authorizeRoomCard(this.options.access,session,id,new Date(this.now()),480,'issue_card');if(room.roomId!==176||room.roomNo!=='101')throw new RoomCardAccessError('issue_rooms_changed');}
  return captured;
 }
 private requestRefs=new WeakMap<object,string>();
 async issueEvidencePreview(session:SessionContext,roomId:number,requestRef:string,expectedRevision:number,expectedStayId:string){
  if(typeof requestRef!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestRef))throw new RoomCardAccessError('invalid_request_ref');
  const port=this.options.evidencePreparation,issuer=this.options.issuerSelection;
  if(!port||!issuer)throw new RoomCardAccessError('evidence_source_not_configured');
  await this.issueRooms(session,roomId,[roomId]);const stay=await this.stay(session,roomId);
  await authorizeRoomCard(this.options.access,session,roomId,new Date(this.now()),480,'issue_card');
  for(const [id,p]of this.evidencePending)if(!Number.isSafeInteger(p.deadline)||p.deadline<=this.now()){this.preparedRefs.delete(p);this.evidencePending.delete(id);}if(!(session.expiresAt instanceof Date)||!Number.isSafeInteger(session.expiresAt.getTime())||session.expiresAt.getTime()<=this.now())throw new RoomCardAccessError('preview_expired');
  const hold=this.options.previewBlock?.('prepare',roomId);if(hold)throw new RoomCardAccessError(hold);if(this.evidencePending.size>=100)throw new RoomCardAccessError('too_many_previews');
  const identity=Object.freeze({hotelId:session.hotelId,roomId,actorId:session.credentialId,sessionId:session.sessionId,operationId:randomUUID()});
  const entry:{identity:EvidenceIdentity;stay:Stay;deadline:number;handle:object;localDeviceId?:number;localIssuerId?:number;confirmAttempted?:boolean}={identity,stay,deadline:Math.min(this.now()+120000,session.expiresAt.getTime()),handle:Object.freeze({})};
  if(stay.stayId!==expectedStayId||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||stay.frontdeskRevision!==expectedRevision)throw new RoomCardAccessError('evidence_context_changed');
  for(const prev of this.evidencePending.values())if(this.requestRefs.get(prev)===requestRef)throw new RoomCardAccessError("duplicate_request_ref");this.requestRefs.set(entry,requestRef);this.evidencePending.set(identity.operationId,entry);
  try{
   const current=await this.stay(session,roomId);
   if(!sameIssueStay(current,stay))throw new RoomCardAccessError('evidence_context_changed');
   if(entry.deadline<=this.now()||this.evidencePending.get(identity.operationId)!==entry)throw new RoomCardAccessError('preview_expired');
   const selected=await issuer.selectedFor(session,identity);
   const prepared=await port.prepare({...identity,mode:'PREPARE_ONLY'});
   if(!Number.isSafeInteger(selected)||selected<1||!Number.isSafeInteger(prepared.expiresAt)||prepared.mode!=='PREPARE_ONLY'||prepared.localIssuerId!==selected||!Number.isSafeInteger(prepared.localDeviceId)||prepared.localDeviceId<1||!prepared.handle||prepared.expiresAt<=this.now())throw new RoomCardAccessError('issuer_selection_changed');
   entry.localIssuerId=selected;entry.localDeviceId=prepared.localDeviceId;entry.handle=prepared.handle;entry.deadline=Math.min(entry.deadline,prepared.expiresAt);
   const after=await this.stay(session,roomId);if(!sameIssueStay(after,stay)||entry.deadline<=this.now()||this.evidencePending.get(identity.operationId)!==entry)throw new RoomCardAccessError('evidence_context_changed');
   const ledger=this.options.previewLedger;
   if(!ledger||identity.hotelId!==53||roomId!==176||after.roomNo!=='101'||!Number.isFinite(entry.deadline))throw new RoomCardAccessError('evidence_context_changed');
   const previewRef=randomUUID();
   const row=Object.freeze({...identity,localIssuerId:selected,stayId:stay.stayId,departureAt:stay.departureAt,ref:previewRef,until:entry.deadline});
   // Both ledger writes can await. Check the original session, room and stay
   // after each write, including the final reviewed marker, before publishing.
   const recheckPreview=async()=>{
    prepared.assertCurrent();
    const latest=await this.stay(session,roomId);
    prepared.assertCurrent();
    if(!sameIssueStay(latest,stay)||
       this.now()>=row.until||this.evidencePending.get(identity.operationId)!==entry||
       this.requestRefs.get(entry)!==requestRef||session.sessionId!==identity.sessionId||
       session.hotelId!==identity.hotelId||session.credentialId!==identity.actorId||
       session.mustChangePassword!==false||!(session.expiresAt.getTime()>this.now()))
     throw new RoomCardAccessError('evidence_context_changed');
   };
   prepared.assertCurrent();
   if(await ledger.registerIssued(row)!==true)throw new RoomCardAccessError('evidence_context_changed');
   await recheckPreview();
   if(await ledger.markReviewed(row)!==true)throw new RoomCardAccessError('evidence_context_changed');
   await recheckPreview();
   const executionEnabled=typeof stay.arrivalAt==='string'&&Date.parse(stay.arrivalAt)<Date.parse(stay.departureAt)&&
    this.canOfferConfirmation(identity);
   if(executionEnabled)this.confirmationOffers.set(entry,'offered');
   this.preparedRefs.set(entry,previewRef);return {phase:'prepared',requestRef:this.requestRefs.get(entry),previewRef,operationId:identity.operationId,roomId,roomNo:after.roomNo,localDeviceId:prepared.localDeviceId,localIssuerId:selected,policyKind:'new-guest-offline-issue',expiresAt:stay.departureAt,confirmationDeadline:new Date(entry.deadline).toISOString(),requiresConfirmation:'CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY',executionEnabled};
  }catch(error){
   this.evidencePending.delete(identity.operationId);
   if(error instanceof RoomCardAccessError&&error.reason==='evidence_context_changed')throw error;
   throw new RoomCardAccessError('evidence_preparation_unavailable');
  }
 }
 /** Server-only authorization for the issuer picker. A browser operation UUID
  * cannot authorize itself: only the live evidence preview for this employee,
  * session, hotel and room can. Rechecks current issue_card authority/stay. */
 async authorizeIssuerSelection(session:SessionContext,input:{hotelId:number;roomId:number;actorId:number;sessionId:number;operationId:string}){
  const p=this.evidencePending.get(input.operationId);
  if(!p||p.identity.hotelId!==input.hotelId||p.identity.roomId!==input.roomId||
   p.identity.actorId!==input.actorId||p.identity.sessionId!==input.sessionId||
   session.hotelId!==input.hotelId||session.credentialId!==input.actorId||session.sessionId!==input.sessionId||
   p.deadline<=this.now())throw new RoomCardAccessError('preview_not_found');
  const current=await this.stay(session,input.roomId);
  if(!sameIssueStay(current,p.stay)||
   this.evidencePending.get(input.operationId)!==p||p.deadline<=this.now())throw new RoomCardAccessError('evidence_context_changed');
  let expectedLocalIssuerId:number|undefined;
  // Grant construction may inspect the selected value without calling back
  // into this grant. The full selectedFor authorization runs at use time.
  try{expectedLocalIssuerId=await this.options.issuerSelection?.grantSelectedFor?.(session,p.identity);}catch{}
  return {authorized:true as const,scope:'select-hotel-issuer' as const,
   hotelId:input.hotelId,roomId:input.roomId,actorId:input.actorId,
   sessionId:input.sessionId,operationId:input.operationId,expiresAt:p.deadline,
   expectedLocalIssuerId};
 }
 private preparedRefs=new WeakMap<object,string>();
 // An operation which started as preview-only can never be upgraded in place.
 private confirmationOffers=new WeakMap<object,'offered'|'consumed'>();
 private canOfferConfirmation(subject:Readonly<EvidenceIdentity>):boolean{
  const o=this.options;
  try{
   if(typeof o.issueReadinessFor!=='function'||typeof o.previewBlock!=='function'||
      o.previewBlock()!==undefined||[o.issueAudit,o.issuerSelection?.grantSelectedFor,
       o.physicalEvidence?.confirmCurrent,o.evidencePreparation?.confirm,o.issueReconciliation?.readback,
       o.previewLedger?.consumeOnce,o.host?.prepare].some(fn=>typeof fn!=='function'))return false;
   const s=o.issueReadinessFor(subject),id=s?.identity;
   return id?.operationId===subject.operationId&&id.hotelId===subject.hotelId&&id.roomId===subject.roomId&&
    id.actorId===subject.actorId&&id.sessionId===subject.sessionId&&
    s.bindingOnly===false&&s.hostConfigured===true&&s.physicalExecutionConfigured===true&&
    s.manufacturerAuthenticated===true&&s.hardwareConnectionVerified===true&&
    s.cardExecutionEnabled===true&&s.automaticCardActions===false&&s.prewriteBlock===null&&
    s.reservationGate===true&&s.writeScopeGate===true;
  }catch{return false;}
 }
 private requireReady(subject:Readonly<EvidenceIdentity>){
  if(!this.canOfferConfirmation(subject))throw new RoomCardAccessError('tongxin_preview_scope_hold');
 }
 async confirmPrepared(session:SessionContext,id:string,ref:string,requestRef:string){
  const p=this.evidencePending.get(id),ledger=this.options.previewLedger;
  if(p&&(!Number.isSafeInteger(p.deadline)||p.deadline<=this.now())){this.preparedRefs.delete(p);this.evidencePending.delete(id);throw new RoomCardAccessError('preview_not_found');}
  if(!p||!requestRef||this.requestRefs.get(p)!==requestRef||!ledger||!ref||this.preparedRefs.get(p)!==ref||p.identity.operationId!==id||session.hotelId!==p.identity.hotelId||session.sessionId!==p.identity.sessionId||session.credentialId!==p.identity.actorId||p.deadline<=this.now())throw new RoomCardAccessError('preview_not_found');
  const offered=this.confirmationOffers.get(p)==='offered';
  this.confirmationOffers.delete(p);
  this.preparedRefs.delete(p);
  const blocked=this.options.previewBlock?.();if(blocked)throw new RoomCardAccessError(blocked);
  if(!offered)throw new RoomCardAccessError('tongxin_preview_disabled');
  this.requireReady(p.identity);
  const row=Object.freeze({...p.identity,localIssuerId:p.localIssuerId,stayId:p.stay.stayId,departureAt:p.stay.departureAt,ref,until:p.deadline});
  if(await ledger.consumeOnce(row)!==true||this.evidencePending.get(id)!==p)throw new RoomCardAccessError('evidence_context_changed');
  this.confirmationOffers.set(p,'consumed');
  const out=await this.issueEvidenceConfirm(session,id,'CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY');
  if(out.operationId!==id)throw new RoomCardAccessError('evidence_context_changed');
  return {...out,previewRef:ref};
 }
 async issueEvidenceConfirm(session:SessionContext,operationId:string,confirmation:'CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY'){
  const p=this.evidencePending.get(operationId),port=this.options.evidencePreparation,
   issuer=this.options.issuerSelection,physical=this.options.physicalEvidence;
  if(!p||!port||!issuer||!physical||p.identity.hotelId!==session.hotelId||p.identity.actorId!==session.credentialId||p.identity.sessionId!==session.sessionId)throw new RoomCardAccessError('preview_not_found');
  if(confirmation!=='CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY')throw new RoomCardAccessError('confirmation_required');
  if(this.confirmationOffers.get(p)!=='consumed')throw new RoomCardAccessError('tongxin_preview_disabled');
  this.confirmationOffers.delete(p);
  if(p.confirmAttempted)throw new RoomCardAccessError('evidence_confirmation_already_attempted');p.confirmAttempted=true;
  const recheck=async()=>{const current=await this.stay(session,p.identity.roomId);this.requireReady(p.identity);
   if(session.hotelId!==p.identity.hotelId||session.sessionId!==p.identity.sessionId||session.credentialId!==p.identity.actorId||
      p.deadline<=this.now()||!sameIssueStay(current,p.stay))throw new RoomCardAccessError('evidence_context_changed');};
  await recheck();
  await this.issueRooms(session,p.identity.roomId,[p.identity.roomId]);await recheck();const selected=await issuer.selectedFor(session,p.identity);
  this.evidencePending.delete(operationId); // one attempt before any physical side effect
  // This stage may read current policy context, but must not claim a committed
  // dispatch reservation or make a network card request.
  const prepared={mode:'PREPARE_ONLY' as const,handle:p.handle,expiresAt:p.deadline,localDeviceId:p.localDeviceId,localIssuerId:p.localIssuerId};
  if(prepared.mode!=='PREPARE_ONLY')throw new RoomCardAccessError('prepare_only_contract_required');
  if(prepared.localIssuerId!==selected||typeof prepared.localDeviceId!=='number'||!Number.isSafeInteger(prepared.localDeviceId)||prepared.localDeviceId<=0||!prepared.handle||prepared.expiresAt<=this.now())throw new RoomCardAccessError('issuer_selection_changed');
  p.localIssuerId=selected;p.localDeviceId=prepared.localDeviceId;p.handle=prepared.handle;
  await this.issueRooms(session,p.identity.roomId,[p.identity.roomId]);await recheck();const proof=await physical.confirmCurrent({session,identity:p.identity,handle:p.handle,selectedLocalIssuerId:selected});
  if(!proof||proof.operationId!==operationId||proof.localIssuerId!==selected||proof.localDeviceId!==p.localDeviceId||
   typeof proof.sourceRef!=='string'||!proof.sourceRef||typeof proof.nonceRef!=='string'||!proof.nonceRef)
   throw new RoomCardAccessError('physical_evidence_unconfirmed');
  await recheck();
  if(!issuer.grantSelectedFor||await issuer.grantSelectedFor(session,p.identity)!==selected)throw new RoomCardAccessError('issuer_selection_changed');
  await this.issueRooms(session,p.identity.roomId,[p.identity.roomId]);await recheck();await port.confirm(p.handle,confirmation);{
 let latest;
 try{latest=await this.stay(session,p.identity.roomId)}catch{throw Error('post-confirm-recheck-failed-no-retry')}
 if(!latest||latest.stayId==null||latest.departureAt==null)throw Error('post-confirm-recheck-failed-no-retry')
 if(!(p.deadline>this.now()))throw Error('post-confirm-expired-no-retry')
 if(!sameIssueStay(latest,p.stay))throw Error('post-confirm-changed-no-retry')
}
  return this.issuePreviewForOperation(session,p.identity.roomId,[p.identity.roomId],operationId,p.stay,p.deadline,selected);
 }
 async canPreviewLinked(session:SessionContext,roomId:number):Promise<boolean>{
  if(session.hotelId!==53||roomId!==176)return false;
  const current=await this.stay(session,roomId);
  return session.hotelId===53&&current.roomNo==='101';
 }
 async issuePreview(session:SessionContext,roomId:number,requestedRoomIds?:readonly number[]){
  if(this.options.evidencePreparation)throw new RoomCardAccessError('explicit_evidence_confirmation_required');
  return this.issuePreviewForOperation(session,roomId,requestedRoomIds,randomUUID());
 }
 private async issuePreviewForOperation(session:SessionContext,roomId:number,requestedRoomIds:readonly number[]|undefined,operationId:string,expectedStay?:Stay,evidenceDeadline?:number,originalIssuer?:number){
  const stay=await this.stay(session,roomId);
  if(expectedStay&&!sameIssueStay(stay,expectedStay))throw new RoomCardAccessError('stay_changed');
  for(const [id,p]of this.pending)if(p.deadline<=this.now())this.pending.delete(id);
  if(this.pending.size>=100)throw new RoomCardAccessError('too_many_previews');
  const roomIds=await this.issueRooms(session,roomId,requestedRoomIds);
  if(expectedStay&&(!Number.isSafeInteger(evidenceDeadline)||evidenceDeadline!<=this.now()))throw new RoomCardAccessError('preview_expired');
  const subject=Object.freeze({hotelId:session.hotelId,actorId:session.credentialId,sessionId:session.sessionId,roomId,operationId});
  if(expectedStay)this.requireReady(subject);
  const handle=await this.options.host.prepare({...subject,stay,roomIds}).catch((err:unknown)=>{
   if(err instanceof Error&&err.message==='physical-card-execution-disabled')throw new RoomCardAccessError('tongxin_preview_disabled');
   if(err instanceof Error&&err.message==='prewrite-scope-contract-unverified-no-send')throw new RoomCardAccessError('tongxin_preview_scope_hold');
   throw err;
  });
  if(expectedStay&&(typeof handle.readGuestCard!=='function'||!Array.isArray(handle.roomIds)||handle.roomIds.length!==1||handle.roomIds[0]!==roomId||roomIds.length!==1||roomIds[0]!==roomId))throw new RoomCardAccessError('tongxin_issue_context_unconfirmed');
 if(handle.hotelId!==session.hotelId||handle.roomId!==roomId||!(handle.newEncryptedCard===true||handle.newEncryptedCard===false&&handle.cardEvidenceState==='read-required'&&typeof handle.readGuestCard==='function')||!Number.isSafeInteger(handle.validUntil)||handle.validUntil<=this.now())throw new RoomCardAccessError('tongxin_issue_context_unconfirmed');
  if((roomIds.length>1||handle.cardEvidenceState==='read-required')&&JSON.stringify(handle.roomIds)!==JSON.stringify(roomIds))throw new RoomCardAccessError('tongxin_issue_rooms_unconfirmed');
  const currentRooms=await this.issueRooms(session,roomId,requestedRoomIds);if(JSON.stringify(currentRooms)!==JSON.stringify(roomIds))throw new RoomCardAccessError('issue_rooms_changed');
  const current=await this.stay(session,roomId);
  if(!sameIssueStay(current,expectedStay??stay,!!expectedStay))throw new RoomCardAccessError('stay_changed');
  const deadline=Math.min(evidenceDeadline??Infinity,handle.validUntil,this.now()+120000,session.expiresAt.getTime());

  const authorizationRooms=[];for(const id of roomIds){const r=await authorizeRoomCard(this.options.access,session,id,new Date(this.now()),480,'issue_card');authorizationRooms.push({roomId:id,roomNo:r.roomNo});}
  if(deadline<=this.now())throw new RoomCardAccessError('preview_expired');
  if(expectedStay){
   this.requireReady(subject);
   if(subject.sessionId!==session.sessionId||subject.actorId!==session.credentialId||
      subject.hotelId!==session.hotelId||authorizationRooms[0]?.roomNo!=='101')
    throw new RoomCardAccessError('evidence_context_changed');
  }
  this.pending.set(operationId,{originalIssuer,hotelId:session.hotelId,roomId,sessionId:session.sessionId,actorId:session.credentialId,stay,roomIds,deadline,handle,attempted:false,readAttempted:false,readComplete:false});
  return {operationId,mode:'issue',vendor:'tongxin',roomId,roomIds,authorizationRooms,roomNo:current.roomNo,expiresAt:stay.departureAt,confirmationDeadline:new Date(deadline).toISOString(),cardEvidence:{firstIssueContextBound:handle.newEncryptedCard===true,explicitCardReadRequired:typeof handle.readGuestCard==='function'},physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false};
 }
 async readGuestCard(session:SessionContext,id:string,confirmation:'READ_CURRENT_GUEST_CARD'){
  const pending=this.pending.get(id);
  if(!pending||pending.hotelId!==session.hotelId||pending.actorId!==session.credentialId||pending.sessionId!==session.sessionId)throw new RoomCardAccessError('preview_not_found');
  if(confirmation!=='READ_CURRENT_GUEST_CARD'||pending.attempted||pending.readAttempted||pending.readComplete||typeof pending.handle.readGuestCard!=='function')throw new RoomCardAccessError('explicit_card_read_required');
  const subject=Object.freeze({hotelId:pending.hotelId,actorId:pending.actorId,sessionId:pending.sessionId,roomId:pending.roomId,operationId:id});
  const recheck=async()=>{if(this.options.evidencePreparation){
 const grant=await this.options.issuerSelection?.grantSelectedFor?.(session,subject)
 if(!pending.originalIssuer||grant!==pending.originalIssuer||this.pending.get(id)!==pending||session.sessionId!==pending.sessionId||session.credentialId!==pending.actorId||session.hotelId!==pending.hotelId)throw new RoomCardAccessError('issuer_selection_changed')
 }if(pending.attempted||pending.deadline<=this.now())throw new RoomCardAccessError('preview_expired');const ids=await this.issueRooms(session,pending.roomId,pending.roomIds);if(JSON.stringify(ids)!==JSON.stringify(pending.roomIds))throw new RoomCardAccessError('issue_rooms_changed');const stay=await this.stay(session,pending.roomId);
  if(this.options.evidencePreparation)this.requireReady(subject);
  if(!sameIssueStay(stay,pending.stay,!!this.options.evidencePreparation))throw new RoomCardAccessError('stay_changed');};
  // Reserve before the first await: concurrent HTTP reads must never enter
  // the physical reader twice. An unknown result keeps the reservation.
  pending.readAttempted=true;await recheck();if(!Number.isFinite(pending.deadline)||pending.deadline<=this.now())throw new RoomCardAccessError('preview_expired');const result=await pending.handle.readGuestCard(confirmation,recheck);await recheck();
 if(!result||typeof result!=='object'||!Object.isFrozen(result)||Reflect.ownKeys(result).length!==4)throw new RoomCardAccessError('explicit_card_read_required');
 const fields=Object.getOwnPropertyDescriptors(result as Record<string,unknown>);
 const expiry=fields.validUntil?.value;
 if(fields.state?.value!=='guest-card-read-current'||fields.cardNumberOmitted?.value!==true||fields.automaticRetry?.value!==false||typeof expiry!=='number'||!Number.isSafeInteger(expiry)||expiry<=this.now())throw new RoomCardAccessError('explicit_card_read_required');
 const effectiveDeadline=Math.min(pending.deadline,expiry);
 const checkedAt=this.now();
 if(!Number.isSafeInteger(checkedAt)||!Number.isSafeInteger(effectiveDeadline)||effectiveDeadline<=checkedAt)throw new RoomCardAccessError('preview_expired');
 pending.deadline=effectiveDeadline;
 pending.readComplete=true;return Object.freeze({state:'guest-card-read-current',validUntil:pending.deadline,cardNumberOmitted:true,automaticRetry:false});
 }
 async confirm(session:SessionContext,id:string,confirmed:boolean){
  const pending=this.pending.get(id);
  if(!pending||pending.hotelId!==session.hotelId||pending.actorId!==session.credentialId||pending.sessionId!==session.sessionId)throw new RoomCardAccessError('preview_not_found');
  if(confirmed!==true)throw new RoomCardAccessError('confirmation_required');
  if(typeof pending.handle.readGuestCard!=='function'||pending.readAttempted!==true||pending.readComplete!==true)throw new RoomCardAccessError('explicit_card_read_required');
  if(pending.attempted)throw new RoomCardAccessError('tongxin_issue_already_attempted');
  if(pending.deadline<=this.now())throw new RoomCardAccessError('preview_expired');
  pending.attempted=true;
  const liveInput=session;
  session=Object.freeze({...liveInput,expiresAt:new Date(liveInput.expiresAt.getTime())});
  const checkOrigin=()=>{
    if(session.mustChangePassword!==false||liveInput.mustChangePassword!==false||liveInput.sessionId!==session.sessionId||liveInput.hotelId!==session.hotelId||liveInput.credentialId!==session.credentialId||liveInput.providerId!==session.providerId||liveInput.staffNo!==session.staffNo||liveInput.expiresAt.getTime()!==session.expiresAt.getTime()||!(session.expiresAt.getTime()>this.now()))throw new RoomCardAccessError('preview_not_found');
  };
  const subject=Object.freeze({hotelId:pending.hotelId,actorId:pending.actorId,sessionId:pending.sessionId,roomId:pending.roomId,operationId:id});
  const recheck=async()=>{checkOrigin();if(this.options.evidencePreparation){
 const grant=await this.options.issuerSelection?.grantSelectedFor?.(session,subject)
 if(!pending.originalIssuer||grant!==pending.originalIssuer||this.pending.get(id)!==pending||session.sessionId!==pending.sessionId||session.credentialId!==pending.actorId||session.hotelId!==pending.hotelId)throw new RoomCardAccessError('issuer_selection_changed')
 }if(pending.deadline<=this.now())throw new RoomCardAccessError('preview_expired');const ids=await this.issueRooms(session,pending.roomId,pending.roomIds);if(JSON.stringify(ids)!==JSON.stringify(pending.roomIds))throw new RoomCardAccessError('issue_rooms_changed');const stay=await this.stay(session,pending.roomId);
  if(this.options.evidencePreparation)this.requireReady(subject);
  if(!sameIssueStay(stay,pending.stay,!!this.options.evidencePreparation))throw new RoomCardAccessError('stay_changed');
 checkOrigin();const checkedAt=this.now();
 if(!Number.isSafeInteger(checkedAt)||!Number.isSafeInteger(pending.deadline)||pending.deadline<=checkedAt)throw new RoomCardAccessError('preview_expired');
 };
  // Definite permission/stay failure before invoking the host is zero-write, not an unknown write.
  await recheck();
  const record=async(phase:TongxinIssueAuditEvent['phase'],reason:string)=>{
   if(!this.options.issueAudit)throw Error('product-issue-audit-required');
   await this.options.issueAudit({session,operationId:id,roomId:pending.roomId,phase,roomIds:pending.roomIds,reason});
  };
  try{await record('started','explicit-confirmation');}catch{return {vendor:'tongxin',operationId:id,roomId:pending.roomId,roomIds:pending.roomIds,state:'failed',reason:'product-issue-audit-unavailable-not-sent',requestNotSent:true,cardMayBeModified:false,retryAllowed:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false};}
  // Audit storage can await; authorization and stay must still be current before handing off.
  try{await recheck();checkOrigin();}catch(error){try{await record('failed','context-changed-not-sent');}catch{}throw error;}
  try{const outcome=await pending.handle.execute('WRITE_CARD',recheck);
   const notSent=new Set(['issue-audit-unavailable-not-sent','issue-context-ended-not-sent','issue-plan-unavailable-not-sent','issue-plan-blocked-not-sent','issue-card-evidence-expired-not-sent','issue-private-data-unavailable-not-sent','issue-prewrite-scope-unverified-not-sent']);
   const snapshot=Object.freeze({...outcome});
 const confirmedUnsent=notSent.has(snapshot.state)&&snapshot.requestNotSent===true&&snapshot.cardMayBeModified===false&&snapshot.businessAccepted===false&&snapshot.automaticRetry===false&&(snapshot.retryAllowed===undefined||snapshot.retryAllowed===false)&&snapshot.physicalCardWrittenVerified===false&&snapshot.physicalDoorOpenedVerified===false;
 const coherent=snapshot.automaticRetry===false&&snapshot.physicalCardWrittenVerified===false&&snapshot.physicalDoorOpenedVerified===false&&(snapshot.requestNotSent===undefined||snapshot.requestNotSent===false)&&(snapshot.cardMayBeModified===undefined||snapshot.cardMayBeModified===true)&&(snapshot.retryAllowed===undefined||snapshot.retryAllowed===false);
 const accepted=coherent&&snapshot.state==='issue-business-accepted'&&snapshot.businessAccepted===true;
 const observed=coherent&&Object.getOwnPropertyDescriptor(snapshot,'responseEvidence')?.value;
   const auditUnknown=snapshot.state==='issue-result-audit-unconfirmed-no-retry';
   const evidence=auditUnknown&&observed==='accepted-archive-unconfirmed'?{responseEvidence:'accepted-archive-unconfirmed'}:
    (auditUnknown||snapshot.state==='issue-result-unknown-no-retry')&&observed==='incomplete'?{responseEvidence:'incomplete'}:{};
   const rejected=coherent&&snapshot.state==='issue-vendor-rejected-no-retry'&&snapshot.businessAccepted===false;
 const reason=accepted?'issue-business-accepted':confirmedUnsent||rejected?snapshot.state:'tongxin_result_unconfirmed_no_retry';
   try{await record(confirmedUnsent?'failed':'needs_review',reason);}catch{return {vendor:'tongxin',operationId:id,roomId:pending.roomId,roomIds:pending.roomIds,state:'needs_review',reason:'product-result-audit-unconfirmed-no-retry',...(accepted?{responseEvidence:'accepted-archive-unconfirmed'}:evidence),requestNotSent:confirmedUnsent,cardMayBeModified:!confirmedUnsent,retryAllowed:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false};}
   return {vendor:'tongxin',operationId:id,roomId:pending.roomId,roomIds:pending.roomIds,...(function project(outcome:PublicOutcome){
 const allowed=['authorization-list-missing','explicit-empty-list-observed-completeness-unverified','existing-authorization-entries-observed','different-room-observed','target-in-observed-entries-only','card-kind-unverified']
 return confirmedUnsent&&snapshot.state==='issue-prewrite-scope-unverified-not-sent'&&outcome.requestNotSent===true&&outcome.cardMayBeModified===false&&typeof outcome.scopeObservation==="string"&&allowed.includes(outcome.scopeObservation)?{scopeObservation:outcome.scopeObservation}:{}
})(snapshot),...evidence,state:accepted?'needs_review':confirmedUnsent||rejected?'failed':'needs_review',reason,businessAccepted:accepted,requestNotSent:confirmedUnsent,cardMayBeModified:!confirmedUnsent,retryAllowed:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false};
  }catch{try{await record('needs_review','tongxin_result_unconfirmed_no_retry');}catch{}return {vendor:'tongxin',operationId:id,roomId:pending.roomId,roomIds:pending.roomIds,state:'needs_review',reason:'tongxin_result_unconfirmed_no_retry',requestNotSent:false,cardMayBeModified:true,retryAllowed:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false};}
 }
 private unsupported():never{throw new RoomCardAccessError('tongxin_operation_not_supported');}
 async renewPreview(session:SessionContext,roomId:number,expiresAt?:string){
  if(!this.options.renewalPreparation)return this.unsupported();
  if(expiresAt!==undefined)throw new RoomCardAccessError('renewal_expiry_from_stay_required');
  await authorizeRoomCard(this.options.access,session,roomId,new Date(this.now()),480,'extend_stay');
  const raw=await this.options.renewalPreparation(session,roomId);
  const r=raw as Record<string,unknown>;
  if(!r||r['vendor']!=='tongxin'||r['mode']!=='renew'||r['roomId']!==roomId||r['preparationOnly']!==true||r['executionEnabled']!==false||r['physicalCardWrittenVerified']!==false||r['physicalDoorOpenedVerified']!==false||typeof r['operationId']!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(r['operationId']))throw new RoomCardAccessError('renewal_preparation_unconfirmed');
  const ids=r['roomIds'];
  if(!Array.isArray(ids)||ids.length<1||ids.length>4||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length||!ids.includes(roomId))throw new RoomCardAccessError('invalid_issue_rooms');
  for(const id of ids)await authorizeRoomCard(this.options.access,session,id,new Date(this.now()),480,'extend_stay');
  const stay=await this.options.stayForRoom(session.hotelId,roomId);
  if(!stay||r['expiresAt']!==stay.departureAt)throw new RoomCardAccessError('stay_changed');
  return {vendor:'tongxin',mode:'renew',operationId:r['operationId'],roomId,roomIds:[...ids],expiresAt:stay.departureAt,preparationOnly:true,executionEnabled:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false};
 }async returnPreview(){return this.unsupported();}
 async returnConfirm(){return this.unsupported();}async returnCurrentPreview(){return this.unsupported();}
 async returnCurrentConfirm(){return this.unsupported();}async inspectCard(){return this.unsupported();}
 async reservationHistory(session:SessionContext,roomId:number,read:(authorize:()=>Promise<boolean>)=>Promise<unknown>){
 const check=async()=>{await authorizeRoomCard(this.options.access,session,roomId,new Date(this.now()),480,'issue_card');return true}
 await check()
 const result=await read(check)
 await check()
 return result
 }
 async history(session:SessionContext){
  if(!this.options.readHistory)throw new RoomCardAccessError('card_history_unavailable');
  const allowed=new Set((await this.listRooms(session,'either')).items.map(room=>room.roomId));
  if(!allowed.size)return {items:[],coverage:'local-product-audit-only'};
  const items=await this.options.readHistory(session.hotelId,session.credentialId);
  return {items:items.filter(item=>allowed.has(item.roomId)),coverage:'local-product-audit-only'};
 }
 async listReviews(session:SessionContext){
  if(!this.options.reviews)throw new RoomCardAccessError('card_review_store_unavailable');
  const allowed=new Set((await this.listRooms(session,'either')).items.map(room=>room.roomId));
  const capabilities={resolve:false,inspectCard:false};
  if(!allowed.size)return {items:[],coverage:'local-product-review-only',capabilities};
  try{const rows=await this.options.reviews.listOpen(session.hotelId);return {items:rows.filter(row=>row.roomId!==null&&allowed.has(row.roomId)).map(row=>({reviewId:row.reviewId,operationId:row.operationId,operationType:row.operationType,roomId:row.roomId,cardNumber:row.cardNumber,expectedExpiresSeconds:row.expectedExpiresSeconds,previousExpiresSeconds:row.previousExpiresSeconds,reason:row.reason,createdAt:row.createdAt})),coverage:'local-product-review-only',capabilities};}
  catch{throw new RoomCardAccessError('card_review_store_unavailable');}
 }
 async operationStatus(session:SessionContext,operationId:string){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId))throw new RoomCardAccessError('invalid_operation_id');
  if(!this.options.reviews)throw new RoomCardAccessError('card_review_store_unavailable');
  const allowed=new Set((await this.listRooms(session,'either')).items.map(room=>room.roomId));
  if(!allowed.size)throw new RoomCardAccessError('room_out_of_scope');
  let row;try{row=await this.options.reviews.findByOperation(session.hotelId,operationId);}catch{throw new RoomCardAccessError('card_review_store_unavailable');}
  if(!row){
   let audit;try{audit=await this.options.issueStatus?.(session.hotelId,session.credentialId,operationId);}catch{throw new RoomCardAccessError('card_review_store_unavailable');}
   if(!audit)return {operationId,known:false as const};
   if(!allowed.has(audit.roomId))throw new RoomCardAccessError('room_out_of_scope');
   return {operationId,known:true as const,operationType:'issue',roomId:audit.roomId,cardTail:'',state:'pending',outcome:null,reason:audit.reason,businessOutcome:audit.businessOutcome,businessAccepted:audit.businessAccepted,requestNotSent:audit.requestNotSent,cardMayBeModified:audit.cardMayBeModified,retryAllowed:false,physicalCardWrittenVerified:false,physicalDoorOpenedVerified:false,createdAt:audit.createdAt,source:'local-tongxin-issue-audit',verdict:'pending' as const};
  }
  if(row.roomId===null||!allowed.has(row.roomId))throw new RoomCardAccessError('room_out_of_scope');
  return {operationId,known:true as const,operationType:row.operationType,roomId:row.roomId,cardTail:row.cardNumber.slice(-4),state:row.state,outcome:row.outcome,reason:row.reason,createdAt:row.createdAt,verdict:row.state==='resolved'?(row.outcome??'unknown'):'pending' as const};
 }
 async resolveReview(){return this.unsupported();}
}











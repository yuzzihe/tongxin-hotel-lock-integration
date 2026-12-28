import type {IssueReconciliationPort} from './cardDeskPort.ts';
import type {ExistingIssuerConfirmationPort} from './existingIssuerConfirmationRoute.ts';
import {hotelIssuerRegistrationHttp,type HotelIssuerRegistrationPort} from './hotelIssuerRegistrationHttp.ts';
import type {ElevatorBuildingListPort} from './elevatorBuildingListHttp.ts';
import type {ChannelLockListPort} from './channelLockListHttp.ts';
import type {CurrentIssuerBindingPort} from './currentIssuerBindingHttp.ts';
import type {SessionContext} from '../repositories/sessionRepository.ts';
import type {GatewayListPort} from './gatewayListHttp.ts';
import type {RoomGatewayPort} from './roomGatewayHttp.ts';
import type {PowerHistoryPort} from './powerHistoryHttp.ts';
import {createHotelScopedApp} from '../api/hotelScopedApp.ts';
import {TongxinCardDesk} from './tongxinCardDesk.ts';
import type {IssueReadinessFor,TongxinIssueHost,EvidencePreparationPort,IssuerSelectionReadPort,CurrentPhysicalEvidencePort} from './tongxinCardDesk.ts';
import type {QueryExecutor} from '../db/executor.ts';
import {RoomRepository} from '../repositories/roomRepository.ts';
import {RoleTemplateRepository} from '../repositories/roleTemplateRepository.ts';
import {CardReviewRepository} from '../repositories/cardReviewRepository.ts';
import {readCardHistory} from '../repositories/cardHistoryRepository.ts';
import {createTongxinIssueAudit,readTongxinIssueAuditStatus} from '../repositories/tongxinIssueAudit.ts';
import {withTongxinRouteBoundary} from './tongxinRouteBoundary.ts';
import {createEmployeeLeaseObserver} from './employeeLeaseObserver.ts';
import {createCurrentIssueEmployee} from './currentIssueEmployee.ts';
/** Composition for the original product. No TTHotel runtime, DLL, COM or legacy credential loader. */
export function createTongxinProductApp(db:QueryExecutor,options:{
 issueReadinessFor?:IssueReadinessFor;
 previewBlock?:(phase?:'prepare',room?:number)=> 'tongxin_preview_disabled'|'tongxin_preview_scope_hold'|undefined;issueReconciliation?:IssueReconciliationPort;issuerSelectionRead?:IssuerSelectionReadPort;physicalEvidence?:CurrentPhysicalEvidencePort;previewLedger?:ConstructorParameters<typeof TongxinCardDesk>[0]['previewLedger'];existingIssuerConfirmation?:ExistingIssuerConfirmationPort;hotelIssuerRegistration?:HotelIssuerRegistrationPort;hotelId:number;hotelCode:string;powerHistory?:PowerHistoryPort;roomGateway?:RoomGatewayPort;gatewayList?:GatewayListPort;currentIssuerBinding?:CurrentIssuerBindingPort;issuerDiagnostic?:(session:{hotelId:number;credentialId:number;sessionId:number},url:URL)=>Promise<{status:number;body:Record<string,unknown>}>;channelLockList?:ChannelLockListPort;elevatorBuildingList?:ElevatorBuildingListPort;issueHost?:TongxinIssueHost;evidencePreparation?:EvidencePreparationPort;renewalPreparation?:(session:SessionContext,roomId:number)=>Promise<unknown>;resolveIssueRooms?:(session:SessionContext,stayRoomId:number,requestedRoomIds?:readonly number[])=>Promise<readonly number[]>;
 issueHostFactory?:(ports:{currentEmployee:ReturnType<typeof createCurrentIssueEmployee>;currentEmployeeLease:ReturnType<typeof createEmployeeLeaseObserver>['current']})=>TongxinIssueHost}){
 const {hotelId,hotelCode}=options;
 if(options.issueHost&&options.issueHostFactory)throw Error('one-trusted-host-source-required');
 const employeeLeaseObserver=createEmployeeLeaseObserver(hotelId);
 const currentEmployee=createCurrentIssueEmployee(db);
 const configuredHost=options.issueHostFactory?.({currentEmployee,currentEmployeeLease:employeeLeaseObserver.current})??options.issueHost;
 const issueHost=configuredHost??{prepare:async()=>{throw Error('tongxin-trusted-card-host-not-configured');}};
 const cardDesk=new TongxinCardDesk({
  ...(configuredHost&&options.issueReadinessFor?{issueReadinessFor:options.issueReadinessFor}:{}),
  previewBlock:options.previewBlock,issueReconciliation:options.issueReconciliation,access:{rooms:new RoomRepository(db),templates:new RoleTemplateRepository(db)},host:issueHost,evidencePreparation:options.evidencePreparation,issuerSelection:options.issuerSelectionRead,physicalEvidence:options.physicalEvidence,...(options.previewLedger?{previewLedger:options.previewLedger}:{}),renewalPreparation:options.renewalPreparation,...(options.resolveIssueRooms?{resolveIssueRooms:options.resolveIssueRooms}:{}),issueAudit:createTongxinIssueAudit(db),
  issueStatus:(hotel,actor,id)=>readTongxinIssueAuditStatus(db,hotel,actor,id),
  reviews:new CardReviewRepository(db,{storeErrorSink:event=>{console.error('tongxin-review-storage-error',event.where);}}),readHistory:(hotel,actor)=>readCardHistory(db,hotel,actor),
  stayForRoom:async(hotel,room)=>{
   if(hotel!==hotelId)throw Error('scoped-hotel-required');
   const rows=await db.query<{frontdesk_revision:number|string;stay_id:string;arrival_at:Date|string|null;departure_at:Date|string}>(
    'SELECT s.stay_id,s.arrival_at,s.departure_at,fd.revision frontdesk_revision FROM dbo.room_stay s JOIN dbo.room_frontdesk fd ON fd.hotel_id=s.hotel_id AND fd.room_id=s.room_id WHERE s.hotel_id=@hotelId AND s.room_id=@roomId AND s.checked_out_at IS NULL;',
    {hotelId:hotel,roomId:room});
   if(rows.length===0)return null;if(rows.length!==1)throw Error('active-stay-unconfirmed');
   const row=rows[0]!,departure=new Date(row.departure_at);if(Number.isNaN(departure.getTime()))throw Error('stay-departure-unconfirmed');
   if(typeof row.stay_id!=='string'||!row.stay_id.trim()||row.stay_id.trim()!==row.stay_id)throw Error('active-stay-id-unconfirmed');
   const arrival=row.arrival_at instanceof Date?row.arrival_at.getTime():typeof row.arrival_at==='string'?Date.parse(row.arrival_at):NaN;
   return {frontdeskRevision:Number(row.frontdesk_revision),stayId:row.stay_id,departureAt:departure.toISOString(),
    ...(Number.isFinite(arrival)?{arrivalAt:new Date(arrival).toISOString()}:{})};
  }});
 const inspection=options.makeInspection({rooms:new RoomRepository(db),templates:new RoleTemplateRepository(db)});
 return {cardDesk,employeeLeaseObserver,currentEmployee,inspectionWrap:inspection.wrap,
  handler:withTongxinRouteBoundary(employeeLeaseObserver.wrap(createHotelScopedApp(db,{inspectionEntry:inspection.entry,hotelId,hotelCode,hotelIssuerRegistration:options.hotelIssuerRegistration,existingIssuerConfirmation:options.existingIssuerConfirmation,powerHistory:options.powerHistory,roomGateway:options.roomGateway,gatewayList:options.gatewayList,currentIssuerBinding:options.currentIssuerBinding,issuerDiagnostic:options.issuerDiagnostic,channelLockList:options.channelLockList,elevatorBuildingList:options.elevatorBuildingList,cardDesk,scopeDeniedAction:'tongxin_product.scope_denied'})))};
}







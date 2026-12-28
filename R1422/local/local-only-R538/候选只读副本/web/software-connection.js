/* 独立虚构测试库模式。保持主界面版式；不加载样稿app.js或任何制卡接口。 */
'use strict';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let sessionEpoch52=Symbol(),loginReady52=()=>true;let auth=null,rows=[],busy=false,filter='all',selected=null,staleMsg='',roomTypeFilter='';
/* 员工与岗位配置的页面状态：与登录同生命周期，clearSession 里一并清掉 */
let 员工=null,员工模板=[],员工过滤='';
/* 岗位模板自身的清单（含服务端下发的操作码/卡类型中文名）。
   与 员工模板 分开存：那个来自 /staff、只用于给员工选岗位；这里要带标签与完整字段才能编辑。 */
let 模板=null;
/* 卡片管理：能力表由服务端给（前端不硬编码「哪些卡能发行」），
   否则界面一改就和后端对不上，还会把没依据的卡型画成能点。 */
let 卡片能力=null,卡片选中='',卡片预览=null;
let 管理卡提交待核对=false;
/* 回收管理卡：上一次「读取并核对」的结果。**只读核对与执行回收是两次动作**，
   所以必须把核对结果留在内存里：执行时要把卡号原样交回去做防换卡比对。
   任何一次回收尝试结束后清空，强制重新核对 —— 不让人拿旧结论再点一次。 */
let 回收核对=null;
/* 套房：清单 + 当前查看授权的那间房 + 本店全部房间（组建表单要用房号下拉） */
let 套房=null,套房房间=[],套房授权房=null,套房授权=null;
/* 设备台账：null = 本次没读到（与「本店没有设备」必须分开） */
let 设备=null;
let buildingFilter='',floorFilter='';
const names={unknown:'待核对',available:'可售',occupied:'在住',dirty:'待清洁',maintenance:'维修',disabled:'停用'};
const styleState={unknown:'repair',available:'vacant',occupied:'occupied',dirty:'dirty',maintenance:'repair',disabled:'repair'};
const menus=[['rooms','房态图'],['room-settings','客房管理'],['devices','设备管理'],['cards','卡片管理'],['staff','员工管理'],['reports','查询与报表'],['lock-settings','系统设置']];
const main=document.querySelector('main');
main.innerHTML='<section id="connection-login" class="surface form-card" style="max-width:520px;margin:40px auto"><h1>员工登录</h1><p>软件接库验证 · 仅使用虚构测试酒店账号。</p><form id="connection-form"><label>酒店编码<input name="hotelCode" required autocomplete="organization" value="SOFTWARE-QA"></label><label>工号<input name="staffNo" required autocomplete="username" value="QAFRONT"></label><label>密码<input name="password" required type="password" autocomplete="off"></label><button class="button primary" id="connection-submit">登录</button></form><p id="connection-login-status" role="status"></p></section><section id="connected-work" hidden><div class="page-title"><div><h1 id="connected-title">房态图</h1><p>这里显示独立测试数据库实际返回的房态，刷新后重新登录读回。</p></div><div><button id="connected-reload" class="button secondary">刷新房态</button> <button id="connected-logout" class="button secondary">退出登录</button></div></div><p class="platform-note" id="connected-status" role="status"></p><div id="connected-body"></div></section>';
document.querySelector('#preview-dialog .tiny-label').textContent='操作核对 · 测试数据库';
$('assist-fab').hidden=true;$('assist-drawer').hidden=true;$('preview-dialog').close();
document.querySelector('.demo-banner').innerHTML='<span>独立测试库联调 · 虚构酒店与住客资料</span><span>不连接发卡器、不改变门锁或实体卡权限</span>';
document.querySelector('.preview-pill').textContent='测试数据库模式';
document.querySelector('.date').textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'long'}).format(new Date());
document.querySelector('.hotel-switch').innerHTML='<span class="hotel-symbol">测</span><div><strong>软件联调虚构酒店</strong><small>独立测试数据</small></div>';
document.querySelector('.profile').disabled=true;document.querySelector('.profile').innerHTML='<span class="avatar">测</span><span><strong>未登录</strong><small>独立测试账号</small></span>';
$('platform-nav').innerHTML='<div class="nav-group"><strong style="display:block;padding:15px">门锁管理</strong>'+menus.map(([id,title])=>'<button class="nav-item" data-connected-page="'+id+'" title="'+title+'">'+title+'</button>').join('')+'</div>';
/* 卡务错误码逐条翻译。把「未接入」「没写入」「结果不明」混成一句，
   员工就会把不确定当成功，或者反复重写一张可能已经写过的卡。 */
const 卡原因={
 encoder_busy:'发卡器正被占用（其它程序或另一位同事在用），请稍后重试。',
 encoder_connect_failed:'没有连上发卡器，请检查串口与电源后重试。',
 encoder_disconnect_failed:'发卡器断开异常，本次结果未确认，请只读核对卡片。',
 card_unreadable:'没能读到卡号，请把卡在读卡区放稳后重试。',
 card_permission_read_failed:'读到了卡号，但读取卡内房间权限失败。',
 card_changed:'当前放着的卡与刚才读到的不一致（可能换了卡），已拒绝，本次没有写入。',
 card_result_uncertain:'写卡结果不明，卡可能已被修改；禁止自动重试，请只读核对。',
 card_runtime_unavailable:'本机没有可用的读卡运行库（DLL 缺失或位数不符），卡务不可用。',
 card_service_unavailable:'卡务服务不可用，本次没有写卡。',
 card_reader_unavailable:'卡务服务没有提供读卡能力，本次没有写卡。',
 card_history_unavailable:'发卡记录读取失败。',
 room_list_unavailable:'可办卡房间读取失败。',
 return_multi_room_unsupported:'这张卡不只一间房（多房卡/管理卡/多门卡），当前版本不支持快捷退卡，未做任何写入。',
 return_empty_card_unsupported:'这次没有从卡里读到任何房间权限（卡内是空的，或这次读回不完整）。无法确定要退哪一间，已拒绝；本次没有清卡、没有写卡。请先只读核对这张卡，不要换卡重试。',
 return_card_unmapped:'卡内房间没有映射到本酒店，无法确定是哪一间，已拒绝。',
 return_card_unsupported:'卡内缺少可核对的有效期，或这张卡允许常开，当前不支持快捷退卡。',
 return_original_mismatch:'卡内房间或有效期与本房不一致，已拒绝。',
 renew_single_room_required:'这张卡不是单房普通卡（多房卡/管理卡），当前不支持续卡。',
 renew_original_mismatch:'卡内房间与目标房间不一致，或卡状态不支持续卡，已拒绝。',
 renew_extension_required:'卡内有效期已经不早于库内离店时刻（会缩短或相同），已拒绝，未写入。',
 renew_target_mismatch:'库内这间房的离店时刻已经变了（别人刚改过/刚退房），本次未写卡；请刷新房态、重新打开续住后再逐张续卡。',
 not_checked_in:'这间房现在没有在住的入住记录，没有离店时刻可写进卡里，不能发卡或续卡。',
 stay_departure_unreadable:'这间房的在住记录读不出离店时刻，不能凭猜测写卡或续卡。',
 stay_departure_expired:'这间房的离店时刻已经过了，不能把过期时刻写进卡里，请先核对入住记录。',
 card_stay_unavailable:'卡务没有提供在住记录读取能力，本次没有发卡。',
 card_identity_unreadable:'读到了卡，但卡号或权限摘要不完整，按「未识别」处理，未写入。',
 issue_multi_room_unsupported:'这张卡里有多项房间权限（多房卡/管理卡/多门卡），客人发卡会覆盖它们，当前不支持，未做任何写入。',
 issue_card_unsupported:'这张卡不是普通客人卡（房间未映射、不在你的可见范围、允许常开，或有效期读不出），客人发卡会覆盖它的原有权限，当前不支持，未做任何写入。',
 stay_changed:'这间房的在住记录已经变了（已退房、换了住客，或离店时刻被改），本次没有写入；请重新读取卡片再确认。',
 op_not_permitted:'当前账号在这间房没有对应权限（查卡/退卡需退房权限，续卡需续住权限）。',
 approval_required:'该操作需要审批，当前入口不能办理。',
 preview_not_found:'这次预览已失效或已经被用过，请重新读取卡片。',
 preview_expired:'预览超过 2 分钟已过期，请重新读取卡片。',
 confirmation_required:'需要明确确认后才能写卡。',
 mapping_changed:'房间门锁映射已经变化，请重新读取卡片。',
 too_many_previews:'待确认的预览太多，请先处理已经打开的那一张。',
 card_review_pending:'这张卡上一次的写入结果还没有核实（服务端有记录，刷新或换人登录也照样拦）。请先在右侧「待核实卡」里读回核实这张卡，核实前不允许再写它。',
 card_review_evidence_unclear:'读回的内容不足以判断上次写入是否生效（卡内权限与目标、旧值都对不上）。记录仍保留为待核实，本次没有改动卡片；请换一张卡或联系管理员。',
 card_review_store_unavailable:'待核实台账暂时读不到。为了不覆盖可能已经写进去的结果，本次不办理读写卡，请稍后重试或联系管理员检查数据库。',
 review_not_found:'这条待核实记录已经被处理或不属于本酒店，请刷新页面重新核对。',
 invalid_expiry:'新的离店时刻不合法，不能作为卡内有效期。',
 plan_mismatch:'卡片计划与新的离店时刻不一致，请重新读取。',
 invalid_fields:'提交内容不符合卡务接口要求，本次没有写卡。',
 session_not_ready:'登录状态需要重新确认，请重新登录。',
 room_unavailable:'该房间当前不可办理卡务（房间状态不是正常）。',
 room_not_found:'该房间不存在或不在本酒店。'
};
const 卡提示=reason=>Object.hasOwn(卡原因,reason)?卡原因[reason]:null;
/* 服务端**明确拒绝**（403）与「请求没拿到可靠回执」是两件事：
   前者可以断定「这次一定没有写卡」，后者必须按「卡可能已经被改」处理。
   只给 403 打这个标记，5xx 仍然算结果不明——服务端报错时卡可能已经写了一半。 */
function 拒绝错误(消息){const e=Error(消息);e.已拒绝=true;return e;}
function 确定未发送错误(消息){const e=Error(消息);e.确定未发送=true;return e;}
function originalProductRequestTimeout(path,body,method){
 if(method!=='POST'||typeof path!=='string'||!/^\/api\/hotels\/[1-9][0-9]*\/existing-issuer-confirmation\/login$/.test(path)||body===null||typeof body!=='object'||Array.isArray(body)||Object.getPrototypeOf(body)!==Object.prototype)return 15000;
 const ds=Object.getOwnPropertyDescriptors(body),keys=Reflect.ownKeys(ds);
 return keys.length===1&&keys[0]==='confirmation'&&Object.hasOwn(ds.confirmation,'value')&&ds.confirmation.value==='ALLOW_LOCAL_MANUFACTURER_LOGIN'?600000:15000;
}
function classify49(path,m,response,data){
 return m==='POST'&&typeof path==='string'&&/^\/api\/hotels\/[1-9]\d*\/existing-issuer-confirmation\/observe$/.test(path)&&
 response.status===409&&data!==null&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).length===2&&
 Object.hasOwn(data,'error')&&data.error==='issuer_observation_login_expired'&&Object.hasOwn(data,'automaticRetry')&&data.automaticRetry===false;
}
const expiredObservation49=Symbol();const loginNotConfigured87=Symbol();
async function api(path,body,method,traceBinding,singleOwner=null){
 const epochAtRequest52=sessionEpoch52, ownerAtRequest52=auth;
 const m=method||(body===undefined?'GET':'POST');
 const hasBody=body!==undefined&&m!=='GET';
 let response,data=null;
 /* 有界等待必须覆盖到「响应体读完」，不能只包住 fetch：
    服务端可以发完响应头就挂住响应体，这时 fetch 已经返回，若此时清掉计时器，
    后面的 body 读取会永久 pending —— 按钮一直禁用、busy 一直占用、finally 永不执行。
    所以计时器在整段 body 读完之后才清；超时一律按「结果不明」处理，绝不自动重提。
    另外这里用 text() 再手工解析，而不是 json().catch(()=>null)：
    后者会把「读 body 阶段的超时」一起吞成 null，等于让超时变成"回执不完整"。 */
 const 控=new AbortController();
 const 表=setTimeout(()=>控.abort(),originalProductRequestTimeout(path,body,m));
 try{
  response=await fetch(path,{method:m,headers:{...(auth?{Authorization:'Bearer '+auth.token}:{}),...(hasBody?{'Content-Type':'application/json'}:{})},...(hasBody?{body:JSON.stringify(body)}:{}),signal:控.signal});
  if(traceBinding&&m==='POST'&&path.endsWith('/issuer-diagnostic')){const id=response.headers?.get?.('x-request-id');if(typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))traceBinding.id=id}
  if(traceBinding&&m==='GET'&&/^\/api\/hotels\/[1-9]\d*\/current-issuer-binding$/.test(path)){
   const rid=response.headers?.get?.('x-request-id')
   if(typeof rid==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(rid))traceBinding.id=rid
  }
  const 文本=await response.text();
  if(文本){try{data=JSON.parse(文本);}catch{data=null;}}
 }catch(e){
  if(path.endsWith('/issuer-diagnostic'))throw Error('诊断通信超时或中断，设备状态未知。请先核实上次结果，系统不会自动重试。');
  /* 传输层失败（超时/断网）：响应根本没拿到，服务端是否落了记录未知。打上 响应丢失 标记，
     让上层明确「本次未取得操作号、不能保证可按号查询」，而不是含糊地期望能查到。 */
  if(m==='GET'&&/^\/api\/hotels\/[1-9][0-9]*\/current-issuer-binding$/.test(path)){
   const failure=Error((e?.name==='AbortError'?'关联查询超时':'关联查询通信中断')+'，未取得当前绑定结果。设备在线状态未知。')
   failure.响应丢失=true
   throw failure
  }
  const 错=Error(e&&e.name==='AbortError'
   ?'请求超时，未取得本次保存结果。请先只读核对实际状态，不要重复提交。'
   :'网络未连通，未取得本次保存结果。请先只读核对实际状态，不要重复提交。');
  错.响应丢失=true;
  throw 错;
 }
 finally{clearTimeout(表);}
 if(!response.ok){
 if(m==='POST'&&/^\/api\/hotels\/[1-9][0-9]*\/room-card\/inspect-once$/.test(path)&&response.status===503&&auth&&ownerAtRequest52===auth&&sessionEpoch52===epochAtRequest52&&data?.reason==='inspection-limit'&&data.automaticRetry===false&&Object.keys(data).length===2)throw Object.assign(Error('inspection-limit'),{inspectionLimit:true})
 if(m==='POST'&&/^\/api\/hotels\/[1-9][0-9]*\/issuer-registration\/preview$/.test(path)){
  if(response.status===403&&data?.error==='query_only_route_disabled')throw Object.assign(Error('仅查询'),{previewIssue:'readonly'});
  if(response.status===503&&data?.error==='issuer_registration_not_configured')throw Object.assign(Error('未配置'),{previewIssue:'unconfigured'});
 }
  if(m==='POST'&&/^\/api\/hotels\/[1-9][0-9]*\/existing-issuer-confirmation\/(?:scope|login)$/.test(path)&&response.status===503&&data?.error==='existing_issuer_confirmation_not_configured'&&Object.keys(data).length===1&&auth&&auth===ownerAtRequest52&&sessionEpoch52===epochAtRequest52)throw loginNotConfigured87;
 if(classify49(path,m,response,data)&&epochAtRequest52===sessionEpoch52&&ownerAtRequest52===auth&&auth)throw expiredObservation49;const reason=data&&data.error?String(data.error):'';
 if(m==='POST'&&response.status===403&&auth&&ownerAtRequest52===auth&&sessionEpoch52===epochAtRequest52&&data&&Object.keys(data).length===1){
  if(path==='/api/hotels/'+auth.hotelId+'/frontdesk/transition'&&body?.action==='checkin'&&data.error==='query_only_route_disabled')
   throw Object.assign(Error('当前入口仅支持查询，未保存入住，未进入发卡流程。'),{只读拒绝入住:true});
  if(path===卡路径()+'/evidence-preview'){
   if(data.error==='invalid_evidence_fields')throw Error('预览字段不匹配，请核对页面和服务版本。');
   if(data.error==='evidence_context_changed')throw Error('房态或住单已变化，请刷新后重新核对。');
   if(data.error==='preview_expired')throw Error('准备已过期，请重新核对房态。');
  }
 }
 if(m==='POST'&&response.status===403&&auth&&ownerAtRequest52===auth&&sessionEpoch52===epochAtRequest52&&[卡路径()+'/evidence-preview',卡路径()+'/evidence-confirm'].includes(path)&&data&&Object.keys(data).length===1&&(['tongxin_preview_disabled','tongxin_preview_scope_hold','query_only_route_disabled'].includes(data.error)||(path===卡路径()+'/evidence-preview'&&['not_checked_in','op_not_permitted','trusted_room_policy_sources_unavailable'].includes(data.error)))){
 throw Object.assign(Error('证据确认受限'),{previewHold:data.error})
 }
  if(response.status===401){if(epochAtRequest52!==sessionEpoch52||ownerAtRequest52!==auth)throw Error('旧会话请求已结束');if(ownerAtRequest52){
 clearSession();
 if(traceBinding&&((m==='GET'&&path.endsWith('/current-issuer-binding'))||(m==='POST'&&path.endsWith('/issuer-diagnostic')))){
 const notice=$('connection-login-status')
 if(notice)notice.textContent='本软件员工登录已失效，请重新登录。未取得发卡机绑定结果，系统不会自动重试。'+(traceBinding.id?' 请求编号 '+traceBinding.id:'')
 }
 }throw Error('登录未成功或已失效，请核对测试账号后重新登录。');}

 if(path.endsWith('/issuer-diagnostic')){
  if(response.status===403&&reason==='password_change_required')throw Error('请先按提示修改员工密码，再查询发卡器。');
  if(response.status===403&&!data?.status)throw Error('查询权限未确认，请核对当前酒店和员工权限。');
  if(response.status===400)throw Error('诊断请求格式有误，请检查客户端版本。');
  const msg=({denied:'当前员工无权查询或权限未确认。查询可能已发出，请先核实上次结果再操作。',busy:'已有查询进行中','auth-not-sent':'未确认厂家认证，本次未自动登录。请在发卡机管理中点击“确认现有发卡机属于本酒店”，核对账号范围及登录状态。若仍未完成，请检查服务和终端状态，勿反复登录。','auth-rejected':'厂家拒绝认证','auth-unknown':'厂家认证结果未知。请先核实上次结果，系统不会自动重试。','local-registration-multiple':'本地匹配到多条发卡机登记，无法确定当前记录。本次未发送厂家关联查询，请核对登记。','local-registration-missing':'本地未查到符合当前酒店和房间条件的发卡机登记，本次未发送厂家关联查询。请核对登记和房间状态。','binding-rejected':'厂家拒绝查询','binding-unknown':'厂家关联查询结果未知。请先核实上次查询结果，系统不会自动重试。','local-unknown':'本地登记读取异常，厂家查询可能已发出。请先核实上次结果，系统不会自动重试。'})[data?.status];
  throw Error(typeof msg==='string'?msg:'诊断服务不可用请先核实上次结果，系统不会自动重试。');
 }
 if(m==='GET'&&/^\/api\/hotels\/[1-9][0-9]*\/current-issuer-binding$/.test(path))throw Error((function explain86(status,body){
 const reason=typeof body?.error==='string'?body.error:''
 switch(status+'|'+reason){
  case '403|password_change_required':return '请按软件提示修改员工密码后再查询。'
  case '403|current_issuer_manufacturer_auth_unconfirmed':return '当前会话尚未确认厂家接口认证状态。请查看本机的对接状态。'
  case '403|current_issuer_not_authorized':return '本次查询授权未通过。请核对员工权限、厂家认证状态及设备登记是否有变更。'
  case '503|current_issuer_not_configured':return '当前服务未配置绑定查询，请管理员核对运行版本和查询配置。'
  case '503|current_issuer_identity_unconfirmed':return '厂家返回的设备标识或序列号不足或不一致，无法确认当前关联。请核对登记信息，勿直接重绑。'
  case '503|current_issuer_unavailable':return '暂未取得绑定结果，请核对厂家会话与设备映射。无法据此判断设备离线。'
  case '400|invalid_current_issuer_query':return '绑定查询参数不合法。'
  default:return '当前绑定查询不可用，未取得结果。'
 }
 })(response.status,data)+((id)=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)?' 请求编号 '+id:'')(response.headers?.get?.('x-request-id')));
 if(path.endsWith('/current-issuer-binding'))throw Error(({current_issuer_identity_unconfirmed:'厂家返回的设备标识或序列号不足或不一致，无法确认当前关联。请核对登记信息，勿直接重绑。',current_issuer_not_configured:'当前绑定查询尚未配置厂家受信会话及发卡器映射。',current_issuer_not_authorized:'当前员工无权查询发卡器，或授权已失效。',current_issuer_unavailable:'未取得可信绑定结果，请核对厂家会话与设备映射。',invalid_current_issuer_query:'绑定查询参数不合法。'})[reason]||'当前绑定查询不可用，未取得结果。');
 if(path.indexOf('/gateway-list?')>=0){
  const 文案={gateway_list_not_configured:'网关列表尚未配置真实厂家会话和权威网关映射，本次未访问厂家或操作设备。',gateway_list_not_authorized:'当前员工无权查看这些网关，或查询期间授权已失效。',invalid_gateway_list_query:'网关列表分页条件不合法，本次未查询设备。',gateway_list_vendor_rejected:'厂家拒绝了本次列表查询，未取得结果，不能据此判断设备离线。',gateway_list_unavailable:'未取得可信网关列表，请核对厂家会话和网关映射。'};
  throw Error(文案[reason]||(response.status===404?'网关列表接口不可用（HTTP 404），请核对当前服务端版本和酒店范围。':'网关列表查询失败（HTTP '+response.status+'），未取得结果；未执行设备控制。'));
 }
 if(path.indexOf('/room-gateway-evidence?')>=0){
  throw Error(({room_gateway_not_configured:'房间绑定查询尚未配置，未访问厂家或操作设备。',room_gateway_not_authorized:'当前员工无权查询该房间，或受信会话已失效。',invalid_room_gateway_query:'房间查询条件不完整。',room_gateway_unavailable:'未取得可信绑定结果，请核对厂家会话和房间映射。'})[reason]||'房间绑定查询不可用，未取得结果。');
 }
 if(path.indexOf('/power-history?')>=0){
  const 文案={power_history_not_configured:'取电历史查询尚未配置，未访问厂家或操作开关。',power_history_not_authorized:'当前员工无权查询此房间，或受信会话已失效。',invalid_power_history_query:'查询条件不符合历史月份要求。',power_history_unavailable:'未取得可信历史结果，请核对厂家会话及房间映射。'};
  throw Error(文案[reason]||'取电历史查询不可用，未取得历史结果。');
 }
 /* 卡务必须先分流：404 是「这个构建没接卡务」，403 是「权限/卡不符」，503 可能是「运行库缺失」
    或「结果不明」。三者混成一句「请求未完成」，就等于把不确定的卡当成了没动过。 */
 if(path.indexOf('/room-card/')>=0){
  if(response.status===404)throw Error('当前运行的服务未接入卡务（找不到卡务接口）。本次没有读卡，也没有写卡。');
  if(response.status===403&&/\/confirm$/.test(path)&&data?.state==='failed'&&data.requestNotSent===true&&data.cardMayBeModified===false)
   {if(singleOwner&&singleOwner.roomId===data.roomId&&body?.confirmReplace===true&&data.businessAccepted===false&&data.physicalCardWrittenVerified===false&&data.physicalDoorOpenedVerified===false&&data.vendor==='tongxin'&&data.operationId&&data.operationId===body?.operationId&&data.businessAccepted===false&&data.retryAllowed===false)return data;throw Error('回执归属待核，请勿重复提交。')}
  /* 同一预览在首次确认时已被消耗；重复请求被拒不能证明首次没有写卡。 */
  if(response.status===403&&reason==='preview_not_found'&&/\/confirm$/.test(path))
   throw Error('本操作预览不存在或已经被使用，原写卡结果尚未核实。请按原操作号只读核对，不要直接重写。（preview_not_found）');
  if(response.status===403)throw 拒绝错误('卡务拒绝：'+(卡提示(reason)||'当前账号没有此操作权限')+'（'+reason+'）');
  if(卡提示(reason))throw Error('卡务失败：'+卡提示(reason)+'（'+reason+'）');
  throw Error('卡务请求未完成（HTTP '+response.status+'）。请只读核对卡片当前状态，不要重复写入。');
 }
 /* 卡片管理（管理卡/功能卡）单独分流：这里最怕的两句话被说反 ——
    把「本机没接写卡通道」说成「你没权限」，或把「结果不明」说成「已写入」。
    每个原因后面都带一句「未写卡 / 不要重复确认」，因为这是一条会动硬件的路径。 */
 const 卡片拒绝={op_not_permitted:'当前账号没有「管理卡与功能卡发行」权限，未做任何写卡。',card_kind_not_issuable:'这种卡型在当前接入的厂商能力里不可发行（原因见卡型表），未写卡。',unknown_card_kind:'没有这种卡型，请从卡型列表里选择，未写卡。',invalid_fields:'提交内容不完整或格式不对，未写卡。',build_no_out_of_range:'楼栋号必须是 1~254 的整数（0 是总卡专用），未写卡。',floor_no_out_of_range:'楼层号必须是 1~255 的整数（0 是楼栋卡专用），未写卡。',mac_not_allowed:'总卡/楼栋卡/楼层卡不能指定具体门锁 MAC，未写卡。',validity_missing:'请填写到期时间，未写卡。',validity_invalid:'到期时间格式不被接受：需要带时区的时间，未写卡。',validity_past:'到期时间已经过去，未写卡。',validity_beyond_policy:'到期时间超过本系统允许的上限（3650 天），未写卡。',lockout_not_supported:'本系统不支持写入「允许开反锁」，未写卡。',confirmation_required:'还没有确认，本次未写卡。',card_runtime_unavailable:'本机未接入写卡通道，这一次没有写卡。请到已接入卡务的工作台办理；不要因为这里失败就反复点确认。',card_state_unresolved:'这张卡的卡内酒店数据读不出（厂商 106：可能是空白卡、别家酒店的卡、酒店卡上发工程卡或扇区不匹配）。本系统按「状态未明」拒绝写入，未写卡、也没有初始化。真空白卡需要先用伴云准备。',card_holds_permission:'这张卡上已经有门锁开门权限（可能是客人卡）。写管理卡必须先清卡，会把这张卡毁掉，已拒绝，未写卡。请换一张专用管理卡。',card_state_unreadable:'这张卡的内容读不清（既不是空卡，也不是合法的单条记录），不敢清卡，未写卡。请换一张卡。',card_uid_mismatch:'从认领到写卡之间卡被换过（现在放的不是同一张卡），未写卡。请放回同一张卡重新来。',review_not_found:'这条待核实记录不存在（可能已被别处结清），本次没有写卡。',recycle_card_unexpected:'这张卡的形态与所选管理卡不符（卡内不是恰好一条「门锁 MAC 全零、明确不允许开反锁」的记录，或楼栋/楼层号对不上）。<b>没有做反初始化，卡内内容一个字节都没改。</b>请核对所选卡型与卡内实际内容。',recycle_entry_disabled:'本机的「回收管理卡（反初始化）」入口<strong>尚未开放</strong>：它要等真机验证与现场授权之后才开。<b>本次没有读卡、没有改卡、没有反初始化。</b>不要反复点，也不要换台机器重试。',encoder_busy:'发卡器忙或正被别的窗口占用，未写卡。等两秒再试。',encoder_connect_failed:'连不上发卡器（检查线缆与串口设置），未写卡。',encoder_disconnect_failed:'发卡器断开通讯失败，未写卡。请检查设备后重试。',card_unreadable:'这张卡读不出来，未写卡。请重新放置或换一张卡。',card_review_store_unavailable:'服务端台账暂时写不进去，这一笔在写卡前就被拦下，**没有发出写卡指令**。请先只读核对这张卡确认现状，再看服务端日志；不要连续点确认。',
 manage_card_params_missing:'管理卡实时参数还没准备（客人卡的离线参数不能复用）。本次在清卡之前就被拦下，没有清卡、没有写卡。请先点「联网准备管理卡参数」；准备完成不会自动写卡。',
 manage_card_params_expired:'管理卡实时参数已超过 10 分钟有效期（或排队等待期间跨期）。本次在清卡之前就被拦下，没有清卡、没有写卡。请重新点「联网准备管理卡参数」。',
 manage_card_params_source_mismatch:'管理卡参数来源不符（复用了客人卡离线缓存或被改过的对象）。本次确定零写，没有清卡、没有写卡。请点「联网准备管理卡参数」。',
 manage_card_params_invalid:'管理卡实时参数格式或时限不合法。本次在清卡之前就被拦下，没有清卡、没有写卡。请重新点「联网准备管理卡参数」。',
 manage_card_params_not_configured:'本机没有接入管理卡实时参数的联网获取通道。本次没有取参数、没有清卡、没有写卡。请联系管理员配置；不要反复点确认。',
 manage_card_params_fetch_failed:'联网获取管理卡实时参数失败。本次没有取参数、没有清卡、没有写卡，系统不会自动重试；参数未改动。如需继续，请人工重新点「联网准备管理卡参数」。',invalid_operation_id:'这次提交缺少合法的操作号，未写卡。请重新点「确认写卡」。',session_not_ready:'登录状态需要重新确认，请重新登录，未写卡。',identity_mismatch:'当前账号的岗位配置不一致，请让管理员核对后再操作，未写卡。',credential_disabled:'账号已停用，未做任何操作。',template_inactive:'所属岗位已停用，未做任何操作。',credential_expired:'账号有效期已过，未做任何操作。',template_expired:'所属岗位有效期已过，未做任何操作。',outside_time_window:'当前不在允许的时间范围内，未做任何操作。'};
/* 第二类：**结果不明 / 必须先核实**。与上面那张表分开，因为语气完全不同 ——
   上面是「这一笔没写，改完参数可以再来」，这里是「卡可能已经被改过，先放回读卡器核对」。
   把两类混成一句「请求未完成」，等于让操作员在「无所谓」和「别乱动」之间自己猜。
   这张表里的错误**不会**打上「已拒绝」标记：页面据此停掉写卡入口，先走核实。 */
const 卡片不明={
 card_review_pending:'这张卡上一次写入还没核实完（服务端有未结清的记录）。请先放回这张卡做「读回核实」；确认之前不要再写，也不要重新打开页面换个操作号重来 —— 换号同样会被挡住。',
 operation_param_conflict:'这个操作号之前提交的参数与现在不一样，服务端拒绝把它当成同一笔（本次没有写卡）。请核对参数后重新发起，会得到新的操作号。',
 card_result_uncertain:'结果不明（可能已经写进去了）：写卡中途出问题，服务端没有拿到读回证据。禁止重试，也禁止换操作号重来；请把这张卡放回读卡器做「读回核实」，由服务端读回比对后才结清。',
 card_write_failed:'写卡失败，且服务端无法确认卡有没有被改动。不要直接重试；请先放回读卡器只读核对，确认卡内现状再决定。',
 /* 106（card_state_unresolved）：厂商返回、软件无法区分空白卡 / 别家酒店卡 / 工程卡 / 扇区不符。
    严格判据会把真成功也判成未确认 —— 这正是**不能自动重试**的原因。必须停下、保留待核实、交人工。 */
 card_state_unresolved:'卡内酒店数据读不出（厂商 106：可能是空白卡、别家酒店的卡或扇区不匹配）。已停止，保留待核实，禁止自动重试；请保持卡片现状，先只读核对卡内实际内容，再交管理员处理。',
};

if(path.indexOf('/manage-cards')>=0){
 /* 服务端若在「落意图」之后才出错，会把 operationId 随错误回传（data.operationId）；落意图之前被拦则没有。
    把它挂到抛出的错误上：上层据此决定「能按号查询」还是「不能保证可按号查询」。 */
 const 回传编号=(data&&typeof data.operationId==='string'&&data.operationId)?data.operationId:((data&&typeof data.nativeOpId==='string'&&data.nativeOpId)?data.nativeOpId:null);
 /* 对账查询（按操作号）会**合法**返回 404（reason=review_not_found）：它和「旧构建没接口」是两回事。
    必须分开说，否则「查不到这笔」会被误报成「服务端太旧」，用户可能据此以为要换机器重来。 */
 if(response.status===404){
  if(path.indexOf('/reviews/by-operation/')>=0&&reason==='review_not_found')
   throw Error('这个操作号在本酒店没有对应的对账记录（可能录错，或不属于本酒店）。不要把「查不到」当成「没写」。');
  throw Error('当前运行的服务端还是旧构建，没有卡片管理接口；本次没有写卡。');
 }
 if(reason&&Object.hasOwn(卡片不明,reason)){
  /* 同一原因码下按诊断分档换一句更准确的话（2026-11-10 现场）：
     回收管理卡时「CE_DeInitCard 已返回 0、卡身份未变、随后读回 106」与「读回形状不对」在旧实现里同形。
     结论相同（结果不明、不得重试、记录未收口），但处置不同：前者卡很可能已经是空的，
     再点一次反初始化没有任何收益，必须明确说「反初始化已经执行过」，否则操作员会当成「没做成」再来一次。 */
  /* 纯文本，不写任何 HTML 标签：下面 `Error(message)` 抛出的错误文字会在结果不明的显示链路里
     经 `esc(e.message)` 转义后落到 innerHTML，写 <b> 只会让用户看到字面的「<b>」字符，并不会加粗。
     强调改用文字本身（「这不等于空白卡」「不要再次反初始化」），见 test/recycle106Followup.test.ts F1。 */
  const 分档说明=reason==='card_result_uncertain'&&data&&data.diagnostic==='deinit_success_readback_106'
   ?'反初始化已经执行，厂商接口返回成功，卡号也核对一致；但随后读回读不出卡内酒店数据（厂商 106）。这不等于空白卡，也不足以判定回收成功：记录保持待核实，卡内实际内容需要人工核实。不要再次反初始化——卡可能已经是空的，重做没有任何收益；也不要换一张卡来「重试这一次」。'
   :(reason==='card_result_uncertain'&&data&&data.diagnostic==='deinit_success_readback_zero_records'
     ?'反初始化已经执行，读卡接口也返回成功、没有读出任何权限记录；但这只说明「没解析出酒店记录」，这不等于空白卡，也不足以判定回收成功：无法排除卡本来就没有记录、中途换卡、读回缓存、其它扇区仍有数据，或反初始化并未生效。记录保持待核实，禁止自动重试，卡内实际内容需要人工核实；不要再次反初始化，也不要换一张卡来「重试这一次」。'
     :卡片不明[reason]);
  const 错=Error(分档说明+'（'+reason+'）');
  if(回传编号)错.operationId=回传编号;
  if(data&&data.diagnostic)错.diagnostic=String(data.diagnostic);
  throw 错;
 }
 if(reason&&Object.hasOwn(卡片拒绝,reason)){
   const 额外=data&&data.field?'（字段：'+String(data.field)+'）':'';
   const 消息=卡片拒绝[reason]+额外+'（'+reason+'）';
   /* 语气由**原因**决定，不由状态码决定：
      卡片拒绝 这张表里的每一条都已经写明「未写卡 / 没做任何改动」——它们全是「确定零写」，
      所以一律打「已拒绝」标记（页面据此允许改完参数再来一次）。
      以前按 `status>=500` 判，会把 503 的「本机没接写卡通道」「台账写不进去」这类
      确定零写也当成结果不明，逼操作员去核对一张根本没动过的卡。 */
   const 错=拒绝错误(消息);
   if(回传编号)错.operationId=回传编号;
   throw 错;
 }
 const 兜底=Error('卡片管理请求未完成（HTTP '+response.status+'）。请只读核对，不要重复确认。');
 if(回传编号)兜底.operationId=回传编号;
 throw 兜底;
}
/* 套房（公共大门 + 子房）单独分流：这里最容易被说错的一句话是
   「套房卡暂时不支持」—— 它不是「还没做」，是厂商一卡多门能力未证实。
   所以 409 要单独成句，不能混进「无权限」（403）里。 */
const 套房拒绝={op_not_permitted:'当前账号没有「套房配置」权限，未做任何改动。',approval_required:'套房配置需要审批，当前入口尚不能办理。',invalid_fields:'提交内容不完整或格式不对，未改动任何套房结构。',invalid_suite_code:'套号只能包含字母、数字、下划线或短横线（1-32 位），未改动。',invalid_suite_name:'套房名称不能为空且不超过 64 字，未改动。',confirmation_required:'还没有勾选确认，未改动任何套房结构。',room_not_found:'有房间不存在或不属于本酒店，未改动。请只读刷新房间台账后核对房号。',room_in_use:'有房间当前有在住记录：这时候改授权集合等于悄悄改在住客人的开门范围，已拒绝。请先办退房登记再来组建。',room_already_in_suite:'有房间已经属于某个套房（不论是当公共大门还是当子房），请先核对现有套房结构。',suite_code_taken:'这个套号在本酒店已被使用，请换一个。',suite_needs_member:'套房至少要有一间子房，未改动。',public_room_cannot_be_member:'公共大门不能同时当子房——同一间房既是门又是房间，授权集合会重复计算。',suite_not_found:'这个套号在本酒店不存在（可能已经被别处改过）。已重新读取清单核对，未做任何改动。',suite_status_result_requires_review:'停用/启用的结果不明，请先点「只读刷新」核对套房状态，不要重复提交。',would_lock_out_self:'这一步会把你自己锁在门外（改完就没人能再改岗位），已拒绝。',role_template_not_found:'这条岗位模板不存在或不属于本酒店，未做任何改动。',template_code_taken:'这个模板编码在本酒店已被占用，请换一个。',invalid_ops:'允许操作里有不认识的操作码，或审批项不在允许操作里，未做任何改动。',invalid_template_code:'模板编码只能包含字母、数字、下划线或短横线（2-32 位），未做任何改动。',invalid_template_name:'模板名称不能为空且不超过 128 字，未做任何改动。',invalid_room_scope:'房间范围写法无法解析，未做任何改动。',no_change_requested:'没有提交任何要改的字段，未做任何改动。',role_template_write_uncertain:'岗位模板保存结果不明（可能已经写进去了），请先只读刷新核对，不要重复提交。',suite_write_uncertain:'保存结果不明（可能已经建好了），请先只读刷新套房清单核对，不要重复提交。',suite_multi_door_card_not_supported:'套房卡需要一卡写多扇门，厂商多扇区语义未实测，本系统明确不做套房卡，也不做套房续卡。套房内的入住/续住/退房登记不受影响。',session_not_ready:'登录状态需要重新确认，请重新登录。',identity_mismatch:'当前账号的岗位配置不一致，请让管理员核对后再操作。',credential_disabled:'账号已停用，未做任何操作。',template_inactive:'所属岗位已停用，未做任何操作。',credential_expired:'账号有效期已过，未做任何操作。',template_expired:'所属岗位有效期已过，未做任何操作。',outside_time_window:'当前不在允许的时间范围内，未做任何操作。'};
if(path.indexOf('/suites')>=0){
 if(response.status===404)throw Error('当前运行的服务端还是旧构建，没有套房配置接口；本次没有改动任何套房结构。');
 if(reason&&Object.hasOwn(套房拒绝,reason)){
  const 额外=data&&data.field?'（字段：'+String(data.field)+'）':'';
  const 消息=套房拒绝[reason]+额外+'（'+reason+'）';
  throw (response.status>=500?Error(消息):拒绝错误(消息));
 }
 throw Error('套房请求未完成（HTTP '+response.status+'）。请只读刷新套房清单核对，不要重复提交。');
}
/* 岗位模板（模板自身的建 / 改权限边界 / 启停）单独分流。
   最容易被说错的一句是「当前账号无此操作权限」—— 而真正的原因常常是
   would_lock_out_self（这一步会把你自己锁在门外）或 no_change_requested。
   把后者说成「你没权限」，管理员就会去查岗位配置，越查越错。 */
const 模板拒绝={op_not_permitted:'当前账号没有「员工与岗位配置」权限，未改动任何岗位模板。',approval_required:'改岗位模板需要审批，当前入口尚不能办理，未做任何改动。',would_lock_out_self:'这一改会把你自己锁在门外：改完你（或这条模板上的所有人）就没有「员工与岗位配置」权限了，下一个请求就会被拒绝，没人能再改回来。请改别人的模板，或先给另一个账号配上该权限。未做任何改动。',role_template_not_found:'这条岗位模板不存在或不属于本酒店，未做任何改动。请重新读取模板清单核对。',template_code_taken:'这个模板编码在本酒店已被占用，请换一个。未做任何改动。',invalid_template_code:'模板编码只能包含字母、数字、下划线或短横线（2-32 位），未做任何改动。',invalid_template_name:'模板名称不能为空且不超过 128 字，未做任何改动。',invalid_ops:'允许操作里有不认识的操作码，或「需审批」不在「允许操作」里，未做任何改动。',invalid_room_scope:'房间范围写法无法解析，未做任何改动。请改用「不限房间」或按说明重写。',no_change_requested:'这次没有提交任何要改的字段，未做任何改动。',confirmation_required:'还没有勾选确认，未做任何改动。',role_template_write_uncertain:'岗位模板保存结果不明（可能已经写进去了），请先「重新读取模板」核对，不要重复提交。',session_not_ready:'登录状态需要重新确认，请重新登录，未做任何改动。',identity_mismatch:'当前账号的岗位配置不一致，请让管理员核对后再操作，未做任何改动。',credential_disabled:'账号已停用，未做任何操作。',template_inactive:'所属岗位已停用，未做任何操作。',credential_expired:'账号有效期已过，未做任何操作。',template_expired:'所属岗位有效期已过，未做任何操作。',outside_time_window:'当前不在允许的时间范围内，未做任何操作。'};
if(path.indexOf('/role-templates')>=0){
 if(reason&&Object.hasOwn(模板拒绝,reason)){
  const 额外=data&&data.field?'（字段：'+String(data.field)+'）':'';
  const 消息=模板拒绝[reason]+额外+'（'+reason+'）';
  throw (response.status>=500?Error(消息):拒绝错误(消息));
 }
 if(response.status===404)throw Error('当前运行的服务端还是旧构建，没有岗位模板接口；本次没有改动任何权限。');
 throw Error('岗位模板请求未完成（HTTP '+response.status+'）。请先「重新读取模板」核对，不要重复提交。');
}
/* 批量建档单独分流。这里最怕的一句是「一间都没有建」被当成万能总结：
   服务端**事务已提交、响应在网络里丢了**时，房间其实已经建好；这时说「零写入」
   会让操作员放心重试，而重试会把已建好的那部分报成「已存在」，甚至建出第二批。
   所以只有「服务端明确确认整批拒绝」才带 `已拒绝` 标记（= 确实零写入），
   其余 4xx/5xx/超时/断网一律不带标记，由 saveBulkRooms 走「结果未知」。 */
if(path.indexOf('/room-settings/rooms/bulk')>=0){
  const 批量拒绝={room_already_exists:'有房号已存在，整批一间都没有建。',floor_not_found:'有楼层不存在或不属于本酒店，整批一间都没有建。',invalid_room_number:'有房号格式不合规则（正整数、8 位内、不含 4），整批一间都没有建。',invalid_fields:'提交内容不完整或格式不对，整批一间都没有建。',duplicate_in_batch:'同一批里有重复房号，整批一间都没有建。',confirmation_required:'还没有勾选确认，整批一间都没有建。',batch_too_large:'一次提交的房间数超过上限，整批一间都没有建。',op_not_permitted:'当前账号没有「批量建档」权限，整批一间都没有建。',approval_required:'批量建档需要审批，当前入口尚不能办理，整批一间都没有建。',room_not_specified:'需要指明房间才能操作，整批一间都没有建。',room_out_of_scope:'有房号不在你的授权范围内，整批一间都没有建。',session_not_ready:'登录状态需要重新确认，请重新登录。',identity_mismatch:'当前账号的岗位配置不一致，请让管理员核对后再操作。',credential_disabled:'账号已停用，未做任何操作。',template_inactive:'所属岗位已停用，未做任何操作。',credential_expired:'账号有效期已过，未做任何操作。',template_expired:'所属岗位有效期已过，未做任何操作。',outside_time_window:'当前不在允许的时间范围内，未做任何操作。',room_bulk_preview_unavailable:'预演服务暂时不可用，没有提交任何建房请求。'};
  if(reason&&Object.hasOwn(批量拒绝,reason)){
    const 额外=data&&data.conflicts&&data.conflicts.length?'（冲突房号：'+data.conflicts.slice(0,20).map(c=>String(c.roomNo)).join('、')+(data.conflicts.length>20?' …':'')+'）':'';
    const 消息=批量拒绝[reason]+额外+'（'+reason+'）';
    const 错=Error(消息);
    /* 4xx = 服务端明确按规则整批拒绝，零写入可断言；5xx 与 409 之外的写入不确定不在此列。 */
    错.已拒绝=response.status>=400&&response.status<500;
    if(data&&data.conflicts)错.conflicts=data.conflicts;
    throw 错;
  }
  if(response.status===404)throw Error('当前运行的服务端还是旧构建，没有批量建档接口；本次没有提交任何建房请求。');
  throw Error('批量建档请求未完成（HTTP '+response.status+'）：提交结果未知。请点「只读刷新」按本批房号核对台账，不要重复提交。');
}
/* 设备台账/设备历史单独分流。这里最容易被说错的一句是「本店没有设备」——
   404 有两种：服务端旧构建没有这个接口、以及设备不属于本店。两者都不等于「没有设备」。 */
if(path.indexOf('/devices')>=0){
 if(response.status===404&&path.indexOf('/history')>=0)
  throw Error('这台设备不存在或不属于本酒店（历史按设备查，不按房号猜）。本次是只读查询，没有任何改动。');
 if(response.status===404)
  throw Error('当前运行的服务端还是旧构建，没有设备台账接口；这不代表本店没有设备。');
 if(response.status===400)
  throw Error('设备参数不合法（'+reason+'）。本次是只读查询，没有任何改动。');
 if(reason==='device_not_found_in_tenant')
  throw Error('这台设备不属于本酒店。本次是只读查询，没有任何改动。');
 throw Error('设备请求未完成（HTTP '+response.status+'）。请只读刷新后核对，不要据此判断设备在线。');
}
 const 员工拒绝={op_not_permitted:'当前账号没有「员工与岗位配置」权限，未改变任何员工资料。',self_lockout:'不能停用你自己的账号——停用后你下一次请求就会被拒绝，等于把自己锁在门外。',last_manager:'这是本酒店最后一个能管员工的账号：停用它、或把它改成不含「员工与岗位配置」的岗位，之后没人能再改任何人的岗位，已拒绝。',staff_not_found:'这个员工不存在或不属于本酒店，请刷新列表核对。',template_not_found:'所选岗位模板不存在或不属于本酒店，请重新选择。',template_inactive:'所选岗位已停用，不能分配给员工。',weak_password:'新密码不符合要求：至少 8 位，不能等于工号，不能是常见弱口令。',staff_no_taken:'这个工号在本酒店已被使用，请换一个。',session_not_ready:'登录状态需要重新确认，请重新登录。',identity_mismatch:'当前账号的岗位配置不一致，请让管理员核对后再操作。'};
 if(response.status===403&&path.indexOf('/staff')>=0&&Object.hasOwn(员工拒绝,reason))throw 拒绝错误(员工拒绝[reason]+'（'+reason+'）');
 if(response.status===403)throw Error(reason==='approval_required'?'此操作需要审批，当前入口尚不能办理。':'当前账号无此操作权限，未改变数据。');
  const messages={room_already_exists:'房号已存在，未重复建档。',room_not_found:'该房间不存在或已不在当前范围内，请只读刷新台账核对。',floor_not_found:'所选楼层不存在或不属于本酒店，请重新选择。',invalid_room_number:'房号格式不合规则，请核对。',invalid_fields:'提交内容不完整，请重新核对。',room_in_use:'该房间有在住记录，无法编辑。',device_bound:'该房间已绑定设备，无法编辑。',vendor_mapped:'该房间已有厂商门锁映射，无法编辑。',edit_conflict:'该房间已被修改，请刷新后重新编辑。'};
  /* 编辑路径上“房号已存在”不是“未重复建档”，按实际动作如实措辞。 */
  if(reason==='room_already_exists'&&/\/room-settings\/rooms\/\d+$/.test(path))messages.room_already_exists='该房号已存在，本次未修改，请核对台账。';
  if(Object.hasOwn(messages,reason))throw Error(messages[reason]);
  if(response.status===404&&path.includes('/room-settings/'))throw Error('当前入口尚未开放客房建档，请先只读查看。');
 /* 员工不存在/不属于本酒店走 404：与「路径里 id 不是数字」同一个原因码，不给出「是不是别家有这个人」的线索。 */
 if(response.status===404&&path.indexOf('/staff')>=0&&reason==='staff_not_found')throw Error('这个员工不存在或不属于本酒店，请刷新列表核对。');
 if(response.status===404&&path.indexOf('/staff')>=0)throw Error('当前运行的服务端还是旧构建，没有员工管理接口；本次没有创建或修改任何账号。');
  /* 续住是本批新增路由：旧构建的服务端没有它。这时必须说清「是服务端版本旧」，
     而不是让员工以为自己的操作做错了、或者以为延期已经生效。 */
  if(response.status===404&&path.includes('/frontdesk/renew'))throw Error('当前运行的服务端还是旧构建，没有续住接口；本次没有提交任何延期。需由管理员重启到新构建后再办理。');
  /* 知识条目同样是后加的读路由，但这里**不能**像 /staff、/frontdesk/renew 那样断言「服务端还是旧构建」：
     /guide 的 404 也可能是跨租户或路径不匹配（接口轮 G12 已证同一副 404）。
     所以只抛「接口不存在」，由 software-guide.js 的 指导失败说明() 统一给出
     「可能是版本、也可能是路径，请管理员核对」的措辞 —— 界面不替服务端下结论。 */
  if(response.status===404&&path.indexOf('/guide')>=0)throw Error('HTTP 404 知识条目接口不存在');
  throw Error('请求未完成。请先刷新核对实际状态，不要重复提交。');
 }return data;
}
const roomReviewPending=new Set();
function clearSession(){roomReviewPending.clear();sessionEpoch52=Symbol();auth=null;rows=[];staleMsg='';buildingFilter='';floorFilter='';selected=null;roomTypeFilter='';续卡=null;发卡=null;待核实卡=new Map();待核实能力={resolve:false,inspectCard:false};待核实覆盖='';待核实项=[];员工=null;员工模板=[];员工过滤='';模板=null;卡片能力=null;卡片选中='';卡片预览=null;套房=null;套房房间=[];套房授权房=null;套房授权=null;设备=null;let guideFailed52=false;try{if(typeof 指导清空==='function')指导清空();}catch{guideFailed52=true;}document.body.classList.remove('db-frontdesk');$('connected-work').hidden=true;$('connection-login').hidden=false;$('connection-form').reset();const submit52=$('connection-submit');if(submit52)submit52.disabled=!loginReady52();document.querySelector('.profile strong').textContent='未登录';if(guideFailed52)throw Error('guide-cleanup');}
function validRoomRows(items){if(!Array.isArray(items))return false;const ids=new Set();return items.every(r=>{if(!r||typeof r.roomNo!=='string'||!r.roomNo.trim()||!Number.isSafeInteger(r.roomId)||r.roomId<=0||ids.has(r.roomId)||!Object.hasOwn(names,r.state)||!Number.isSafeInteger(r.revision)||r.revision<0||!(r.departure==null||(typeof r.departure==='string'&&Number.isFinite(Date.parse(r.departure)))))return false;ids.add(r.roomId);return true;});}
function beginRoomRefresh(){
 const sequence=(load.sequence||0)+1;load.sequence=sequence; const prior=发卡;
 if(prior&&!prior.证据已提交&&!prior.已读&&!prior.同欣已提交&&globalThis.当前卡务厂商==='tongxin'){
  发卡={...prior,房锁证据:null,刷新中:true,提示:'正在核对房态，原预览已失效。'};
  if(busy?.operation==='同欣单房准备'){busy=false;解锁对话();}
  绘制发卡();
 }
  return sequence;
}
async function load(){const identity=auth;if(!identity)return;const sequence=beginRoomRefresh();const current=()=>auth===identity&&load.sequence===sequence;let data;try{data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');}catch(e){if(!current())return;throw e;}if(!current())return;if(!data||!validRoomRows(data.items))throw Error('房态响应不完整。');staleMsg='';rows=data.items;
 if(发卡?.刷新中&&rows.some(r=>r.roomId===发卡.roomId&&r.stayId===发卡.预期入住&&r.revision===发卡.预期版本)){
  发卡.刷新中=false;发卡.提示='房态已核对，请重新准备。';绘制发卡();
 }
 renderRooms();$('connected-status').textContent='入住、续住、换房和退房为业务登记；卡务操作按每张卡的实际结果核对。';}
function 房态查询匹配(room,query){
 const text=typeof query==='string'?query.trim().toLocaleLowerCase():'';
 if(!text)return true;
 if(typeof room.roomNo==='string'&&room.roomNo.toLocaleLowerCase().includes(text))return true;
 return room.state==='occupied'&&typeof room.guestLabel==='string'&&room.guestLabel.toLocaleLowerCase().includes(text);
}
function renderRooms(){
 document.body.classList.add('db-frontdesk');
 标记导航('rooms');
 $('connected-title').textContent='房态图';$('breadcrumb').textContent='房态图';
 if(!document.getElementById('db-board-style'))document.head.insertAdjacentHTML('beforeend','<style id="db-board-style">#connected-work>.page-title{margin-bottom:12px;gap:12px}#connected-work>.page-title h1{font-size:18px}#connected-work>.page-title p{display:none}#connected-work>.page-title .button{padding:7px 12px}#connected-status{font-size:11px;padding:5px 10px;margin:0 0 10px}#connected-work:has(.db-board)>#connected-status{display:none}.db-board{display:grid;grid-template-columns:minmax(0,1fr) 232px;gap:16px;align-items:start}.db-board-rooms{min-height:65vh;padding:16px;background:#fafbfa;border:1px solid var(--line);border-radius:8px}.db-board .room-grid{padding:0;grid-template-columns:repeat(auto-fill,minmax(140px,148px));gap:10px}.db-board .room-number{font-size:18px}.db-board .room-device{font-size:10px}.db-board-side{background:#f0f2ef;border:1px solid var(--line);border-radius:8px;padding:18px 16px;position:sticky;top:16px}.db-board-side h2{font-size:12px;margin:0 0 10px}.db-board-side section+section{margin-top:22px}.db-board-side input[type=search],.db-board-side select{width:100%;min-width:0;border:1px solid #dce2da;background:white;padding:9px;border-radius:5px}.db-state-row{display:flex;align-items:center;gap:8px;padding:5px 0;font-size:12px}.db-state-row input{margin:0}.db-state-dot{width:16px;height:16px;border-radius:3px;background:var(--swatch);border:1px solid #b9c4bd;flex:none}.db-state-row .db-count{margin-left:auto;color:#7d897e}.db-state-row.inactive{color:#8a938b}.db-side-note{color:#778479;font-size:10px;line-height:1.65;margin:12px 0 0}.db-all{width:100%;margin-bottom:8px}.db-board-count{font-size:11px;color:#79867c;margin:0 0 12px}.db-board .room-quick{min-height:28px}@media(max-width:850px){.db-board{grid-template-columns:minmax(0,1fr) 200px;gap:10px}.db-board-side{padding:14px 10px}}@media(max-width:620px){.db-board{grid-template-columns:1fr}.db-board-side{position:static}.db-board-side section{margin-top:12px}}.db-room-area{display:flex;min-width:0;gap:10px}.db-room-area>.db-board-rooms{flex:1;min-width:0}.db-locations{display:flex;flex:none;gap:1px;background:#edf0f3}.db-location{width:78px}.db-location h2{font-size:12px;padding:10px;margin:0}.db-location button{display:block;width:100%;padding:10px;border:0;background:none;text-align:left}.db-location button[aria-pressed=true]{background:#1688ef;color:white}.db-legend{display:flex;flex-wrap:wrap;gap:10px;font-size:11px}.db-legend>span{display:flex;align-items:center;gap:5px}.db-legend i{display:inline-block}.db-card-action{display:block;width:100%;margin:8px 0}.db-board .room.occupied{background:#1688ef;color:white}.db-board .room.dirty{background:#f4a340;color:#3b2c12}/* 主色只有两个：在住=蓝、待清洁=橘；可售为中性亮底。维修/待核对/停用统一中性灰，一律靠卡片文字区分，不给三种近似灰各标一个图例。 */.db-board .room.available{background:#fbfdf9;color:#2f3a33;border-color:#d9e0da}.db-board .room.db-state-maintenance,.db-board .room.db-state-unknown,.db-board .room.db-state-disabled{background:#eef1ee;color:#3f4a44;border-color:#d7ddd8}.db-frontdesk .sidebar{width:96px;padding:20px 6px}.db-frontdesk .workspace{margin-left:96px}.db-frontdesk .hotel-switch,.db-frontdesk .sidebar-bottom,.db-frontdesk .brand-sub,.db-frontdesk .nav-group>strong{display:none!important}.db-frontdesk .brand{font-size:0;padding:0;justify-content:center;height:42px;min-height:42px;max-height:42px;overflow:hidden}.db-frontdesk .brand>span:last-child{display:none!important}.db-frontdesk .nav-item{font-size:11px;padding:10px 2px;justify-content:center;text-align:center;white-space:nowrap;line-height:1.4;min-height:40px;gap:0}.db-frontdesk .db-nav-toggle{display:none}.db-field{display:block;margin:10px 0;font-size:12px;color:#3f4a44}.db-field input{display:block;width:100%;margin-top:4px;padding:7px 8px;border:1px solid #cfd8d1;border-radius:5px;font-size:13px;box-sizing:border-box}.db-board .room-quick{display:flex;gap:4px}.db-board .room-quick button{flex:1;font-size:11px;padding:4px 2px;min-height:24px}@media(max-width:620px){.db-frontdesk .sidebar{position:static;width:auto;height:auto;flex-direction:column;overflow:visible;padding:10px 12px;border-right:0;border-bottom:1px solid var(--line)}.db-frontdesk .workspace{margin-left:0}.db-frontdesk #platform-nav,.db-frontdesk .nav-group{display:block}.db-frontdesk .nav-group{display:flex;flex-wrap:wrap;gap:6px}.db-frontdesk .nav-item{width:auto;margin:0;padding:9px 11px;font-size:12px;white-space:nowrap;min-height:0;gap:12px}.db-frontdesk .sidebar{min-height:0}.db-frontdesk .sidebar .brand{display:none}.db-frontdesk .db-nav-toggle{display:flex;align-items:center;justify-content:center;width:100%;margin:0 0 8px;padding:8px 10px;border:1px solid var(--line);border-radius:5px;background:#fff;color:#2f3a33;font-size:13px;min-height:36px;cursor:pointer}/* 收起：移出可视区但保留可聚焦性，键盘 Tab 进入后由 focus-within 恢复可见 */.db-frontdesk .sidebar[data-nav-open="false"] #platform-nav,.db-frontdesk .sidebar[data-nav-open="false"] .nav-group{position:absolute;left:-99999px;top:0;width:1px;height:1px;overflow:hidden}.db-frontdesk .sidebar:has(#platform-nav :focus) #platform-nav{position:static;width:auto;height:auto;overflow:visible;display:block!important}.db-frontdesk .sidebar:has(#platform-nav :focus) .nav-group{position:static;width:auto;height:auto;overflow:visible;display:flex!important}.db-room-area{display:block}.db-locations{margin-bottom:10px}.db-location{width:auto;flex:1}.db-location button{display:inline-block;width:auto}}</style>');
 if(staleMsg&&rows.length===0){$('connected-body').innerHTML='<section class="surface" style="padding:24px"><h2>房态读取失败</h2><p role="alert">'+esc(staleMsg)+'</p><p>尚未取得房间数据，不能据此判断房间数量或状态。</p></section>';return;}
 const types=[...new Set(rows.map(r=>r.roomType).filter(Boolean))];
 const buildings=[...new Set(rows.map(r=>r.buildingName).filter(Boolean))];
 const showBuildings=buildings.length>1;
 const floorRows=rows.filter(r=>!buildingFilter||r.buildingName===buildingFilter);
 const floors=[...new Set(floorRows.map(r=>r.floorName).filter(Boolean))];
 const visible=rows.filter(r=>(filter==='all'||r.state===filter)&&(!buildingFilter||r.buildingName===buildingFilter)&&(!floorFilter||r.floorName===floorFilter)&&房态查询匹配(r,selected)&&(!roomTypeFilter||r.roomType===roomTypeFilter));
 const locationColumn=(title,values,current,attr)=>'<section class="db-location"><h2>'+title+'</h2>'+['',...values].map(v=>'<button '+attr+'="'+esc(v)+'" aria-pressed="'+(current===v)+'">'+esc(v||'全部')+'</button>').join('')+'</section>';
 const locations=(showBuildings?locationColumn('楼栋',buildings,buildingFilter,'data-db-building'):'')+(floors.length?locationColumn('楼层',floors,floorFilter,'data-db-floor'):'');
 const states=[['dirty','待清洁','#f4a340'],['available','可售','#fbfdf9'],['occupied','在住','#1688ef'],['reserved','已预订','#f3a45b',true],['leaving','预离','#f3a45b',true],['overdue','已超时','#e15f61',true],['low-battery','锁电量不足','#f28ca2',true],['maintenance','维修','#e9ebee'],['no-lock','未添加锁','#e8bcc5',true],['unknown','待核对','#dfe6e2'],['disabled','停用','#d8dbdd']];
 $('connected-body').innerHTML=(staleMsg?'<p class="dialog-note" role="alert" style="color:#b00020;font-weight:600">'+esc(staleMsg)+'</p>':'')+'<div class="db-board"><div class="db-room-area">'+(locations?'<nav class="db-locations" aria-label="楼栋楼层">'+locations+'</nav>':'')+'<section class="db-board-rooms" aria-label="房态图"><p class="db-board-count">'+esc([buildingFilter,floorFilter].filter(Boolean).join(' / ')||'全部房间')+' · 显示 '+visible.length+' / '+rows.length+' 间</p><div class="room-grid">'+visible.map(r=>'<div class="room-wrap"><button class="room '+(styleState[r.state]||'repair')+' db-state-'+r.state+'" data-db-state="'+r.state+'" data-db-detail="'+r.roomId+'"><div class="room-number">'+esc(r.roomNo)+'</div><div class="room-category">'+esc(r.roomType||'房型待设置')+'</div><div class="room-guest">'+esc(r.guestLabel||names[r.state]||'状态待核对')+'</div><div class="room-device">设备数据待接入</div></button><button class="room-assist" data-db-ai="'+r.roomId+'" aria-label="'+esc(r.roomNo)+'房间操作帮助">AI</button><div class="room-quick">'+(r.state==='available'?'<button data-db-checkin="'+r.roomId+'">入住</button>':r.state==='occupied'?'<button data-db-checkout="'+r.roomId+'">退房</button><button data-db-renew="'+r.roomId+'">续住</button><button data-db-change-room="'+r.roomId+'">换房</button><button data-db-issue="'+r.roomId+'">发卡</button>':['unknown','dirty'].includes(r.state)?'<button data-db-clean="'+r.roomId+'">清洁确认</button>':'<span>'+esc(names[r.state]||'待核对')+'</span>')+'</div></div>').join('')+'</div>'+(visible.length?'':'<p role="status">当前组合筛选没有匹配房间。可点右侧“清空全部筛选”恢复全部获准台账；这不代表酒店没有房间。</p>')+'</section></div><aside class="db-board-side" aria-label="房号 / 住客查询"><section><h2><label for="db-search">房号 / 住客查询</label></h2><input type="search" id="db-search" value="'+esc(selected||'')+'" placeholder="输入房号或在住称呼" autocomplete="off"><p class="db-side-note">可按房号或在住住客称呼查找；仅筛选当前获准台账，不查询历史住客。</p></section><section><h2><label for="db-room-type">客房房型查询</label></h2><select id="db-room-type"><option value="">全部房型</option>'+types.map(t=>'<option value="'+esc(t)+'"'+(t===roomTypeFilter?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select>'+(types.length?'':'<p class="db-side-note">当前房型资料尚未设置。</p>')+'</section><section><h2><label for="db-state-filter">房态筛选</label></h2><select id="db-state-filter"><option value="all">全部房态</option>'+[['occupied','在住'],['available','可售'],['dirty','待清洁'],['maintenance','维修'],['unknown','待核对'],['disabled','停用']].map(([state,label])=>'<option value="'+state+'"'+(filter===state?' selected':'')+'>'+label+'（'+rows.filter(r=>r.state===state).length+'）</option>').join('')+'</select><button type="button" class="button secondary" id="db-clear-filters" style="margin-top:8px">清空全部筛选</button><p class="db-side-note">房态筛选只影响显示，不修改房间状态。括号为当前账号获准台账条数。</p></section><section><h2>房态颜色</h2><div class="db-legend" id="db-legend" role="list">'+states.filter(x=>!x[3]).map(([key,label,color])=>'<span><i class="db-state-dot" data-state="'+key+'" style="--swatch:'+color+'"></i>'+label+'</span>').join('')+'</div></section><section><h2>持卡快捷操作</h2><button class="button secondary db-card-action" data-db-card="read">查卡</button><button class="button secondary db-card-action" data-db-card="return">退卡</button><p class="db-side-note">按「放在读卡器上的这张卡」办理，不在房态里选房。未接入卡务时会明确提示，不会假装成功。</p></section></aside></div>';
 document.querySelectorAll('[data-db-building]').forEach(b=>b.onclick=()=>{buildingFilter=b.dataset.dbBuilding;floorFilter='';renderRooms();});
 document.querySelectorAll('[data-db-floor]').forEach(b=>b.onclick=()=>{floorFilter=b.dataset.dbFloor;renderRooms();});
 document.querySelectorAll('[data-db-card]').forEach(b=>b.onclick=()=>{if(b.dataset.dbCard==='return')退卡();else 查卡();});
 $('db-search').oninput=e=>{selected=e.target.value.trim();const pos=e.target.selectionStart;renderRooms();$('db-search').focus();if(pos!=null)$('db-search').setSelectionRange(pos,pos);};
 $('db-state-filter').onchange=e=>{filter=['all','occupied','available','dirty','maintenance','unknown','disabled'].includes(e.target.value)?e.target.value:'all';renderRooms();};
 $('db-clear-filters').onclick=()=>{filter='all';selected=null;buildingFilter='';floorFilter='';roomTypeFilter='';renderRooms();};
 $('db-room-type').onchange=e=>{roomTypeFilter=e.target.value;renderRooms();};
 document.querySelectorAll('[data-db-detail]').forEach(b=>b.onclick=()=>detail(Number(b.dataset.dbDetail)));
 document.querySelectorAll('[data-db-ai]').forEach(b=>b.onclick=()=>help(Number(b.dataset.dbAi)));
 document.querySelectorAll('[data-db-clean]').forEach(b=>b.onclick=()=>clean(Number(b.dataset.dbClean)));
 document.querySelectorAll('[data-db-checkin]').forEach(b=>b.onclick=()=>checkin(Number(b.dataset.dbCheckin)));
 document.querySelectorAll('[data-db-checkout]').forEach(b=>b.onclick=()=>checkout(Number(b.dataset.dbCheckout)));
 document.querySelectorAll('[data-db-renew]').forEach(b=>b.onclick=()=>renew(Number(b.dataset.dbRenew)));
 document.querySelectorAll('[data-db-change-room]').forEach(b=>b.onclick=()=>换房(Number(b.dataset.dbChangeRoom)));
 document.querySelectorAll('[data-db-issue]').forEach(b=>b.onclick=()=>打开发卡(Number(b.dataset.dbIssue)));
 重建图例();挂导航开关();挂待核实面板();
}
/* 图例色一律取自房卡实际渲染色；渲染色相同的多个状态合并成一项，
   从根上避免「多种状态全部同色却各标一个图例」。当前没有样本的状态不出图例。 */
function 重建图例(){
 const 图例=document.getElementById('db-legend');
 if(!图例)return;
 const 顺序=['occupied','dirty','available','maintenance','unknown','disabled'];
 const 组=new Map();
 document.querySelectorAll('.db-board .room[data-db-state]').forEach(b=>{
  const st=b.dataset.dbState;
  const bg=getComputedStyle(b).backgroundColor;
  if(!组.has(bg))组.set(bg,[]);
  if(组.get(bg).indexOf(st)<0)组.get(bg).push(st);
 });
 const 秩=st=>{const i=顺序.indexOf(st);return i<0?99:i;};
 const 行=[...组.entries()].sort((a,b)=>Math.min(...a[1].map(秩))-Math.min(...b[1].map(秩)))
  .map(([bg,sts])=>{
   const 标签=sts.slice().sort((a,b)=>秩(a)-秩(b)).map(st=>names[st]||st).join(' / ');
   return '<span role="listitem"><i class="db-state-dot" data-states="'+sts.join(',')+'" style="--swatch:'+bg+'"></i>'+esc(标签)+'</span>';
  });
 图例.innerHTML=行.join('')||'<span role="listitem">当前没有可显示的房间</span>';
}
/* 当前在哪一页要看得出来：只靠面包屑不够，侧栏一片同色时人会以为没切过去。
   aria-current 一并给出，键盘与读屏用户也能知道自己在哪。 */
function 标记导航(页){
 document.querySelectorAll('[data-management-child]').forEach(b=>{b.classList.remove('active');b.removeAttribute('aria-current');});
 document.querySelectorAll('[data-connected-page]').forEach(b=>{
  const 是=b.dataset.connectedPage===页;
  b.classList.toggle('active',是);
  if(是)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 });
}
/* 窄屏显式菜单开关：不依赖 hover；按钮本身始终可见、可点、可 Tab、可触屏。
   收起后导航移出视口；仅导航内部获得键盘焦点才恢复，菜单开关自身聚焦不会强制展开。 */
function 挂导航开关(){
 const 栏=document.querySelector('.sidebar');
 if(!栏)return;
 if(栏.getAttribute('data-nav-open')===null)栏.setAttribute('data-nav-open','true');
 let 钮=栏.querySelector('.db-nav-toggle');
 if(钮)return;
 钮=document.createElement('button');
 钮.type='button';
 钮.className='db-nav-toggle';
 钮.setAttribute('aria-controls','platform-nav');
 钮.setAttribute('aria-expanded','true');
 钮.textContent='菜单';
 钮.onclick=()=>{
   const 收起=栏.getAttribute('data-nav-open')!=='false';
   栏.setAttribute('data-nav-open',收起?'false':'true');
   钮.setAttribute('aria-expanded',收起?'false':'true');
   钮.textContent=收起?'菜单（已收起）':'菜单';
  };
 栏.insertBefore(钮,栏.firstChild);
}
function dialog(title,body,confirm,action){$('dialog-title').textContent=title;$('dialog-body').innerHTML=body;$('dialog-cancel').hidden=false;$('dialog-confirm').textContent=confirm;$('dialog-confirm').disabled=false;$('dialog-confirm').onclick=action;$('preview-dialog').showModal();}
function close(){if(!busy)$('preview-dialog').close();} $('dialog-close').onclick=close;$('dialog-cancel').onclick=close;
$('preview-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
function detail(id){
 if(!auth||busy)return;
 const businessBody=$('connected-body'),businessAnchor=businessBody?.firstElementChild;
 const identity=auth,found=rows.filter(row=>row.roomId===id);if(found.length!==1)return;
 const r=found[0],version=r.revision,state=r.state;
 const actions=r.state==='available'?[['checkin','办理入住',checkin]]:r.state==='occupied'?[['renew','办理续住',renew],['move','办理换房',换房],['checkout','办理退房',checkout],['issue','补办客人卡',打开发卡]]:['dirty','unknown'].includes(r.state)?[['clean','清洁确认',clean]]:[];
 if(typeof openRoomBusinessEvents==='function')actions.push(['history','查看本房业务记录',openRoomBusinessEvents]);
 dialog(r.roomNo+' · 房间详情','<p>'+esc(r.buildingName||'楼栋未设置')+' / '+esc(r.floorName||'楼层未设置')+' · '+esc(r.roomType||'房型未设置')+'</p><p>房态：'+esc(names[r.state]||'待核对')+'<br>住客：'+esc(r.guestLabel||'无在住记录')+'<br>入住：'+esc(r.arrival?时刻(r.arrival):'未登记')+'<br>离店：'+esc(r.departure?时刻(r.departure):'未登记')+'</p><div class="bulk-tools">'+actions.map(([key,label])=>'<button type="button" class="button secondary" id="db-detail-'+key+'">'+esc(label)+'</button>').join('')+'</div><p id="db-detail-status" role="status">'+(actions.length?'选择业务后进入原表单；尚未提交任何登记。':'当前房态没有可办理的前台动作，请核对客房资料。')+'</p><p class="dialog-note">来源：本次员工授权范围内的业务台账。办理权限与当前版本仍由原业务接口核验。卡片、门锁及设备现场状态需分别核对；实体操作须本人在场另行明确确认。</p>','关闭',close);
 const body=$('dialog-body'),anchor=body.firstElementChild,status=$('db-detail-status');
 for(const [key,label,action] of actions){const button=$('db-detail-'+key);if(button)button.onclick=()=>{
  if($('connected-body')!==businessBody||!businessBody?.isConnected||businessBody.firstElementChild!==businessAnchor||auth!==identity||busy||!$('preview-dialog').open||$('dialog-body')!==body||body.firstElementChild!==anchor||$('db-detail-status')!==status)return;
  const current=rows.filter(row=>row.roomId===id);
  if(current.length!==1||current[0].state!==state||current[0].revision!==version){status.textContent='房间台账已变化，请关闭详情并只读刷新后重新选择业务。';return;}
  close();action(id);
 };}
}
/* 知识条目脚本缺失时的统一兜底：至少让按钮有反应并说明原因，不能点了没反应。 */
function 打开指导(标题,页,首选){
 if(typeof 就地指导!=='function'){dialog('AI · '+标题,'<p>知识条目脚本没有加载成功，这一版点不开指导内容。本次没有改动任何数据。</p>','关闭',close);return;}
 void 就地指导(标题,页,首选);
}
function help(id){
 const r=rows.find(r=>r.roomId===id);if(!r)return;
 /* 知识条目脚本没加载成功时至少要说明白，不能点了没反应。 */
 /* 待清洁/待核对的房间先谈「清洁确认只改房态」；在住/可售房间先谈「业务登记与卡是两件事」。 */
 const 首选=['unknown','dirty'].includes(r.state)?'clean-confirm-boundary':'business-ok-card-pending';
 打开指导(r.roomNo+' 房间','rooms',首选);
}
/* 北京时间显示/提交：输入框用 datetime-local（无时区），提交时显式补 +08:00，
   避免不同电脑把同一串时间解释成不同时刻。 */
/* 北京时间墙钟串（YYYY-MM-DDTHH:MM）。
   用 formatToParts 取各字段数值，不用 format() 结果做字符串切片：
   sv-SE 的 year:'numeric' 对 1000 年以前只输出两位（"99-11-07 12:00"），
   切片会整体错位，拼出来的既不是合法形状，也会让 解析分钟() 的回写比对失效。 */
function 本地分钟(d){
 const 部=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d);
 const 取=k=>{const p=部.find(x=>x.type===k);return p?p.value:null;};
 const y=取('year'),mo=取('month'),da=取('day'),hh=取('hour'),mi=取('minute');
 if(y===null||mo===null||da===null||hh===null||mi===null)return '';
 return String(y).padStart(4,'0')+'-'+mo+'-'+da+'T'+hh+':'+mi;
}
function 提交时间(v){if(!v)return '';return (v.length===16?v+':00':v)+'+08:00';}
/* 严格解析 datetime-local 的分钟串，返回毫秒时刻；非法一律 null。
   两条硬约束，缺一条就能被绕过：
     1) 只接受 YYYY-MM-DDTHH:MM 这一种形状 —— 重复时区后缀（...+08:00+08:00）、
        扩展年份（10000-...）都进不来，所以不会出现「字符串比较把先后判反」；
     2) 同一时区回写后必须与原串逐字相同 —— 2026-02-30、2026-11-05T24:01 这类
        会被 Date 悄悄规范化成别的时刻，靠回写比对才拦得住。 */
function 解析分钟(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))return null;
 const t=Date.parse(v+':00+08:00');
 if(!Number.isFinite(t))return null;
 /* 回写比对复用 本地分钟()，保证「判断合法」和「生成默认值」用的是同一套墙钟换算。 */
 return 本地分钟(new Date(t))===v?t:null;
}
function 时刻(v){return v?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'未登记';}

/* 提交过程中会话失效：不能静默关窗。此处 connected-work 已被 hidden，
   状态栏看不见，所以提示要同时写到弹窗和登录区（#connection-login-status）。 */
function 会话失效留痕(原因,追加){
 $('dialog-body').innerHTML='<p>'+esc(原因)+'</p><p><b>本次登记结果尚未核实。</b>登录已失效，重新登录后请先刷新房态核对，<b>不要重复登记</b>。</p>'
  +(追加?'<p role="alert" style="color:#b00020;font-weight:600">'+esc(追加)+'</p>':'');
 $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='知道了';$('dialog-confirm').onclick=close;
 const 位=$('connection-login-status');
 if(位){位.textContent='登录已失效；上一次登记结果尚未核实，重新登录后先刷新核对，不要重复登记。';位.setAttribute('data-pending-review','1');}
}

function checkin(id){
 const r=rows.find(x=>x.roomId===id);
 if(!r||!auth||busy)return;
 const identity=auth,body=$('connected-body');let pageAnchor=body?.firstElementChild,dialogAnchor=null;
 const active=()=>$('connected-body')===body&&body?.firstElementChild===pageAnchor&&auth===identity&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor;
 const 现在=new Date();
 const 离=new Date(现在.getTime()+86400000);
 dialog(r.roomNo+' · 入住登记',
  '<p>这是<b>业务登记</b>：只保存当前酒店的入住记录并刷新房态，<b>不制卡、不写门锁、不改变任何卡片权限</b>。</p>'+
  '<label class="db-field">住客称呼<input id="db-guest" maxlength="64" autocomplete="off" placeholder="例如：张先生"></label>'+
  '<label class="db-field">入住时间<input id="db-arrival" type="datetime-local" value="'+本地分钟(现在)+'"></label>'+
  '<label class="db-field">离店时间<input id="db-departure" type="datetime-local" value="'+本地分钟(离).slice(0,11)+'12:00"></label>'+
  '<p class="db-side-note">时间按北京时间（UTC+8）提交并保存为带时区的 ISO 时间；离店必须晚于入住。</p>'+
  '<p id="db-ci-status" role="status"></p>',
  '保存入住登记',async()=>{
   if(busy||!active())return;
   const 客=($('db-guest').value||'').trim();
   const 到=提交时间($('db-arrival').value),走=提交时间($('db-departure').value);
   const 到分钟=解析分钟($('db-arrival').value),走分钟=解析分钟($('db-departure').value);
   const 原版本=r.revision;
   if(!客){$('db-ci-status').textContent='请填写住客称呼。';return;}
   if(到分钟===null||走分钟===null){$('db-ci-status').textContent='请填写有效的入住和离店时间（年-月-日 时:分）。';return;}
   if(走分钟<=到分钟){$('db-ci-status').textContent='离店时间必须晚于入住时间。';return;}
   if(!Number.isSafeInteger(原版本)||原版本<0){$('db-ci-status').textContent='当前房态缺少有效版本号，请先刷新房态再登记。';return;}
   const busyOwner=Object.freeze({operation:'checkin'});busy=busyOwner;$('dialog-confirm').disabled=true;$('dialog-cancel').disabled=true;$('dialog-close').disabled=true;
   if(roomReviewPending.has(id)){busy=false;解锁对话();$('dialog-confirm').disabled=true;return;}
   roomReviewPending.add(id);
   if(发卡?.roomId===id&&发卡.房锁证据&&!发卡.证据已提交){
    发卡.房锁证据=null;
    发卡.提示='业务待核对，原预览已失效。';
    绘制发卡();
   }
   let saved=false;
   try{
    const 回执=await api('/api/hotels/'+identity.hotelId+'/frontdesk/transition',
     {roomId:r.roomId,revision:原版本,action:'checkin',confirmed:true,stay:{guestLabel:客,arrival:到,departure:走}});
    if(busy!==busyOwner||!active())return;
    if(!回执||typeof 回执.eventId!=='string'||!回执.eventId.trim())throw Error('入住保存回执不完整，请只读刷新核对，不要重复提交。');
    saved=true;const refreshSequence=beginRoomRefresh();
    let data; try{data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');}
    catch(error){
     if(auth!==identity||load.sequence===refreshSequence)throw error;
    }
    if(auth!==identity)return;
    if(load.sequence!==refreshSequence){
     if(busy===busyOwner&&active()){
      $('dialog-body').innerHTML='<p>已收到业务保存回执，请刷新房态核对，勿重复提交。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;
      $('dialog-cancel').hidden=true;
      $('dialog-confirm').textContent='完成';
      $('dialog-confirm').onclick=close;
     }
     return;
    }
    if(busy!==busyOwner||!active())return;
    if(!data||!validRoomRows(data.items))throw Error('入住后台账响应不完整，请只读核对。');
    const 新=data.items.find(x=>x.roomId===id);
    const 新版本=新?新.revision:null;
    /* revision 必须先是安全整数才能比大小：undefined/'abc'/NaN 与数字比较
       既不为 true 也不为 false 的语义陷阱会直接放过「版本没变」的情况。 */
    if(!新||!Number.isSafeInteger(新版本)||新版本<=原版本||新.state!=='occupied'||新.guestLabel!==客||Date.parse(新.arrival)!==到分钟||Date.parse(新.departure)!==走分钟)throw Error('入住读回结果与本次登记不一致，请只读核对，不要重复提交。');
    roomReviewPending.delete(id);rows=data.items;renderRooms();pageAnchor=body.firstElementChild;
    $('dialog-body').innerHTML='<p>入住登记已保存，并从业务台账重新读回：</p><p>房态：'+esc(names[新.state])+' · 住客：'+esc(新.guestLabel)+'<br>入住 '+esc(时刻(新.arrival))+'<br>离店 '+esc(时刻(新.departure))+'</p>'+
     '<p class="db-side-note">业务登记到这里完成：入住记录已经成立。<b>房间的门锁权限没有变化</b>——发卡须本人在场另行明确确认；本次未读写卡，不能据此认定任何卡片已经具备开门权限。</p>'+
     发卡区块();
    /* 目标有效期只取刚读回的库内离店时刻；卡务未接入时这里会如实报 404，不假成功。 */
    发卡={hotelId:auth.hotelId,会话:auth.token,roomId:新.roomId,roomNo:新.roomNo,预期离店:新.departure,预期入住:新.stayId,预期到店:新.arrival,预期版本:新.revision,目标:卡时刻(新.departure),已读:null,待核对:null,结果:new Map(),提示:'',场景:'checkin'};
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
    绘制发卡();
   }catch(e){
    if(busy!==busyOwner||!active())return;
    if(!saved&&e?.只读拒绝入住===true){
     roomReviewPending.delete(id);
     $('dialog-body').innerHTML='<p role="status">'+esc(e.message)+'</p>';
     dialogAnchor=$('dialog-body').firstElementChild;
     $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
     return;
    }
    if(saved){
     $('dialog-body').innerHTML='<p>已收到业务保存回执，房态待核对，请刷新房态，勿重复提交。</p>';
     dialogAnchor=$('dialog-body').firstElementChild;
     $('dialog-cancel').hidden=true;
     $('dialog-confirm').textContent='完成';
     $('dialog-confirm').onclick=close;
     return;
    }
    $('dialog-body').innerHTML='<p>'+esc(e.message)+'</p><p><b>提交结果待核，请联系值班负责人核对原记录。</b>结果不明时请先只读刷新，核对这间房到底有没有产生入住记录。</p>';
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='刷新房态核对';
    $('dialog-confirm').onclick=async()=>{
     if(busy||!active())return;
     const readOwner=Object.freeze({operation:'checkin-read-only'});busy=readOwner;$('dialog-confirm').disabled=true;
     try{
      const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
      if(busy!==readOwner||!active())return;
      if(!data||!validRoomRows(data.items))throw Error('invalid_checkin_readback');
      const matches=data.items.filter(row=>row.roomId===id);
      if(matches.length!==1)throw Error('checkin_target_missing');
      rows=data.items;renderRooms();pageAnchor=body.firstElementChild;
      $('dialog-body').innerHTML='<p>只读核对当前业务房态：'+esc(names[matches[0].state])+'。</p><p>本次入住提交结果仍待结合原业务记录核实；没有重复提交或操作实体卡。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
     }catch(error){if(busy===readOwner&&active()){$('dialog-body').innerHTML='<p>只读核对未取得可信结果，请稍后核对原业务记录；不要重复提交入住。</p>';dialogAnchor=$('dialog-body').firstElementChild;}}
     finally{if(busy===readOwner){if(active())$('dialog-confirm').disabled=false;busy=false;}}
    };
   }finally{if(busy===busyOwner){busy=false;if(active()){$('dialog-confirm').disabled=false;$('dialog-cancel').disabled=false;$('dialog-close').disabled=false;
    /* 上面的发卡区是在 busy=true 时渲染的，按钮会带着 disabled；这里补一次重绘再放行。 */
    if(发卡&&document.getElementById('db-issue-card-body'))绘制发卡();}}}
  });
 dialogAnchor=$('dialog-body').firstElementChild;
}

function checkout(id){
 const r=rows.find(x=>x.roomId===id);
 if(!r||!auth||busy)return;
 const identity=auth,body=$('connected-body');let pageAnchor=body?.firstElementChild,dialogAnchor=null;
 const active=()=>$('connected-body')===body&&body?.firstElementChild===pageAnchor&&auth===identity&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor;
 dialog(r.roomNo+' · 退房登记',
  '<p>这是<b>业务退房登记</b>：只结束当前房间的这条入住记录，房态随即转为待清洁。</p>'+
  '<p class="db-side-note"><b>不等于实体卡退卡或挂失</b>：这次只结束业务入住记录。实体卡处理须本人在场另行明确确认；本次登记不读取或清除卡片，两者互不代替。</p>'+
  '<p>当前入住：'+esc(r.guestLabel||'未登记称呼')+'<br>离店登记：'+esc(时刻(r.departure))+'</p>',
  '确认退房登记',async()=>{
   if(busy||!active())return;
   const 原版本=r.revision;
   if(!Number.isSafeInteger(原版本)||原版本<0){$('dialog-body').innerHTML='<p>当前房态缺少有效版本号，请先刷新房态再退房。</p>';$('dialog-confirm').textContent='知道了';$('dialog-confirm').onclick=close;return;}
   // A truthy owned lease preserves existing if(busy) guards; another operation assigning busy=true owns a different lock.
   const busyOwner=Object.freeze({operation:'checkout'});busy=busyOwner;$('dialog-confirm').disabled=true;$('dialog-cancel').disabled=true;$('dialog-close').disabled=true;
   try{
    const 回执=await api('/api/hotels/'+identity.hotelId+'/frontdesk/transition',
     {roomId:r.roomId,revision:原版本,action:'checkout',confirmed:true});
    if(busy!==busyOwner||!active())return;
    if(!回执||typeof 回执.eventId!=='string'||!回执.eventId.trim())throw Error('退房保存回执不完整，请只读刷新核对，不要重复提交。');
    const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
    if(busy!==busyOwner||!active())return;
    if(!data||!validRoomRows(data.items))throw Error('退房后台账响应不完整，请只读核对。');
    const 新=data.items.find(x=>x.roomId===id);
    const 新版本=新?新.revision:null;
    if(!新||!Number.isSafeInteger(新版本)||新版本<=原版本||新.state!=='dirty'||新.guestLabel!=null)throw Error('退房读回结果与预期不一致，请只读核对，不要重复提交。');
    rows=data.items;renderRooms();pageAnchor=body.firstElementChild;
    $('dialog-body').innerHTML='<p>退房登记已保存，并从业务台账重新读回：房态为 <b>'+esc(names[新.state])+'</b>。</p><p class="db-side-note">卡片没有动：本次没有清除任何卡内权限，不能据此认为客人已开不了门。实体卡处理须本人在场另行明确确认，本次没有操作任何卡片。</p>';
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
   }catch(e){
    if(busy!==busyOwner||!active())return;
    $('dialog-body').innerHTML='<p>'+esc(e.message)+'</p><p><b>没有显示成功，也不会自动重复提交。</b>请先只读刷新，核对这间房是否仍为在住。</p>';
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='刷新房态核对';
    $('dialog-confirm').onclick=async()=>{
     if(busy||!active())return;
     const readOwner=Object.freeze({operation:'checkout-read-only'});busy=readOwner;$('dialog-confirm').disabled=true;
     try{
      const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
      if(busy!==readOwner||!active())return;
      if(!data||!validRoomRows(data.items))throw Error('invalid_checkout_readback');
      const matches=data.items.filter(row=>row.roomId===id);
      if(matches.length!==1)throw Error('checkout_target_missing');
      rows=data.items;renderRooms();pageAnchor=body.firstElementChild;
      $('dialog-body').innerHTML='<p>只读核对当前业务房态：'+esc(names[matches[0].state])+'。</p><p>本次退房提交结果仍待结合原业务记录核实；没有重复提交或操作实体卡。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
     }catch(error){if(busy===readOwner&&active()){$('dialog-body').innerHTML='<p>只读核对未取得可信结果，请稍后核对原业务记录；不要重复提交退房。</p>';dialogAnchor=$('dialog-body').firstElementChild;}}
     finally{if(busy===readOwner){if(active())$('dialog-confirm').disabled=false;busy=false;}}
    };
   }finally{if(busy===busyOwner){if(active()){$('dialog-confirm').disabled=false;$('dialog-cancel').disabled=false;$('dialog-close').disabled=false;}busy=false;}}
  });
 dialogAnchor=$('dialog-body').firstElementChild;
}

/* 在原离店时刻上加一天，保持北京时间的「同一钟点」。
   不用 new Date(t+86400000) 直接加：中国无夏令时，加 24h 恰好同刻，
   但这里走日历加法（+1 天）是为了让「次日同刻」这个语义与代码一致，
   也不会在将来接入其它时区时悄悄错一小时。
   两步都不能省：
     1) 不能用 Date.UTC(y,m,d) —— 它对 0~99 年按 1900+y 处理，0099 年会变成 1999，
        默认值就能把入住延长约 1900 年，而后端 parseStayTime 认可 year>=1，会照收。
        必须用 setUTCFullYear 显式写入完整年份。
     2) 输出年份要补齐四位 —— 直接拼 y 时 100 年会变成 "100-..."，不符合
        YYYY-MM-DDTHH:MM 的形状，解析分钟() 会判非法，默认值等于空的。
   还有一条下界，是实测出来的：tzdata 里 Asia/Shanghai 在 1901 年以前是地方平时
   LMT +08:05:43，不是整 +08:00。那个区间里「Date.parse(墙钟+08:00)」与
   Intl 换算不互逆（0099 年 12:05 回写会变成 12:10），往返校验必然失败。
   这种年份的离店时刻业务上不会出现，所以本页在**前端不自动推算该区间**，
   不生成一个自己都校验不过的值去填进输入框。注意这不是后端限制——后端
   校验并未禁止这类日期，这里只是前端不给建议值。1901 起为整点偏移，全部自洽。 */
function 次日同刻(iso){
 const t=Date.parse(iso);
 if(!Number.isFinite(t))return null;
 const 墙=本地分钟(new Date(t));
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(墙))return null;
 const 日=new Date(0);
 日.setUTCFullYear(Number(墙.slice(0,4)),Number(墙.slice(5,7))-1,Number(墙.slice(8,10)));
 日.setUTCDate(日.getUTCDate()+1);
 const y=日.getUTCFullYear();
 if(y<1901||y>9999)return null;
 return String(y).padStart(4,'0')+'-'+String(日.getUTCMonth()+1).padStart(2,'0')+'-'+String(日.getUTCDate()).padStart(2,'0')+'T'+墙.slice(11);
}

/* ---------- 卡片：查卡 / 快捷退卡 / 逐张续卡 ----------
   三条硬边界写在这里，后面每个入口都遵守：
   1) 房间只能来自「服务器读到的这张卡」+「本账号在该房的权限」，网页不传酒店/串口/MAC/房号；
   2) 只有 state=verified 且审计保存成功才算完成，其余一律不显示成功；
   3) 结果不明（卡可能已被改）禁止自动重写，只给只读核对与跳过。 */
/* 逐张续卡的本轮状态。**必须绑定本次酒店 + 本次登录会话**：
   换个账号或换家酒店登录后，上一轮的「已成功 N 张」和卡号一个都不能带过来，
   否则会把 A 酒店住客的卡号、A 同事的计数显示给 B 人看。 */
let 续卡=null;
/* 本次登录期间「写入结果未核实」的卡号台账（键=酒店+卡号）。
   关掉续住弹窗再打开、或者换张卡再放回来，都不能把这张当作全新卡直接再写一次；
   只有真的做过一次只读核对之后，才允许重新发起，并把责任明确交回人工。
   换酒店 / 换会话一律清空：不把上一家酒店住客的卡号带到下一家。 */
let 待核实卡=new Map();
const 卡键=号=>String(auth?auth.hotelId:'')+':'+String(号);
const 卡路径=()=>'/api/hotels/'+auth.hotelId+'/room-card';
function 续卡有效(){return !!(续卡&&auth&&续卡.hotelId===auth.hotelId&&续卡.会话===auth.token);}
/* 接口时刻带 7 位小数（2026-11-07T04:00:00.0000000Z），预览接口只接受「秒级 + Z/偏移」，
   所以统一归一化；不要用字符串切片。 */
function 卡时刻(iso){const t=Date.parse(iso);if(!Number.isFinite(t))return null;return new Date(t).toISOString().replace(/\.\d+Z$/,'Z');}
function 锁对话(){$('dialog-confirm').disabled=true;$('dialog-cancel').disabled=true;$('dialog-close').disabled=true;}
function 解锁对话(){$('dialog-confirm').disabled=false;$('dialog-cancel').disabled=false;$('dialog-close').disabled=false;}
function 卡状态字(x){
 if(x.state==='verified')return '已确认成功（写入后读回一致，审计已保存）';
 if(x.state==='failed')return '失败，明确未写入，可以重新读取再试';
 if(x.state==='needs_review')return '结果待核对，禁止自动重试';
 return '已跳过（本次不计成功）';
}
/* ---------- 待核实台账：以服务端为准，内存只是显示缓存 ----------
   `待核实卡` 以前只活在本次页面内存里，刷新、重登、换标签页就没了，
   同一张卡会被当成全新卡再写一次。现在记录存在服务端（dbo.card_review），
   每次进房态都重新拉一遍；任何入口读到这张卡都会被服务端拦下，
   直到有人把卡放回读卡器、由服务端读回比对之后才解除。 */
let 待核实项=[];
let 待核实能力={resolve:false,inspectCard:false};
let 待核实覆盖='';
function 可读回核实(){return 待核实能力.resolve===true&&待核实能力.inspectCard===true;}
function 挂待核实面板(){
 const 栏=document.querySelector('.db-board-side');
 if(!栏)return;
 /* 面板已经在了也要**重新拉一遍**：换人登录、退出再登、或者离开房态图再回来，
   内存里的 `待核实卡` 会被清空，而服务端台账还在。以前这里直接 return，
   于是「刷新/重登之后仍从服务端重读」只对第一次挂载成立，其余情况看起来像「没有待核实」。 */
 if(document.getElementById('db-card-review')){刷新待核实();return;}
 const 节=document.createElement('section');
 节.id='db-card-review';
 节.innerHTML='<h2>待核实卡（服务端记录）</h2><div id="db-card-review-body"><p class="db-side-note">正在读取…</p></div>';
 栏.appendChild(节);
 刷新待核实();
}
function 类型字(t){return t==='return'?'退卡':t==='renew'?'续卡':'发卡';}
function 房号字(id){const r=rows.find(x=>x.roomId===id);return r?r.roomNo+'房':'房间 '+String(id);}
function 绘制待核实(项){
 const 体=document.getElementById('db-card-review-body');
 if(!体)return;
 /* 「按操作号查询」永远在：断连/超时之后人手上只剩一个操作号，刷新页面也还能查。
    列表为空时也保留它 —— 「没有待核实记录」不代表别人手里的那个操作号没有记录。 */
 const 查询框='<div style="margin-top:10px;border-top:1px solid #e4e8df;padding-top:8px">'+
  '<label class="db-side-note" for="db-op-id">按操作号查这一笔的真实去向（只读）</label>'+
  '<input id="db-op-id" placeholder="操作号（8-4-4-4-12）" style="width:100%;margin:4px 0" />'+
  '<button class="button secondary" id="db-op-query">查询</button>'+
  '<p id="db-op-result" role="status" class="db-side-note"></p></div>';
 if(!项.length){
  体.innerHTML='<p class="db-side-note">当前查询范围内没有待核实记录；不据此判断厂家卡片或其他发行系统的记录。</p>'+查询框;
 }else{
  体.innerHTML='<p class="db-side-note">下列卡上一次的写入结果不明，已存入服务端台账。核实之前不允许再写这些卡。</p><ul style="padding-left:16px;margin:0">'+
   项.map(x=>'<li style="margin:8px 0"><b>'+esc(x.cardNumber)+'</b> · '+esc(房号字(x.roomId))+' · '+esc(类型字(x.operationType))+
    '<br><span class="db-side-note">操作号 '+esc(x.operationId)+'</span>'+
    (x.createdAt?'<br><span class="db-side-note">记录于 '+esc(时刻(x.createdAt))+'</span>':'')+
    '<br><button class="button secondary" data-db-review-resolve="'+esc(x.reviewId)+'" '+(可读回核实()?'':'disabled title="当前宿主未提供读回核实能力"')+' style="margin-top:4px">'+(可读回核实()?'放回这张卡 · 读回核实':'读回核实尚未接通')+'</button>'+
    ' <button class="button secondary" data-db-op="'+esc(x.operationId)+'" style="margin-top:4px">按操作号查询</button></li>').join('')+'</ul>'+查询框;
  体.querySelectorAll('[data-db-review-resolve]').forEach(b=>b.onclick=()=>核实这张卡(b.dataset.dbReviewResolve));
  体.querySelectorAll('[data-db-op]').forEach(b=>b.onclick=()=>{const i=document.getElementById('db-op-id');if(i)i.value=b.dataset.dbOp;查操作号();});
 }
 const 查=document.getElementById('db-op-query');if(查)查.onclick=查操作号;
 if(待核实覆盖==='local-product-review-only')体.insertAdjacentHTML('afterbegin','<p class="db-side-note">仅本软件待核实台账，不含独立厂家发行历史。当前仅供查询，不能解除写卡拦截。</p>');
}
/* 操作号三态：written 已生效 / not_written 确实没写 / pending 仍未确定。
   服务端只回末四位卡号；本酒店查不到就 known:false，不区分「不存在」与「别人的」。 */
function 查询结论字(回){
 if(!回||!回.known)return '本酒店查不到这个操作号（可能录错，或不属于本酒店）。不要把「查不到」当成「没写」。';
 if(回.source==='local-tongxin-issue-audit')return '本软件已找到这笔同欣发行操作记录（'+房号字(回.roomId)+'）；实体写卡及开门仍未核实。当前不能读回解除，请保留操作号，不要重复发行。';
 if(回.verdict==='written')return '已写入并已确认生效（'+类型字(回.operationType)+' · '+房号字(回.roomId)+' · 卡号末四位 '+String(回.cardTail||'')+'）。不要再重复写卡。';
 if(回.verdict==='not_written')return '确认没有写入（'+类型字(回.operationType)+' · '+房号字(回.roomId)+' · 卡号末四位 '+String(回.cardTail||'')+'）。可以按正常流程重新办理。';
 if(回.verdict==='pending')return '仍未确定（'+类型字(回.operationType)+' · '+房号字(回.roomId)+' · 卡号末四位 '+String(回.cardTail||'')+'）。请把卡放回读卡器做只读核对，不要直接重发。';
 return '服务端给出的结论无法识别（'+esc(String(回.verdict))+'），按「仍未确定」处理。';
}
async function 查操作号(){
 if(!auth)return;
 const 框=document.getElementById('db-op-id'),出=document.getElementById('db-op-result');
 if(!框||!出)return;
 const identity=auth,sequence=(查操作号.sequence||0)+1;查操作号.sequence=sequence;
 const current=()=>auth===identity&&document.getElementById('db-op-id')===框&&document.getElementById('db-op-result')===出&&出.isConnected&&框.value.trim()===号&&查操作号.sequence===sequence;
 const 号=String(框.value||'').trim();
 if(!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(号)){
   出.textContent='请填入完整操作号（8-4-4-4-12 位十六进制）。';return;}
 出.textContent='正在查询…';
 try{
   const 回=await api(卡路径()+'/operation?operationId='+encodeURIComponent(号));
   if(!current())return;
   if(!回||typeof 回.known!=='boolean'||(回.known===true&&回.operationId!==号))throw Error('operation-result-unconfirmed');
   出.textContent=查询结论字(回).replace('请把卡放回读卡器做只读核对','实体核对须本人在场另行明确确认');
 }catch(e){
   if(!current())return;
   出.textContent=e?.已拒绝?'当前查询被拒绝，请核对原员工权限及本酒店操作号；未读取实体卡。':'未取得可信操作记录，结果仍待核实；请手动只读核对，不要重发写卡或再次回收。';
 }
}
/* 管理卡操作对账（按操作号）：接收回收/写卡「结果不明」时服务端回给的操作号，
   只读追问库里这笔的真实收口状态。它**不要求回收入口打开**（路由恒定注册），
   也**绝不重发写卡指令、不触发回收**——这是「结果不明不能自动重试」的前端落地之一。 */
async function 查回收对账(){
 if(!auth)return;
 const 框=document.getElementById('recycle-op-id'),出=document.getElementById('recycle-op-result');
 if(!框||!出)return;
 const identity=auth,sequence=(查回收对账.sequence||0)+1;查回收对账.sequence=sequence;
 const current=()=>auth===identity&&document.getElementById('recycle-op-id')===框&&document.getElementById('recycle-op-result')===出&&出.isConnected&&框.value.trim()===号&&查回收对账.sequence===sequence;
 const 号=String(框.value||'').trim();
 if(!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(号)){
   出.textContent='请填入完整操作号（8-4-4-4-12 位十六进制）。';return;}
 出.textContent='正在查询…';
 try{
  const 回=await api('/api/hotels/'+auth.hotelId+'/manage-cards/reviews/by-operation/'+encodeURIComponent(号));
  if(!current())return;
  if(!回||回.operationId!==号||typeof 回.state!=='string')throw Error('reconcile-result-unconfirmed');
  const certain=(回.state==='resolved'||回.state==='closed')&&(回.outcome==='written'||回.outcome==='not_written');
  出.textContent=certain?'原台账状态：'+(回.state==='resolved'?'已收口':'已关闭')+'；结论：'+(回.outcome==='written'?'已写入生效':'确认未写入')+'。本页仅查询原台账，未读取实体卡。':'结果仍不确定；实体核对须本人在场另行明确确认，不要重发写卡或再次回收。本页未读取实体卡。';
 }catch(e){
  if(!current())return;
  出.textContent=e?.已拒绝?'当前查询被拒绝，请核对本酒店原员工权限及操作号。未执行读写卡。':'未取得可信管理卡对账结果，仍需只读核对；不要重发写卡或再次回收。';
 }
}
function 回收对账结论字(回){
 /* 缺 state（含 null/undefined）即视为「无法识别」：同样要给出「不要重发回收指令」的硬提示，
    不能只回一句中性文案——否则与「其余情况一律提示禁止重发」自相矛盾。 */
 if(!回||typeof 回.state!=='string')
  return '服务端没有给出可识别的结论。结果仍不确定：请做只读核对，<b>不要重发写卡指令、不要再次回收</b>。';
 /* state/outcome 来自服务端响应：用 hasOwn 查表避免命中 Object.prototype 继承属性（constructor/toString 等），
    回退文本一律 esc，避免把未知值当 HTML 解释（防御性转义）。 */
 const 态字典={open:'未收口（仍在待核实）',resolved:'已收口',closed:'已关闭'};
 const 果字典={written:'已写入生效',not_written:'确认未写入',pending:'仍未确定',uncertain:'结果不明'};
 const 态字=Object.hasOwn(态字典,回.state)?态字典[回.state]:esc(回.state);
 const 果字=Object.hasOwn(果字典,回.outcome)?果字典[回.outcome]:esc(String(回.outcome==null?'未给出':回.outcome));
 /* 只有「已收口/已关闭 且 结论明确为 已写入/确认未写入」才算确定；其余（含未知枚举）一律按「仍不确定」处理，
    并明确禁止重发回收指令——避免未知值漏掉「禁止重试」提示。 */
 const 确定=回.state==='resolved'||回.state==='closed';
 const 明确=回.outcome==='written'||回.outcome==='not_written';
 let s='这笔操作号：状态 '+态字+'；结论 '+果字+'。';
 if(回.reason)s+=' 原因：'+esc(String(回.reason))+'。';
 if(回.resolvedAt){try{const t=时刻(回.resolvedAt);if(t!=='未登记')s+=' 收口时间：'+esc(t)+'。';}catch{}}
 if(!(确定&&明确))
  s+=' 结果仍不确定：请把卡放回读卡器做只读核对，<b>不要重发写卡指令、不要再次回收</b>。';
 return s;
}
async function 刷新待核实(){
 const 体=document.getElementById('db-card-review-body');
 if(!auth||!体)return;
 const identity=auth,sequence=(刷新待核实.sequence||0)+1;刷新待核实.sequence=sequence;
 const current=()=>auth===identity&&document.getElementById('db-card-review-body')===体&&体.isConnected&&刷新待核实.sequence===sequence;
 try{
  const 回=await api(卡路径()+'/reviews');
  if(!current())return;
  if(!回||!Array.isArray(回.items))throw Error('待核实台账响应不完整，不能认定没有待核实记录。');
  const raw=回.capabilities,coverage=typeof 回.coverage==='string'?回.coverage:'';
  const validCapabilities=raw&&typeof raw==='object'&&!Array.isArray(raw)&&typeof raw.resolve==='boolean'&&typeof raw.inspectCard==='boolean';
  const capabilities=Object.freeze({resolve:coverage!=='local-product-review-only'&&validCapabilities===true&&raw.resolve===true,inspectCard:coverage!=='local-product-review-only'&&validCapabilities===true&&raw.inspectCard===true});
  const ids=new Set(),operations=new Set();
  const items=回.items.map(x=>{
   if(!x||typeof x!=='object'||typeof x.cardNumber!=='string'||!x.cardNumber.trim()||typeof x.reviewId!=='string'||!x.reviewId.trim()||typeof x.operationId!=='string'||!x.operationId.trim()||!['issue','renew','return','manage'].includes(x.operationType)||!Number.isSafeInteger(x.roomId)||x.roomId<=0||ids.has(x.reviewId)||operations.has(x.operationId)||(x.createdAt!=null&&(typeof x.createdAt!=='string'||!Number.isFinite(Date.parse(x.createdAt)))))throw Error('待核实记录字段不完整或重复，未替换原台账。');
   ids.add(x.reviewId);operations.add(x.operationId);
   return Object.freeze({reviewId:x.reviewId,operationId:x.operationId,operationType:x.operationType,roomId:x.roomId,cardNumber:x.cardNumber,createdAt:x.createdAt??null,expectedExpiresSeconds:x.expectedExpiresSeconds,previousExpiresSeconds:x.previousExpiresSeconds,reason:x.reason});
  });
  const map=new Map();
  for(const x of items){const key=卡键(x.cardNumber),previous=map.get(key);if(previous){previous.未决笔数++;previous.操作号='';previous.多笔未决=true;}else map.set(key,{操作号:x.operationId,类型:x.operationType,房间:x.roomId,未决笔数:1,多笔未决:false});}
  const conservative=items.some(x=>x.operationType==='manage')||[...map.values()].some(x=>x.多笔未决);
  待核实能力=conservative?{resolve:false,inspectCard:false}:capabilities;待核实覆盖=coverage;待核实项=items;待核实卡=map;
  绘制待核实(待核实项);
  if(conservative){体.insertAdjacentHTML('afterbegin','<p class="db-side-note">含管理卡或同卡多笔未决，当前仅供查询。处理单笔不代表整张卡解除；须重新只读刷新全部未决记录，实体操作仍关闭。</p>');}
 }catch(e){
  if(!current())return;
  待核实能力={resolve:false,inspectCard:false};
  /* 台账读不到时**不能**显示「没有待核实」：那会让人以为可以放心写卡。 */
  体.innerHTML='<p role="alert" style="color:#b00020;font-weight:600;margin:0">待核实记录读取失败，无法确认这张卡有没有未交代的写入，请先不要写卡。</p><p class="db-side-note">'+esc(e.message)+'</p>';
 }
}
async function 核实这张卡(reviewId){
 if(!auth||busy)return;
 if(!可读回核实())return;
 const 项=待核实项.find(x=>x&&x.reviewId===reviewId)||null;
 dialog('核实这张卡',
  '<p>请把卡号 <b>'+esc(项?项.cardNumber:'（见右侧列表）')+'</b> 的那张卡放回读卡器。</p>'+
  '<p class="db-side-note">结论由服务端读回卡内实际内容后判定：读回与目标一致才算「上次写入已生效」，读回仍是旧内容才算「未生效」。本页不能替你声明结果，也不能只勾选一下就算核实。</p>'+
  '<p id="db-review-status" role="status"></p>',
  '开始读回核实',async()=>{
   if(busy)return;
   busy=true;锁对话();$('db-review-status').textContent='正在读回卡片并比对…';
   try{
    const 回=await api(卡路径()+'/reviews/'+encodeURIComponent(reviewId)+'/resolve',{confirm:true});
    if(!项||!回||回.reviewId!==reviewId||回.cardNumber!==项.cardNumber||!['written','not_written'].includes(回.outcome))throw Error('核实响应不完整或不匹配，不能确认记录是否解除。');
    const 结论=回.outcome==='written'?'上次写入已生效（读回与目标内容一致）':'上次写入未生效（读回仍是旧内容）';
    dialog('核实完成','<p>核实结论：<b>'+esc(结论)+'</b></p><p>'+esc(回&&回.roomNo?回.roomNo+'房':'')+' · 卡号 '+esc(回&&回.cardNumber?回.cardNumber:'')+'</p>'+
     '<p class="db-side-note">这条记录已解除。可以按正常流程重新办理；写卡前服务端仍会重新读库核对在住记录。审计已记录本次核实结论。','关闭',close);
    $('dialog-cancel').hidden=true;
   }catch(e){
    if(!auth){会话失效留痕(e.message);return;}
    if(e&&e.已拒绝){
     dialog('核实未完成','<p>'+esc(e.message)+'</p><p class="db-side-note">记录仍保留为「待核实」，卡片没有被改动。请确认放的是同一张卡、账号在该房有对应权限，再试一次。</p>','关闭',close);
    }else{
     dialog('核实结果不明','<p>'+esc(e.message)+'</p><p class="db-side-note">没有拿到服务端确认，这条记录可能仍未解除。请刷新页面看右侧「待核实卡」再决定，不要重复写卡。</p>','关闭',close);
    }
    $('dialog-cancel').hidden=true;
   }finally{busy=false;解锁对话();await 刷新待核实();}
  });
 $('dialog-cancel').textContent='关闭';
}
function 卡片区块(){
 return '<section id="db-renew-card" aria-label="卡片续期" style="margin-top:22px;border-top:1px solid #e4e8df;padding-top:6px">'+
  '<h3>卡片续期（逐张放卡）</h3>'+
  '<p class="db-side-note">卡内新有效期 = <b>库内离店时刻</b>（不是手工填的值，服务端每次重新读库）。目标只认这间房<b>当前在住</b>的记录：'+
  '已退房、没有入住记录、离店已过都会被拒绝，不会写卡。一张卡成功不代表同房其他卡也续好；本次只统计「逐张确认成功」的张数。</p>'+
  '<div id="db-renew-card-body"></div></section>';
}
function 同欣续卡准备核对(回,房){
 const ids=回?.roomIds;
 if(回?.vendor!=='tongxin'||回.mode!=='renew'||回.roomId!==房.roomId||回.preparationOnly!==true||回.executionEnabled!==false||回.physicalCardWrittenVerified!==false||回.physicalDoorOpenedVerified!==false||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(回.operationId||'')||Date.parse(回.expiresAt)!==Date.parse(房.目标)||!Number.isFinite(Date.parse(房.目标))||!Array.isArray(ids)||ids.length<1||ids.length>4||!ids.includes(房.roomId)||new Set(ids).size!==ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<1))throw Error('同欣续卡准备结果未通过核对，未执行续卡。');
 return Object.freeze({operationId:回.operationId,roomIds:Object.freeze([...ids]),expiresAt:回.expiresAt});
}
function 绘制续卡(){
 const 体=document.getElementById('db-renew-card-body');
 if(!体||!续卡)return;
 if(!续卡有效()){
  续卡=null;
  体.innerHTML='<p role="status">登录会话或酒店已经变了，上一轮的逐张结果不再显示、也不计入本房。</p>';
  return;
 }
 if(globalThis.当前卡务厂商==='tongxin'){体.innerHTML='<p>同欣续卡准备 · 目标 '+esc(时刻(续卡.目标))+'</p>'+(续卡.同欣准备?'<p>准备记录 '+esc(续卡.同欣准备.operationId)+'；已核对 '+续卡.同欣准备.roomIds.length+' 个本地房间。准备不代表卡片已改期。</p>':'<p>受信续卡执行宿主尚未启用。</p>')+'<button disabled>续卡执行尚未开放</button><p role="status">'+esc(续卡.提示||'未读取或写入实体卡。')+'</p>';return;}
 const 目标=续卡.目标;
 if(!目标){体.innerHTML='<p role="status">读不到库内离店时刻，无法确定卡内应延长到什么时候，本页不办理续卡。</p>';return;}
 const 成功=[...续卡.结果.values()].filter(x=>x.state==='verified').length;
 const 行=[...续卡.结果.entries()].map(([号,x])=>'<li style="margin:6px 0"><b>'+esc(号)+'</b> · '+esc(卡状态字(x))+'<br><span class="db-side-note">'+esc(x.说明)+'</span></li>').join('');
 const 待核对=!续卡.当前&&续卡.待核对;
 const 核对面=续卡.当前
  ?'<div class="card-read" style="display:block"><div style="display:block"><span>卡号 <b>'+esc(续卡.当前.cardNumber)+'</b> · 房间 '+esc(续卡.当前.roomNo||'')+'<br>卡内有效期 '+esc(续卡.当前.原有效期?时刻(续卡.当前.原有效期):'未读到')+' → <b>新有效期 '+esc(时刻(目标))+'</b></span></div></div>'+
   '<p class="db-side-note">请核对卡号与房间，并把这张卡留在读卡器上不要换卡。</p>'+
   '<button class="button primary" id="db-card-renew-confirm"'+(busy?' disabled':'')+'>确认写入本张卡</button> '+
   '<button class="button secondary" id="db-card-renew-skip"'+(busy?' disabled':'')+'>跳过本张</button>'
  :待核对
   ?'<p role="alert" style="color:#b00020;font-weight:600;margin:8px 0">这张卡上一次的写入请求<b>没有取得可靠回执</b>（操作号 '+esc(待核对.操作号||'—')+'），卡可能已经被写过。核实之前不再提供写入确认。</p>'+
    '<p class="db-side-note">请把这张卡放回读卡器，先用「只读核对」看卡内实际权限；确认清楚后再由人工判断怎么处理，本页不替你重写。</p>'+
    '<button class="button secondary" id="db-card-renew-verify"'+(busy?' disabled':'')+'>只读核对这张卡</button> '+
    '<button class="button secondary" id="db-card-renew-skip"'+(busy?' disabled':'')+'>跳过本张</button>'
   :'<button class="button secondary" id="db-card-renew-read"'+(busy?' disabled':'')+'>放入本房卡片并读取</button>';
 体.innerHTML='<p class="db-side-note">目标：卡内有效期延长到 <b>'+esc(时刻(目标))+'</b>（读库）。本次已确认成功 <b>'+成功+'</b> 张（逐张确认）；没有全量发卡台账，所以不能说「本房所有卡已完成」。</p>'+
  核对面+'<p id="db-card-renew-status" role="status">'+esc(续卡.提示||'')+'</p>'+
  (行?'<ul style="padding-left:18px;margin:10px 0 0">'+行+'</ul>':'');
 const 读=document.getElementById('db-card-renew-read');if(读)读.onclick=续卡读取;
 const 认=document.getElementById('db-card-renew-confirm');if(认)认.onclick=续卡确认;
 const 核=document.getElementById('db-card-renew-verify');if(核)核.onclick=查卡;
 const 跳=document.getElementById('db-card-renew-skip');if(跳)跳.onclick=续卡跳过;
}
async function 续卡读取(){
 if(busy||!续卡)return;
 if(!续卡有效()){续卡=null;return;}
 const 本轮=续卡;                    // 发起这一轮的对象：响应回来时必须仍是它
 const 目标=续卡.目标;
 if(!目标){续卡.提示='读不到库内离店时刻，无法续卡。';绘制续卡();return;}
 busy=true;锁对话();续卡.提示='正在读取卡片…';绘制续卡();
 try{
  /* 这里带的 expiresAt **只是断言**：目标本身由服务端按本房当前在住记录决定，
     客户端给的日期与服务端读库结果不一致就直接拒绝（renew_target_mismatch），
     不会「客户端说什么就写什么」。所以即使房态缓存过期，也写不进错误的有效期。 */
  const 请求=globalThis.当前卡务厂商==='tongxin'?{roomId:续卡.roomId}:{roomId:续卡.roomId,expiresAt:目标};
  const 回=await api(卡路径()+'/renew-preview',请求);
  /* 在途期间换酒店 / 换会话：这一轮已经不是当前办理对象，响应再正确也不能落到新一轮上。
     只放弃本次结果，不动当前状态（避免把上一家的房间/卡号写进下一家）。 */
  if(续卡!==本轮||!续卡有效())return;
  /* 回执逐项核对，缺一项就不给写入按钮：
     操作号、模式、目标时刻、房间、单房普通权限、原有效期，全部要能对上。
     特别注意：**不能拿回执里的 expiresAt 反过来当目标**——那样服务端返回什么就信什么，
     等于把「库内离店时刻」这个唯一依据交给对方随手改。 */
  if(!回||typeof 回!=='object')throw Error('续卡预览回执不完整，未写入任何内容。');
  if(回.vendor==='tongxin'){续卡.同欣准备=同欣续卡准备核对(回,本轮);续卡.当前=null;续卡.待核对=null;续卡.提示='仅完成准备及审计；续卡执行和实体结果尚未验收。';return;}
  if(typeof 回.operationId!=='string'||!回.operationId.trim())throw Error('续卡预览回执缺少操作号，本次不写卡。');
  if(回.mode!=='renew')throw Error('续卡预览回执不是续卡模式（mode='+String(回.mode)+'），本次不写卡。');
  const 卡=回.currentCard;
  if(!卡||typeof 卡.cardNumber!=='string'||!卡.cardNumber.trim())throw Error('卡务返回的卡片信息不完整，按「未识别」处理，未写入任何内容。');
  const 秒级=v=>{const t=Date.parse(v);return Number.isFinite(t)?Math.floor(t/1000):null;};
  const 回执目标=秒级(回.expiresAt),库内目标=秒级(目标);
  if(回执目标===null||回执目标!==库内目标)
   throw Error('续卡预览回执的目标时刻与库内离店时刻不一致，本次不写卡、也不改动目标。');
  if(!Array.isArray(卡.permissions)||卡.permissions.length!==1)
   throw Error('卡务返回的卡片信息不完整，或这张卡不是单房卡，按「未识别」处理，未写入任何内容。');
  const 权=卡.permissions[0]||{};
  if(权.roomId!==续卡.roomId)throw Error('卡内房间与当前办理的房间不一致，已拒绝，本次没有写卡。');
  if(权.allowLockOut!==false)throw Error('卡内权限不是普通单房权限（允许常开或缺标记），已拒绝，本次没有写卡。');
  const 原有效期=秒级(权.expiresAt);
  if(原有效期===null)throw Error('读不出卡内原有效期，无法确认「只延长不缩短」，本次没有写卡。');
  if(原有效期>=库内目标)throw Error('卡内有效期不早于目标离店时刻（会缩短或相同），已拒绝，本次没有写卡。');
  const 已=续卡.结果.get(卡.cardNumber);
  const 旧账=待核实卡.get(卡键(卡.cardNumber));
  if(已&&已.state==='verified'){
   续卡.当前=null;续卡.待核对=null;续卡.提示='这张卡本次已经确认成功，不重复计入。请换下一张卡。';
   return;
  }
  if(旧账||(已&&已.state==='needs_review')){
   /* 同一张未核实的卡再次放上来：只能先只读核对，绝不直接再给一个可点的写入确认。
      这份账跟着「酒店+卡号」走，关掉弹窗重开也照样拦。 */
   续卡.当前=null;续卡.待核对={卡号:卡.cardNumber,操作号:(已&&已.operationId)||旧账?.操作号||''};
   续卡.提示='这张卡上一次的写入结果还没核实，先只读核对，不要重复写入。';
   return;
  }
  const 房间=rows.find(x=>x.roomId===续卡.roomId);
  续卡.当前={operationId:回.operationId,cardNumber:卡.cardNumber,roomNo:房间?房间.roomNo:'',原有效期:卡.permissions[0].expiresAt};
  续卡.待核对=null;
  续卡.提示='';
 }catch(e){
  /* 与正常返回同一口径：这一轮已经不是当前办理对象（换酒店 / 换会话 / 被清空）时，
     失败也不得写进新一轮——否则旧预览的错误会把新一轮的当前卡与待核对状态清掉，
     或者对已清空的 续卡 取属性直接抛异常。 */
  if(续卡!==本轮)return;
  续卡.当前=null;续卡.待核对=null;续卡.提示=e.message;
 }finally{busy=false;解锁对话();绘制续卡();刷新待核实();}
}
function 仅解除本笔未决锁(key,operationId,expected){
 const current=待核实卡.get(key);
 if(!expected||current!==expected||current.操作号!==operationId||current.多笔未决===true||(current.未决笔数!==undefined&&current.未决笔数!==1))return false;
 return 待核实卡.delete(key);
}
function 保守登记本笔未决锁(key,operationId){
 const current=待核实卡.get(key);
 if(!current){待核实卡.set(key,{操作号:operationId,未决笔数:1,多笔未决:false});return;}
 if(current.多笔未决===true||current.操作号!==operationId){待核实卡.set(key,{...current,操作号:'',多笔未决:true,未决笔数:Math.max(2,current.未决笔数||1)});}
}
async function 续卡确认(){
 if(globalThis.当前卡务厂商==='tongxin'||续卡?.同欣准备){if(续卡){续卡.当前=null;续卡.待核对=null;续卡.提示='同欣续卡执行尚未开放，准备记录不能用于写卡。';}return;}
 if(busy||!续卡||!续卡.当前)return;
 if(!续卡有效()){续卡=null;return;}
 const 当=续卡.当前;
 /* 发起这一轮的对象与卡键。响应回来时 auth 可能已经换酒店/换会话：
    此时**不能**用响应时的 auth 计算卡键，否则会把上一家的未核实记录登记到下一家头上。
    所以本轮所有记账都固定用发起时的 本轮 / 本键；当前状态只在 续卡===本轮 时才改。 */
 const 本轮=续卡;
 const 本键=String(本轮.hotelId)+':'+当.cardNumber;
 const 发起未决锁=待核实卡.get(本键);
 const identity=auth,busyOwner=Object.freeze({operation:'续卡确认'});busy=busyOwner;锁对话();续卡.提示='正在写入并读回…';绘制续卡();
 const dialogAnchor=$('dialog-body').firstElementChild;
 const current=()=>auth===identity&&续卡===本轮&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor;
 const retainOriginalUncertainty=()=>{本轮.结果.set(当.cardNumber,{state:'needs_review',operationId:当.operationId,说明:'本次确认后页面或会话已变化，结果未在当前界面验收。请保留操作号另行只读核对，禁止自动重写或回收。'});本轮.提示='原卡务操作结果需重新只读核对，未在新页面认定成功。';};
 try{
  const 回=await api(卡路径()+'/confirm',{operationId:当.operationId,confirmReplace:true});
  if(!current()){retainOriginalUncertainty();return;}
  const 态=回&&回.state,改=回&&回.cardMayBeModified,审=回&&回.auditSaved;
  if(态==='verified'&&审===true){
   本轮.结果.set(当.cardNumber,{state:'verified',说明:'原有效期 '+时刻(当.原有效期)+' → 新有效期 '+时刻(本轮.目标)+'；写入后读回一致，审计已保存（操作号 '+当.operationId+'）。'});
   仅解除本笔未决锁(本键,当.operationId,发起未决锁);
   if(续卡===本轮)续卡.提示='这张卡已确认成功。请换下一张卡。';
  }else if(态==='failed'&&改===false){
   本轮.结果.set(当.cardNumber,{state:'failed',说明:'未写入（'+(回&&回.error?(卡提示(回.error)||回.error):'服务未说明原因')+'）；可重新读取本张再试。'});
   仅解除本笔未决锁(本键,当.operationId,发起未决锁);
   if(续卡===本轮)续卡.提示='本张明确未写入，可以重新读取再试。';
  }else if(态==='verified'&&审!==true){
   本轮.结果.set(当.cardNumber,{state:'needs_review',说明:'写入并读回成功，但审计没有保存成功，不计成功；请只读核对。（操作号 '+当.operationId+'）'+台账说明(回),operationId:当.operationId});
   保守登记本笔未决锁(本键,当.operationId);
   if(续卡===本轮)续卡.提示='审计未保存，本张不按成功处理。';
  }else{
   本轮.结果.set(当.cardNumber,{state:'needs_review',说明:'结果不明（'+(回&&回.error?(卡提示(回.error)||回.error):'写卡后未能确认')+'），卡可能已被修改，禁止自动重试；请只读核对。（操作号 '+当.operationId+'）'+台账说明(回),operationId:当.operationId});
   保守登记本笔未决锁(本键,当.operationId);
   if(续卡===本轮)续卡.提示='结果不明：不要重复写入，请到右侧「待核实卡」读回核实本张。';
  }
  if(续卡===本轮){续卡.当前=null;续卡.待核对=null;}
 }catch(e){
  if(!current()){retainOriginalUncertainty();return;}
  /* 这里**不能**把这张卡从结果表里抹掉：超时 / 断网很可能发生在「卡已经写进去了、
     回执没回来」之后。不留痕，员工就会以为这张没办、换张卡接着办，
     最后谁也说不清哪张改过。所以：先按 needs_review 记账并留下操作号，
     成功数不加；这张卡在核实前不给写入入口。 */
  if(!auth){
   续卡=null;
   会话失效留痕(e.message,'本张卡写入结果未核实（卡号 '+当.cardNumber+'，操作号 '+当.operationId+'）。重新登录后先只读核对这张卡，不要直接重写。');
   return;
  }
  /* 与发卡同一口径：403 是服务端明确拒绝（例如续卡扩展量不足），一定没写卡；5xx/超时才算结果不明。 */
  if(e&&e.已拒绝){
   本轮.结果.set(当.cardNumber,{state:'failed',说明:'明确未写入：'+e.message+' ；处理后重新读取本张即可再试。'});
   仅解除本笔未决锁(本键,当.operationId,发起未决锁);
   if(续卡===本轮){续卡.当前=null;续卡.待核对=null;续卡.提示='服务端拒绝了本次写入，卡没有被写；按提示处理后重新读取。';}
   return;
  }
  本轮.结果.set(当.cardNumber,{state:'needs_review',
   说明:'写入请求没有取得可靠回执（'+e.message+'），卡可能已被修改，结果未核实；禁止直接重写，请只读核对本张卡。目标 '+时刻(本轮.目标)+'，操作号 '+当.operationId+'。',
   operationId:当.operationId});
  保守登记本笔未决锁(本键,当.operationId);
  if(续卡===本轮){续卡.当前=null;续卡.待核对={卡号:当.cardNumber,操作号:当.operationId};续卡.提示='本张写入结果未核实：已记入结果表（操作号 '+当.operationId+'），0 成功，请只读核对。';}
 }finally{if(busy===busyOwner)busy=false;if(current()){解锁对话();绘制续卡();}}
}
function 续卡跳过(){
 if(busy||!续卡)return;
 if(!续卡有效()){续卡=null;return;}
 if(!续卡.当前&&续卡.待核对){
  /* 跳过一张未核实的卡：不改写它的「结果待核对」记录，也不把它算成已跳过（那是虚假的确定）。 */
  const 记=续卡.结果.get(续卡.待核对.卡号);
  续卡.结果.set(续卡.待核对.卡号,{state:'needs_review',
   说明:(记?记.说明:'写入结果未核实。')+' 已跳过本张，记录保留为「结果待核对」；下一张可以继续。',
   operationId:续卡.待核对.操作号});
  续卡.待核对=null;续卡.提示='已跳过这张未核实的卡（记录仍为待核对），下一张可以继续。';
  绘制续卡();return;
 }
 if(!续卡.当前)return;
 续卡.结果.set(续卡.当前.cardNumber,{state:'skipped',说明:'本张跳过：没有写入、不记成功；此前已成功的卡不回滚。'});
 续卡.当前=null;续卡.待核对=null;续卡.提示='已跳过这张卡，下一张可以继续。';
 绘制续卡();
}
async function 查卡(){
 if(!auth||busy)return;
 dialog('快捷查卡','<p role="status">正在读取卡片…请把卡放在读卡器上。</p><p class="db-side-note">只读卡：不写卡、不改变门锁权限。</p>','跳过',close);
 $('dialog-confirm').disabled=true;busy=true;
 try{
  const 回=await api(卡路径()+'/inspect',{});
  const 卡=回&&回.currentCard;
  if(!卡||typeof 卡.cardNumber!=='string'||!卡.cardNumber.trim()||!Array.isArray(卡.permissions))
   throw Error('卡务返回的卡片信息不完整，按「未识别」处理。');
  const 可见=卡.permissions.filter(p=>p&&Number.isSafeInteger(p.roomId)&&typeof p.roomNo==='string'&&p.roomNo.trim());
  const 总数=Number.isSafeInteger(卡.permissionCount)?卡.permissionCount:可见.length;
  const 未显示=Number.isSafeInteger(卡.hiddenPermissionCount)?卡.hiddenPermissionCount:Math.max(0,总数-可见.length);
  const 明细=可见.map(p=>'<li>房间 <b>'+esc(p.roomNo)+'</b> · 卡内有效期 '+esc(p.expiresAt?时刻(p.expiresAt):'未读到')+'</li>').join('');
  /* 只读核对**不再等于解除待核实**：服务端台账还在，写卡入口依旧会被拦。
     要把这条记录正式了结，必须走右侧「待核实卡」的读回核实（服务端读回比对）。
     这里只把服务端带回的记录补进本地缓存，避免页面显示和台账不一致。 */
  if(回.review)待核实卡.set(卡键(卡.cardNumber),{操作号:回.review.operationId,reviewId:回.review.reviewId,类型:回.review.operationType});
  const 旧账=待核实卡.get(卡键(卡.cardNumber));
  dialog('快捷查卡 · 读卡结果',
   '<p>卡号：<b>'+esc(卡.cardNumber)+'</b></p>'+
   (可见.length
     ?'<p>这张卡在本酒店、你权限范围内的房间：</p><ul>'+明细+'</ul>'
     :'<p><b>未识别</b>：这张卡在本酒店没有可显示的房间权限（可能未映射到本酒店，或超出你的权限）。'+
      '本页<b>不猜测卡类型</b>（不写「客人卡/管理卡」），请按发卡记录核对。零房间权限不代表没有挂失名单等功能数据；挂失名单须专用读取核对。</p>')+
   '<p class="db-side-note">卡内共 '+esc(String(总数))+' 项权限，其中 '+esc(String(未显示))+' 项未显示。本次只读，没有写卡。</p>'+
   (旧账?'<p role="alert" style="color:#b00020;font-weight:600">这张卡在服务端有一条<b>待核实</b>记录（操作号 '+esc(旧账.操作号||'—')+'）。只读查看不解锁写入：请到右侧「待核实卡（服务端记录）」点「放回这张卡 · 读回核实」，由服务端读回比对后才会解除。</p>':''),
   '重新读取',查卡);
  $('dialog-cancel').textContent='跳过（关闭）';
 }catch(e){
  if(!auth){会话失效留痕(e.message);return;}
  dialog('快捷查卡 · 未成功','<p>'+esc(e.message)+'</p><p class="db-side-note">本次查卡不会写入卡片。可以重试，或跳过退出。</p>','重试',查卡);
  $('dialog-cancel').textContent='跳过（关闭）';
 }finally{busy=false;$('dialog-confirm').disabled=false;}
}
function 只读核对面板(说明,标题,operationId){
 dialog(标题,'<p>'+说明+'</p><p class="db-side-note">本次操作号 '+esc(operationId)+'。请把这张卡放回读卡器，先只读查看卡内现在还剩什么权限；随后到右侧「待核实卡（服务端记录）」点「放回这张卡 · 读回核实」，由服务端读回比对后才会解除。本页不会替你重写。</p>','只读核对',查卡);
 $('dialog-cancel').textContent='跳过（关闭）';
}
/* 服务端台账没存下时，本地这份记录刷新即失——必须当场说清，不能让人以为已经记好了。 */
const 台账说明=回=>回&&回.reviewSaved===false?' ⚠ 服务端未能保存这条待核实记录（只在本页有效），请立刻通知管理员。':'';
function 退卡核对(r){
 dialog('快捷退卡 · 核对本张卡',
  '<p>卡号 <b>'+esc(r.cardNumber)+'</b><br>房间 <b>'+esc(r.roomNo)+'</b><br>卡内有效期 '+esc(r.expiresAt?时刻(r.expiresAt):'未读到')+'</p>'+
  '<p class="db-side-note">确认后会<b>清除这张卡内的房间权限并读回空卡</b>，不可撤销。只处理这一张单房普通卡：不做退房登记、不改房态。</p>'+
  '<label class="consent"><input type="checkbox" id="db-card-return-consent">已核对卡号与房间，确认退掉这张卡</label>'+
  '<p id="db-card-return-status" role="status"></p>',
  '确认退卡',async()=>{
   if(busy||!$('db-card-return-consent').checked)return;
   busy=true;锁对话();
   try{
    const 回=await api(卡路径()+'/return-current-confirm',{operationId:r.operationId,confirmClear:true});
    const 态=回&&回.state,改=回&&回.cardMayBeModified,审=回&&回.auditSaved;
    if(态==='verified'&&审===true&&改===true){
     dialog('快捷退卡 · 已完成',
      '<p><b>本卡已清除并读回空卡</b></p><p>卡号 '+esc(r.cardNumber)+' · 房间 '+esc(r.roomNo)+'</p>'+
      '<p class="db-side-note">写入后已读回空卡，审计已保存。这只是一张卡；其他卡与房态都没有变化。',
      '关闭',close);
     $('dialog-cancel').hidden=true;
    }else if(态==='verified'&&审!==true){
     只读核对面板('写卡已读回成功，但审计没有保存成功：<b>不按成功处理</b>，也不能自动重写。','结果待核对',r.operationId);
    }else if(态==='failed'&&改===false){
     dialog('快捷退卡 · 未写入','<p>本卡没有被清除（'+(回&&回.error?esc(卡提示(回.error)||回.error):'服务未说明原因')+'）。</p><p class="db-side-note">明确未写入，可以重试；重试会重新读一次卡、再确认一次。</p>','重试',退卡);
     $('dialog-cancel').textContent='跳过（关闭）';
    }else{
     只读核对面板('结果不明（'+(回&&回.error?esc(卡提示(回.error)||回.error):'写卡后未能确认')+'）：卡可能已被修改，<b>禁止自动重试</b>。','结果待核对',r.operationId);
    }
   }catch(e){
    if(!auth){会话失效留痕(e.message);return;}
    dialog('快捷退卡 · 未完成','<p>'+esc(e.message)+'</p><p class="db-side-note">没有显示成功就不算成功：请只读核对这张卡当前还剩什么权限，不要重复退卡。</p>','只读核对',查卡);
    $('dialog-cancel').textContent='跳过（关闭）';
   }finally{busy=false;解锁对话();刷新待核实();}
  });
 $('dialog-confirm').disabled=true;
 $('dialog-cancel').textContent='跳过（关闭）';
 $('db-card-return-consent').onchange=()=>{$('dialog-confirm').disabled=!$('db-card-return-consent').checked;};
}
async function 退卡(){
 if(!auth||busy)return;
 dialog('快捷退卡','<p role="status">正在读取当前卡片…请把客人的卡放在读卡器上。</p><p class="db-side-note">房间由服务器读到的这张卡和你账号在该房的权限确定，不在房态图里选房；网页填的酒店/串口/MAC 一律不作为依据。</p>','跳过',close);
 $('dialog-confirm').disabled=true;busy=true;
 try{
  const 回=await api(卡路径()+'/return-current-preview',{});
  if(!回||typeof 回.operationId!=='string'||!回.operationId||typeof 回.roomNo!=='string'||typeof 回.cardNumber!=='string')
   throw Error('退卡预读回执不完整，不能继续。');
  退卡核对(回);
 }catch(e){
  if(!auth){会话失效留痕(e.message);return;}
  dialog('快捷退卡 · 未成功','<p>'+esc(e.message)+'</p><p class="db-side-note">本次没有清除任何卡内权限。可以重试，或跳过退出。</p>','重试',退卡);
  $('dialog-cancel').textContent='跳过（关闭）';
 }finally{busy=false;}
}
/* ---------- 卡片：房态内客人发卡（入住后同弹窗 / 在住房补办） ----------
   与续卡同一套硬边界，不另造一个更松的副本：
   1) 房号来自本次点击的房间并由服务端授权；卡内有效期只取库内在住记录的离店时刻，网页不传；
   2) 只有 verified 且审计保存成功才算发卡成功，其余一律不显示成功；
   3) 结果不明（卡可能已被改）记入「待核实」账，只给只读核对与跳过，不再给写入入口。 */
let 发卡=null;
function 同欣读卡回执核对(回,now=Date.now()){
 if(回?.state!=='guest-card-read-current'||回.cardType!==undefined&&回.cardType!==3||回.cardNumberOmitted!==true||回.automaticRetry!==false||!Number.isSafeInteger(回.validUntil)||回.validUntil<=now)throw Error('读卡回执未核实');
 return 回.validUntil;
}
function 同欣预览核对(回,房,now=Date.now()){
 const 秒=v=>Math.floor(Date.parse(v)/1000),期限=Date.parse(回?.confirmationDeadline);
 if(回?.vendor!=='tongxin'||回.mode!=='issue'||回.roomId!==房.roomId||回.roomNo!==房.roomNo||
 !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(回.operationId||'')||
 !Number.isFinite(秒(回.expiresAt))||秒(回.expiresAt)!==秒(房.目标)||
 !Number.isFinite(期限)||期限<=now||期限>now+120000||!(回.cardEvidence?.firstIssueContextBound===true||回.cardEvidence?.firstIssueContextBound===false&&回.cardEvidence?.explicitCardReadRequired===true)||
 回.physicalCardWrittenVerified!==false||回.physicalDoorOpenedVerified!==false)throw Error('同欣预览上下文未通过核对，本次不提交。');
  const 房集=回.roomIds===undefined?[回.roomId]:回.roomIds;
 if(JSON.stringify(房集)!==JSON.stringify(同欣所选房间(房.roomId,房.附加房间)))throw Error('预览房间与本次选择不一致，本次不提交。');
 if(!Array.isArray(房集)||房集.length<1||房集.length>4||房集.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(房集).size!==房集.length||!房集.includes(房.roomId))throw Error('同欣预览开锁房间范围异常，本次不提交。');
  const 名单=回.authorizationRooms;
 if((房集.length>1||名单!==undefined)&&(!Array.isArray(名单)||名单.length!==房集.length||名单.some((r,i)=>r?.roomId!==房集[i]||typeof r.roomNo!=='string'||!r.roomNo.trim())))throw Error('多房间授权名称未完整核对，本次不提交。');
 return {vendor:'tongxin',explicitCardReadRequired:回.cardEvidence?.explicitCardReadRequired===true,单房已明确读卡:false,operationId:回.operationId,confirmationDeadline:回.confirmationDeadline,roomIds:Object.freeze([...房集]),authorizationRooms:Array.isArray(名单)?Object.freeze(名单.map(r=>Object.freeze({roomId:r.roomId,roomNo:r.roomNo}))):Object.freeze([{roomId:房.roomId,roomNo:房.roomNo}])};
}
function 同欣确认说明(回,当,房){
 if((当.roomIds||[]).length>1&&JSON.stringify(回?.roomIds)!==JSON.stringify(当.roomIds))return '确认回执开锁房间范围不匹配，结果未核实；不要重复提交。';
 if(回?.vendor!=='tongxin'||回.operationId!==当.operationId||回.roomId!==房.roomId||回.retryAllowed!==false||
 回.physicalCardWrittenVerified!==false||回.physicalDoorOpenedVerified!==false)return '确认回执不完整或不匹配，结果未核实；不要重复提交。';
 if(回.reason==='product-result-audit-unconfirmed-no-retry')return 回.requestNotSent===true&&回.cardMayBeModified===false&&回.businessAccepted!==true?'本次写卡请求未发送，记录待核，请勿重复提交。':'发送结果及记录待核，请勿重复提交。';
 if(回.reason==='issue-card-evidence-expired-not-sent'&&回.requestNotSent===true&&回.cardMayBeModified===false&&回.businessAccepted===false)return '卡片核验已过期，本次请求未发送，请勿重复提交。';
 if(回.reason==='issue-prewrite-scope-unverified-not-sent'&&回.requestNotSent===true&&回.cardMayBeModified===false&&回.businessAccepted!==true){
  if(['authorization-list-missing','explicit-empty-list-observed-completeness-unverified'].includes(回.scopeObservation))
   return '授权列表缺失或完整性未核实，不能据此认定白卡。本次请求未发送，请勿重复提交。';
  return '当前版本未开放写卡，本次请求未发送，请勿重复提交。';
 }
 if(回.businessAccepted===true)return '厂家业务已受理；实体写卡及开门尚未核实，不计成功，不要重复提交。';
 if(回.requestNotSent===true&&回.cardMayBeModified===false)return '宿主明确未发送本次请求；请先处理阻碍，本页面不自动重试。';
 return '本次请求未取得可验证的实体结果；可能已影响卡片，不要重复提交。';
}
function 同欣所选房间(主房,附加=[]){
 const ids=[主房,...附加];
 if(!Number.isSafeInteger(主房)||主房<1||!Array.isArray(附加)||ids.length>4||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length)throw Error('请选择最多3个附加房间，加上入住房间合计最多4个。');
 return Object.freeze(ids);
}
function 同欣单房当前(本轮,身份,体){return !本轮.刷新中&&发卡===本轮&&auth===身份&&发卡有效()&&rows.some(r=>r.roomId===本轮.roomId&&r.roomNo===本轮.roomNo&&r.state==='occupied'&&
 r.stayId===本轮.预期入住&&r.revision===本轮.预期版本&&r.arrival===本轮.预期到店&&r.departure===本轮.预期离店)&&document.getElementById('db-issue-card-body')===体&&体?.isConnected!==false;}
function 同欣客卡状态摘要(回,房,号){
 if(回?.operationId?.toLowerCase()!==号.toLowerCase())throw Error('操作号回执不匹配');
 if(回.known===false)return {text:'未找到本次操作的可信记录，业务及实卡结果均未知。',stage:'timeout-unknown',safeReason:'result-unknown'};
 if(回.known!==true||回.roomId!==房||回.source!=='local-tongxin-issue-audit'||回.verdict!=='pending'||回.physicalCardWrittenVerified!==false||回.physicalDoorOpenedVerified!==false||回.retryAllowed!==false)throw Error('客卡状态回执未核实');
 if(回.operationType!=='issue'||回.state!=='pending'||回.outcome!==null)throw Error('客卡操作类型或状态不符');
 const allowedReasons=new Map([['not-sent',["product-issue-audit-unavailable-not-sent","context-changed-not-sent","issue-audit-unavailable-not-sent","issue-context-ended-not-sent","issue-plan-unavailable-not-sent","issue-plan-blocked-not-sent","issue-card-evidence-expired-not-sent","issue-private-data-unavailable-not-sent","issue-prewrite-scope-unverified-not-sent"]],['vendor-rejected',['issue-vendor-rejected-no-retry']],['business-accepted',['issue-business-accepted']],['unknown',['physical-result-unverified','tongxin_result_unconfirmed_no_retry']]])
 if(!allowedReasons.get(回.businessOutcome)?.includes(回.reason))throw Error('客卡结果与原因不符');
 const mapping={
  'not-sent':[回.reason==='issue-card-evidence-expired-not-sent'?'卡片核验已过期，本次请求未发送。请保留操作号，勿重复提交。':回.reason==='issue-prewrite-scope-unverified-not-sent'?'写前完整授权范围证据不足，本次未发送。请保留原卡和操作号，由技术人员先核对本次读卡回执和接口调试记录；不重发、不取消或释放。':'宿主记录明确未发送；请查看阻碍。本次查询不重发、不取消或释放卡片。','confirmed-unsent','unsent-confirmed'],
  'vendor-rejected':['厂家未接受本次请求；仅保留已知拒绝分类，不自动重试。','vendor-rejected','vendor-known-rejection'],
  'business-accepted':['厂家业务已受理；实体写卡与门锁开门均未核实，暂不交卡。','accepted-physical-unknown','physical-unverified'],
  'unknown':['本次结果未知，请保留原卡并查记录，不要重复发行。','timeout-unknown','result-unknown']
 };
 const row=typeof 回.businessOutcome==='string'&&Object.hasOwn(mapping,回.businessOutcome)?mapping[回.businessOutcome]:null;if(!row||回.businessAccepted!==(回.businessOutcome==='business-accepted')||回.requestNotSent!==(回.businessOutcome==='not-sent')||回.cardMayBeModified!==(回.businessOutcome!=='not-sent'))throw Error('客卡业务状态字段冲突');
 return {text:row[0]+' 实体写卡未核实；门锁开门未核实。',stage:row[1],safeReason:row[2]};
}
const 同欣客卡指导监听=new WeakMap();
function 同欣客卡本地指导挂载(体,本轮,身份,输入){
 const previous=同欣客卡指导监听.get(体);if(previous)体.removeEventListener('tongxin-guest-guidance-context',previous);
 const 输出=体.querySelector('#db-guest-local-guidance');if(!输出){同欣客卡指导监听.delete(体);return;}
 输出.textContent='';
 const listener=event=>{
  const c=event.detail,keys=['roomId','opId','revision','stage','safeReason'];
  if(busy||!同欣单房当前(本轮,身份,体)||event.target!==体||!c||Object.getPrototypeOf(c)!==Object.prototype||Reflect.ownKeys(c).length!==5||!keys.every(k=>Object.hasOwn(c,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(c,k),'value'))||c!==本轮.客卡指导上下文||c.roomId!==本轮.roomId||c.opId!==输入.value.trim()||c.opId!==本轮.客卡查询号||!Number.isSafeInteger(c.revision)||c.revision!==本轮.客卡查询revision)return;
  const rules={
   'confirmed-unsent':['unsent-confirmed','本次请求明确未发送。请核对软件显示的阻碍；若为写前完整授权范围证据不足，请保留原卡和操作号，等待厂家确认完整读回合同和受控恢复流程，不能用新卡或空卡勾选绕过。本指导不重新发送、不取消或释放卡片。'],
   'vendor-rejected':['vendor-known-rejection','厂家未接受本次请求。请由授权人员核对已知的脱敏拒绝原因；不要猜测密码，也不要自动重试。'],
   'accepted-physical-unknown':['physical-unverified','厂家业务已受理，实体写卡尚未核实。请暂不交卡，按原流程显式核验本次同卡授权；本指导不读取卡片。'],
   'timeout-unknown':['result-unknown','本次结果仍未知。请保留原卡与操作号并核查本次记录，不要重新写卡或重复发行。']
  };
  if(typeof c.stage!=='string'||!Object.hasOwn(rules,c.stage)||rules[c.stage][0]!==c.safeReason)return;
  输出.textContent='本地规则指导：'+rules[c.stage][1]+' 门锁开门未由此核实。';
 };
 体.addEventListener('tongxin-guest-guidance-context',listener);同欣客卡指导监听.set(体,listener);
}

function 同欣客卡状态挂载(体){
 const 本轮=发卡,身份=auth,输入=体.querySelector('#db-guest-operation-id'),按钮=体.querySelector('#db-guest-operation-query'),指导=体.querySelector('#db-guest-operation-guidance');if(!输入||!按钮)return;同欣客卡本地指导挂载(体,本轮,身份,输入);
 输入.oninput=()=>{if(!同欣单房当前(本轮,身份,体))return;本轮.客卡查询revision=(本轮.客卡查询revision||0)+1;本轮.客卡查询号=输入.value.trim();本轮.客卡查询提示='操作号已变化，请显式查询当前号码。';const 状态=体.querySelector('#db-guest-operation-status');if(状态)状态.textContent=本轮.客卡查询提示;本轮.客卡指导上下文=null;const 指引=体.querySelector('#db-guest-local-guidance');if(指引)指引.textContent='';if(指导)指导.disabled=true;};
 按钮.onclick=async()=>{
  if(busy||!同欣单房当前(本轮,身份,体))return;
  const 号=输入.value.trim();if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(号)){本轮.客卡查询提示='请输入本次客卡操作号UUID。';绘制发卡();return;}
  const revision=(本轮.客卡查询revision||0)+1;本轮.客卡查询revision=revision;本轮.客卡查询号=号;const owner={operation:'客卡操作只查记录'};busy=owner;按钮.disabled=true;本轮.隐藏即时详情=true;const 即时=体.querySelector('#instant-record');if(即时)即时.textContent='待核，请勿重发。';本轮.客卡指导上下文=null;if(指导)指导.disabled=true;本轮.客卡查询提示='正在查询本次操作记录；结果尚未核实，不重发。';const 查询状态=体.querySelector('#db-guest-operation-status');if(查询状态)查询状态.textContent=本轮.客卡查询提示;const 旧指导=体.querySelector('#db-guest-local-guidance');if(旧指导)旧指导.textContent='';
  const current=()=>同欣单房当前(本轮,身份,体)&&本轮.客卡查询revision===revision&&本轮.客卡查询号===号&&输入.value.trim()===号;
  try{
   const 回=await api(卡路径()+'/operation?operationId='+encodeURIComponent(号));if(!current())return;
   const 摘要=同欣客卡状态摘要(回,本轮.roomId,号);本轮.客卡查询提示=摘要.text;
   if(回.known===true&&回.verdict==='pending'&&回.requestNotSent===false&&回.cardMayBeModified===true){
    本轮.同欣已提交=true;
    本轮.客卡查询提示+=' 已查到本房未决记录，本窗口停止新发卡，请先核对原操作。';
   }
   本轮.客卡指导上下文=Object.freeze({roomId:本轮.roomId,opId:号,revision,stage:摘要.stage,safeReason:摘要.safeReason});
  }catch{if(current()){本轮.隐藏即时详情=true;本轮.客卡查询提示='未取得可核实的本次客卡记录；结果仍未知，不重发。';本轮.客卡指导上下文=null;}}
  finally{if(busy===owner)busy=false;if(current())绘制发卡();else if(同欣单房当前(本轮,身份,体))按钮.disabled=false;}
 };
 if(指导)指导.onclick=()=>{
  if(busy||!同欣单房当前(本轮,身份,体)||!本轮.客卡指导上下文||输入.value.trim()!==本轮.客卡指导上下文.opId||本轮.客卡查询revision!==本轮.客卡指导上下文.revision)return;
  // Optional UI-only integration point. No model/operation callback or credential data.
  体.dispatchEvent(new CustomEvent('tongxin-guest-guidance-context',{bubbles:true,detail:本轮.客卡指导上下文}));

 };
}

function 同欣有效期限(v){if(typeof v!=='string')return -Infinity;const t=Date.parse(v);return Number.isFinite(t)?t:-Infinity;}
function 绘制同欣发卡(体){
 if(发卡.房锁证据&&!发卡.证据已提交&&同欣有效期限(发卡.房锁证据.confirmationDeadline)<=Date.now()){
  发卡.房锁证据=null;发卡.确认勾选=null;发卡.提示='准备回执已过期，请重新准备。';
 }
 const 证=发卡.房锁证据,当=发卡.已读,锁定=发卡.同欣已提交===true,过期=当&&同欣有效期限(当.confirmationDeadline)<=Date.now();
 const 读好=当?.单房已明确读卡===true,可读=当?.explicitCardReadRequired===true&&!发卡.同欣读卡已尝试&&!过期&&!锁定;
 体.innerHTML='<p>同欣单房发卡 · 房间 '+esc(发卡.roomNo)+' · 库内离店 '+esc(时刻(发卡.目标))+'</p><p>准备房锁证据 → 明确确认房锁与单房策略 → 本人确认读卡 → 核对预览 → 本人确认写卡 → 查看结果</p>'+
 (锁定?'<p>本轮已提交一次，禁止重复发行。请保留操作号核对结果。</p>':当?
 '<p>操作号 '+esc(当.operationId)+'</p><p>授权房间 '+esc(发卡.roomNo)+'；有效期至 '+esc(时刻(发卡.目标))+'。</p>'+
 (过期?'<p>本次确认已过期，读写入口已关闭。</p>':读好?
 '<p>已取得本次客人卡读取回执；不显示卡号，不据此认定实体写卡成功。请保持同一张卡。</p><label><input type="checkbox" id="db-issue-consent">本人在场，已核对房间与有效期，明确同意本次写卡</label><button id="db-issue-confirm" disabled>确认写入本次客人卡</button>':
 可读?'<p>上下文准备完成，尚未读取卡片。</p><label><input type="checkbox" id="db-issue-read-consent">本人在场，已放好本次客人卡，明确同意读取这张卡</label><button id="db-issue-explicit-read" disabled>确认读取这张客人卡</button>':'<p>未取得有效独立读卡回执，写卡入口保持关闭；本轮不重复读取。</p>'):
 证?'<p>准备操作号 '+esc(证.operationId)+'</p><p>原房间 '+esc(证.roomNo)+'；本地门锁记录编号 '+esc(证.localDeviceId)+'；既有发卡器记录编号 '+esc(证.localIssuerId)+'；单房客人卡有效期至 '+esc(时刻(证.expiresAt))+'。</p><p>请按酒店实际设备记录核实房锁对应；编号不能代替实体核验。此确认不读卡、不写卡、不重新关联设备。</p>'+(证.executionEnabled!==true?'<p>准备完成，当前仅可预览。</p><button disabled>确认房锁与单房策略</button>':!发卡.证据已提交&&同欣有效期限(证.confirmationDeadline)>Date.now()?'<label><input type="checkbox" id="db-evidence-consent">本人已核实上述房锁对应与本次单房客人卡策略</label><button id="db-evidence-confirm" disabled>确认房锁与单房策略</button>':'<p>本次证据确认已提交或过期，不重复提交；读写入口关闭。</p>'):
 '<p>先核对服务端的当前入住、房间授权、既有发卡器绑定与受控宿主。未取得有效准备回执前，读卡和写卡均关闭。</p><button id="db-issue-prepare"'+(busy||发卡.刷新中?' disabled':'')+'>准备本房发卡（不读写卡）</button>')+
 '<section id="instant-record"><p role="status">'+esc(发卡.隐藏即时详情?'查看权限待核，请勿重发。':发卡.提示||'尚未执行读写卡。')+'</p>'+(发卡.隐藏即时详情?[]:[...发卡.结果.entries()]).map(([号,x])=>'<p>操作号 '+esc(号)+'：'+esc(x.说明)+'</p>').join('')+'</section>';
 const 证同=document.getElementById('db-evidence-consent'),证认=document.getElementById('db-evidence-confirm');if(证同&&证认){
  证同.checked=发卡.确认勾选===证;
  证认.disabled=!!busy||!证同.checked||同欣有效期限(证.confirmationDeadline)<=Date.now();
  证同.onchange=event=>{
   if(!event.isTrusted||发卡?.房锁证据!==证||证同!==document.getElementById('db-evidence-consent'))return;
   发卡.确认勾选=证同.checked?证:null;
   证认.disabled=!!busy||!证同.checked||同欣有效期限(证.confirmationDeadline)<=Date.now();
  };
  证认.onclick=()=>{if(发卡?.房锁证据===证&&证同===document.getElementById('db-evidence-consent'))return 同欣单房证据确认();};
 }
 const 准=document.getElementById('db-issue-prepare');if(准)准.onclick=同欣单房准备;
 const 读同=document.getElementById('db-issue-read-consent'),读=document.getElementById('db-issue-explicit-read');if(读同&&读){读同.onchange=()=>{读.disabled=!!busy||!读同.checked||同欣有效期限(当.confirmationDeadline)<=Date.now();};读.onclick=同欣单房明确读卡;}
 const 同=document.getElementById('db-issue-consent'),认=document.getElementById('db-issue-confirm');if(同&&认){同.onchange=()=>{认.disabled=!!busy||!同.checked||同欣有效期限(当.confirmationDeadline)<=Date.now();};认.onclick=发卡确认;}
 同欣结算挂载(体);
 体.insertAdjacentHTML('beforeend','<section aria-label="本房客卡操作记录查询"><h4>查询本次客卡操作记录（不读写卡）</h4><p>请输入原操作号；只查询本房现有记录，不重新发行、不自动核验实体卡。</p><input id="db-guest-operation-id" aria-label="客卡操作号" value="'+esc(发卡.客卡查询号||'')+'"><button id="db-guest-operation-query"'+(busy?' disabled':'')+'>查询操作记录</button><button id="db-guest-operation-guidance"'+(!发卡.客卡指导上下文?' disabled':'')+'>查看当前本地指导</button><p id="db-guest-operation-status" role="status">'+esc(发卡.客卡查询提示||'尚未查询客卡操作记录。')+'</p><p id="db-guest-local-guidance" role="status"></p></section>');
 同欣客卡状态挂载(体);
}
function distinctPreviewRef(ref,id){const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;return typeof ref==='string'&&typeof id==='string'&&uuid.test(ref)&&uuid.test(id)&&ref.toLowerCase()!==id.toLowerCase()}
async function 同欣单房准备(){
 if(发卡&&roomReviewPending.has(发卡.roomId)){发卡.提示='原业务待核对，请核实操作记录。';绘制发卡();return;}
 if(busy||发卡?.刷新中||!发卡有效()||发卡.同欣已提交||globalThis.当前卡务厂商!=='tongxin')return;
 const 本轮=发卡,身份=auth,体=document.getElementById('db-issue-card-body');if(!体||本轮.已读||本轮.房锁证据||本轮.证据已提交)return;
 if(!同欣单房当前(本轮,身份,体)||typeof 本轮.预期入住!=='string'||!本轮.预期入住.trim()){本轮.提示='入住记录缺失或已变化，请刷新房态并重新打开。';绘制发卡();return;}
 const owner={operation:'同欣单房准备'};busy=owner;锁对话();本轮.提示='正在核对本房准备条件，未读取卡片。';绘制发卡();
 try{
  const requestRef=crypto.randomUUID();const 回=await api(卡路径()+'/evidence-preview',{roomId:本轮.roomId,requestRef,expectedStayId:本轮.预期入住,expectedRevision:本轮.预期版本});if(!同欣单房当前(本轮,身份,体))return;
  if(回?.phase==='prepared'&&同欣有效期限(回.expiresAt)!==Date.parse(本轮.预期离店))throw Error('有效期与当前住单不一致，请核对房态。');
  if(回?.requestRef!==requestRef||!distinctPreviewRef(requestRef,回?.operationId)||!distinctPreviewRef(requestRef,回?.previewRef)||回?.phase!=='prepared'||回.roomNo!==本轮.roomNo||!distinctPreviewRef(回.previewRef,回.operationId)||回?.roomId!==本轮.roomId||typeof 回.roomNo!=='string'||!回.roomNo||!Number.isSafeInteger(回.localDeviceId)||回.localDeviceId<1||!Number.isSafeInteger(回.localIssuerId)||回.localIssuerId<1||typeof 回.operationId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(回.operationId)||回.policyKind!=='new-guest-offline-issue'||Date.parse(回.expiresAt)!==Date.parse(本轮.预期离店)||typeof 回.executionEnabled!=='boolean'||回.requiresConfirmation!=='CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY'||!Number.isFinite(同欣有效期限(回.confirmationDeadline))||同欣有效期限(回.confirmationDeadline)<=Date.now())throw Error('未取得可核对房锁证据；可信房锁、既有绑定、租户或会话来源未就绪。');
  if(回.executionEnabled&&(typeof 本轮.预期到店!=='string'||!(Date.parse(本轮.预期到店)<Date.parse(本轮.预期离店))||
     Date.parse(本轮.预期离店)<=Date.now()||同欣有效期限(回.confirmationDeadline)>Date.now()+120000))throw Error('住单起止时间未核实，请刷新房态。');
  本轮.确认勾选=null;本轮.房锁证据={...回};本轮.证据已提交=false;本轮.提示=回.executionEnabled?'准备完成，须由本人另行核对并确认。尚未预约、读卡或写卡。':'准备完成，当前仅可预览。';
 }catch(e){if(同欣单房当前(本轮,身份,体)){本轮.已读=null;本轮.提示=e?.previewHold==='op_not_permitted'?'当前员工没有发卡权限，请联系本店管理员。':e?.previewHold==='trusted_room_policy_sources_unavailable'?'未能核实发卡条件，请检查授权和房间资料。无需放卡。':e?.previewHold==='not_checked_in'?'该房间没有有效住单，请先核对入住和离店时间。未发卡。':e?.previewHold==='query_only_route_disabled'?'当前入口仅支持查询，未进入发卡流程，无需放卡。':e?.previewHold==='tongxin_preview_disabled'?'本机未启用实体发卡，无需放卡。':e?.previewHold==='tongxin_preview_scope_hold'?'当前版本未开放发卡预约，无需放卡或重复登录。':'准备未通过：'+String(e?.message||'未取得可信服务端回执')+' 当前缺少有效准备回执，读写入口关闭。';}}
 finally{if(busy===owner)busy=false;if(同欣单房当前(本轮,身份,体)){解锁对话();绘制发卡();}}
}
async function 同欣单房证据确认(){
 if(busy||!发卡有效()||roomReviewPending.has(发卡.roomId)||发卡.确认勾选!==发卡.房锁证据||!document.getElementById('db-evidence-consent')?.checked)return;
 const 本轮=发卡,身份=auth,体=document.getElementById('db-issue-card-body'),证=本轮.房锁证据;
 if(证?.executionEnabled!==true||!同欣单房当前(本轮,身份,体))return; if(体&&证&&!(typeof 证.previewRef==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(证.previewRef)&&distinctPreviewRef(证.previewRef,证.operationId))){本轮.提示="缺少有效预览引用，未提交。";绘制发卡();return;}if(!体||!证||本轮.证据已提交||本轮.已读||同欣有效期限(证.confirmationDeadline)<=Date.now())return;
 本轮.证据已提交=true;const owner={operation:'同欣证据确认'};busy=owner;锁对话();本轮.提示='正在保存本次明确确认并复核原宿主，尚未读写卡。';绘制发卡();
 try{
  const 回=await api(卡路径()+'/evidence-confirm',{requestRef:证.requestRef,operationId:证.operationId,previewRef:证.previewRef,confirmation:'CONFIRM_ROOM_LOCK_AND_SINGLE_GUEST_POLICY'});if(!同欣单房当前(本轮,身份,体))return;
  if(回?.previewRef!==证.previewRef||回.authorizationRooms?.[0]?.roomNo!==证.roomNo||
     !Array.isArray(回.roomIds)||回.roomIds.length!==1||回.roomIds[0]!==本轮.roomId||
     同欣有效期限(回.expiresAt)!==同欣有效期限(本轮.预期离店)||
     同欣有效期限(回.confirmationDeadline)>同欣有效期限(证.confirmationDeadline))throw Error('预览不一致');
  const 当=同欣预览核对(回,{...本轮,附加房间:[]});
  if(当.operationId!==证.operationId||回.cardEvidence?.explicitCardReadRequired!==true||当.roomIds.length!==1)throw Error('证据确认回执与本操作不一致');
  本轮.已读={...当,explicitCardReadRequired:true,单房已明确读卡:false};同欣建立结算(本轮,当,身份,体);本轮.同欣读卡已尝试=false;本轮.提示='本操作的证据确认及宿主准备回执已核对。下一步须本人单独确认读卡。';
 }catch(e){if(同欣单房当前(本轮,身份,体))本轮.提示=e?.previewHold==='query_only_route_disabled'?'当前入口仅支持查询，未进入发卡流程，无需放卡。':e?.previewHold==='tongxin_preview_disabled'?'本机未启用实体发卡，请勿重复提交。':e?.previewHold==='tongxin_preview_scope_hold'?'当前版本未开放发卡预约，请勿重复提交。':'本次证据确认未取得完整回执；读写入口关闭，不自动重试。请按操作号核查。';}
 finally{if(busy===owner)busy=false;if(同欣单房当前(本轮,身份,体)){解锁对话();绘制发卡();}}
}
async function 同欣单房明确读卡(){
 if(busy||!发卡有效()||!document.getElementById('db-issue-read-consent')?.checked)return;
 const 本轮=发卡,身份=auth,体=document.getElementById('db-issue-card-body'),当=本轮.已读;
 if(!体||!同欣单房当前(本轮,身份,体)||当?.explicitCardReadRequired!==true||本轮.同欣读卡已尝试||本轮.同欣已提交||typeof 当.confirmationDeadline!=='string'||!Number.isFinite(同欣有效期限(当.confirmationDeadline))||同欣有效期限(当.confirmationDeadline)<=Date.now())return;
 本轮.同欣读卡已尝试=true;const owner={operation:'同欣明确读卡'};busy=owner;锁对话();本轮.提示='正在按本次确认读取客人卡，尚未提交写卡。';绘制发卡();
 try{
  const 回=await api(卡路径()+'/read-guest-card',{operationId:当.operationId,confirmation:'READ_CURRENT_GUEST_CARD'});if(!同欣单房当前(本轮,身份,体))return;
  同欣读卡回执核对(回);
  const deadline=Math.min(同欣有效期限(当.confirmationDeadline),回.validUntil);if(!Number.isSafeInteger(deadline)||deadline<=Date.now())throw Error('本次读卡确认已过期');
  本轮.已读={...当,单房已明确读卡:true,confirmationDeadline:new Date(deadline).toISOString()};本轮.提示='读卡回执已核对。请核对本房与有效期，再单独确认写卡。';
 }catch{if(同欣单房当前(本轮,身份,体))本轮.提示='未取得有效读卡回执，写卡入口关闭；不自动重新读卡，也未提交写卡。';}
 finally{if(busy===owner)busy=false;if(同欣单房当前(本轮,身份,体)){解锁对话();绘制发卡();}}
}
async function 同欣发卡确认(当){
 if(busy||!发卡有效()||当!==发卡.已读||当?.单房已明确读卡!==true||!document.getElementById('db-issue-consent')?.checked||(typeof 当.confirmationDeadline!=='string'||!Number.isFinite(同欣有效期限(当.confirmationDeadline))||同欣有效期限(当.confirmationDeadline)<=Date.now())||发卡.同欣已提交)return;
 const 本轮=发卡,身份=auth,体=document.getElementById('db-issue-card-body');if(!体)return;
 if(!同欣单房当前(本轮,身份,体)||!本轮.同欣结算||本轮.同欣结算.expected.operationId!==当.operationId)return;
 const owner={operation:'同欣明确写卡'};let 记录待核=false,明确未发送=false;本轮.同欣已提交=true;本轮.同欣结算.markWriteAttempted();busy=owner;锁对话();本轮.提示='本次写卡请求已提交，等待回执；请勿重复操作。';绘制发卡();
 try{
  const 回=await api(卡路径()+'/confirm',{operationId:当.operationId,confirmReplace:true},undefined,undefined,{roomId:本轮.roomId});
  if(!同欣单房当前(本轮,身份,体))return;
  // Only this operation's coherent, explicit non-dispatch receipt permits cancellation.
  if(回?.vendor!=='tongxin'||回.operationId!==当.operationId||回.roomId!==本轮.roomId||
     !Array.isArray(回.roomIds)||回.roomIds.length!==1||回.roomIds[0]!==本轮.roomId||
     回.retryAllowed!==false||回.automaticRetry===true||回.physicalCardWrittenVerified!==false||
     回.physicalDoorOpenedVerified!==false)throw Error('本次写卡回执不一致');
  记录待核=回.state==='needs_review';
  本轮.提示=同欣确认说明(回,当,本轮);
  if(回.state==='failed'&&回.businessAccepted===false&&回.reason!=='product-result-audit-unconfirmed-no-retry'&&
     回.requestNotSent===true&&回.cardMayBeModified===false){
   明确未发送=true;
   本轮.同欣结算.markExplicitUnsent();
  }
 }catch{if(同欣单房当前(本轮,身份,体))本轮.提示='未取得可靠回执，结果未核实；不要重复提交。';}
 finally{if(busy===owner)busy=false;if(同欣单房当前(本轮,身份,体)){本轮.结果.set(当.operationId,{state:明确未发送&&!记录待核?'failed':'needs_review',operationId:当.operationId,说明:本轮.提示});本轮.已读=null;解锁对话();绘制发卡();}}
}

function 发卡有效(){return !!(发卡&&auth&&发卡.hotelId===auth.hotelId&&发卡.会话===auth.token);}
function 发卡区块(){
 return '<section id="db-issue-card" aria-label="客人卡发卡" style="margin-top:22px;border-top:1px solid #e4e8df;padding-top:6px">'+
  '<h3>客人卡发卡（逐张放卡）</h3>'+
  '<p class="db-side-note">房号 = 本次办理的这间房；卡内有效期 = <b>数据库当前在住记录的离店时刻</b>。'+
  '网页不提供串口、酒店参数或门锁 MAC，也不能指定有效期。</p>'+
  '<div id="db-issue-card-body"></div></section>';
}
/* 原卡摘要：只显示当前账号可见的房间与有效期；看不见的只报条数。
   空卡就说空卡，但只要有看不见的权限就必须同时说明「不是空卡」，不能伪装成空卡。 */
function 发卡原卡摘要(已读){
 const 项=(已读.permissions||[]).map(p=>'房间 <b>'+esc(p.roomNo)+'</b> · 有效期 '+esc(p.expiresAt?时刻(p.expiresAt):'未读到')).join('；');
 const 隐=Number.isSafeInteger(已读.hidden)?已读.hidden:0;
 if(已读.permissionCount===0)return '这张卡目前<b>没有房间权限</b>（空卡，或刚被清过）。';
 return (项?'卡内现有：'+项+'。':'卡内现有的房间权限不在你的可见范围内。')+
  (隐?'另有 <b>'+隐+' 项</b>权限不在你的可见范围，本页不显示明细、也不猜测卡类型；这张卡<b>不是空卡</b>。':'');
}
function 绘制发卡(){
 const 体=document.getElementById('db-issue-card-body');
 if(!体||!发卡)return;
 if(!发卡有效()){
  发卡=null;
  体.innerHTML='<p role="status">登录会话或酒店已经变了，上一轮的发卡结果不再显示、也不计入本房。</p>';
  return;
 }
 const 目标=发卡.目标;
 if(!目标){体.innerHTML='<p role="status">读不到库内离店时刻，无法确定卡内应写到什么时候，本页不办理发卡。</p>';return;}
 if(globalThis.当前卡务厂商==='tongxin'||发卡.已读?.vendor==='tongxin'){绘制同欣发卡(体);return;}
 const 成功=[...发卡.结果.values()].filter(x=>x.state==='verified').length;
 const 行=[...发卡.结果.entries()].map(([号,x])=>'<li style="margin:6px 0"><b>'+esc(号)+'</b> · '+esc(卡状态字(x))+'<br><span class="db-side-note">'+esc(x.说明)+'</span></li>').join('');
 const 待核对=!发卡.已读&&发卡.待核对;
 const 面=发卡.已读
  ?'<div class="card-read" style="display:block"><div style="display:block"><span>卡号 <b>'+esc(发卡.已读.cardNumber)+'</b><br>'+发卡原卡摘要(发卡.已读)+'<br>新发卡：房间 <b>'+esc(发卡.roomNo)+'</b> · 卡内有效期 <b>'+esc(时刻(目标))+'</b></span></div></div>'+
   '<p class="db-side-note"><b>确认后会先清除这张卡原有的全部房间权限，再写入本房权限</b>，不可撤销。请核对卡号，并把这张卡留在读卡器上不要换卡。</p>'+
   '<label class="consent"><input type="checkbox" id="db-issue-consent">已核对卡号，并知悉会清除这张卡原有权限</label>'+
   '<button class="button primary" id="db-issue-confirm" disabled>确认写入本张卡</button> '+
   '<button class="button secondary" id="db-issue-skip"'+(busy?' disabled':'')+'>跳过本张</button>'
  :待核对
   ?'<p role="alert" style="color:#b00020;font-weight:600;margin:8px 0">这张卡上一次的写入请求<b>没有取得可靠回执</b>（操作号 '+esc(待核对.操作号||'—')+'），卡可能已经被写过。核实之前不再提供写入确认。</p>'+
    '<p class="db-side-note">请把这张卡放回读卡器，先用「只读核对」看卡内实际权限；确认清楚后再由人工判断怎么处理，本页不替你重写。</p>'+
    '<button class="button secondary" id="db-issue-verify"'+(busy?' disabled':'')+'>只读核对这张卡</button> '+
    '<button class="button secondary" id="db-issue-skip"'+(busy?' disabled':'')+'>跳过本张</button>'
   :'<button class="button secondary" id="db-issue-read"'+(busy?' disabled':'')+'>放入卡片并读取（准备发卡）</button>';
 体.innerHTML='<p class="db-side-note">写入目标：房间 <b>'+esc(发卡.roomNo)+'</b> · 卡内有效期 <b>'+esc(时刻(目标))+'</b>（读库）。本次已确认成功 <b>'+成功+'</b> 张（逐张确认）；没有全量发卡台账，所以不能说「本房所有卡已完成」。</p>'+
  面+'<p id="db-issue-status" role="status">'+esc(发卡.提示||'')+'</p>'+
  (发卡.场景==='checkin'&&成功===0?'<p class="db-side-note" role="note"><b>入住已登记，但这张卡还没有确认成功</b>：业务入住与发卡是两件事，卡没写好客人就开不了门。可以重试、换一张卡，或稍后从这间房补办。</p>':'')+
  (行?'<ul style="padding-left:18px;margin:10px 0 0">'+行+'</ul>':'');
 const 读=document.getElementById('db-issue-read');if(读)读.onclick=发卡读取;
 const 核=document.getElementById('db-issue-verify');if(核)核.onclick=查卡;
 const 跳=document.getElementById('db-issue-skip');if(跳)跳.onclick=发卡跳过;
 const 同=document.getElementById('db-issue-consent'),认=document.getElementById('db-issue-confirm');
 if(同&&认)同.onchange=()=>{认.disabled=!同.checked||busy;};
 if(认)认.onclick=发卡确认;
}
async function 发卡读取(){
 if(busy||!发卡)return;
 if(!发卡有效()){发卡=null;return;}
 if(!发卡.目标){发卡.提示='读不到库内离店时刻，无法发卡。';绘制发卡();return;}
 const 本轮=发卡,身份=auth,所选=JSON.stringify(本轮.附加房间||[]);
 const 仍本轮=()=>发卡===本轮&&auth===身份&&发卡有效()&&JSON.stringify(本轮.附加房间||[])===所选;
 busy=true;锁对话();发卡.提示='正在读取卡片…';绘制发卡();
 try{
  const 请求={roomId:发卡.roomId};if(globalThis.当前卡务厂商==='tongxin')请求.roomIds=同欣所选房间(发卡.roomId,发卡.附加房间||[]);
  const 回=await api(卡路径()+'/issue-preview',请求);
  if(!仍本轮())return;
  /* 回执逐项核对，缺一项就不给写入按钮。特别注意：**不能拿回执里的 expiresAt 当目标**，
     目标只能来自库内在住记录的离店时刻，否则对方回什么就信什么。 */
  if(!回||typeof 回!=='object')throw Error('发卡预览回执不完整，未写入任何内容。');
  if(回.vendor==='tongxin'){发卡.已读=同欣预览核对(回,发卡);发卡.待核对=null;发卡.提示='仅已准备上下文，未提交发行。';return;}
  if(typeof 回.operationId!=='string'||!回.operationId.trim())throw Error('发卡预览回执缺少操作号，本次不写卡。');
  if(回.mode!=='issue')throw Error('发卡预览回执不是发卡模式（mode='+String(回.mode)+'），本次不写卡。');
  if(回.roomNo!==发卡.roomNo)throw Error('发卡预览回执的房号与本次办理的房间不一致，本次不写卡。');
  const 秒级=v=>{const t=Date.parse(v);return Number.isFinite(t)?Math.floor(t/1000):null;};
  const 回执目标=秒级(回.expiresAt),库内目标=秒级(发卡.目标);
  if(回执目标===null||回执目标!==库内目标)
   throw Error('发卡预览回执的目标时刻与库内离店时刻不一致，本次不写卡、也不改动目标。');
  const 卡=回.currentCard;
  if(!卡||typeof 卡.cardNumber!=='string'||!卡.cardNumber.trim())
   throw Error('卡务返回的卡片信息不完整，按「未识别」处理，未写入任何内容。');
  if(!Number.isSafeInteger(卡.permissionCount)||卡.permissionCount<0||!Array.isArray(卡.permissions))
   throw Error('卡务返回的权限摘要不完整，无法确认这张卡是什么，未写入任何内容。');
  if(卡.permissionCount>1||卡.permissions.length>1)
   throw Error('这张卡里有多项房间权限（多房卡/管理卡/多门卡），客人发卡会覆盖它们，已拒绝，本次没有写卡。请走管理卡流程。');
  /* 单权限也要是「普通客人卡」：看不见/未映射的房间、允许常开、没有有效期的卡一律不写。
     服务端已经拦了，这里再拦一次是为了版本不一致时界面也不给写入按钮。 */
  if(卡.permissionCount===1){
   const 唯=卡.permissions[0],隐=Number.isSafeInteger(卡.hiddenPermissionCount)?卡.hiddenPermissionCount:0;
   if(隐!==0||!唯||!Number.isSafeInteger(唯.roomId)||唯.allowLockOut!==false||!唯.expiresAt)
    throw Error(卡原因.issue_card_unsupported);
  }
  const 已=发卡.结果.get(卡.cardNumber),旧账=待核实卡.get(卡键(卡.cardNumber));
  if(已&&已.state==='verified'){
   发卡.已读=null;发卡.待核对=null;发卡.提示='这张卡本次已经发卡成功，不重复计入。请换下一张卡。';
   return;
  }
  if(旧账||(已&&已.state==='needs_review')){
   /* 同一张未核实的卡再次放上来：只能先只读核对，绝不再给一个可点的写入确认。 */
   发卡.已读=null;发卡.待核对={卡号:卡.cardNumber,操作号:(已&&已.operationId)||旧账?.操作号||''};
   发卡.提示='这张卡上一次的写入结果还没核实，先只读核对，不要重复写入。';
   return;
  }
  发卡.已读={operationId:回.operationId,cardNumber:卡.cardNumber,permissionCount:卡.permissionCount,
   permissions:卡.permissions.filter(p=>p&&Number.isSafeInteger(p.roomId)&&typeof p.roomNo==='string'&&p.roomNo.trim()),
   hidden:Number.isSafeInteger(卡.hiddenPermissionCount)?卡.hiddenPermissionCount:0};
  发卡.待核对=null;发卡.提示='';
 }catch(e){
  if(!仍本轮())return;
  发卡.已读=null;发卡.待核对=null;发卡.提示=e.message;
 }finally{busy=false;if(仍本轮()){解锁对话();绘制发卡();刷新待核实();}}
}
async function 发卡确认(){
 if(busy||!发卡||!发卡.已读)return;
 if(!发卡有效()){发卡=null;return;}
 const 当=发卡.已读;
 if(当.vendor==='tongxin'){await 同欣发卡确认(当);return;}
 const 本轮=发卡;
 const 本键=String(本轮.hotelId)+':'+当.cardNumber,发起未决锁=待核实卡.get(本键);
 const identity=auth,busyOwner=Object.freeze({operation:'发卡确认'});busy=busyOwner;锁对话();发卡.提示='正在写入并读回…';绘制发卡();
 const dialogAnchor=$('dialog-body').firstElementChild;
 const current=()=>auth===identity&&发卡===本轮&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor;
 const retainOriginalUncertainty=()=>{本轮.结果.set(当.cardNumber,{state:'needs_review',operationId:当.operationId,说明:'本次确认后页面或会话已变化，结果未在当前界面验收。请保留操作号另行只读核对，禁止自动重写或回收。'});本轮.提示='原卡务操作结果需重新只读核对，未在新页面认定成功。';};
 try{
  const 回=await api(卡路径()+'/confirm',{operationId:当.operationId,confirmReplace:true});
  if(!current()){retainOriginalUncertainty();return;}
  const 态=回&&回.state,改=回&&回.cardMayBeModified,审=回&&回.auditSaved;
  if(态==='verified'&&审===true){
   本轮.结果.set(当.cardNumber,{state:'verified',说明:'房间 '+本轮.roomNo+' · 卡内有效期 '+时刻(本轮.目标)+'；写入后读回一致，审计已保存（操作号 '+当.operationId+'）。'});
   仅解除本笔未决锁(本键,当.operationId,发起未决锁);
   本轮.提示='这张卡已发卡成功。可以接着放下一张卡。';
  }else if(态==='failed'&&改===false){
   本轮.结果.set(当.cardNumber,{state:'failed',说明:'未写入（'+(回&&回.error?(卡提示(回.error)||回.error):'服务未说明原因')+'）；可重新读取本张再试。'});
   仅解除本笔未决锁(本键,当.operationId,发起未决锁);
   本轮.提示='本张明确未写入，可以重新读取再试。';
  }else if(态==='verified'&&审!==true){
   本轮.结果.set(当.cardNumber,{state:'needs_review',说明:'写入并读回成功，但审计没有保存成功，不计成功；请只读核对。（操作号 '+当.operationId+'）'+台账说明(回),operationId:当.operationId});
   保守登记本笔未决锁(本键,当.operationId);
   本轮.提示='审计未保存，本张不按成功处理。';
  }else{
   本轮.结果.set(当.cardNumber,{state:'needs_review',说明:'结果不明（'+(回&&回.error?(卡提示(回.error)||回.error):'写卡后未能确认')+'），卡可能已被修改，禁止自动重试；请只读核对。（操作号 '+当.operationId+'）'+台账说明(回),operationId:当.operationId});
   保守登记本笔未决锁(本键,当.operationId);
   本轮.提示='结果不明：不要重复写入，请到右侧「待核实卡」读回核实本张。';
  }
  本轮.已读=null;本轮.待核对=null;
 }catch(e){
  if(!current()){retainOriginalUncertainty();return;}
  if(!auth){
   发卡=null;
   会话失效留痕(e.message,'本张卡写入结果未核实（卡号 '+当.cardNumber+'，操作号 '+当.operationId+'）。重新登录后先只读核对这张卡，不要直接重写。');
   return;
  }
  /* 服务端 403 明确拒绝（例如预览后已退房 stay_changed）：这次一定没写卡。
     不能把它记成「结果未核实」，否则员工会去核对一张其实没动过的卡，还可能永远重试不了。 */
  if(e&&e.已拒绝&&发卡){
   本轮.结果.set(当.cardNumber,{state:'failed',说明:'明确未写入：'+e.message+' ；处理后重新读取本张即可再试。'});
   仅解除本笔未决锁(本键,当.operationId,发起未决锁);
   本轮.已读=null;本轮.待核对=null;
   本轮.提示='服务端拒绝了本次写入，卡没有被写；按提示处理后重新读取。';
   return;
  }
  if(发卡){
   本轮.结果.set(当.cardNumber,{state:'needs_review',
    说明:'写入请求没有取得可靠回执（'+e.message+'），卡可能已被修改，结果未核实；禁止直接重写，请只读核对本张卡。目标 '+时刻(本轮.目标)+'，操作号 '+当.operationId+'。',
    operationId:当.operationId});
   保守登记本笔未决锁(本键,当.operationId);
   本轮.已读=null;本轮.待核对={卡号:当.cardNumber,操作号:当.operationId};
   本轮.提示='本张写入结果未核实：已记入结果表（操作号 '+当.operationId+'），0 成功，请只读核对。';
  }
 }finally{if(busy===busyOwner)busy=false;if(current()){解锁对话();绘制发卡();}}
}
function 发卡跳过(){
 if(busy||!发卡)return;
 if(!发卡有效()){发卡=null;return;}
 if(!发卡.已读&&发卡.待核对){
  const 记=发卡.结果.get(发卡.待核对.卡号);
  发卡.结果.set(发卡.待核对.卡号,{state:'needs_review',
   说明:(记?记.说明:'写入结果未核实。')+' 已跳过本张，记录保留为「结果待核对」；下一张可以继续。',
   operationId:发卡.待核对.操作号});
  发卡.待核对=null;发卡.提示='已跳过这张未核实的卡（记录仍为待核对），下一张可以继续。';
  绘制发卡();return;
 }
 if(!发卡.已读)return;
 发卡.结果.set(发卡.已读.cardNumber,{state:'skipped',说明:'本张跳过：没有写入、不记成功；此前已成功的卡不回滚。'});
 发卡.已读=null;发卡.待核对=null;发卡.提示='已跳过这张卡，下一张可以继续。';
 绘制发卡();
}
function 打开发卡(id){
 const r=rows.find(x=>x.roomId===id);
 if(!r||busy)return;
 if(r.state!=='occupied'||!Number.isFinite(Date.parse(r.departure))){
  dialog(r.roomNo+' · 客人卡发卡',
   '<p>这间房当前不是「在住且登记了离店时刻」，<b>不能发客人卡</b>。</p>'+
   '<p class="db-side-note">发卡的房间和卡内有效期都必须来自库内在住记录：没入住就没有离店时刻可写，登记不完整也不能靠猜。请先完成入住登记，或核对这间房的住客资料。</p>',
   '知道了',close);
  $('dialog-cancel').hidden=true;return;
 }
 发卡={hotelId:auth.hotelId,会话:auth.token,roomId:r.roomId,roomNo:r.roomNo,预期离店:r.departure,预期入住:r.stayId,预期到店:r.arrival,预期版本:r.revision,目标:卡时刻(r.departure),已读:null,待核对:null,结果:new Map(),提示:'',场景:'room'};
 dialog(r.roomNo+' · 客人卡发卡',
  '<p>这是<b>补办客人卡</b>：给已经在住的这间房重新写入一张卡。房号与卡内有效期都取自<b>数据库当前在住记录</b>（离店 '+esc(时刻(r.departure))+'）。</p>'+
  '<p class="db-side-note">不改入住记录、不改房态；也<b>不代表客人的旧卡已经失效</b>——旧卡要单独用右侧「退卡」清除。</p>'+
  发卡区块(),
  '关闭',close);
 绘制发卡();
}
/* ---------- 换房：只改业务状态，卡片是另外两步 ----------
   三条写进界面的硬边界（都是现场真会踩的）：
   1) 换房**不会**让原卡失效，也**不会**给新房间做卡。原卡要另行「退卡」，新卡要另行「发卡」；
   2) 卡片操作失败**不回滚**换房 —— 业务上客人已经换到新房间了，悄悄回滚会让房态和现场对不上；
   3) 目标房必须是「空且净」：脏房不能直接住人，清洁是独立动作，不在这里顺手改。
   目标房的 revision 也要一起提交：只校验原房，会让「目标房刚被别人入住」漏过去。 */
function 换房资料读回一致(原房,新房,预览){
 const 同时刻=(a,b)=>Number.isFinite(Date.parse(a))&&Number.isFinite(Date.parse(b))&&Date.parse(a)===Date.parse(b);
 return !!原房&&原房.state==='dirty'&&原房.guestLabel==null&&!!新房&&新房.state==='occupied'&&!!预览
  &&新房.guestLabel===预览.guestLabel&&同时刻(新房.arrival,预览.arrival)&&同时刻(新房.departure,预览.departure);
}
function 换房(id){
 const r=rows.find(x=>x.roomId===id);
 if(!r||!auth||busy)return;
 const identity=auth,body=$('connected-body');let pageAnchor=body?.firstElementChild,dialogAnchor=null;
 const active=()=>$('connected-body')===body&&body?.firstElementChild===pageAnchor&&auth===identity&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor;
 let previewPlan=null,previewSequence=0,planAuth=null,planHotelId=null;
 const 可选=rows.filter(x=>x.roomId!==id&&x.state==='available');
 dialog(r.roomNo+' · 换房（业务登记）',
  '<p>把<b>同一条入住记录</b>从 '+esc(r.roomNo)+' 移到另一间空净房：住客、到达时间、离店时刻都不变，原房转为待清洁。</p>'+
  (可选.length
   ?'<label>换到哪一间<select id="db-move-target" style="display:block;width:100%;padding:10px;font:inherit">'+
     '<option value="">请选择空净房</option>'+可选.map(x=>'<option value="'+x.roomId+'">'+esc(x.roomNo)+'</option>').join('')+'</select></label>'
   :'<p role="alert" style="color:#b00020;font-weight:600">现在没有可用的空净房。先把目标房间清洁确认，再回来换房。</p>')+
  '<p class="db-side-note"><b>这次不动卡片。</b>换完以后：原卡权限处理与新房发卡须本人在场另行明确确认，本次不读写卡。'+
  '卡片没办成<b>也不会</b>把换房退回去——业务上客人已经搬了，回滚只会让房态和现场对不上。</p>'+
  '<p id="db-move-status" role="status"></p>',
  '确认换房',async()=>{
   if(busy||!active())return;
   if(auth!==planAuth||auth?.hotelId!==planHotelId){previewPlan=null;planAuth=null;planHotelId=null;$('dialog-confirm').disabled=true;$('db-move-status').textContent='登录身份已变化，请重新选择目标房并读取客人资料。';return;}
   const 选=document.getElementById('db-move-target');
   const 目标Id=选?Number(选.value):0;
   if(!Number.isSafeInteger(目标Id)||目标Id<=0){$('db-move-status').textContent='请先选择要换到的房间。';return;}
   const 目标=rows.find(x=>x.roomId===目标Id);
   if(!目标){$('db-move-status').textContent='目标房间已不在当前房态里，请刷新后重试。';return;}
   if(!previewPlan||previewPlan.targetRoomId!==目标Id||previewPlan.revision!==r.revision||previewPlan.targetRevision!==目标.revision){$('db-move-status').textContent='请先读取目标房间和原客人资料。';return;}
   if(!Number.isSafeInteger(r.revision)||r.revision<0||!Number.isSafeInteger(目标.revision)||目标.revision<0){
    $('db-move-status').textContent='当前房态缺少有效版本号，请先刷新房态再换房。';return;}
   const busyOwner=Object.freeze({operation:'change-room'});busy=busyOwner;const owns=()=>active()&&busy===busyOwner;$('dialog-confirm').disabled=true;$('dialog-cancel').disabled=true;$('dialog-close').disabled=true;
   $('db-move-status').textContent='正在保存换房…';
   const 原版本=r.revision,目标版本=目标.revision,submittedPlan=Object.freeze({...previewPlan});
   try{
    const 回执=await api('/api/hotels/'+auth.hotelId+'/frontdesk/change-room',
     {roomId:r.roomId,revision:原版本,targetRoomId:目标Id,targetRevision:目标版本,confirmed:true});
    if(!owns())return;
    if(!回执||typeof 回执.eventId!=='string'||!回执.eventId.trim())throw Error('换房回执不完整，请只读刷新核对，不要重复提交。');
    const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
    if(!owns())return;
    if(!data||!validRoomRows(data.items))throw Error('换房后台账响应不完整，请只读核对。');
    const 原房现在=data.items.find(x=>x.roomId===id),新房现在=data.items.find(x=>x.roomId===目标Id);
    /* 读回核对：原房必须是待清洁且无在住，目标房必须是在住 —— 只看回执不算数。 */
    if(!换房资料读回一致(原房现在,新房现在,submittedPlan)||原房现在.revision!==原版本+1||新房现在.revision!==目标版本+1)
     throw Error('换房读回结果与预期不一致，请只读核对，不要重复提交。');
    rows=data.items;renderRooms();pageAnchor=body.firstElementChild;if(!owns())return;
    $('dialog-body').innerHTML='<p>换房业务已保存，原客人资料和入住、离店时间已读回核对：'+esc(原房现在.roomNo)+' 为 <b>'+esc(names[原房现在.state])+'</b>，'+
      esc(新房现在.roomNo)+' 为 <b>'+esc(names[新房现在.state])+'</b>，离店仍为 '+esc(时刻(新房现在.departure))+'。</p>'+
      '<p class="db-side-note"><b>接下来两件事要分开做</b>：原卡权限处理与新房发卡须本人在场另行明确确认；本次不读写卡。'+
      '原卡权限处置、新卡写入和现场开门均尚未核实，不能把业务登记当作卡务完成。</p>';
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
   }catch(e){
    if(!owns())return;
    $('dialog-body').innerHTML='<p>'+esc(e.message)+'</p><p><b>没有显示成功，也不会自动重复提交。</b>换房要么整体生效、要么整体没生效，请先只读刷新核对两间房的房态。</p>';
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='刷新房态核对';
    $('dialog-confirm').onclick=async()=>{
     if(!active()||busy)return;
     const readOwner=Object.freeze({operation:'change-room-readback'});busy=readOwner;
     const ownsRead=()=>active()&&busy===readOwner;
     $('dialog-confirm').disabled=true;$('dialog-cancel').disabled=true;$('dialog-close').disabled=true;
     try{
      const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
      if(!ownsRead())return;
      if(!data||!validRoomRows(data.items))throw Error('房态响应不完整，请稍后只读核对。');
      const source=data.items.find(x=>x.roomId===id),target=data.items.find(x=>x.roomId===目标Id);
      if(!source||!target)throw Error('两间房未完整读回，请稍后只读核对。');
      rows=data.items;renderRooms();pageAnchor=body.firstElementChild;if(!ownsRead())return;
      $('dialog-body').innerHTML='<p>本次仅只读刷新：'+esc(source.roomNo)+' 为 '+esc(names[source.state]||'状态待核对')+'，'+esc(target.roomNo)+' 为 '+esc(names[target.state]||'状态待核对')+'。</p><p>上次写入回执未确认；未重复换房、未读写卡。请结合这两间房的当前台账人工核对，不能把本次刷新当成上次提交成功回执。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;
      $('dialog-confirm').textContent='关闭';$('dialog-confirm').onclick=close;
     }catch(err){if(ownsRead()){
      $('dialog-body').innerHTML='<p>'+esc(err.message)+'</p><p>只读核对未完成；不会重复换房，请稍后再次只读刷新。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;
     }}finally{const stillOwns=busy===readOwner;if(stillOwns)busy=false;if(stillOwns&&active()){$('dialog-confirm').disabled=false;$('dialog-cancel').disabled=false;$('dialog-close').disabled=false;}}
    };
   }finally{const stillOwns=busy===busyOwner;if(stillOwns)busy=false;if(stillOwns&&active()){$('dialog-confirm').disabled=false;$('dialog-cancel').disabled=false;$('dialog-close').disabled=false;}}
  });
 dialogAnchor=$('dialog-body').firstElementChild;
 const targetSelect=$('db-move-target'),statusNode=$('db-move-status'),confirmNode=$('dialog-confirm');
 confirmNode.disabled=true;
 if(targetSelect)targetSelect.onchange=async()=>{
  if(!active()||busy)return;
  const sequence=++previewSequence,previewAuth=auth,hotelId=auth?.hotelId,targetRoomId=Number(targetSelect.value);
  previewPlan=null;planAuth=null;planHotelId=null;confirmNode.disabled=true;
  const target=rows.find(x=>x.roomId===targetRoomId);
  if(!target){statusNode.textContent='请选择空净房。';return;}
  statusNode.textContent='正在读取原客人资料…';
  try{
   const plan=await api('/api/hotels/'+hotelId+'/frontdesk/change-room-preview',{roomId:r.roomId,revision:r.revision,targetRoomId,targetRevision:target.revision});
   if(busy||!active()||sequence!==previewSequence||!statusNode.isConnected||auth!==previewAuth||auth?.hotelId!==hotelId)return;
   if(plan.sourceRoomId!==r.roomId||plan.targetRoomId!==targetRoomId||plan.revision!==r.revision||plan.targetRevision!==target.revision||plan.requiresGuestReentry!==false||!Number.isFinite(Date.parse(plan.departure)))throw Error('换房资料预览不完整，请刷新核对。');
   previewPlan=Object.freeze({...plan});planAuth=previewAuth;planHotelId=hotelId;statusNode.textContent='沿用客人：'+plan.guestLabel+'；原离店时间：'+时刻(plan.departure)+'。无需再次录入客人资料。本次仍仅办理业务登记，卡务尚未完成。';
   confirmNode.disabled=false;
  }catch(e){if(!busy&&active()&&sequence===previewSequence&&statusNode.isConnected){statusNode.textContent=e.message;confirmNode.disabled=true;}}
 };
}

function renew(id){
 const r=rows.find(x=>x.roomId===id);
 if(!r||!auth||busy)return;
 const identity=auth,body=$('connected-body');let pageAnchor=body?.firstElementChild,dialogAnchor=null,renewal=null;
 const active=()=>$('connected-body')===body&&body?.firstElementChild===pageAnchor&&auth===identity&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor&&续卡===renewal;
 const 原离店=Date.parse(r.departure),原版本=r.revision;
 if(!Number.isFinite(原离店)){
  dialog(r.roomNo+' · 续住登记','<p>这间房显示在住，但<b>读不到当前离店时刻</b>，无法在此判断「延长到什么时候」。</p><p class="db-side-note">请先刷新房态；仍读不到时，说明这条入住记录本身不完整，需要人工核对，不能凭猜测续住。</p>','知道了',close);
  $('dialog-cancel').hidden=true;return;
 }
 if(!Number.isSafeInteger(原版本)||原版本<0){
  dialog(r.roomNo+' · 续住登记','<p>当前房态缺少有效版本号，请先刷新房态再续住。</p>','知道了',close);
  $('dialog-cancel').hidden=true;return;
 }
 /* 推算不出建议值时不拿「今天」冒充：留空让用户自己填，并把原因写清楚。 */
 const 建议=次日同刻(r.departure);
 const 输入段=建议
  ?'<label class="db-field">新的离店时间<input id="db-renew-departure" type="datetime-local" value="'+esc(建议)+'"></label>'+
   '<p class="db-side-note">默认取原离店的次日同刻（北京时间 UTC+8）。只能往后延：等于或早于原离店会被拒绝，且不会写库。</p>'
  :'<label class="db-field">新的离店时间<input id="db-renew-departure" type="datetime-local" value=""></label>'+
   '<p class="db-side-note">原离店时刻早于可推算范围，<b>本页不自动给建议值</b>，请手工填写。只能往后延，等于或早于原离店会被拒绝，且不会写库。</p>';
 renewal=续卡={hotelId:auth.hotelId,会话:auth.token,roomId:r.roomId,预期版本:r.revision,目标:卡时刻(r.departure),结果:new Map(),当前:null,待核对:null,提示:''};
 dialog(r.roomNo+' · 续住登记',
  '<p>这是<b>业务续住登记</b>：只把当前酒店这条入住记录的离店时刻往后延，住客、入住时刻和房间都不变。</p>'+
  '<p class="db-side-note"><b>不代表实体卡已续期。</b>实体续卡须本人在场另行明确确认；业务登记成功不能代替任何一张卡的续期。</p>'+
  '<p>当前入住：'+esc(r.guestLabel||'未登记称呼')+'<br>原离店（库内）：<b>'+esc(时刻(r.departure))+'</b></p>'+
  输入段+
  '<p id="db-renew-status" role="status"></p>'+卡片区块(),
  '保存续住登记',async()=>{
   if(busy||!active())return;
   const 新值=$('db-renew-departure').value;
   const 新分钟=解析分钟(新值);
   if(新分钟===null){$('db-renew-status').textContent='请填写有效的新离店时间（年-月-日 时:分）。';return;}
   if(新分钟<=原离店){$('db-renew-status').textContent='新的离店时间必须晚于当前离店时间，不能缩短或相同。';return;}
   const busyOwner=Object.freeze({operation:'renew'});busy=busyOwner;锁对话();
   if(roomReviewPending.has(id)){busy=false;解锁对话();$('dialog-confirm').disabled=true;return;}
   roomReviewPending.add(id);
   if(发卡?.roomId===id&&发卡.房锁证据&&!发卡.证据已提交){
    发卡.房锁证据=null;
    发卡.提示='业务待核对，原预览已失效。';
    绘制发卡();
   }
   let saved=false;
   try{
    const 回执=await api('/api/hotels/'+identity.hotelId+'/frontdesk/renew',
     {roomId:r.roomId,revision:原版本,departure:提交时间(新值),confirmed:true});
    if(busy!==busyOwner||!active())return;
    if(!回执||typeof 回执.eventId!=='string'||!回执.eventId.trim())throw Error('续住保存回执不完整，请只读刷新核对，不要重复提交。');
    saved=true;const refreshSequence=beginRoomRefresh();
    let data; try{data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');}
    catch(error){
     if(auth!==identity||load.sequence===refreshSequence)throw error;
    }
    if(auth!==identity)return;
    if(load.sequence!==refreshSequence){
     if(busy===busyOwner&&active()){
      $('dialog-body').innerHTML='<p>已收到业务保存回执，请刷新房态核对，勿重复提交。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;
      $('dialog-cancel').hidden=true;
      $('dialog-confirm').textContent='完成';
      $('dialog-confirm').onclick=close;
     }
     return;
    }
    if(busy!==busyOwner||!active())return;
    if(!data||!validRoomRows(data.items))throw Error('续住后台账响应不完整，请只读核对。');
    const 新=data.items.find(x=>x.roomId===id);
    const 新版本=新?新.revision:null;
    /* 严格读回：版本只能 +1（同一次事务只涨一次），住客与入住时刻必须一字不差，
       新离店必须与提交的分钟完全同刻。任何一项对不上都按「结果需核对」处理，
       不拿本地值兜底说成功。 */
    if(!新||!Number.isSafeInteger(新版本)||新版本!==原版本+1||新.state!=='occupied'
      ||新.guestLabel!==r.guestLabel||Date.parse(新.arrival)!==Date.parse(r.arrival)
      ||Date.parse(新.departure)!==新分钟)throw Error('续住读回结果与本次登记不一致，请只读核对，不要重复提交。');
    roomReviewPending.delete(id);rows=data.items;renderRooms();pageAnchor=body.firstElementChild;
    /* 业务目标时刻变了：之前逐张续卡的结果对应的是旧时刻，一律作废重来。 */
    续卡.目标=卡时刻(新.departure);续卡.结果=new Map();续卡.当前=null;续卡.待核对=null;
    续卡.提示='业务离店已改为新的时刻，之前的卡片结果已作废，需本人在场另行明确确认后按新时刻逐张续卡。';
    $('dialog-body').innerHTML='<p>续住登记已保存，并从业务台账重新读回：</p><p>原离店 '+esc(时刻(r.departure))+'<br>新离店 <b>'+esc(时刻(新.departure))+'</b><br>住客与入住时刻未变：'+esc(新.guestLabel||'未登记称呼')+' · 入住 '+esc(时刻(新.arrival))+'</p>'+
     '<p class="db-side-note">业务登记到这里完成。<b>卡片还没有动</b>：实体续卡须本人在场另行明确确认，每张以读回结果为准。待核实记录未自动刷新；需要时请使用页面原有手动只读核对入口。</p>'+卡片区块();
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='完成（关闭）';$('dialog-confirm').onclick=close;
    /* 这里**不绘制**卡片区块：本次仍在 busy=true 的锁内，此时绘制会把「放入本房卡片并读取」
       渲染成带 disabled 的按钮，而 finally 只解 busy、不重绘，按钮就一直是灰的（关窗重进才恢复）。
       统一交给 finally 在 busy=false 之后绘制，与续卡读取/确认、发卡读取/确认四处同构。 */
   }catch(e){
    if(busy!==busyOwner||!active())return;
    if(saved){
     $('dialog-body').innerHTML='<p>已收到业务保存回执，房态待核对，请刷新房态，勿重复提交。</p>';
     dialogAnchor=$('dialog-body').firstElementChild;
     $('dialog-cancel').hidden=true;
     $('dialog-confirm').textContent='完成';
     $('dialog-confirm').onclick=close;
     return;
    }
    $('dialog-body').innerHTML='<p>'+esc(e.message)+'</p><p><b>提交结果待核，请联系值班负责人核对原记录。</b>结果不明时请先只读刷新，核对这间房的离店时刻到底有没有变化。</p>';
    dialogAnchor=$('dialog-body').firstElementChild;
    $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='刷新房态核对';
    $('dialog-confirm').onclick=async()=>{
     if(busy||!active())return;
     const readOwner=Object.freeze({operation:'renew-read-only'});busy=readOwner;$('dialog-confirm').disabled=true;
     try{
      const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
      if(busy!==readOwner||!active())return;
      if(!data||!validRoomRows(data.items))throw Error('invalid_renew_readback');
      const matches=data.items.filter(row=>row.roomId===id);
      if(matches.length!==1)throw Error('renew_target_missing');
      rows=data.items;renderRooms();pageAnchor=body.firstElementChild;
      $('dialog-body').innerHTML='<p>只读核对当前业务台账：'+esc(matches[0].roomNo)+' · '+esc(names[matches[0].state])+'。</p><p>当前住客：'+esc(matches[0].guestLabel||'未登记称呼')+'<br>当前入住：'+esc(时刻(matches[0].arrival))+'<br>当前离店：<b>'+esc(时刻(matches[0].departure))+'</b><br>本次请求离店：'+esc(时刻(提交时间(新值)))+'</p><p>以上为本次 GET 取得的当前台账，不是上次提交成功回执；请核对房号、住客及离店时刻。本次续住提交结果仍待结合原业务记录核实；没有重复提交或操作实体卡。</p>';
      dialogAnchor=$('dialog-body').firstElementChild;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
     }catch(error){if(busy===readOwner&&active()){$('dialog-body').innerHTML='<p>只读核对未取得可信结果，请稍后核对原业务记录；不要重复提交续住。</p>';dialogAnchor=$('dialog-body').firstElementChild;}}
     finally{if(busy===readOwner){if(active())$('dialog-confirm').disabled=false;busy=false;}}
    };
   }finally{if(busy===busyOwner){busy=false;if(active()){解锁对话();绘制续卡();}}}
  });
 dialogAnchor=$('dialog-body').firstElementChild;
 绘制续卡();
}


function clean(id){
 const r=rows.find(room=>room.roomId===id);if(!r||!auth||busy)return;
 const identity=auth,originBody=$('connected-body');let dialogAnchor=null,originAnchor=originBody?.firstElementChild;
 const samePage=()=>auth===identity&&$('connected-body')===originBody&&originBody?.isConnected&&originBody.firstElementChild===originAnchor;
 const current=()=>samePage()&&$('preview-dialog').open&&$('dialog-body').firstElementChild===dialogAnchor;
 dialog(r.roomNo+' · 清洁确认','<p>确认现场清洁完成后，按原业务规则保存为可售。本操作不发卡、不控制设备。</p><label class="consent"><input type="checkbox" id="db-clean-consent">已确认此房间清洁完成</label><p id="db-clean-status" role="status"></p>','保存清洁状态',async()=>{
  if(!current()||busy||!$('db-clean-consent').checked)return;
  if(!Number.isSafeInteger(r.revision)||r.revision<0){$('db-clean-status').textContent='房态版本缺失，请先只读刷新核对。';return;}
  const busyOwner=Object.freeze({operation:'clean'});busy=busyOwner;$('dialog-confirm').disabled=true;$('dialog-cancel').disabled=true;$('dialog-close').disabled=true;
  try{
   const receipt=await api('/api/hotels/'+identity.hotelId+'/frontdesk/transition',{roomId:r.roomId,revision:r.revision,action:'clean',confirmed:true});
   if(busy!==busyOwner||!current())return;
   if(!receipt||typeof receipt.eventId!=='string'||!receipt.eventId.trim())throw Error('清洁保存回执不完整，请只读核对，不要重复提交。');
   const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;
   if(busy!==busyOwner||!current())return;
   if(!data||!validRoomRows(data.items))throw Error('清洁后台账响应不完整，请只读核对。');
   const back=data.items.find(room=>room.roomId===id);
   if(!back||back.revision!==r.revision+1||back.state!=='available'||back.guestLabel!=null)throw Error('清洁状态读回不一致，请只读核对，不要重复提交。');
   rows=data.items;staleMsg='';renderRooms();originAnchor=originBody.firstElementChild;
   $('dialog-body').innerHTML='<p>清洁状态已保存，并从业务台账读回核对为可售。</p><p>本次没有发卡或控制设备，不代表现场开门已验收。</p><p><button type="button" class="button primary" id="db-clean-checkin">继续办理入住</button></p><p id="db-clean-next-status" role="status">可选择继续打开原入住表单；尚未登记住客，也未发行房卡。</p>';
   dialogAnchor=$('dialog-body').firstElementChild;$('dialog-cancel').hidden=true;$('dialog-confirm').textContent='完成';$('dialog-confirm').onclick=close;
   const next=$('db-clean-checkin'),nextStatus=$('db-clean-next-status'),verifiedRevision=back.revision,businessBody=$('connected-body'),businessAnchor=businessBody?.firstElementChild;
   next.onclick=()=>{
    if(!current()||busy||$('db-clean-checkin')!==next||$('db-clean-next-status')!==nextStatus||$('connected-body')!==businessBody||!businessBody?.isConnected||businessBody.firstElementChild!==businessAnchor)return;
    const currentRows=rows.filter(room=>room.roomId===id);
    if(currentRows.length!==1||currentRows[0].revision!==verifiedRevision||currentRows[0].state!=='available'||currentRows[0].guestLabel!=null){nextStatus.textContent='房态已变化，请关闭并只读刷新后再办理入住。';return;}
    close();checkin(id);
   };
  }catch(e){
   if(busy!==busyOwner||!current())return;
   $('dialog-body').innerHTML='<p>清洁保存或读回结果未取得可信确认。</p><p>结果未确认，不会自动重复提交。请先只读刷新核对实际房态。</p>';
   dialogAnchor=$('dialog-body').firstElementChild;$('dialog-cancel').hidden=true;$('dialog-confirm').textContent='刷新房态核对';
   $('dialog-confirm').onclick=async()=>{
    if(!current()||busy)return;
    const status=$('connected-status'),readOwner=Object.freeze({operation:'clean-readback'});busy=readOwner;close();
    const active=()=>busy===readOwner&&samePage()&&$('connected-status')===status;
    try{const refreshSequence=beginRoomRefresh();
    const data=await api('/api/hotels/'+identity.hotelId+'/frontdesk/rooms');
    if(auth!==identity||load.sequence!==refreshSequence) return;if(!active())return;if(!data||!validRoomRows(data.items))throw Error('invalid-clean-readback');rows=data.items;staleMsg='';renderRooms();originAnchor=originBody.firstElementChild;}
    catch(error){if(active())status.textContent='只读核对未取得可信房态，请勿重复提交清洁。';}
    finally{if(busy===readOwner)busy=false;}
   };
  }finally{if(busy===busyOwner){if(current()){$('dialog-confirm').disabled=false;$('dialog-cancel').disabled=false;$('dialog-close').disabled=false;}busy=false;}}
 });
 dialogAnchor=$('dialog-body').firstElementChild;$('dialog-confirm').disabled=true;$('db-clean-consent').onchange=()=>{if(current())$('dialog-confirm').disabled=!$('db-clean-consent').checked;};
}
$('connection-form').onsubmit=async e=>{e.preventDefault();if(busy)return;
 const job52=Symbol(),form52=e.target,button52=$('connection-submit'),status52=$('connection-login-status');
 let seen52=sessionEpoch52,identity52=auth;
 const live52=()=>busy===job52&&sessionEpoch52===seen52&&identity52===auth&&form52===$('connection-form')&&button52===$('connection-submit')&&status52===$('connection-login-status');
 busy=job52;$('connection-submit').disabled=true;$('connection-login-status').textContent='正在登录…';
 try{const values=Object.fromEntries(new FormData(e.target));const start52=sessionEpoch52,next52=await api('/api/auth/login',values);if(start52!==sessionEpoch52||!live52())return;seen52=sessionEpoch52=Symbol();identity52=auth=next52;if(!auth.token||!Number.isSafeInteger(auth.hotelId)||auth.mustChangePassword){seen52=sessionEpoch52=Symbol();identity52=auth=null;throw Error('此模式仅使用已配置的虚构测试账号；不在这里修改已有账号密码。');}续卡=null;发卡=null;待核实卡=new Map();e.target.reset();$('connection-login').hidden=true;$('connected-work').hidden=false;document.querySelector('.profile strong').textContent=auth.staffName||auth.staffNo;await load();}
 catch(e){if(!live52())return;if(auth){rows=[];staleMsg='房态读取失败：'+e.message+' 请点刷新房态只读重试。';renderRooms();$('connected-status').textContent=staleMsg;$('connection-login-status').textContent='';}else{$('connection-login').hidden=false;$('connected-work').hidden=true;$('connection-login-status').textContent=e.message;}}finally{if(live52()){button52.disabled=false;if(auth)status52.textContent='';}if(busy===job52)busy=false;}};
$('connected-reload').onclick=async()=>{if(busy||!auth)return;const identity=auth,owner={kind:'room-reload'},node=$('connected-reload');busy=owner;const current=()=>auth===identity&&$('connected-reload')===node&&busy===owner;try{await load();}catch(e){if(!current())return;staleMsg='刷新失败，以下为上次读取的房态，请只读核对后再办理业务。';renderRooms();$('connected-status').textContent='房态刷新未取得可信结果。';}finally{if(busy===owner)busy=false;}};
$('connected-logout').onclick=async()=>{
 if(busy||!auth)return;const identity=auth,node=$('connected-logout'),status=$('connected-status'),owner=Object.freeze({kind:'logout'});busy=owner;
 const current=()=>auth===identity&&$('connected-logout')===node&&$('connected-status')===status&&busy===owner;
 try{await api('/api/auth/logout',{});if(current())clearSession();}
 catch(error){if(current())status.textContent='退出结果未确认，请手动核对后重试。';}
 finally{if(busy===owner)busy=false;}
};
document.querySelectorAll('[data-connected-page]').forEach(b=>b.onclick=()=>{if(!auth)return;const page=b.dataset.connectedPage;if(page==='rooms'){renderRooms();return;}document.body.classList.remove('db-frontdesk');标记导航(page);const title=menus.find(m=>m[0]===page)[1];$('connected-title').textContent=title;$('breadcrumb').textContent=title;if(page==='room-settings'||page==='reports'){return;}if(page==='suites'){renderSuites();return;}if(page==='devices'){绘制设备();return;}if(page==='lock-settings'){void 绘制设置();return;}if(page==='staff'){renderStaff();return;}if(page==='cards'){renderCards();return;}$('connected-body').innerHTML='<section class="surface" style="padding:24px"><h2>'+esc(title)+'</h2><p>本模块尚未接入此测试库模式，不执行内存模拟保存。</p><div style="margin-top:16px"><button class="button secondary" data-uhelp="'+page+'">AI 规则帮助</button></div></section>';const uBtn=$('connected-body').querySelector('[data-uhelp]');if(uBtn)uBtn.onclick=()=>unconnectedHelp(page);});
/* 各页「AI 规则帮助」统一走知识条目。
   这里刻意不再写一段并列的文案：上一批接完设备/设置/套房/员工/卡片之后，
   通用占位分支已经没有入口，四处写死文案反而成了第二套口径。
   条目读不到时由 就地指导() 给出「没找到知识条目接口」的说明，不在这里兜底编解释。 */
function unconnectedHelp(page){
 const 名=menus.find(m=>m[0]===page);
 const 标题=名?名[1]:'本页';
 打开指导(标题,page);
}
document.querySelector('.brand').onclick=e=>{e.preventDefault();if(auth)renderRooms();};

/* ------------------------------------------------------------------
 * 员工与岗位配置（一个表单承载工号 / 姓名 / 岗位 / 启停）
 *
 * 界面上这两句必须说清，少一句就会误导现场：
 *   1) 岗位决定的是「这个账号在软件里能做什么」，不是员工卡能开哪些门；
 *   2) 停用账号只是让他不能登录软件，不等于把已经在他手里的卡失效。
 * 所以本页改的只有账号资料与岗位引用，一处也不碰卡片、门锁和卡内有效期。
 *
 * 岗位只存模板引用（roleTemplateId），权限本身仍由模板决定 ——
 * 页面上不复制一份 allowedOps 让人以为可以在这儿单独勾选。
 * ------------------------------------------------------------------ */
async function 载入员工(){
 const 数据=await api('/api/hotels/'+auth.hotelId+'/staff');
 if(!数据||!Array.isArray(数据.items)||!Array.isArray(数据.templates))throw Error('员工列表响应不完整，不能据此判断当前有哪些账号。');
 员工=数据.items;员工模板=数据.templates;
}
function 岗位(项){const t=员工模板.find(x=>x.roleTemplateId===项.roleTemplateId);return t?t:null;}
function renderStaff(){
 document.body.classList.remove('db-frontdesk');
 标记导航('staff');
 $('connected-title').textContent='员工管理';$('breadcrumb').textContent='员工管理';
 $('connected-status').textContent='岗位决定这个账号在软件里能做什么；员工卡能开哪些门由门锁按卡内权限执行，两件事不要混。';
 $('connected-body').innerHTML='<section class="surface" style="padding:20px">'
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px">'
  +'<input id="staff-query" type="search" placeholder="输入工号或姓名" aria-label="搜索员工" style="min-width:200px;padding:8px;border:1px solid #cfd8d1;border-radius:5px" value="'+esc(员工过滤)+'">'
  +'<button class="button primary" id="staff-new">新增员工</button>'
  +'<button class="button secondary" id="staff-reload">重新读取</button>'
  +'<button class="button secondary" id="staff-ai" aria-label="员工管理AI帮助">AI</button>'
  +'<span class="db-side-note" id="staff-count" role="status"></span></div>'
  +'<div id="staff-table"></div>'
  +'<p class="db-side-note">岗位来自本酒店已启用的岗位模板，岗位后面列出的是该模板允许的<b>软件操作代码</b>，不是门锁开门范围。停用账号只影响登录软件，不改变任何卡片，也不影响客人当前能不能开门。</p>'
  +'<h2 style="margin:26px 0 6px">岗位模板</h2>'
  +'<p class="db-side-note" style="margin:0 0 10px">岗位模板是「软件里能做什么」的边界：<b>停用模板等于收回用它的人全部软件操作</b>（可随时改回，不删除、也不影响任何已经发出去的卡）。模板编码、名称与卡类型建好即固定——要换这三项请新建模板再把员工迁过去，避免把一条模板改得和它过去的意思完全不同。</p>'
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">'
  +'<button class="button primary" id="tpl-new">新增岗位模板</button>'
  +'<button class="button secondary" id="tpl-reload">重新读取模板</button>'
  +'<span class="db-side-note" id="tpl-count" role="status"></span></div>'
  +'<div id="role-templates"></div></section>';
 绘制员工();
 $('staff-query').oninput=e=>{员工过滤=e.target.value;绘制员工();};
 $('staff-new').onclick=()=>员工表单(null);
 $('staff-reload').onclick=()=>{void 刷新员工();};
 $('staff-ai').onclick=()=>{打开指导('员工管理','staff','permission-denied');};
 $('tpl-new').onclick=()=>模板表单(null);
 $('tpl-reload').onclick=()=>{void 刷新模板();};
 /* 首次进入必须自己读一次：只画骨架不加载的话，页面会长期停在
    「尚未读取成功」，员工会以为系统坏了，而不是「还没点过读取」。 */
 void 刷新员工();
 void 刷新模板();
}
async function 刷新员工(){
 const identity=auth,count=$('staff-count'),table=$('staff-table');if(!identity||!count||!table)return;
 const sequence=(刷新员工.sequence||0)+1;刷新员工.sequence=sequence;
 const current=()=>auth===identity&&$('staff-count')===count&&$('staff-table')===table&&table.isConnected&&刷新员工.sequence===sequence;
 for(let i=0;i<50&&busy;i++){await new Promise(resolve=>setTimeout(resolve,100));if(!current())return;}
 if(!current())return;if(busy){count.textContent='上一次操作尚未结束，请稍后重新读取员工列表。';return;}
 const owner=Object.freeze({kind:'staff-read'});busy=owner;count.textContent='正在读取…';
 try{
  const data=await api('/api/hotels/'+identity.hotelId+'/staff');
  if(!current())return;
  if(!data||!Array.isArray(data.items)||!Array.isArray(data.templates))throw Error('员工列表响应不完整。');
  员工=data.items;员工模板=data.templates;绘制员工();count.textContent='本次业务接口返回，共 '+员工.length+' 个账号。';
 }catch(error){
  if(!current())return;员工=null;绘制员工();count.textContent='员工列表读取失败，请核对原员工权限和连接后只读重试；不代表账号已改变。';
 }finally{if(busy===owner)busy=false;}
}
function 绘制员工(){
 const 框=$('staff-table');if(!框)return;
 if(员工===null){框.innerHTML='<p role="alert" style="color:#b00020">员工列表尚未读取成功。这只是这次没读到，不代表任何人的权限已经变了；请点「重新读取」再核对。</p>';return;}
 const 词=员工过滤.trim().toLowerCase();
 const 显=员工.filter(x=>!词||(x.staffNo+' '+(x.staffName||'')).toLowerCase().includes(词));
 const 计=$('staff-count');
 if(计)计.textContent='共 '+员工.length+' 个账号'+(词?'，匹配 '+显.length+' 个':'');
 框.innerHTML=显.length?('<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>'
  +['工号','姓名','岗位','软件操作','状态','操作'].map(h=>'<th style="text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);font-weight:600">'+h+'</th>').join('')
  +'</tr></thead><tbody>'+显.map(x=>{
   const t=岗位(x);
   const 操作='<button class="button secondary" style="padding:4px 9px;font-size:12px" data-staff-edit="'+x.credentialId+'">改资料</button>'
    +' <button class="button secondary" style="padding:4px 9px;font-size:12px" data-staff-pwd="'+x.credentialId+'">重置密码</button>'
    +' '+(x.status==='active'
      ?'<button class="button secondary" style="padding:4px 9px;font-size:12px" data-staff-off="'+x.credentialId+'">停用</button>'
      :'<button class="button secondary" style="padding:4px 9px;font-size:12px" data-staff-on="'+x.credentialId+'">启用</button>');
   return '<tr>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)"><code>'+esc(x.staffNo)+'</code></td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+esc(x.staffName||'未填')+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+esc(x.roleTemplateName)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:11px;color:#5d6a60">'+esc(t&&t.allowedOps.length?t.allowedOps.map(操作中文安全).join('、'):'模板没有允许任何软件操作')+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+(x.status==='active'?'启用':'<b style="color:#b00020">已停用</b>')+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);white-space:nowrap">'+操作+'</td></tr>';
  }).join('')+'</tbody></table>')
  :'<p>没有匹配的员工。若整份列表为空，说明本酒店还没有建立过账号，可点「新增员工」。</p>';
 框.querySelectorAll('[data-staff-edit]').forEach(b=>b.onclick=()=>员工表单(行(Number(b.dataset.staffEdit))));
 框.querySelectorAll('[data-staff-pwd]').forEach(b=>b.onclick=()=>员工重置密码(行(Number(b.dataset.staffPwd))));
 框.querySelectorAll('[data-staff-off]').forEach(b=>b.onclick=()=>员工启停(行(Number(b.dataset.staffOff)),'disabled'));
 框.querySelectorAll('[data-staff-on]').forEach(b=>b.onclick=()=>员工启停(行(Number(b.dataset.staffOn)),'active'));
}
function 行(id){return 员工.find(x=>x.credentialId===id)||null;}
async function 刷新员工并提示(话,expected){
 const identity=auth,count=$('staff-count'),table=$('staff-table'),readOwner=busy;
 if(!identity||!count||!table)return;
 const sequence=(刷新员工并提示.sequence||0)+1;刷新员工并提示.sequence=sequence;
 const current=()=>busy===readOwner&&auth===identity&&$('staff-count')===count&&$('staff-table')===table&&table.isConnected&&刷新员工并提示.sequence===sequence;
 try{
  const data=await api('/api/hotels/'+identity.hotelId+'/staff');
  if(!current())return;
  if(!data||!Array.isArray(data.items)||!Array.isArray(data.templates))throw Error('invalid_staff_response');
  let matched=true;
  if(expected!==undefined){
   const keys=Object.keys(expected||{}),allowed=['credentialId','staffNo','staffName','roleTemplateId','status'];
   const target=expected&&Number.isSafeInteger(expected.credentialId)&&expected.credentialId>0;
   const rows=target?data.items.filter(row=>row&&row.credentialId===expected.credentialId):[];
   matched=!!target&&keys.every(key=>allowed.includes(key))&&rows.length===1&&keys.every(key=>rows[0][key]===expected[key]);
  }
  员工=data.items;员工模板=data.templates;绘制员工();
  count.textContent=matched?话:'已读回员工列表，但目标账号或提交字段未一致；没有确认保存成功，请核对后处理，不要重复提交。';
 }catch(e){if(current())count.textContent='列表重新读取失败，保存结果请在重新读取后核对，不要重复提交。';}
}

/* ===== 岗位模板：清单 / 新建 / 改权限边界 / 启停 =====
   刻意**没有删除**：模板被 dbo.credential 引用，删掉要么让员工变成孤儿、要么级联删账号。
   「不再使用」用停用表达（可回滚、留审计），界面上也一律说「停用」不说「删除」。
   编码 / 名称 / 卡类型建好即固定：改这三项会让一条模板与它过去的意思断开，
   而审计里只留得下「同一个模板号」。要换就新建模板再把员工迁过去。 */
async function 载入模板(){
 const 数据=await api('/api/hotels/'+auth.hotelId+'/role-templates');
 /* 操作码与卡类型的中文名由服务端一起下发：前端另抄一份标签，改了 domain 就会静默对不上。 */
 if(!数据||!Array.isArray(数据.items)||!Array.isArray(数据.opLabels)||!Array.isArray(数据.cardTypes))
  throw Error('岗位模板响应不完整，不能据此判断本店有哪些岗位。');
 模板={items:数据.items,opLabels:数据.opLabels,cardTypes:数据.cardTypes};
}
async function 刷新模板(){
 const identity=auth,count=$('tpl-count'),table=$('role-templates'),staffTable=$('staff-table');if(!identity||!count||!table)return;
 const sequence=(刷新模板.sequence||0)+1;刷新模板.sequence=sequence;
 const current=()=>auth===identity&&$('tpl-count')===count&&$('role-templates')===table&&table.isConnected&&刷新模板.sequence===sequence;
 for(let i=0;i<50&&busy;i++){await new Promise(resolve=>setTimeout(resolve,100));if(!current())return;}
 if(!current())return;if(busy){count.textContent='上一次操作尚未结束，请稍后重新读取岗位模板。';return;}
 const owner=Object.freeze({kind:'role-template-read'});busy=owner;count.textContent='正在读取岗位模板…';
 try{
  const data=await api('/api/hotels/'+identity.hotelId+'/role-templates');if(!current())return;
  if(!data||!Array.isArray(data.items)||!Array.isArray(data.opLabels)||!Array.isArray(data.cardTypes))throw Error('岗位模板响应不完整。');
  模板={items:data.items,opLabels:data.opLabels,cardTypes:data.cardTypes};绘制模板();
  if(员工&&$('staff-table')===staffTable&&staffTable?.isConnected)绘制员工();
  const inactive=模板.items.filter(item=>item.status!=='active').length;count.textContent='已读取 '+模板.items.length+' 个岗位模板'+(inactive?'（其中 '+inactive+' 个已停用）':'')+'。';
 }catch(error){if(!current())return;模板=null;绘制模板();count.textContent='岗位模板读取失败，请核对原员工权限和连接后只读重试；不代表岗位或授权已经改变。';}
 finally{if(busy===owner)busy=false;}
}
function 操作中文(码){
 const 项=模板&&模板.opLabels?模板.opLabels.find(x=>x.code===码):null;
 return 项?String(项.label):String(码);
}
/* 员工表在模板清单读到之前就得先画出来，那时还没有中文名可用 —— 退回裸码，
   等模板读到了再重画一次。两处显示同一套操作码却一处中文一处裸码，会被当成 bug。 */
function 操作中文安全(码){return 模板?操作中文(码):String(码);}
function 卡类型中文(码){
 const 项=模板&&模板.cardTypes?模板.cardTypes.find(x=>x.code===码):null;
 return 项?String(项.label):String(码);
}
function 模板项(id){return 模板&&模板.items?模板.items.find(t=>Number(t.roleTemplateId)===id)||null:null;}
function 绘制模板(){
 const 框=$('role-templates');if(!框)return;
 if(模板===null){
  框.innerHTML='<p role="alert" style="color:#b00020">岗位模板这一次没读到。这不代表本店没有模板，也不代表谁的权限被收回了；请点「重新读取模板」再核对。</p>';
  return;
 }
 if(模板.items.length===0){
  框.innerHTML='<p>本店还没有岗位模板。没有模板就无法给员工定岗位，请先点「新增岗位模板」。</p>';
  return;
 }
 框.innerHTML='<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>'
  +['编码','名称','卡类型','允许操作','需审批','状态','操作'].map(h=>'<th style="text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);font-weight:600">'+h+'</th>').join('')
  +'</tr></thead><tbody>'+模板.items.map(t=>{
   const 许=Array.isArray(t.allowedOps)?t.allowedOps:[];
   const 批=Array.isArray(t.needApproval)?t.needApproval:[];
   const 许文=许.length?许.slice(0,6).map(操作中文).join('、')+(许.length>6?' 等 '+许.length+' 项':''):'（一项都没有）';
   const 批文=批.length?批.map(操作中文).join('、'):'—';
   const 启=t.status==='active';
   return '<tr>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)"><code>'+esc(t.templateCode)+'</code></td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+esc(t.templateName)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+esc(卡类型中文(t.cardType))+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:11px;color:#5d6a60">'+esc(许文)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:11px;color:#5d6a60">'+esc(批文)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+(启?'启用':'<b style="color:#b00020">已停用（用它的人无法登录）</b>')+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);white-space:nowrap">'
      +'<button class="button secondary" style="padding:4px 9px;font-size:12px" data-tpl-edit="'+Number(t.roleTemplateId)+'">改权限边界</button>'
      +' <button class="button secondary" style="padding:4px 9px;font-size:12px" data-tpl-toggle="'+Number(t.roleTemplateId)+'" data-tpl-to="'+(启?'inactive':'active')+'">'+(启?'停用':'重新启用')+'</button>'
    +'</td></tr>';
  }).join('')+'</tbody></table>';
 框.querySelectorAll('[data-tpl-edit]').forEach(b=>b.onclick=()=>模板表单(模板项(Number(b.dataset.tplEdit))));
 框.querySelectorAll('[data-tpl-toggle]').forEach(b=>b.onclick=()=>模板启停(Number(b.dataset.tplToggle),b.dataset.tplTo));
}
/* 停用 / 重新启用模板。停用后用它的人下一次请求就会被判 template_inactive，
   所以文案必须说清「影响的是登录软件的人」，并且明说「不影响已经发出去的卡」。 */
function 模板启停(id,目标){
 if(busy||!auth)return;
 const identity=auth;
 const 项=模板项(id);
 if(!项){dialog('岗位模板','<p role="alert">这条模板已经不在当前清单里（可能被别处改过）。请先「重新读取模板」核对，本次没有改动。</p>','关闭',close);return;}
 const 停=目标!=='active';
 dialog(停?'停用岗位模板':'重新启用岗位模板',
  '<p><code>'+esc(项.templateCode)+'</code> · '+esc(项.templateName)+'</p>'
  +'<p>'+(停
    ?'停用后，<b>用这条模板的员工立刻无法再操作系统</b>（下一次请求就会被判「所属岗位已停用」）。这不删除账号、不改变任何已经写进实体卡的权限，随时可以重新启用。'
    :'重新启用后，用这条模板的员工恢复操作能力。已经发出去的卡不受影响。')
  +'</p>'
  +'<label class="consent"><input type="checkbox" id="tpl-toggle-consent">我已核对影响范围</label>'
  +'<p id="tpl-toggle-status" role="status" class="dialog-note"></p>',
  停?'确认停用':'确认启用',async()=>{
   const current=()=>auth===identity&&$('dialog-body')===dialogBody&&dialogBody?.firstElementChild===anchor&&$('tpl-toggle-status')===status&&$('tpl-toggle-consent')===consent&&status?.isConnected&&$('role-templates')===table&&$('tpl-count')===count&&table?.isConnected;
   if(busy||!current())return;
   if(!consent.checked){status.textContent='还没有勾选确认，未做任何改动。';return;}
   const owner=Object.freeze({kind:'role-template-status'});busy=owner;锁对话();status.textContent='正在提交并读取模板状态…';
   try{
    await api('/api/hotels/'+identity.hotelId+'/role-templates/'+id,{status:停?'inactive':'active',confirmed:true},'PATCH');
    if(busy!==owner||!current())return;
    const data=await api('/api/hotels/'+identity.hotelId+'/role-templates');
    if(busy!==owner||!current())return;
    if(!data||!Array.isArray(data.items)||!Array.isArray(data.opLabels)||!Array.isArray(data.cardTypes))throw Error('invalid_template_response');
    const matches=data.items.filter(row=>row&&row.roleTemplateId===id);
    const verified=matches.length===1&&matches[0].status===(停?'inactive':'active');
    模板={items:data.items,opLabels:data.opLabels,cardTypes:data.cardTypes};绘制模板();
    count.textContent=verified?'已读回确认模板 '+项.templateCode+' 的'+(停?'停用':'启用')+'状态；这不核实实体卡权限。':'已读回模板列表，但目标模板或状态未一致；未确认启停成功，请先核对，不要重复提交。';
    if(verified){解锁对话();close();}
    else status.textContent='未确认目标模板状态，请关闭后核对当前模板清单，不要重复提交。';
   }catch(error){if(busy===owner&&current())status.textContent='未确认模板启停结果，请重新读取模板核对，不要重复提交。';}
   finally{if(busy===owner){if(current())解锁对话();busy=false;}}

  });
 const dialogBody=$('dialog-body'),anchor=dialogBody?.firstElementChild,status=$('tpl-toggle-status'),consent=$('tpl-toggle-consent'),table=$('role-templates'),count=$('tpl-count');
}
/* 新建 / 改权限边界。改的时候只提交服务端接受的字段：
   allowedOps / needApproval / status / roomScopeText —— 编码、名称、卡类型不在可改范围。 */
function 模板表单(项){
 if(busy||!auth)return;
 const identity=auth,targetId=项?.roleTemplateId;
 if(模板===null){
  dialog('岗位模板','<p role="alert">模板清单还没读成功，现在不能编辑——否则会拿一份空清单覆盖成「没有权限」。请先关掉这里点「重新读取模板」，核对后再来。</p>','关闭',close);
  return;
 }
 const 是改=!!项;
 if(是改&&!模板项(Number(项.roleTemplateId))){
  dialog('岗位模板','<p role="alert">这条模板已经不在当前清单里（可能被别处改过）。请先「重新读取模板」核对，本次没有做任何改动。</p>','关闭',close);
  return;
 }
 const 许=new Set(是改&&Array.isArray(项.allowedOps)?项.allowedOps:[]);
 const 批=new Set(是改&&Array.isArray(项.needApproval)?项.needApproval:[]);
 const 原本不限=是改?(项.roomScopeText===null||项.roomScopeText===undefined||String(项.roomScopeText).trim()===''):true;
 const 矩阵=模板.opLabels.map(o=>{
  const 有=许.has(o.code),审=批.has(o.code);
  return '<tr>'
   +'<td style="padding:5px 8px;border-bottom:1px solid #eef1ee"><label style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-tpl-allow="'+esc(o.code)+'"'+(有?' checked':'')+'> '+esc(o.label)+'</label></td>'
   +'<td style="padding:4px 6px;border-bottom:1px solid #eef1ee"><code style="font-size:11px;color:#7d897e">'+esc(o.code)+'</code></td>'
   +'<td style="padding:5px 8px;border-bottom:1px solid #eef1ee"><input type="checkbox" data-tpl-appr="'+esc(o.code)+'"'+(审?' checked':'')+(有?'':' disabled')+'></td>'
   +'</tr>';
 }).join('');
 /* 卡类型：新建时要选（它决定这张模板对应的卡性质）；改的时候不让动，因为改它会改变「这个岗位的卡」是什么。 */
 const 卡选=模板.cardTypes.map(c=>'<option value="'+esc(c.code)+'"'+(是改&&项.cardType===c.code?' selected':(!是改&&c.code==='guest'?' selected':''))+(是改?' disabled':'')+'>'+esc(c.label)+'</option>').join('');
 dialog(是改?'改权限边界 · '+项.templateCode:'新增岗位模板',
  (是改
    ?'<p>模板 <code>'+esc(项.templateCode)+'</code> · '+esc(项.templateName)+' · '+esc(卡类型中文(项.cardType))+'</p>'
      +'<p class="db-side-note" style="margin:0 0 8px">编码、名称与卡类型建好即固定，本页不改这三项。要换请新建模板再把员工迁过去。</p>'
    :'<label class="db-field">模板编码<input id="tpl-code" maxlength="32" autocomplete="off" placeholder="字母、数字、下划线或短横，2-32 位"></label>'
      +'<label class="db-field">模板名称<input id="tpl-name" maxlength="128" autocomplete="off" placeholder="如 前台（全权）"></label>'
      +'<label class="db-field">卡类型<select id="tpl-card">'+卡选+'</select></label>')
  +'<p class="db-field" style="margin:12px 0 4px">软件操作权限</p>'
  +'<div style="max-height:250px;overflow:auto;border:1px solid #e2e6e2;border-radius:6px;background:#fafbfa">'
  +'<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr>'
  +'<th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)">允许的操作</th>'
  +'<th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)">操作码</th>'
  +'<th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)">需审批</th>'
  +'</tr></thead><tbody>'+矩阵+'</tbody></table></div>'
  +'<label style="display:block;margin:10px 0 0"><input type="checkbox" id="tpl-scope-all"'+(原本不限?' checked':'')+'> 不限房间（全部房间都能操作）</label>'
  +'<label class="db-field" id="tpl-scope-box"'+(原本不限?' hidden':'')+'>房间范围<input id="tpl-scope" maxlength="128" autocomplete="off" value="'+esc(原本不限?'':String(项.roomScopeText||''))+'" placeholder="如 1-3层、101-199；表示法见说明"></label>'
  +'<p class="db-side-note" style="margin:0 0 8px">房间范围只收窄「能操作哪些房号」，不放宽任何操作码。写不明白就保持「不限」，错了会在保存时被服务端拒绝。</p>'
  +(是改?'<label class="db-field">状态<select id="tpl-status-sel"><option value="active"'+(项.status==='active'?' selected':'')+'>启用</option><option value="inactive"'+(项.status!=='active'?' selected':'')+'>停用（用它的人立刻无法操作系统）</option></select></label>':'')
  +'<label style="display:block;margin:12px 0 4px"><input type="checkbox" id="tpl-confirm"> 我已核对这条模板允许的软件操作，确认保存</label>'
  +'<p id="tpl-form-status" role="status" class="dialog-note"></p>',
 是改?'保存边界':'创建模板',async()=>{
  const current=()=>auth===identity&&$('dialog-body')===dialogBody&&dialogBody?.firstElementChild===anchor&&$('tpl-form-status')===status&&status?.isConnected&&$('tpl-confirm')===confirm&&$('role-templates')===table&&$('tpl-count')===count&&table?.isConnected;
  if(busy||!current())return;
  const 状=status;
  const 允许=Array.from(document.querySelectorAll('[data-tpl-allow]')).filter(x=>x.checked).map(x=>x.dataset.tplAllow);
  const 审批=Array.from(document.querySelectorAll('[data-tpl-appr]')).filter(x=>x.checked).map(x=>x.dataset.tplAppr);
  if(允许.length===0){状.textContent='至少要选一项允许操作：一项都不选的岗位等于什么都做不了，服务端也会拒绝。';return;}
  if(审批.some(x=>!允许.includes(x))){状.textContent='「需审批」只能是「允许操作」里的子集，请先勾上对应操作。';return;}
  if(!$('tpl-confirm').checked){状.textContent='还没有勾选确认，未做任何改动。';return;}
  const 不限=$('tpl-scope-all').checked;
  const 范围=不限?'':String(($('tpl-scope')||{}).value||'').trim();
  if(!不限&&!范围){状.textContent='取消了「不限房间」就必须写明范围，否则会变成「一间房都不许」，未做任何改动。';return;}
  let body;
  if(是改){
   body={confirmed:true,allowedOps:允许,needApproval:审批,status:$('tpl-status-sel').value};
   /* 不限时显式发 null：只发「有值」的那种，改不回「不限」——那会让一条模板永远只能越改越窄。 */
   body.roomScopeText=不限?null:范围;
  }else{
   const 码=String(($('tpl-code')||{}).value||'').trim();
   const 名=String(($('tpl-name')||{}).value||'').trim();
   if(!名){状.textContent='请填写模板名称。';return;}
   body={templateCode:码,templateName:名,cardType:$('tpl-card').value,allowedOps:允许,needApproval:审批,confirmed:true};
   if(!不限)body.roomScopeText=范围;
  }
  const owner=Object.freeze({kind:'role-template-save'});busy=owner;锁对话();状.textContent='正在保存并读回核对…';
  try{
   const receipt=是改
    ?await api('/api/hotels/'+identity.hotelId+'/role-templates/'+targetId,body,'PATCH')
    :await api('/api/hotels/'+identity.hotelId+'/role-templates',body,'POST');
   if(busy!==owner||!current())return;
   if(!receipt||!Number.isSafeInteger(receipt.roleTemplateId)||receipt.roleTemplateId<=0||(是改&&receipt.roleTemplateId!==targetId))throw Error('invalid_template_receipt');
   const data=await api('/api/hotels/'+identity.hotelId+'/role-templates');
   if(busy!==owner||!current())return;
   if(!data||!Array.isArray(data.items)||!Array.isArray(data.opLabels)||!Array.isArray(data.cardTypes))throw Error('invalid_template_readback');
   const matches=data.items.filter(row=>row&&row.roleTemplateId===receipt.roleTemplateId),row=matches[0];
   const sameSet=(actual,expected)=>Array.isArray(actual)&&actual.every(value=>typeof value==='string')&&actual.length===new Set(actual).size&&actual.length===expected.length&&expected.every(value=>actual.includes(value));
   const verified=matches.length===1&&sameSet(row.allowedOps,body.allowedOps)&&sameSet(row.needApproval,body.needApproval)&&row.roomScopeText===(body.roomScopeText??null)&&row.status===(是改?body.status:'active')&&(是改||(row.templateCode===body.templateCode&&row.templateName===body.templateName&&row.cardType===body.cardType));
   模板={items:data.items,opLabels:data.opLabels,cardTypes:data.cardTypes};绘制模板();
   count.textContent=verified?'已读回确认岗位模板 '+String(receipt.roleTemplateId)+' 的提交字段；此为软件权限配置，不核实实体卡或设备授权。':'已读回模板列表，但目标或提交字段未一致；没有确认保存成功，请先核对，不要重复提交。';
   if(verified){解锁对话();close();}
   else status.textContent='没有确认目标模板字段一致，请关闭后核对原模板清单，不要重复提交。';
  }catch(error){if(busy===owner&&current())status.textContent='没有确认模板保存结果，请重新读取模板核对，不要重复提交。';}
  finally{if(busy===owner){if(current())解锁对话();busy=false;}}

 });
 const dialogBody=$('dialog-body'),anchor=dialogBody?.firstElementChild,status=$('tpl-form-status'),confirm=$('tpl-confirm'),table=$('role-templates'),count=$('tpl-count');
 /* 勾「允许」才允许勾「需审批」；取消「允许」时把「需审批」一并取消并禁用。
    不做这一步，界面能送出一份「审批项不属于允许项」的配置，只有服务端会拒。 */
 document.querySelectorAll('[data-tpl-allow]').forEach(x=>x.onchange=()=>{
  const 审=document.querySelector('[data-tpl-appr="'+x.dataset.tplAllow+'"]');
  if(!审)return;
  审.disabled=!x.checked;
  if(!x.checked)审.checked=false;
 });
 const 全=$('tpl-scope-all');
 if(全)全.onchange=()=>{const 盒=$('tpl-scope-box');if(盒)盒.hidden=全.checked;};
}

function 员工表单(项){
 if(busy||!auth)return;
 const identity=auth,targetId=项?.credentialId;
 const 是改=!!项;
 const 选项=员工模板.map(t=>'<option value="'+t.roleTemplateId+'"'+(项&&项.roleTemplateId===t.roleTemplateId?' selected':'')+'>'+esc(t.templateName)+'（'+esc(t.templateCode)+'）</option>').join('');
 dialog(是改?'修改员工 · '+项.staffNo:'新增员工',
  (是改?'<p>工号 <code>'+esc(项.staffNo)+'</code> 不在这里改（工号是登录名与审计依据，不是可随手改的标签）。</p>'
        :'<label class="db-field">工号<input id="staff-no" maxlength="32" autocomplete="off" placeholder="字母、数字、下划线或短横，2-32 位"></label>')
  +'<label class="db-field">姓名<input id="staff-nm" maxlength="64" autocomplete="off" value="'+esc(项?(项.staffName||''):'')+'"></label>'
  +'<label class="db-field">岗位<select id="staff-role">'+(是改?'' :'<option value="">请选择岗位</option>')+选项+'</select></label>'
  +(是改?'':'<label class="db-field">初始密码<input id="staff-pw" type="password" autocomplete="off" placeholder="至少 8 位，不能等于工号"></label>')
  +(员工模板.length?'':'<p class="db-side-note" role="alert">本酒店没有启用中的岗位模板，无法分配岗位。请先由管理员启用岗位模板后再新增员工。</p>')
  +'<p id="staff-form-status" role="status"></p>'
  +'<p class="db-side-note">岗位只改软件操作权限：改小岗位不会让已经发出去的卡失效，改大岗位也不会让卡能开更多门——卡能开哪些门由门锁按卡内权限执行。</p>'
  +(是改?'':'<p class="db-side-note">初始密码只设一次，设好要求该员工首次登录必须改密；页面上不回显密码，事后也查不到明文。新建账号需在正式员工登录入口完成首次登录改密；系统会按原登录流程提示，完成后才能进入业务页面。</p>'),
 是改?'保存修改':'创建账号',async()=>{
  const current=()=>auth===identity&&$('dialog-body')===dialogBody&&dialogBody?.firstElementChild===anchor&&$('staff-form-status')===status&&$('staff-nm')===nameInput&&$('staff-role')===roleInput&&status?.isConnected;
  if(busy||!current())return;
  const 状态=status;
  const 名=($('staff-nm').value||'').trim();
  const 岗位值=$('staff-role').value;
  if(!名){状态.textContent='请填写姓名。';return;}
  if(!岗位值){状态.textContent='请选择岗位；没有岗位时先让管理员配置岗位模板。';return;}
  if(!是改){
   const 号=($('staff-no').value||'').trim();
   if(!/^[A-Za-z0-9_-]{2,32}$/.test(号)){状态.textContent='工号只能用字母、数字、下划线或短横，长度 2-32 位。';return;}
   const 密=($('staff-pw').value||'');
   if(密.length<8){状态.textContent='初始密码至少 8 位。';return;}
  }
  const owner=Object.freeze({kind:'staff-profile-write'});busy=owner;锁对话();状态.textContent='正在保存…';
  try{
   if(是改){
    await api('/api/hotels/'+identity.hotelId+'/staff/'+targetId,{staffName:名,roleTemplateId:Number(岗位值)},'PATCH');
    if(busy!==owner||!current())return;
    解锁对话();close();
    await 刷新员工并提示('已读回确认 '+项.staffNo+' 的姓名与岗位。',Object.freeze({credentialId:targetId,staffName:名,roleTemplateId:Number(岗位值)}));
   }else{
    const 号=($('staff-no').value||'').trim();
    const 回执=await api('/api/hotels/'+identity.hotelId+'/staff',{staffNo:号,staffName:名,roleTemplateId:Number(岗位值),password:$('staff-pw').value});
    if(busy!==owner||!current())return;
    if(!回执||!Number.isSafeInteger(回执.credentialId)||回执.credentialId<=0)throw Error('创建回执不完整，请重新读取员工列表核对是否已建号，不要重复提交。');
    if(busy!==owner||!current())return;
    解锁对话();close();
    await 刷新员工并提示('已读回确认账号 '+号+' 的资料；首次登录须按原流程改密，密码结果不通过列表核实。',Object.freeze({credentialId:回执.credentialId,staffNo:号,staffName:名,roleTemplateId:Number(岗位值)}));
   }
  }catch(e){
   if(busy!==owner||!current())return;
   状态.textContent='没有确认资料保存成功；请重新读取员工列表核对，不要重复提交。';
  }finally{if(busy===owner){if(current())解锁对话();busy=false;}}
 });
 const dialogBody=$('dialog-body'),anchor=dialogBody?.firstElementChild,status=$('staff-form-status'),nameInput=$('staff-nm'),roleInput=$('staff-role');
}
function 员工重置密码(项){
 if(!项||busy||!auth)return;
 const identity=auth;
 dialog('重置密码 · '+项.staffNo,
  '<p>给 <code>'+esc(项.staffNo)+'</code> 设置一个新的初始密码，并要求其下次登录必须改密。</p>'
  +'<label class="db-field">新密码<input id="staff-pw" type="password" autocomplete="off" placeholder="至少 8 位，不能等于工号"></label>'
  +'<p id="staff-form-status" role="status"></p>'
  +'<p class="db-side-note">重置不需要知道原密码，也不显示明文。该账号现有的登录会被撤销，需要重新登录'+(项.credentialId===identity.credentialId?'——<b>这就是你自己，提交后你需要用新密码重新登录</b>':'')+'。这一步不改动任何卡片，也不改变他能不能开门。</p>',
 '确认重置',async()=>{
  const current=()=>auth===identity&&$('dialog-body')===dialogBody&&dialogBody?.firstElementChild===anchor&&$('staff-form-status')===status&&$('staff-pw')===passwordInput&&status?.isConnected;
  if(busy||!current())return;
  const 状态=status;
  const 密=($('staff-pw').value||'');
  if(密.length<8){状态.textContent='新密码至少 8 位。';return;}
  const owner=Object.freeze({kind:'staff-password-reset'});busy=owner;锁对话();状态.textContent='正在提交…';
  try{
   await api('/api/hotels/'+identity.hotelId+'/staff/'+项.credentialId+'/reset-password',{password:密});
   if(busy!==owner||!current())return;
   解锁对话();close();
   await 刷新员工并提示('已重置 '+项.staffNo+' 的密码，并要求下次登录改密。');
  }catch(e){
   if(busy!==owner||!current())return;
   状态.textContent='未确认密码重置结果，请核对原业务记录，不要重复提交。';
  }finally{if(busy===owner){if(current())解锁对话();busy=false;}}
 });
 const dialogBody=$('dialog-body'),anchor=dialogBody?.firstElementChild,status=$('staff-form-status'),passwordInput=$('staff-pw');
}
function 员工启停(项,目标){
 if(!项||busy||!auth)return;
 const identity=auth,targetId=项?.credentialId;
 const 停用=目标==='disabled';
 dialog((停用?'停用账号':'启用账号')+' · '+项.staffNo,
  '<p>'+(停用
    ?'停用后 <code>'+esc(项.staffNo)+'</code> 无法再登录本软件，下一次请求就会被拒绝。'
    :'启用后 <code>'+esc(项.staffNo)+'</code> 可以用自己的密码登录本软件。')
  +'</p>'
  +(停用?'<p class="db-side-note">停用<b>不等于</b>让他的卡失效：已经发出去的员工卡能开哪些门，仍由门锁按卡内权限执行。要收回卡的开门权限，需另行按卡务流程处理。</p>':'')
  +'<p id="staff-form-status" role="status"></p>',
 停用?'确认停用':'确认启用',async()=>{
  const current=()=>auth===identity&&$('dialog-body')===dialogBody&&dialogBody?.firstElementChild===anchor&&$('staff-form-status')===status&&status?.isConnected;
  if(busy||!current())return;
  const owner=Object.freeze({kind:'staff-status-write'});busy=owner;锁对话();status.textContent='正在提交…';
  try{
   await api('/api/hotels/'+identity.hotelId+'/staff/'+targetId,{status:目标},'PATCH');
   if(busy!==owner||!current())return;
   解锁对话();close();
   await 刷新员工并提示('已读回确认 '+项.staffNo+' 的账号状态。',Object.freeze({credentialId:targetId,status:目标}));
  }catch(e){
   if(busy!==owner||!current())return;
   status.textContent='没有确认启停成功；请重新读取员工状态核对，不要重复提交。';
  }finally{if(busy===owner){if(current())解锁对话();busy=false;}}
 });
 const dialogBody=$('dialog-body'),anchor=dialogBody?.firstElementChild,status=$('staff-form-status');
}

/* ------------------------------------------------------------------
 * 卡片管理：管理卡 / 功能卡（总卡、楼栋卡、楼层卡）
 *
 * 这一页说清三件事，少一件都会被现场读错：
 *   1) 这里只办**没有房号维度**的管理卡；客人住宿卡由房态入住流程办理，
 *      在两个地方都能发卡，就会绕过登记与续住绑定；
 *   2) 「哪些卡型能发行」由服务端能力表决定，前端不自己列一遍 ——
 *      厂商文档与本机 DLL 导出说了算，不按同名卡推断；
 *   3) 预览不等于写卡，确认也不等于写成功。没有写卡通道时必须明说没有写卡。
 *
 * 有效期只按「带时区的时间」交上去：用户选的是本机墙钟时间，这里补上本机偏移，
 * 服务端拒绝不带时区的串（猜时区会让卡早关或晚关几个小时）。
 * ------------------------------------------------------------------ */
const 卡片阻塞原因={multi_record_unverified:'需一次写多条记录/多扇区，语义未实测',no_vendor_method:'厂商文档与本机导出均无对应函数',needs_physical_card_route:'有厂商函数，但需持卡到锁上刷写，业务路径未定',out_of_scope:'不在卡片管理范围（客人住宿卡在房态办理）'};
const 卡片层级={software_validation_only:'参数校验 + 预览 + 软件读回核对（未做真实门验证）',not_implemented:'未实现',out_of_scope:'不适用'};

async function 载入卡片能力(){
 const 数据=await api('/api/hotels/'+auth.hotelId+'/manage-cards');
 if(!数据||!Array.isArray(数据.kinds)||typeof 数据.runtimeAvailable!=='boolean')
  throw Error('卡型能力表响应不完整，不能据此判断哪些卡能发行。');
 卡片能力=数据;
 if(卡片选中&&!数据.kinds.some(k=>k.kind===卡片选中))卡片选中='';
}
function renderCards(){
 document.body.classList.remove('db-frontdesk');
 标记导航('cards');
 $('connected-title').textContent='卡片管理';$('breadcrumb').textContent='卡片管理';
 $('connected-status').textContent='这里只办没有房号维度的管理卡；客人住宿卡在房态房间办理。哪种卡能发行以厂商文档与本机实测导出为准，不按同名卡推断。';
 $('connected-body').innerHTML='<section class="surface" style="padding:20px">'
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px">'
  +'<button class="button secondary" id="card-reload">重新读取卡型表</button>'
  +'<button class="button secondary" id="card-params-prepare">联网准备管理卡参数</button>'
  +'<button class="button secondary" id="cards-ai" aria-label="卡片管理AI帮助">AI</button>'
  +'<span class="db-side-note" id="card-count" role="status"></span></div>'
  /* 管理卡实时参数与客人卡离线参数分离：独立的人工准备入口 + 脱敏状态。
     状态区只改 textContent，不做整块 innerHTML 重画（避免像核实结果那样被刷新覆盖）。 */
  +'<section class="surface" style="padding:12px 14px;margin:0 0 14px;border:1px solid var(--line);border-radius:8px">'
  +'<p class="db-side-note" style="margin:0 0 6px">管理卡（总卡/楼栋卡/楼层卡）用<b>独立联网准备的实时参数</b>，'
  +'10 分钟有效；客人卡的离线参数缓存不会被复用。下面这个按钮只准备参数，<b>不写卡、不自动重试、不自动发行</b>。</p>'
  +'<span class="db-side-note" id="card-params-state" role="status"></span></section>'
  +'<div id="card-kinds"></div>'
  +'<div id="card-form" style="margin-top:16px"></div>'
  /* 回收面板：**内容由服务端能力表决定**，开关没开时这里是空节点（不是灰按钮）。
     一个看起来「点得动但永远失败」的按钮，比没有按钮更糟 —— 它会让人以为设备坏了。 */
  +'<div id="card-recycle"></div>'
  /* 待核实面板：没有它，一次「结果不明」就把操作员逼到「刷新页面重来」——
     而刷新页面会丢掉内存里的所有判断，只剩新操作号一条路，这正是要防的重写。 */
  +'<section class="surface" style="padding:16px;margin-top:18px">'
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px">'
  +'<h2 style="margin:0;font-size:17px">待核实的管理卡写入</h2>'
  +'<button class="button secondary" id="card-reviews-reload">只读刷新</button>'
  +'<span class="db-side-note" id="card-reviews-count" role="status" style="margin:0"></span></div>'
  +'<p class="db-side-note" style="margin:0 0 10px">这里列的是服务端已经记下「要写这张卡」、但还没拿到读回证据的记录。'
  +'<b>收口只能靠把卡放回读卡器读回来比对</b>，本页不提供「手工置成功」，也不允许换个操作号重来。</p>'
  +'<div id="card-reviews" role="status"></div></section>'
  +'<section class="surface" style="padding:16px;margin-top:18px;border:1px solid var(--line);border-radius:8px">'
  +'<h2 style="margin:0 0 6px;font-size:17px">管理卡操作对账（按操作号查）</h2>'
  +'<p class="db-side-note" style="margin:0 0 10px">回收或写卡「结果不明」时，用服务端给的操作号在这里<b>只读</b>追问这笔的真实收口状态。'
  +'<b>这个查询不重发任何写卡指令、不会触发回收、不要求「回收入口」打开</b>——任何时候都能用。</p>'
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end">'
  +'<label class="db-field" style="margin:0">操作号<input id="recycle-op-id" placeholder="操作号（8-4-4-4-12）" style="width:300px"></label>'
  +'<button class="button secondary" id="recycle-op-query">查询这笔的真实去向</button></div>'
  +'<p id="recycle-op-result" role="status" class="db-side-note" style="margin:8px 0 0"></p></section>'
  +'<p class="db-side-note">「参数校验 + 预览」意思是：这一页只把要写的楼栋/楼层/到期时间按厂商参数口径核对清楚，并且<b>没有真实写过任何一张卡</b>。真实写卡要经「确认写卡」并拿到读回证据，才在结果里说明已写入。</p>'
  +'</section>';
 $('card-reload').onclick=()=>{void 刷新卡片能力();};
 $('card-params-prepare').onclick=()=>{void 准备管理卡参数();};
 $('card-reviews-reload').onclick=()=>{void 刷新待核实管理卡();};
 $('recycle-op-query').onclick=()=>{void 查回收对账();};
 $('cards-ai').onclick=()=>{打开指导('卡片管理','cards','card-result-uncertain');};
 绘制卡型();
 绘制管理卡参数状态();
 绘制回收面板();
 /* 首次进入必须自己读一次：只画骨架不加载，页面会长期停在「尚未读取」，看起来像功能坏了。 */
 if(globalThis.当前卡务厂商==='tongxin'){
  $('card-reload').disabled=true;$('card-params-prepare').disabled=true;
  $('card-count').textContent='同欣管理卡能力与参数尚未接通；当前仅查询原软件台账。';
  $('card-params-state').textContent='同欣参数准备未启用，不读取旧厂商参数。';
  void 刷新待核实管理卡();
 }else{
  void (async()=>{await 刷新卡片能力();await 刷新待核实管理卡();})();
 }
}
async function 刷新卡片能力(){
 const 计=$('card-count');
 if(busy){if(计)计.textContent='上一次操作还没结束，稍后再试。';return;}
 busy=true;
 if(计)计.textContent='正在读取卡型表…';
 try{
  await 载入卡片能力();
  绘制卡型();
  绘制管理卡参数状态();
  绘制回收面板();
  if(计)计.textContent='已读取 '+卡片能力.kinds.length+' 个卡型；其中可发行 '+卡片能力.kinds.filter(k=>k.issuable).length+' 个。';
 }catch(e){
  /* 读不到就只说「这次没读到」，不能说成「这些卡都不能发」——那是两件事。 */
  卡片能力=null;绘制卡型();绘制管理卡参数状态();绘制回收面板();
  if(计)计.textContent='读取失败：'+e.message;
 }finally{busy=false;}
}

/* 管理卡实时参数：只显示服务端给的**脱敏元数据**（来源 / 已用毫秒 / 剩余毫秒）。
   参数值只留在服务端内存，本页既不接收也不显示；旧构建没有 params 字段时明确说「服务端未提供」，
   不能默认成「已准备」。状态区只改 textContent，避免整块重画把结论清掉。 */
function 绘制管理卡参数状态(覆盖){
 const 区=$('card-params-state');if(!区)return;
 const p=覆盖||(卡片能力&&卡片能力.params);
 if(!p){区.textContent=卡片能力===null
   ?'参数状态：卡型能力表未就绪（正在读取，或上次读取失败）；若持续如此请点「重新读取卡型表」。'
   :'参数状态：当前服务端未提供实时参数状态（可能是旧构建）。写管理卡会被零写拒绝，请先更新服务端。';
  return;}
 if(p.prepared===true&&p.freshForInit===true){
  区.textContent='实时参数已准备：来源 '+String(p.source||'')+'，已用 '+String(p.ageMs)+' ms，剩余 '+String(p.remainingMs)
   +' ms。10 分钟到期后需重新点「联网准备管理卡参数」；本页不显示参数内容。';
 }else{
  区.textContent='实时参数未准备或已过期。写管理卡前请先点「联网准备管理卡参数」；客人卡的离线参数不会被复用。';
 }
}

/* 独立的「联网准备管理卡参数」人工动作：
   按钮点一次 + 对话框再确认一次 → 只 POST 一次 {confirm:true} 取实时参数放进服务端内存。
   准备完成**不写卡、不清卡、不自动重试、不自动发起发行**；发行必须由人重新点「确认写卡」，
   并照常经过设备队列与清卡前新鲜度复核。失败也不自动重试，原有参数不动。 */
async function 准备管理卡参数(){
 if(!auth||busy)return;
 dialog('联网准备管理卡参数',
  '<p>这一步<b>只联网取一次管理卡专用实时参数</b>（官方 10 分钟有效），放进服务端内存。</p>'
  +'<p class="db-side-note">准备完成<b>不会写卡、不会清卡、不会自动重试，也不会自动发起发行</b>；'
  +'之后仍需由人重新选卡型、预览、点「确认写卡」，服务端会在同一设备队列内、清卡之前再复核一次新鲜度。'
  +'客人卡离线参数缓存不会被复用，本页也不显示参数内容。</p>'
  +'<p id="card-params-prepare-status" role="status"></p>',
  '确认联网准备',async()=>{
   if(busy)return;
   busy=true;锁对话();
   const 状=$('card-params-prepare-status');
   if(状)状.textContent='正在联网获取实时参数…';
   try{
    const 回=await api('/api/hotels/'+auth.hotelId+'/manage-cards/prepare-params',{confirm:true},'POST');
    /* 响应只有脱敏元数据；绝不把参数值写进页面。 */
    dialog('实时参数已准备好',
     '<p>来源 '+esc(String(回&&回.source||''))+'，已用 '+esc(String(回&&回.ageMs))+' ms，剩余 '
     +esc(String(回&&回.remainingMs))+' ms。</p>'
     +'<p class="db-side-note"><b>本次没有写卡</b>，也没有自动重试或自动发行。请回到卡型表重新点「确认写卡」；'
     +'排队或清卡前若已过期，服务端会零写拒绝，需要重新准备。</p>',
     '关闭',close);
    $('dialog-cancel').hidden=true;
    绘制管理卡参数状态(回);
   }catch(e){
    if(!auth){
     /* 不复用「登记结果尚未核实」的通用留痕：这里没有登记、也没有写卡，措辞必须各说各的。 */
     $('dialog-body').innerHTML='<p>'+esc(e.message)+'</p>'
      +'<p><b>登录已失效，本次没有取到参数、没有写卡。</b>重新登录后如仍需办理，请人工重新点「联网准备管理卡参数」。</p>';
     $('dialog-cancel').hidden=true;$('dialog-confirm').textContent='知道了';$('dialog-confirm').onclick=close;
     return;
    }
    dialog('联网准备未完成',
     '<p>'+esc(e.message)+'</p><p class="db-side-note">本次没有取到参数、没有写卡，也没有自动重试；'
     +'原有参数未被改动。需要的话请人工再点一次「联网准备管理卡参数」。</p>',
     '关闭',close);
    $('dialog-cancel').hidden=true;
    绘制管理卡参数状态();
   }finally{busy=false;解锁对话();}
  });
}

/* 待核实管理卡写入：列表 + 读回核实。
   为什么必须有这一块：一次「结果不明」之后，操作员唯一的出路如果是「刷新页面重来」，
   那就等于把服务端台账的拦截当成不存在 —— 刷新后内存里的判断全丢，只剩新操作号一条路。
   这里把服务端记下的记录摊开，并且只给一个动作：把卡放回去读回来比对。 */
async function 载入待核实管理卡(){
 const 数据=await api('/api/hotels/'+auth.hotelId+'/manage-cards/reviews');
 if(!数据||!Array.isArray(数据.items))
  throw Error('待核实列表响应不完整，不能据此判断有没有未结清的写入。');
 return 数据;
}
async function 刷新待核实管理卡(){
 const 区=$('card-reviews'),计=$('card-reviews-count');
 if(!区||!计)return;
 if(busy){计.textContent='上一次操作还没结束，稍后再试。';return;}
 busy=true;计.textContent='正在读取待核实记录…';
 try{
  const 数据=await 载入待核实管理卡();
  绘制待核实管理卡(数据);
  计.textContent=globalThis.当前卡务厂商==='tongxin'?'仅原软件管理卡台账，共 '+数据.items.length+' 笔；同欣读回尚未接通，不代表厂家完整历史。':数据.items.length===0?'没有未结清的管理卡写入。':'有 '+数据.items.length+' 笔待核实：先放回原卡做读回核实，不要重写。';
 }catch(e){
  /* 读不到 ≠ 没有待核实记录。这两句话必须分开说清楚。 */
  区.innerHTML='<p role="alert" style="color:#b00020">'+esc(e.message)+'</p>'
   +'<p class="db-side-note">这不代表「没有待核实记录」，只代表这次没读到。请先处理写卡结果，再点「只读刷新」核对。</p>';
  计.textContent='读取失败';
 }finally{busy=false;}
}
function 绘制待核实管理卡(数据){
 const 区=$('card-reviews');if(!区)return;
 if(数据.items.length===0){区.innerHTML='<p class="db-side-note" style="margin:0">当前没有未结清的管理卡写入。</p>';return;}
 区.innerHTML='<ul style="margin:0;padding-left:0;list-style:none">'+数据.items.map(x=>{
  /* 卡号只留末四位：完整 UID 是卡身份，页面上没必要整串铺开。 */
  const 尾=String(x.cardNumber||'').slice(-4);
  return '<li style="border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin-bottom:8px">'
   +'<div style="font-size:13px">卡号尾号 <code>'+esc(尾)+'</code>　'
   +'<span class="db-side-note">登记时间 '+esc(时刻(x.createdAt))+(x.reason?'　原因 '+esc(x.reason):'')+'</span></div>'
   +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px">'
   +'<button class="button secondary" style="padding:4px 10px;font-size:12px" data-verify="'+esc(x.reviewId)+'" '+(globalThis.当前卡务厂商==='tongxin'?'disabled':'')+'>'+(globalThis.当前卡务厂商==='tongxin'?'同欣读回尚未接通':'放回这张卡 · 读回核实')+'</button>'
   +'<span class="db-side-note" data-verify-status="'+esc(x.reviewId)+'"></span></div></li>';
 }).join('')+'</ul>'+'<p class="db-side-note" style="margin:6px 0 0">'+esc(数据.note||'')+'</p>';
 区.querySelectorAll('[data-verify]').forEach(b=>b.onclick=()=>{void 核实管理卡(b.dataset.verify,b);});
}
/* 独立于「待核实列表」的反馈区：列表会被整块重画（已结清项也会被移除），
   那条结论随之消失；这里把本次核实结论写进列表**之外**的一个节点，重画之后仍可见。
   只在第一次需要时创建一次，之后只改文字，不重复建。 */
function 管理卡反馈(文本){
 const 区=$('card-reviews');if(!区)return;
 const 父=区.parentElement;if(!父)return;
 let 条=父.querySelector('[data-reviews-feedback]');
 if(!条){
  条=document.createElement('p');
  条.setAttribute('data-reviews-feedback','');
  条.className='db-side-note';
  条.style.margin='6px 0 0';
  父.insertBefore(条,区);
 }
 if(!文本){条.textContent='';return;}
 条.textContent='上次核实结论：'+文本;
}
async function 核实管理卡(reviewId,钮){
 if(busy||!reviewId)return;
 if(globalThis.当前卡务厂商==='tongxin'){管理卡反馈('同欣读回核实尚未接通，当前仅可查询原软件台账。');return;}
 const 状态=document.querySelector('[data-verify-status="'+reviewId+'"]');
 busy=true;if(钮)钮.disabled=true;
 if(状态)状态.textContent='正在读卡比对…';
 管理卡反馈('');  // 清掉上次的结论，避免与本次混淆
 try{
  /* 服务端要求显式 `confirm:true`（这条会读卡，不接受默认确认）。
     点「放回这张卡 · 读回核实」本身就是操作员的明确动作，所以在这里带上确认位，
     不再弹第二层对话框 —— 多一层只会让人盲点。 */
  const 果=await api('/api/hotels/'+auth.hotelId+'/manage-cards/reviews/'+encodeURIComponent(reviewId)+'/verify',{confirm:true},'POST');
  const 说明=(果&&果.message)?String(果.message):'服务端没有给出结论。';
  /* 只有明确 written 才解除「本页不要再写」的锁。
     unclear / not_written 都保持锁定：前者是没读清，后者本来就该换卡重来而不是重写。 */
  if(果&&果.state==='written'){
   管理卡提交待核对=false;
   /* 该项已结清，会从待核实列表移除。先解「本页不要再写」的锁、放掉 busy，再重画列表（该项应移出），
      最后把结论写进**独立于列表**的反馈区——无论列表重画成功与否，已写入的结论都恒定可见
      （避免列表刷新万一报错把成功结论覆盖成刷新错误）。 */
   busy=false;
   try{ await 刷新待核实管理卡(); }catch(_){ /* 列表刷新失败不影响已写入结论；反馈区仍保留 */ }
   管理卡反馈(说明);
   return;
  }
  /* unclear / not_written：该项仍在列表里。若无条件整块重画，刚写好的结论会瞬间被清空——
     这正是之前「点了没任何反应」的根因。这里**就地**把结论写回状态位、不重画，结论恒定可见；
     同时写进反馈区，覆盖用户事后手动点「只读刷新」导致列表被重画的情形。 */
  if(状态)状态.textContent=说明;
  管理卡反馈(说明);
 }catch(e){
  if(!auth){会话失效留痕(e.message);return;}
  if(状态)状态.textContent=e.message;
  管理卡反馈(e.message);
 }finally{busy=false;if(钮)钮.disabled=false;}
}

/* ------------------------------------------------------------------
 * 回收管理卡（反初始化成空白卡）—— **默认不显示，以服务端为准**
 *
 * 四条硬约束，缺一条都会在破坏性操作上出事：
 *  1) 面板只在能力表明确 `recycle.enabled === true` 时渲染。旧构建没这个字段 = 不渲染；
 *     开关关着 = 不渲染。前端不猜、不自己开、也不显示一个「点了必然失败」的灰按钮。
 *  2) 「读取并核对」与「执行回收」是**两次用户动作**。读卡到反初始化之间要留出人工比对的时间 ——
 *     中途换卡是真实风险，一气呵成等于把这道保护抹掉。
 *  3) 卡号不给手改：执行时交回的是**服务端读到的那一串**，操作员改不了，也就不存在
 *     「我要收另一张卡」却当成同一张的情况。
 *  4) 凡是「未确认」，界面**不出现任何形似重试的按钮**，也不自动重试。
 *     厂商手册表明空白卡本身也可能回 106，严格判据会把真成功判成未确认 —— 这正是不能自动重试的原因。
 * ------------------------------------------------------------------ */
const 回收阻塞文案={
 card_uid_mismatch:'现在放的这张卡不是刚才核对的那一张（卡身份变了）',
 card_state_unreadable:'卡内容读不清（既不是空卡，也不是合法的单条记录）',
 card_state_unresolved:'卡内酒店数据读不出（厂商 106：可能是空白卡、别家酒店的卡或扇区不匹配）',
 card_holds_permission:'这张卡上还有客人房间权限，不是管理卡',
 recycle_card_unexpected:'卡形态与所选管理卡不符（不是一条「门锁 MAC 全零、不允许开反锁」的记录，或楼栋/楼层号对不上）',
 card_review_pending:'这张卡还有一笔未核实的操作，必须先核实'
};
function 绘制回收面板(){
 const 区=$('card-recycle');if(!区)return;
 /* 拿不到能力表、或服务端没给 recycle 字段（旧构建）→ 一律不显示。 */
 const 状=卡片能力&&卡片能力.recycle;
 if(!状||状.enabled!==true){
   /* 能力表读失败时也走这里：`卡片能力===null` 说明这次没读到，不能据此说「不开放」，
      但也不能显示一个可用入口。所以不渲染，并在卡型表区域已有「读取失败」提示兜底。 */
   区.innerHTML='';回收核对=null;return;
 }
 if(状.ready!==true){
   const 缺=(状.blockers||[]).map(x=>回收阻塞文案[x]||String(x)).join('、');
   区.innerHTML='<section class="surface" style="padding:14px;margin-top:18px;border:1px solid var(--line);border-radius:8px">'
    +'<h2 style="margin:0 0 6px;font-size:17px">回收管理卡（反初始化）</h2>'
    +'<p role="alert" style="margin:0;color:#8a5a00;font-size:13px">本机链路不齐，暂时不能回收：'+esc(缺||'本机缺少写卡通道或台账')+'。'
    +'<b>本次没有读卡、没有改卡。</b></p></section>';
   return;
 }
 区.innerHTML='<section class="surface" style="padding:14px;margin-top:18px;border:1px solid #f0d9a8;background:#fffdf7;border-radius:8px">'
  +'<h2 style="margin:0 0 6px;font-size:17px">回收管理卡（反初始化）</h2>'
  +'<p class="db-side-note" style="margin:0 0 10px">这一步会把这张管理卡<b>反初始化成空白卡，卡内权限与酒店绑定都会消失，不可恢复</b>。'
  +'先「读取并核对」（只读），看清放的是哪张卡、形态对不对，再单独确认回收。</p>'
  +'<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">'
  +'<label class="db-field" style="margin:0">卡型<select id="recycle-kind">'
  +'<option value="master">总卡</option><option value="building">楼栋卡</option><option value="floor">楼层卡</option></select></label>'
  +'<label class="db-field" style="margin:0">楼栋号<input id="recycle-build" type="number" min="0" max="254" step="1" value="0"></label>'
  +'<label class="db-field" style="margin:0">楼层号<input id="recycle-floor" type="number" min="0" max="255" step="1" value="0"></label>'
  +'<button class="button secondary" id="recycle-inspect-btn">读取并核对</button></div>'
  +'<div id="recycle-result" role="status" style="margin-top:12px"></div></section>';
 const 型=$('recycle-kind'),楼=$('recycle-build'),层=$('recycle-floor');
 const 同步编号=()=>{
   const k=型.value;
   /* 总卡固定 0/0；楼栋卡楼层固定 0；楼层卡两个都要。把不该填的位置禁用，
      比让人填完再被拒要清楚得多（后端照样会校验一遍）。 */
   楼.disabled=k==='master';层.disabled=k!=='floor';
   if(k==='master'){楼.value='0';层.value='0';}
   else if(k==='building'){层.value='0';if(!(Number(楼.value)>=1))楼.value='1';}
   else{if(!(Number(楼.value)>=1))楼.value='1';if(!(Number(层.value)>=1))层.value='1';}
   回收核对=null;绘制回收结果(null);
 };
 型.onchange=同步编号;
 同步编号();
 $('recycle-inspect-btn').onclick=()=>{void 回收读取核对();};
 绘制回收结果(回收核对);
}
function 回收请求体(){
 return {cardKind:$('recycle-kind').value,buildNo:Number($('recycle-build').value),floorNo:Number($('recycle-floor').value)};
}
function 绘制回收结果(核对){
 const 区=$('recycle-result');if(!区)return;
 if(!核对){区.innerHTML='';return;}
 const 尾=esc(String(核对.uidTail||'****'));
 const 头='<p style="margin:0 0 6px;font-size:13px">卡号尾号 <code>'+尾+'</code>　卡型吻合：'
  +(核对.cardKindMatches?'是':'<b style="color:#b00020">否</b>')
  +(核对.identityChecked?'　已与声明卡号比对':'　<b>首次核对（未声明卡号，未做防换卡比对）</b>')+'</p>';
 if(核对.recyclable===true){
   区.innerHTML=头+'<p style="margin:0 0 8px;color:#1a7f43;font-weight:600">可以回收：这是一张与所选卡型吻合的本酒店管理卡。</p>'
    +'<button class="button primary" id="recycle-go-btn">执行回收（不可恢复）</button>';
   const 钮=$('recycle-go-btn');if(钮)钮.onclick=()=>{void 执行回收();};
 }else{
   const 因=(核对.blockers||[]).map(x=>回收阻塞文案[x]||String(x));
   区.innerHTML=头+'<p role="alert" style="margin:0;color:#b00020;font-weight:600">不能回收：'+esc(因.join('；')||'原因未明')+'。</p>'
    +'<p class="db-side-note" style="margin:4px 0 0">本次只读核对，<b>没有改卡、没有落台账、没有反初始化</b>。'
    +'请按上面的原因换卡或先处理未结清记录，再重新「读取并核对」。</p>';
 }
}
async function 回收读取核对(){
 if(busy||!auth)return;
 const 区=$('recycle-result');
 busy=true;回收核对=null;绘制回收结果(null);
 if(区)区.innerHTML='<p style="margin:0">正在读卡核对（只读，不改卡）…</p>';
 try{
  /* 首次核对**不带卡号**：操作员本来就不该手抄 10 位卡号。读到的身份由服务端回传，
     执行回收时再原样交回去做防换卡比对。 */
  const 果=await api('/api/hotels/'+auth.hotelId+'/manage-cards/recycle-inspect',{...回收请求体(),confirm:true},'POST');
  if(!果||果.ok!==true)throw Error('服务端没有给出核对结论，不能据此判断这张卡能不能回收。');
  回收核对=果;绘制回收结果(果);
 }catch(e){
  if(!auth){会话失效留痕(e.message);return;}
  /* 读卡失败 ≠ 卡不能回收。两句话必须分开：这里只是「这次没读到」。 */
  if(区)区.innerHTML='<p role="alert" style="margin:0;color:#b00020">'+esc(e.message)+'</p>'
   +'<p class="db-side-note" style="margin:4px 0 0">这只代表<b>这次没读到</b>，不代表这张卡不能回收。'
   +'任何情况下都<b>没有</b>发生反初始化。</p>';
 }finally{busy=false;}
}
async function 执行回收(){
 if(busy||!auth||!回收核对||回收核对.recyclable!==true)return;
 const 主体=回收请求体();
 const 尾=esc(String(回收核对.uidTail||'****'));
 const 卡号=回收核对.cardNumber;
 if(typeof 卡号!=='string'||卡号===''){dialog('核对结果不完整','<p>这次核对没有拿到可回传的卡号，无法做防换卡比对。请重新「读取并核对」。</p>','知道了',close);return;}
 dialog('确认回收管理卡（不可恢复）',
  '<p>将要反初始化的是卡号尾号 <b>'+尾+'</b> 的这张卡（卡型 '
  +esc({master:'总卡',building:'楼栋卡',floor:'楼层卡'}[主体.cardKind]||主体.cardKind)
  +'，楼栋 '+esc(String(主体.buildNo))+' / 楼层 '+esc(String(主体.floorNo))+'）。</p>'
  +'<p><b>反初始化后，卡内记录与酒店绑定都会被抹掉，无法恢复。</b>请最后目视核对一次读卡器里的卡。</p>'
  +'<p class="db-side-note" style="margin:0">如果这张卡其实是别的卡，请点「取消」并重新「读取并核对」。</p>'
  +'<p id="recycle-status" role="status" style="margin:8px 0 0"></p>',
 '确认回收',async()=>{
  if(busy)return;
  const 状=$('recycle-status');
  let 停=false;
  busy=true;锁对话();if(状)状.textContent='正在反初始化并读回确认…';
  try{
   const 果=await api('/api/hotels/'+auth.hotelId+'/manage-cards/recycle',{...主体,expectedUid:卡号,confirm:true},'POST');
   /* 只有明确 recycled 且 blankConfirmed 才算「卡已变空白」。缺一个字段都不许推测。 */
   if(!果||果.recycled!==true||果.blankConfirmed!==true)
     throw Error('服务端没有确认「已反初始化且读回为空」，不能当成已回收。请保持卡片现状，先只读核对。');
   回收核对=null;
   busy=false;解锁对话();close();
   if(果.ledgerReconcileFailed===true){
    /* 卡确实清空了，但台账收口没确认。**绝不引导重试** —— 再点一次就是对一张已空的卡再反初始化。
       改为提供「按操作号对账（只读）」自助入口：填入本笔操作号并直接查库里真实收口状态，
       同样不重发回收、不自动重试（对账路由本身也不要求回收入口打开）。 */
    const 编号=String(果.operationId||'');
    dialog('卡已清空，台账收口未确认',
     '<p>这张卡<b>已经反初始化并读回为空</b>，请不要重复回收。</p>'
     +'<p>但服务端台账的收口状态未确认。本笔操作号：<code>'+esc(编号)+'</code></p>'
     +'<p class="db-side-note">「回收入口」关着时也能自查：用下面这个按钮按操作号<b>只读</b>核对这笔的真实收口状态；'
     +'<b>本次不会自动重发回收指令，也不会自动重试。</b></p>'
     +'<button class="button secondary" id="dlg-reconcile-btn" style="margin-top:6px">按操作号对账（只读）</button>',
     '知道了',close);
    $('dialog-cancel').hidden=true;
    const 对账钮=document.getElementById('dlg-reconcile-btn');
    if(对账钮)对账钮.onclick=()=>{const 框=document.getElementById('recycle-op-id');if(框)框.value=编号;close();void 查回收对账();};
   }else{
    dialog('已回收','<p>这张卡已反初始化，并已读回确认为空白卡。操作号 <code>'+esc(String(果.operationId||''))+'</code>。</p>'
     +'<p class="db-side-note">卡已变空白，可以按需重新发行。本次没有自动重试，也没有自动做别的改动。</p>','关闭',close);
    $('dialog-cancel').hidden=true;
   }
   const 区=$('recycle-result');if(区)区.innerHTML='<p style="margin:0;color:#1a7f43;font-weight:600">上一张卡已回收（已读回确认为空白）。</p>'
    +'<p class="db-side-note" style="margin:4px 0 0">要回收下一张，请放卡后重新「读取并核对」。</p>';
  }catch(e){
   if(!auth){会话失效留痕(e.message);return;}
   回收核对=null;
   /* 操作号取得链路：落意图之后服务端才回传 operationId；落意图之前被拦（防换卡/106/同卡占用/台账缺失）
      或响应丢失（超时/断网，整段响应没拿到）都没有可查的操作号。两者必须分别措辞，绝不能暗示「一定能按号查询」。 */
   const 编号=(e&&typeof e.operationId==='string'&&e.operationId)?e.operationId:'';
   if(e.已拒绝){
    /* 确定零写：原因表里每条都写明「没有改卡」，可以改完再来一次（会重新核对）。 */
    if(状)状.innerHTML=esc(e.message)+'<br><b>这一笔没有改卡。</b>'
     +(编号?' 本笔操作号 <code>'+esc(编号)+'</code>，可按号查询确认未写入。':'')
     +'请按原因处理后再重新「读取并核对」。';
   }else{
    /* 结果不明 / 106（card_state_unresolved）：卡状态不确定或读不出。停手、保留待核实、不提供任何重试入口。
       判据与后端 src/domain/recycleResultPolicy.ts 的「回收禁止自动重试 / 回收保留待核实」同一组：
       凡落在这些码上，界面不渲染重试按钮、也不自动再点。 */
    停=true;
    if(编号){
     /* 拿到了操作号：明确给出，并引导用本页下方的「按操作号对账（只读）」追问真实收口状态；
        同样不重发回收、不自动重试。 */
     if(状)状.innerHTML=esc(e.message)+'<br><b>已停止，保留待核实，禁止自动重试。</b>'
      +'本笔操作号：<code>'+esc(编号)+'</code>。可用本页下方「管理卡操作对账（按操作号查）」只读追问这笔的真实收口状态；本次不会自动重发回收指令。';
    }else{
     /* 没拿到操作号（落意图前被拦 / 响应丢失）：诚实说明不能保证可按号查询，
        引导只读核对与人工核查，绝不暗示一定能查到。 */
     const 丢失=(e&&e.响应丢失)?'请求超时或网络未连通，服务端是否落了记录未知':'本次在落意图之前被拦下，或服务端未回传操作号';
     if(状)状.innerHTML=esc(e.message)+'<br><b>已停止，保留待核实，禁止自动重试。</b>'
      +'<b>本次未能取得操作号（'+丢失+'）：不能保证可按号查询。</b>'
      +'请保持卡片现状，做只读核对：把卡放回读卡器读回内容确认现状；或请管理员按其他线索（台账/日志）核查。不要重发回收指令。';
    }
   }
  }finally{
   busy=false;解锁对话();
   if(停){const 钮=$('dialog-confirm');if(钮){钮.disabled=true;钮.textContent='已停止，请先只读核对';}}
   /* 任何一次尝试之后都不许拿旧结论再点一次。 */
   const 区=$('recycle-result');
   if(区&&(区.querySelector('#recycle-go-btn')||区.textContent.indexOf('可以回收')>=0))区.innerHTML='';
  }
 });
}

function 绘制卡型(){
 const 框=$('card-kinds');if(!框)return; if(卡片能力===null){
  框.innerHTML='<p role="alert" style="color:#b00020">卡型表尚未读取成功。这不代表哪张卡不能发行，只是这次没读到；请点「重新读取卡型表」再核对。</p>';
  绘制卡片表单();
  return;
 }
 const 头=['卡型','能不能发行','范围','厂商方法','已验证层级',''];
 框.innerHTML='<table id="card-kind-table" style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>'
  +头.map(h=>'<th style="text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);font-weight:600">'+h+'</th>').join('')
  +'</tr></thead><tbody>'+卡片能力.kinds.map(k=>{
   const 能=k.issuable
    ?'<b style="color:#1a7f43">可校验</b>'
    :'<b style="color:#8a5a00">不可发行</b><br><span style="font-size:11px;color:#6b6f6c">'+esc(卡片阻塞原因[k.blockedReason]||String(k.blockedReason))+'</span>';
   return '<tr data-kind="'+esc(k.kind)+'">'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)"><code>'+esc(k.kind)+'</code><br>'+esc(k.label)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+能+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+esc(k.scopeText)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+(k.vendorMethod?'<code>'+esc(k.vendorMethod)+'</code>':'—')+'<br><span style="font-size:11px;color:#6b6f6c">'+esc(k.vendorEvidence==='manual_and_export'?'手册原文 + 本机导出':(k.vendorEvidence==='manual_only'?'仅手册':'无厂商证据'))+'</span></td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+esc(卡片层级[k.verifiedLevel]||k.verifiedLevel)+'</td>'
    +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)"><button class="button secondary" style="padding:4px 9px;font-size:12px" data-card-pick="'+esc(k.kind)+'"'+(卡片选中===k.kind?' disabled':'')+'>'+(卡片选中===k.kind?'已选':'选它')+'</button></td>'
    +'</tr>';
  }).join('')+'</tbody></table>';
 框.querySelectorAll('[data-card-pick]').forEach(b=>b.onclick=()=>{
   卡片选中=b.dataset.cardPick;卡片预览=null;绘制卡型();绘制卡片表单();
   /* 选完卡型立刻把参数表单滚进视野并聚焦第一个输入框。
      表单在卡型表下方，不主动滚过去的话，操作员会以为「点了没反应」——
      这正是现场反馈「选卡后要自己找表单」的那一条。 */
   const 表=$('card-issue-form')||$('card-blocked');
   if(表&&typeof 表.scrollIntoView==='function')表.scrollIntoView({block:'nearest',behavior:'smooth'});
   const 首=$('card-buildNo')||$('card-floorNo')||$('card-endDate');
   if(首&&typeof 首.focus==='function')首.focus();
  });
 绘制卡片表单();
}
/* 到期时间分成「日期 + 时间」两个框，而不是一个 `datetime-local`：
   后者在部分浏览器/语言环境下渲染成 12 小时制（上午/下午），现场很容易把 20:30 看成 08:30。
   时间框用 `lang="en-GB"` 让 Chromium 走 24 小时制，下面再给一行 24 小时制的回显互相校对。
   拼出来的内部串仍是既有的 `YYYY-MM-DDTHH:MM`，交给 `提交时间()` 补 +08:00 —— 口径不变。 */
function 卡片本地分钟(){
 const 日=$('card-endDate'),钟=$('card-endTime');
 const d=日?String(日.value||'').trim():'', t=钟?String(钟.value||'').trim():'';
 if(!d||!t)return '';
 return d+'T'+t;
}
function 刷新卡片时刻回显(){
 const 区=$('card-time-echo');if(!区)return;
 const 串=卡片本地分钟();
 if(!串){区.textContent='请把日期和时间都填上（24 小时制，例如 20:30）。';return;}
 if(解析分钟(串)===null){区.textContent='这个日期或时间不成立（例如 2 月 30 日、或 24:00），请重新填写。';return;}
 区.textContent='将写入的到期时刻：'+串.replace('T',' ')+'（24 小时制 · 北京时间）';
}
function 卡片表单值(){
 const 体={cardKind:卡片选中};
 const 楼=$('card-buildNo'),层=$('card-floorNo');
 if(楼&&楼.value!=='')体.buildNo=Number(楼.value);
 if(层&&层.value!=='')体.floorNo=Number(层.value);
 体.endDate=卡片到期ISO(卡片本地分钟());
 return 体;
}
/* 用户选的是「北京时间墙钟」；服务端只收带显式时区的时间串，这里按项目既有口径补 +08:00。
   刻意不用浏览器本地偏移：操作员机器可能在别的时区，而门锁按酒店本地时间判有效期，
   用本机偏移会让同一串时间在不同电脑上写成不同时刻。 */
function 卡片到期ISO(本地值){return 提交时间(本地值);}
function 绘制卡片表单(){
 const 框=$('card-form');if(!框)return;
 if(卡片能力===null){框.innerHTML='';return;}
 const 选=卡片能力.kinds.find(k=>k.kind===卡片选中);
 if(!选){
  框.innerHTML='<p class="db-side-note">在上面选一个卡型，看它的参数与能不能发行。</p>';
  return;
 }
 if(!选.issuable){
  /* 不可发行的卡型照样把原因摊开说，而不是从列表里删掉。
     删掉会让人以为「本系统没有这个功能」，摊开才看得出是厂商能力不够还是业务没定。 */
  框.innerHTML='<section id="card-blocked" style="border:1px solid var(--line);border-radius:8px;padding:14px">'
   +'<h3 style="margin:0 0 8px">'+esc(选.label)+'（'+esc(选.kind)+'）· 不可发行</h3>'
   +'<p role="alert" style="color:#8a5a00">原因：'+esc(卡片阻塞原因[选.blockedReason]||String(选.blockedReason))+'</p>'
   +'<p style="font-size:12px;line-height:1.8">'+esc(选.note)+'</p>'
   +'<p class="db-side-note">本页不提供这个卡型的写卡入口，也不会用「模拟成功」代替真实写卡。</p></section>';
  return;
 }
 let 字段='';
 if(选.fields.includes('buildNo'))字段+='<label class="db-field">楼栋号（1-254）<input id="card-buildNo" type="number" min="1" max="254" step="1" inputmode="numeric"></label>';
 if(选.fields.includes('floorNo'))字段+='<label class="db-field">楼层号（1-255）<input id="card-floorNo" type="number" min="1" max="255" step="1" inputmode="numeric"></label>';
 /* 默认值仍走 `本地分钟()`（同一个函数既生成默认值也做合法性回写比对），再拆成日期与时间两段。 */
 const 默认分钟串=本地分钟(new Date(Date.now()+30*86400000));
 const 默认日=默认分钟串.slice(0,10),默认钟=默认分钟串.slice(11,16);
 字段+='<hr style="border:0;border-top:1px solid var(--line);margin:12px 0">'
  +'<label class="db-field">到期日期（北京时间）<input id="card-endDate" type="date" value="'+esc(默认日)+'"></label>'
  +'<label class="db-field">到期时间（24 小时制，北京时间）<input id="card-endTime" type="time" step="60" lang="en-GB" value="'+esc(默认钟)+'"></label>'
  +'<p class="db-side-note" id="card-time-echo" role="status" style="margin:2px 0 0"></p>';
 const 固定=[];
 if(选.fixed.buildNo!==null)固定.push('楼栋号固定 '+选.fixed.buildNo);
 if(选.fixed.floorNo!==null)固定.push('楼层号固定 '+选.fixed.floorNo);
 if(选.fixed.mac!==null)固定.push('门锁 MAC 固定 '+选.fixed.mac);
 const 未接=卡片能力.runtimeAvailable===false;
 框.innerHTML='<section id="card-issue-form" style="border:1px solid var(--line);border-radius:8px;padding:14px">'
  +'<h3 style="margin:0 0 4px">发行 '+esc(选.label)+'</h3>'
  +'<p class="db-side-note" style="margin-top:0">'+esc(选.scopeText)+'　|　厂商方法 <code>'+esc(选.vendorMethod||'')+'</code>　|　'+esc(固定.join('、')||'无固定位')+'</p>'
  +字段
  /* 反锁用普通文字，不用只读输入框：只读框看着像「可以改，只是暂时锁住」，
     容易被当成待填项，而这里的值是服务端钉死的。 */
  +'<p class="db-field" style="margin:10px 0">反锁权限<div style="margin-top:4px;padding:7px 8px;border:1px solid #e2e6e2;border-radius:5px;background:#f4f5f4;color:#5d6a60;font-size:13px">不允许（本系统一律写 false，且未经真实门验证）</div></p>'
  +(未接?'<p role="alert" id="card-runtime-warning" style="background:#fff6e5;border:1px solid #f0d9a8;border-radius:6px;padding:9px 11px;font-size:12px;color:#6b4c00">本机<b>没有接入写卡通道</b>：点「确认写卡」会明确告知「没有写卡」，不会写坏卡，也不会假装成功。</p>':'')
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px">'
  +'<button class="button primary" id="card-preview-btn">预览参数</button>'
  +'<button class="button secondary" id="card-issue-btn">确认写卡</button></div>'
  +'<div id="card-preview" role="status" style="margin-top:12px"></div></section>';
 $('card-preview-btn').onclick=()=>{void 卡片预览请求();};
 $('card-issue-btn').onclick=()=>{void 卡片确认写卡();};
 const 日=$('card-endDate'),钟=$('card-endTime');
 if(日)日.oninput=刷新卡片时刻回显;
 if(钟)钟.oninput=刷新卡片时刻回显;
 刷新卡片时刻回显();
 if(卡片预览)绘制卡片预览(卡片预览);
}
async function 卡片预览请求(){
 const 区=$('card-preview');if(!区||busy)return;
 busy=true;卡片预览=null;
 区.innerHTML='<p>正在按厂商参数口径校验…</p>';
 try{
  const 预=await api('/api/hotels/'+auth.hotelId+'/manage-cards/preview',卡片表单值());
  卡片预览=预;绘制卡片预览(预);
 }catch(e){
  卡片预览=null;
  区.innerHTML='<p role="alert" style="color:#b00020">'+esc(e.message)+'</p><p class="db-side-note">参数没通过校验，因此没有生成预览，也没有写卡。</p>';
 }finally{busy=false;}
}
/* 服务端给的是 UTC ISO；给人看要换成酒店本地时间，同时保留原串便于核对。 */
function 卡片北京时刻(iso){
 const t=Date.parse(iso);
 if(!Number.isFinite(t))return '—';
 return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'medium',timeStyle:'short'}).format(new Date(t));
}
function 绘制卡片预览(预){ const 区=$('card-preview');if(!区)return;
 const 记=预.vendor&&预.vendor.record?预.vendor.record:null;
 区.innerHTML='<section id="card-preview-box" style="border:1px solid #cfe0d2;background:#f7faf7;border-radius:8px;padding:12px">'
  +'<h4 style="margin:0 0 6px">写卡预览 · '+esc(预.label||'')+'</h4>'
  +'<p id="card-preview-nowrite" style="margin:0 0 8px;font-weight:600;color:#1a7f43">本次只是预览，没有写卡。</p>'
  +'<table style="font-size:12px;border-collapse:collapse">'
  +'<tr><td style="padding:3px 10px 3px 0;color:#5d6a60">范围</td><td>楼栋 '+esc(String(预.scope.buildNo))+' / 楼层 '+esc(String(预.scope.floorNo))+' / 门锁 MAC <code>'+esc(预.scope.mac)+'</code></td></tr>'
  +'<tr><td style="padding:3px 10px 3px 0;color:#5d6a60">到期时间</td><td><code>'+esc(预.validity.endDate)+'</code>（北京 '+esc(卡片北京时刻(预.validity.endDate))+'，还剩约 '+esc(String(预.validity.days))+' 天）</td></tr>'
  +'<tr><td style="padding:3px 10px 3px 0;color:#5d6a60">反锁权限</td><td>'+(预.allowLockOut?'允许':'不允许')+'</td></tr>'
  +'<tr><td style="padding:3px 10px 3px 0;color:#5d6a60">厂商方法</td><td><code>'+esc(预.vendor.method)+'</code></td></tr>'
  +(记?'<tr><td style="padding:3px 10px 3px 0;color:#5d6a60">将写入的记录</td><td><code>buildNo='+esc(String(记.buildNo))+', floorNo='+esc(String(记.floorNo))+', mac='+esc(记.mac)+', timestamp='+esc(String(记.timestamp))+', allowLockOut='+esc(String(记.allowLockOut))+'</code></td></tr>':'')
  +'</table>'
  +'<ul style="margin:8px 0 0;padding-left:18px;font-size:11px;color:#5d6a60">'
  +(预.caveats||[]).map(c=>'<li>'+esc(c)+'</li>').join('')
  +'</ul></section>';
}
async function 卡片确认写卡(){
 if(busy)return;
 if(管理卡提交待核对){
  dialog('请先核对上次结果','<p>上一次管理卡提交还没有核实完。请把那张卡放回读卡器，在下方「待核实的管理卡写入」里点「放回这张卡 · 读回核实」；由服务端读回比对之后才会结清。</p><p class="db-side-note">在结清之前本页不会再发写卡指令 —— 换一个操作号重来同样会被服务端挡住，只是多绕一圈。</p>','知道了',close);
  return;
 }
 if(!卡片预览){
  dialog('还没有预览','<p>请先点「预览参数」：没看过要写的范围与有效期就写卡，等于不知道写进去的是什么。</p>','知道了',close);
  return;
 }
 /* 预览之后可能又改过输入框。写卡前按**当前填写值**重新核对一次，
     变了就刷新预览并要求再看一遍 —— 否则会出现「看到的是 A、写进去的是 B」。 */
 const 旧=[卡片预览.scope.buildNo,卡片预览.scope.floorNo,卡片预览.scope.mac,卡片预览.validity.endDate].join('|');
 busy=true;
 let 现;
 try{ 现=await api('/api/hotels/'+auth.hotelId+'/manage-cards/preview',卡片表单值()); }
 catch(e){
  const 区=$('card-preview');
  if(区)区.innerHTML='<p role="alert" style="color:#b00020">'+esc(e.message)+'</p>';
  return;
 }finally{busy=false;}
 卡片预览=现;绘制卡片预览(现);
 const 新=[现.scope.buildNo,现.scope.floorNo,现.scope.mac,现.validity.endDate].join('|');
 if(新!==旧){
  dialog('参数已变，请再确认一次','<p>当前填写的值与刚才预览的不一样，预览已按<b>现在填的值</b>刷新：楼栋 <b>'+esc(String(现.scope.buildNo))+'</b> / 楼层 <b>'+esc(String(现.scope.floorNo))+'</b>，到期时间 <b>'+esc(现.validity.endDate)+'</b>。</p><p class="db-side-note">请看过刷新后的预览，再点「确认写卡」。本次没有写卡。</p>','知道了',close);
  return;
 }
 const 预=现;
 const 提交参数=Object.freeze({...卡片表单值(),operationId:crypto.randomUUID(),confirmed:true});
 let 已提交=false;
 dialog('确认写卡 · '+esc(预.label),
  '<p>将要写入：楼栋 <b>'+esc(String(预.scope.buildNo))+'</b> / 楼层 <b>'+esc(String(预.scope.floorNo))+'</b> / 门锁 MAC <b>'+esc(预.scope.mac)+'</b>，到期时间 <b>'+esc(预.validity.endDate)+'</b>，反锁权限 <b>不允许</b>。</p>'
  +'<p class="db-side-note">这一步会真的动发卡器。若本机没有接入写卡通道，会明确返回「没有写卡」，不要因为失败反复点确认。</p>'
  +'<p id="card-issue-status" role="status"></p>',
 '确认写卡',async()=>{
  if(busy||已提交)return;
  const 状态=$('card-issue-status');
  /* 解锁对话() 会把按钮重新启用，所以「停钮」这个决定必须在 finally 之后再落实，
     否则会被一次解锁覆盖掉，等于什么也没防住。 */
  let 需停钮=false;
  已提交=true;管理卡提交待核对=true;
  busy=true;锁对话();状态.textContent='正在提交…';
  try{
   const 果=await api('/api/hotels/'+auth.hotelId+'/manage-cards/issue',提交参数);
   /* 只有服务端明确回 written=true 才说写好了。没有这个字段就当「没确认到」，不许推测。 */
   if(!果||果.written!==true)throw Error('服务端没有确认写入（响应里没有 written=true），不能当成已写入。请只读核对该卡状态。');
   管理卡提交待核对=false;
   busy=false;解锁对话();close();
   dialog('已写入','<p>服务端确认这张卡已写入，卡型 <code>'+esc(String(果.cardKind||''))+'</code>，到期时间 <code>'+esc(String(果.endDate||''))+'</code>。</p>','关闭',close);
   void 刷新待核实管理卡();
  }catch(e){
   if(!auth){会话失效留痕(e.message);return;}
   /* 两类失败的语气必须分开：
        e.已拒绝 = 服务端明确「这一笔没写」（原因表已逐条写明），可以改参数或修好设备再来；
        其余 = 不知道卡动没动，本页必须停手，先去「放回这张卡 · 读回核实」。
      以前不分，一次「本机没接写卡通道」也会把按钮永久停掉，逼人去核对一张根本没动过的卡。 */
   if(e.已拒绝){
    管理卡提交待核对=false;
    状态.innerHTML=esc(e.message)+'<br><b>这一笔没有写卡。</b>改好参数或设备后可以重新发起，会得到新的操作号。';
   }else{
    需停钮=true;
    状态.innerHTML=esc(e.message)+'<br><b>不要重复提交。</b>请到下方「待核实的管理卡写入」里点「放回这张卡 · 读回核实」。';
   }
  }finally{
   busy=false;解锁对话();
   if(需停钮){const 钮=$('dialog-confirm');if(钮){钮.disabled=true;钮.textContent='已停止，请先核对';}}
  }
 });
}


/* ------------------------------------------------------------------
 * 套房配置：公共大门 + 子房
 *
 * 这一页整个存在的理由是**一句容易说错的话**：
 *   子房 A 的卡能开公共门和 A，不能开 B/C。
 * 所以页面不显示「这个套房有 3 间房」就完事，而是把「住哪间 → 能开哪几扇门 →
 * 明确排除哪几间」摊开，让操作员自己看出差一扇门。
 *
 * 另外必须说清的一句话：
 *   套房卡（一卡多门）**厂商能力未证实**，所以这里不做、也不做套房续卡。
 * 说成「暂不支持」会让人以为下个版本就有；说成「已支持」会让人拿一张卡去开三扇门。
 * 套房内的入住/续住/退房登记照常，不受这条限制。
 * ------------------------------------------------------------------ */
function renderSuites(){
 document.body.classList.remove('db-frontdesk');
 标记导航('suites');
 $('connected-title').textContent='套门多房间卡';$('breadcrumb').textContent='套门多房间卡';
 $('connected-status').textContent='按厂家多房间卡方式使用：大门房间 + 入住子房间，每张卡最多4个房间。';
 $('connected-body').innerHTML='<section class="surface" style="padding:20px">'
  +'<h2>套门使用方式</h2>'
  +'<p>在厂家APP中将大门锁和各子房门锁分别添加到对应房间。本软件沿用这些房间映射，不另建套门类型。</p>'
  +'<p>发卡时选择大门房间和实际入住子房间，合计最多4个房间。五把锁可以对应五个房间，但一张卡不能同时选择五个房间。</p>'
  +'<p>附加开门房间只增加开门权限，沿用本次住客资料和有效期，不另增入住或收费。每个所选房间都需核实员工权限和厂家映射。</p>'
  +'<p role="status">多房间发卡尚未完成现场验收。当前页面仅说明使用规则，不执行发卡、开门或旧套房组建。</p>'
  +'</section>';
}
/* ------------------------------------------------------------------
 * 设备管理
 *
 * 这一页最容易犯的错是「补齐」：表格里没有电量列，就顺手填一个 85%；
 * 蓝牙读不到，就画成「离线」。两种都是编 —— 现场会拿它去判断要不要上去换电池、
 * 要不要带网关，编出来的数比不显示更糟。
 *
 * 所以本页只显示**库里真有的五列**（设备编号 / 房间 / 固件 / 最后维护 / 蓝牙状态），
 * 蓝牙取不到就写「未接入读取 · 状态未知」，电量与信号**整页不出现数字**。
 * 历史是四类事件（安装 / 换锁 / 维修 / 报废），按设备归集。
 * ------------------------------------------------------------------ */
const 蓝牙文案={connected:'已连接（库内记录）',disconnected:'未连接（库内记录）',unknown:'未接入读取 · 状态未知'};
const 设备事件={install:'安装',swap:'换锁',repair:'维修',scrap:'报废'};

function 取电历史月份范围(月份,现在=Date.now()){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(月份))throw Error('请选择过去的完整月份。');
 const [年,月]=月份.split('-').map(Number);
 if(年<1970||年>9998)throw Error('月份超出可查询范围。');
 const 开始=Date.UTC(年,月-1,1)-8*3600000,结束=Date.UTC(年,月,1)-8*3600000;
 if(结束>现在)throw Error('仅支持过去月份，不能查询当月或未来月份。');
 return {startTime:开始/1000,endTime:结束/1000-1};
}
function 取电历史面板(){
 if(globalThis.当前卡务厂商!=='tongxin')return '';
 return '<section class="surface" style="padding:20px;margin-top:16px"><h2>取电历史（只读）</h2>'
  +'<p>按北京时间业务月份选择历史区间；厂家月份时区须由受信配置确认，不一致时服务端拒绝查询。不操作开关。历史不代表当前通电或在线状态；须先接通厂家会话和房间映射。</p>'
  +'<label>台账绑定房间 <select id="power-room"><option value="">请先读取设备台账</option></select></label> '
  +'<label>月份 <input id="power-month" type="month"></label> '
  +'<button class="button secondary" id="power-read">只读查询前50条</button>'
  +'<div id="power-result" role="status">尚未查询。不会自动登录厂家或控制设备。</div>'
  +'<h2>房间绑定网关证据（只读）</h2><p>使用上方所选房间。仅核对厂家返回的绑定信息，不检测在线，不控制设备。</p>'
  +'<button class="button secondary" id="gateway-read">只读查询绑定信息</button><div id="gateway-result" role="status">尚未查询绑定信息。</div>'
  +'<h2>网关列表（只读）</h2><p>查询厂家第一页中有权查看的本地网关。云端状态不代表现场可达，不控制设备。</p>'
  +'<button class="button secondary" id="gateway-list-read">只读查询网关第一页</button><div id="gateway-list-result" role="status">尚未查询。需接通厂家会话和权威网关映射。</div>'
  +'<h2>门禁 / 通道锁（厂家APP添加）</h2><p>仅查询本页有权查看的已映射设备；现场连通尚未核实。</p><button class="button secondary" id="channel-lock-read">只读查询通道锁第一页</button><div id="channel-lock-result" role="status">尚未查询。</div>'
  +'<h2>梯控（厂家APP添加）</h2><p>只读核对有权查看的本地楼层映射；不生成乘梯授权，不放行或修改公共楼层。</p><button class="button secondary" id="elevator-mapping-read">只读核对楼层映射</button><div id="elevator-mapping-result" role="status">尚未查询；现场连通和乘梯权限尚未核实。</div>'
  +'<h2>发卡器当前绑定（只读）</h2><button class="button secondary" id="issuer-host-read">核对本软件宿主状态</button><div id="issuer-host-result" role="status">尚未核对；服务配置与厂家绑定、网络发卡器在线状态、实体读写卡分别验收。</div><button class="button secondary" id="issuer-check">诊断网络发卡器</button><div role="status" id="issuer-check-result">按需认证并查询，不改绑、不写卡。</div><button class="button secondary" id="issuer-binding-read">查询已绑定发卡器</button><div id="issuer-binding-result" role="status">尚未查询；不绑定、解绑或读写卡。</div></section>';
}
async function 查询梯控楼层映射(){
 const 按钮=$('elevator-mapping-read'),结果=$('elevator-mapping-result'),身份=auth;
 if(!身份||!按钮||!结果||按钮.disabled||按钮.查询中)return;
 按钮.查询中=true;按钮.disabled=true;结果.textContent='正在只读核对楼层映射…';
 try{
  const 回=await api('/api/hotels/'+身份.hotelId+'/elevator-building-list');
  if(auth!==身份||$('elevator-mapping-result')!==结果)return;
  if(回?.coverage!=='authorized-local-floor-mappings-only'||回.executionEnabled!==false||!Array.isArray(回.items)||回.items.length>200)throw Error('invalid');
  const ids=new Set(),items=回.items.map(x=>{
   if(!x||!Number.isSafeInteger(x.localFloorId)||x.localFloorId<1||ids.has(x.localFloorId)||x.mappingMatched!==true||x.authorizationVerified!==false||x.physicalConnectionVerified!==false)throw Error('invalid');
   ids.add(x.localFloorId);return {id:x.localFloorId};
  });
  结果.innerHTML=items.length?'<p>本次匹配 '+items.length+' 个获准查看的本地楼层；不是梯控设备总数。</p><table style="width:100%"><caption>梯控楼层映射核对</caption><thead><tr><th scope="col">本地楼层编号</th><th scope="col">厂家映射</th><th scope="col">乘梯权限</th><th scope="col">现场连通</th><th scope="col">详情</th></tr></thead><tbody>'+items.map(x=>'<tr><td>'+x.id+'</td><td>已匹配</td><td>未核实</td><td>未核实</td><td><details><summary>核对说明</summary><p>仅核对本地楼层 '+x.id+' 的厂家映射，不代表乘梯授权已下发。不提供厂家楼栋/楼层ID，不执行放行或权限变更。</p></details></td></tr>').join('')+'</tbody></table>':'<p role="status">本次未返回匹配的授权范围内楼层，不能据此判断没有梯控或设备离线。</p>';
 }catch(e){if(auth===身份&&$('elevator-mapping-result')===结果)结果.textContent='梯控映射核对未完成，请核对员工权限、厂家会话和权威楼层映射。旧结果已清除，不能据此判断设备离线。';}
 finally{按钮.查询中=false;if($('elevator-mapping-read')===按钮)按钮.disabled=false;}
}
async function 查询通道锁列表(){
 const 按钮=$('channel-lock-read'),结果=$('channel-lock-result'),身份=auth;
 if(!身份||!按钮||!结果||按钮.disabled||按钮.查询中)return;
 按钮.查询中=true;按钮.disabled=true;结果.textContent='正在只读查询通道锁…';
 try{
  const 回=await api('/api/hotels/'+身份.hotelId+'/channel-lock-list');
  if(auth!==身份||$('channel-lock-result')!==结果)return;
  // HTTP固定请求startNum=0/getNum=20且拒绝查询参数；不按底层合同50擅自扩大UI或添加分页。
  if(回?.coverage!=='authorized-mapped-page-only'||!Array.isArray(回.items)||回.items.length>20)throw Error('invalid');
  const ids=new Set();
  const items=回.items.map(x=>{
   if(!x||!Number.isSafeInteger(x.localDeviceId)||x.localDeviceId<1||ids.has(x.localDeviceId)||x.label!=='通道锁'||x.cloudState!=='unverified'||x.physicalConnectionVerified!==false)throw Error('invalid');
   ids.add(x.localDeviceId);
   for(const k of ['hardwareVersion','softwareVersion'])if(x[k]!=null&&(typeof x[k]!=='string'||x[k].length>256))throw Error('invalid');
   return {id:x.localDeviceId,hardware:x.hardwareVersion||'未提供',software:x.softwareVersion||'未提供'};
  });
  结果.innerHTML=items.length?'<p>本次授权映射页 '+items.length+' 台，当前接口仅查询厂家前20条后过滤；不是全店通道锁总数。</p><table style="width:100%"><caption>门禁 / 通道锁</caption><thead><tr><th scope="col">本地设备编号</th><th scope="col">硬件版本</th><th scope="col">软件版本</th><th scope="col">现场连通</th><th scope="col">详情</th></tr></thead><tbody>'+items.map(x=>'<tr><td>'+x.id+'</td><td>'+esc(x.hardware)+'</td><td>'+esc(x.software)+'</td><td>未核实</td><td><details><summary>核对说明</summary><p>本地设备 '+x.id+' 已通过厂家映射和当前员工查看权限过滤。厂家云状态未核实；不显示厂家ID，不提供开门或绑定变更。</p></details></td></tr>').join('')+'</tbody></table>':'<p role="status">本页未返回有权查看的已映射通道锁，不能据此判断没有设备或设备离线。当前仅查询厂家前20条，后续页尚未开放。</p>';
 }catch(e){if(auth===身份&&$('channel-lock-result')===结果)结果.textContent='通道锁查询未完成，请核对员工权限、厂家会话和权威设备映射。旧结果已清除，不能据此判断设备离线。';}
 finally{按钮.查询中=false;if($('channel-lock-read')===按钮)按钮.disabled=false;}
}

// Candidate-external browser module. read-only readiness display; no action buttons.
function projectCardHostReadiness(raw){
 if(!raw||['ready','hostConfigured','physicalExecutionConfigured','manufacturerAuthenticated','cardExecutionEnabled','hardwareConnectionVerified','automaticCardActions'].some(k=>typeof raw[k]!=='boolean')||raw.manufacturerConnection!=='not-probed'||raw.hardwareConnectionVerified!==false||raw.automaticCardActions!==false||raw.cardExecutionEnabled!==(raw.physicalExecutionConfigured&&raw.manufacturerAuthenticated)||raw.physicalExecutionConfigured&&!raw.hostConfigured)throw Error('unconfirmed-card-host-readiness');
 return Object.freeze([
  Object.freeze(['原业务服务',raw.ready?'本次返回就绪':'本次未就绪']),
  Object.freeze(['发卡宿主配置',raw.hostConfigured?'本进程已配置':'本进程未配置']),
  Object.freeze(['实体操作会话配置',raw.physicalExecutionConfigured?'已显式配置；每次读卡和写卡仍须分别确认':'未配置，实体操作关闭']),
  Object.freeze(['厂家账号登录',raw.manufacturerAuthenticated?'本进程有厂家登录记录，当前员工是否可用须单独核验':'本进程未观察到有效厂家登录']),
  Object.freeze(['卡务执行条件',raw.cardExecutionEnabled?'进程已配置实体操作，当前员工权限和设备状态尚未核实':'当前未具备执行条件']),

  Object.freeze(['网络发卡机连接','本状态接口未探测；已有绑定快照另行核对']),
  Object.freeze(['实体卡结果','本接口不证明读卡、制卡或开门成功'])
 ]);
}
function renderCardHostReadiness(root,raw){
 const rows=projectCardHostReadiness(raw),d=root?.ownerDocument;if(!d||typeof root.replaceChildren!=='function')throw Error('status-root-required');
 const list=d.createElement('dl');for(const[label,value]of rows){const term=d.createElement('dt'),description=d.createElement('dd');term.textContent=label;description.textContent=value;list.append(term,description)}root.replaceChildren(list);return rows;
}

async function 查询发卡宿主状态(){
 const 按钮=$('issuer-host-read'),结果=$('issuer-host-result'),身份=auth;
 if(!身份||!按钮||!结果||按钮.disabled||按钮.查询中)return;
 按钮.查询中=true;按钮.disabled=true;结果.textContent='正在只读核对本软件服务配置…';
 try{
  const 回=await api('/api/product/readiness');
  if(auth!==身份||$('issuer-host-result')!==结果)return;
  renderCardHostReadiness(结果,回);
 }catch{if(auth===身份&&$('issuer-host-result')===结果)结果.textContent='本软件宿主状态未取得可信结果，旧结果已清除。请核对原业务服务；不能据此判断发卡器离线。';}
 finally{按钮.查询中=false;if($('issuer-host-read')===按钮)按钮.disabled=false;}
}

async function checkNetworkIssuer(panel){
 const trace={id:null};
 const b=panel?.button??$('issuer-check'),r=panel?.result??$('issuer-check-result'),owner=auth,epoch=sessionEpoch52;
 if(!owner||!b||!r||b.disabled|| (panel && !panel.live()))return;
 b.disabled=true;r.textContent='正在核对厂家关联…';
 const current=()=>owner===auth&&epoch===sessionEpoch52&&(panel?panel.live():r===$('issuer-check-result'));
 try{
  const x=await api('/api/hotels/'+owner.hotelId+'/issuer-diagnostic',undefined,'POST',trace);
  if(!current())return;
  if(x?.status!=='observed'||x.connectionVerified!==false||!['matched','unregistered','mismatch'].includes(x.match)||!['cloud-online','cloud-offline','unknown'].includes(x.cloud))throw Error('未取得完整诊断结果请先核实上次结果，系统不会自动重试。');
  r.textContent='厂家已关联，'+({'cloud-online':'云端在线','cloud-offline':'云端离线',unknown:'在线状态未知'})[x.cloud]+'。'+({matched:'本地登记一致',unregistered:'本地未登记',mismatch:'与本地登记不一致'})[x.match]+'。尚未验证实机。';
 }catch(e){if(current())r.textContent=e?.message||'诊断未完成';}
 finally{if(panel?current():b===$('issuer-check'))b.disabled=false;if(trace.id&&current())r.textContent+=' 请求编号 '+trace.id;}
}
const 在途绑定查询=new Map();
async function 查询当前发卡器绑定(){
 const 按钮=$('issuer-binding-read'),结果=$('issuer-binding-result'),身份=auth;
 if(!身份||!按钮||!结果||按钮.查询中)return;
 
 const 代=sessionEpoch52,店=身份.hotelId;
 const 当前=()=>代===sessionEpoch52&&身份.hotelId===店;
 const 集=在途绑定查询.get(代)??new Set();
 if(集.has(店)){结果.textContent='上次绑定查询仍在进行，请稍后再查。';return;}
 集.add(店);在途绑定查询.set(代,集);
 按钮.查询中=true;按钮.disabled=true;结果.textContent='正在只读查询…';
 const traceBinding={id:null};try{const 回=await api('/api/hotels/'+身份.hotelId+'/current-issuer-binding',undefined,undefined,traceBinding);
  if(!当前()||auth!==身份||$('issuer-binding-result')!==结果)return;
  if(typeof 回?.bound!=='boolean'||回.connectionVerified!==false)throw Error('未取得可信绑定回执。');
  if(!回.bound){结果.textContent='厂家账号未返回已绑定发卡器；未执行绑定或解绑。';return;}
  if(!Number.isSafeInteger(回.localIssuerId)||回.localIssuerId<1)throw Error('本地映射未核实。');
  if(!['cloud-online','cloud-offline','unknown'].includes(回.cloudState)||!['supported','unsupported','unknown'].includes(回.fingerprintSupport)||['hardwareVersion','softwareVersion'].some(k=>回[k]!=null&&(typeof 回[k]!=='string'||回[k].length>256)))throw Error('绑定字段不完整，未显示。');
  const 详情=document.createElement('dl');
  const 字段=[['本地发卡器编号',String(回.localIssuerId)],['硬件版本',回.hardwareVersion||'厂家未提供'],['软件版本',回.softwareVersion||'厂家未提供'],['厂家云状态',({'cloud-online':'厂家报告在线','cloud-offline':'厂家报告离线'}[回.cloudState]||'未知')],['指纹能力',回.fingerprintSupport==='supported'?'厂家报告支持':回.fingerprintSupport==='unsupported'?'厂家报告不支持':'未核实'],['现场连接测试','尚未验证'],['本次查询','只读核对已有绑定，未添加、重绑、初始化或读写卡']];
  for(const [名称,内容] of 字段){const 项=document.createElement('dt'),值=document.createElement('dd');项.textContent=名称;值.textContent=String(内容);详情.append(项,值);}
  结果.replaceChildren(详情);
 }catch(e){if(当前()&&auth===身份&&$('issuer-binding-result')===结果)结果.textContent='绑定查询未完成：'+e.message;}
 finally{按钮.查询中=false;集.delete(店);if(!集.size)在途绑定查询.delete(代);if($('issuer-binding-read')===按钮)按钮.disabled=false;
 if(traceBinding.id&&当前()&&auth===身份&&$('issuer-binding-result')===结果&&!结果.textContent.includes(traceBinding.id))结果.append(' 请求编号 '+traceBinding.id);
 }
}
async function 查询网关列表(){
 const 按钮=$('gateway-list-read'),结果=$('gateway-list-result'),身份=auth;
 if(!身份||!按钮||按钮.disabled||按钮.查询中||!结果)return;
 按钮.查询中=true;按钮.disabled=true;结果.textContent='正在只读查询网关列表…';
 try{
  const 回=await api('/api/hotels/'+身份.hotelId+'/gateway-list?startNum=0&pageSize=50');
  if(auth!==身份||$('gateway-list-result')!==结果)return;
  if(回?.ok!==true||!Array.isArray(回.items)||回.items.length>50||回.fullLocalInventoryVerified!==false)throw Error('未取得可信网关列表。');
  const ids=new Set(),labels={online:'云端报告在线',offline:'云端报告离线',unknown:'云端状态未知'};
  const lines=回.items.map(x=>{
   if(!Number.isSafeInteger(x.localGatewayId)||x.localGatewayId<1||ids.has(x.localGatewayId)||!Object.hasOwn(labels,x.cloudReportedState)||x.physicalReachabilityVerified!==false||x.controlImplemented!==false)throw Error('网关响应不完整，未显示。');
   ids.add(x.localGatewayId);return '本地网关 '+x.localGatewayId+'：'+labels[x.cloudReportedState]+'；现场可达性未核实。';
  });
  结果.textContent=lines.length?lines.join('\n')+'\n本页按房间权限筛选，不代表完整设备台账。':'本页未返回有权查看的已映射网关，不能据此判断没有设备或设备离线。';
 }catch(e){if(auth===身份&&$('gateway-list-result')===结果)结果.textContent='网关列表未完成：'+e.message;}
 finally{按钮.查询中=false;if($('gateway-list-read')===按钮)按钮.disabled=false;}
}
function 更新取电房间(){
 const 选=$('power-room');if(!选)return;
 const 原=选.value,房间=new Map();
 for(const d of 设备||[])if(Number.isSafeInteger(d.roomId)&&d.roomId>0&&d.roomNo)房间.set(d.roomId,d.roomNo);
 选.innerHTML='<option value="">请选择台账绑定房间</option>'+[...房间].map(([id,no])=>'<option value="'+id+'">'+esc(no)+'</option>').join('');
 if(房间.has(Number(原)))选.value=原;
 $('power-read').disabled=房间.size===0||$('power-read').取电查询中===true;
 const 网关按钮=$('gateway-read');if(网关按钮)网关按钮.disabled=房间.size===0||网关按钮.查询中===true;
}
async function 查询房间网关(){
 const 按钮=$('gateway-read'),结果=$('gateway-result'),选=$('power-room'),身份=auth;
 if(!身份||!按钮||按钮.disabled||按钮.查询中||!结果||!选)return;
 const roomId=Number(选.value);按钮.查询中=true;按钮.disabled=true;结果.textContent='正在只读查询绑定信息…';
 try{
  if(!Number.isSafeInteger(roomId)||roomId<=0||!(设备||[]).some(d=>d.roomId===roomId))throw Error('请选择设备台账中已绑定的房间。');
  const 回=await api('/api/hotels/'+身份.hotelId+'/room-gateway-evidence?roomId='+roomId);
  if(auth!==身份||$('gateway-result')!==结果||选.value!==String(roomId))return;
  if(回?.ok!==true||!Array.isArray(回.items)||回.items.length!==1)throw Error('未取得可信房间绑定结果。');
  const x=回.items[0];
  if(x.roomId!==roomId||typeof x.evidenceReturned!=='boolean'||typeof x.bindingEvidencePresent!=='boolean'||!['unconfirmed','gateway','power-switch'].includes(x.deviceKind)||x.onlineVerified!==false||x.controlImplemented!==false)throw Error('绑定响应不完整，未显示。');
  结果.textContent=!x.evidenceReturned?'厂家本次未返回该房间证据，不能据此判断没有设备或设备离线。':!x.bindingEvidencePresent?'已返回房间信息，网关绑定证据未确认；当前在线状态未核实。':'厂家返回'+(x.deviceKind==='power-switch'?'取电开关':'网关')+'绑定证据；当前在线、现场功能和控制均未核实。';
 }catch(e){if(auth===身份&&$('gateway-result')===结果&&选.value===String(roomId))结果.textContent='绑定查询未完成：'+e.message;}
 finally{按钮.查询中=false;if($('gateway-read')===按钮)更新取电房间();}
}
async function 查询取电历史(){
 const 按钮=$('power-read'),结果=$('power-result'),房间=$('power-room'),月份=$('power-month'),身份=auth;
 if(!身份||!按钮||按钮.disabled||按钮.取电查询中||!结果)return;
 按钮.取电查询中=true;按钮.disabled=true;结果.textContent='正在只读查询历史…';
 const 所选房间=房间.value,所选月份=月份.value;
 try{
  const roomId=Number(房间.value),月=取电历史月份范围(月份.value);
  if(!Number.isSafeInteger(roomId)||roomId<=0||!(设备||[]).some(d=>d.roomId===roomId))throw Error('请选择本地设备台账中已绑定的房间。');
  const 回=await api('/api/hotels/'+身份.hotelId+'/power-history?'+new URLSearchParams({roomId,startTime:月.startTime,endTime:月.endTime,startNum:0,getNum:50}));
  if(auth!==身份||$('power-result')!==结果||房间.value!==String(roomId)||月份.value!==new Date((月.startTime+8*3600)*1000).toISOString().slice(0,7))return;
  if(回?.ok!==true)throw Error('厂家未返回成功的历史结果，不能据此判断没有记录。');
  if(回.roomId!==roomId||回.historyOnly!==true||回.deviceOnlineVerified!==false||回.controlImplemented!==false||!Number.isSafeInteger(回.total)||回.total<0||!Array.isArray(回.items)||回.items.length>50||回.items.some(x=>!Number.isSafeInteger(x.eventTime)||x.eventTime<月.startTime||x.eventTime>月.endTime||![1,2].includes(x.previousState)||![1,2].includes(x.currentState)||![50,51,52].includes(x.eventType)||!Number.isSafeInteger(x.durationSeconds)||x.durationSeconds<0))throw Error('历史响应不完整，未显示。');
  结果.innerHTML='<p>本次显示 '+回.items.length+' 条，接口报告总数 '+回.total+' 条；仅前50条，不代表完整历史。当前通电及在线状态未核实。</p>'+(回.items.length?'<table><thead><tr><th>时间（北京时间）</th><th>原状态</th><th>新状态</th><th>事件类型</th><th>持续秒数</th></tr></thead><tbody>'+回.items.map(x=>'<tr><td>'+esc(卡片北京时刻(new Date(x.eventTime*1000).toISOString()))+'</td><td>'+({1:'断电',2:'通电'}[x.previousState])+'</td><td>'+({1:'断电',2:'通电'}[x.currentState])+'</td><td>'+x.eventType+'</td><td>'+x.durationSeconds+'</td></tr>').join('')+'</tbody></table>':'<p>所选月份本次查询未返回记录，不代表设备从未使用或当前断电。</p>');
 }catch(e){if(auth===身份&&$('power-result')===结果&&房间.value===所选房间&&月份.value===所选月份)结果.textContent='查询未完成：'+e.message;}
 finally{按钮.取电查询中=false;if($('power-read')===按钮)更新取电房间();}
}
async function 载入设备(){
 const 身份=auth;
 const 数据=await api('/api/hotels/'+auth.hotelId+'/devices');
 if(!数据||!Array.isArray(数据.items))
  throw Error('设备台账响应不完整，不能据此判断设备数量或在线状态。');
 if(数据.items.some(d=>!d||typeof d.deviceNo!=='string'||!d.deviceNo.trim()||!Number.isSafeInteger(d.deviceId)||d.deviceId<=0
   ||!Object.hasOwn(蓝牙文案,String(d.bleStatus))))
  throw Error('设备台账字段不完整（缺设备编号或蓝牙状态不在约定值内），未更新显示。');
 if(auth!==身份)throw Error('会话已变化，已丢弃旧设备台账。');
 return 数据.items.slice();
}

function 绘制设备(){
 document.body.classList.remove('db-frontdesk');
 标记导航('devices');
 $('connected-title').textContent='设备管理';$('breadcrumb').textContent='设备管理';
 $('connected-status').textContent='来源：当前酒店本地设备台账（原库记录）。此条数不代表发卡器、网关、取电开关或梯控总数；厂家设备须在各分类独立查询。';
 $('connected-body').innerHTML='<section class="surface" style="padding:20px">'
  +'<h2 style="margin:0 0 6px">设备台账与接入核对</h2><div class="ui-summary"><article><small>本地设备台账（原库记录）</small><strong>只读核对</strong></article><article><small>厂家来源</small><strong>分别查询</strong></article><article><small>实体连通</small><strong>尚未验收</strong></article></div><p>先核对本地台账，再按下方类别查询。发卡器在电脑端添加与测试；其余设备在厂家APP添加。水表、电表不在本轮范围。</p>'
  +'<p id="dev-noestimate" style="background:#fff6e5;border:1px solid #f0d9a8;border-radius:6px;padding:9px 11px;font-size:12px;color:#6b4c00;margin:0 0 12px">'
  +'<b>电量、信号、在线状态一律不显示数值</b>：设备库没有电量与信号字段，采集链路也还没接入。'
  +'蓝牙状态只反映<b>库内最后一次记录</b>，读不到就是「状态未知」，不代表设备离线，更不要据此判断是否需要上门。</p>'
  +'<div class="bulk-tools">'
  +'<label>设备编号<input id="dev-no" placeholder="输入设备编号"></label>'
  +'<label>楼栋<select id="dev-building"><option value="">全部楼栋</option></select></label>'
  +'<label>楼层<select id="dev-floor"><option value="">全部楼层</option></select></label>'
  +'<label style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="dev-unbound"> 只看未绑定房间</label>'
  +'<button class="button secondary" id="dev-reload">只读刷新</button>'
  +'<button class="button secondary" id="dev-ai" aria-label="设备管理AI帮助">AI</button></div>'
  +'<p id="dev-stale" role="alert" class="dialog-note" style="color:#b00020;font-weight:600"></p>'
  +'<div id="dev-table"></div>'
  +'<p class="dialog-note">设备台账里没有电池字段，也没有信号强度字段；这两项要等真实接入后才可能显示，现在不补占位数字。</p>'
  +'</section>';
 $('dev-reload').onclick=()=>{void 刷新设备();};
 $('dev-no').oninput=绘制设备表;
 for(const id of ['dev-building','dev-floor','dev-unbound'])$(id).onchange=绘制设备表;
 if(globalThis.当前卡务厂商==='tongxin'){
  $('connected-body').insertAdjacentHTML('beforeend',取电历史面板());
  $('power-read').onclick=()=>{void 查询取电历史();};
  $('gateway-read').onclick=()=>{void 查询房间网关();};
  $('gateway-list-read').onclick=()=>{void 查询网关列表();};
  $('issuer-check').onclick=()=>{void checkNetworkIssuer();};
  $('issuer-binding-read').onclick=()=>{void 查询当前发卡器绑定();};
  $('issuer-host-read').onclick=()=>{void 查询发卡宿主状态();};
  $('channel-lock-read').onclick=()=>{void 查询通道锁列表();};
  $('elevator-mapping-read').onclick=()=>{void 查询梯控楼层映射();};
  更新取电房间();
  for(const id of ['power-room','power-month'])$(id).onchange=()=>{$('power-result').textContent='选择已改变，请重新只读查询。';if(id==='power-room')$('gateway-result').textContent='房间已改变，请重新只读查询绑定信息。';};
 }
 $('dev-ai').onclick=()=>{打开指导('设备管理','devices','encoder-cannot-read-card');};
 void 刷新设备();
}

/* 过滤下拉与表格分开画：读失败时也要能把「这次没读到」说清楚，而不是留一张空表。 */
function 绘制设备表(){
 const 框=$('dev-table');if(!框)return;
 const 批=$('dev-building'),层=$('dev-floor');
 const 现楼=批?批.value:'',现层=层?层.value:'';
 if(设备===null){
  框.innerHTML='<p role="alert" style="color:#b00020">设备台账尚未读取成功。这不代表本店没有设备，只是这次没读到；请点「只读刷新」再核对。</p>';
  return;
 }
 const 楼集=[...new Set(设备.map(d=>d.buildingName).filter(Boolean))].sort();
 const 层集=[...new Set(设备.map(d=>d.floorName).filter(Boolean))].sort();
 if(批)批.innerHTML='<option value="">全部楼栋</option>'+楼集.map(v=>'<option value="'+esc(v)+'"'+(v===现楼?' selected':'')+'>'+esc(v)+'</option>').join('');
 if(层)层.innerHTML='<option value="">全部楼层</option>'+层集.map(v=>'<option value="'+esc(v)+'"'+(v===现层?' selected':'')+'>'+esc(v)+'</option>').join('');
 const 关键字=(($('dev-no')||{}).value||'').trim();
 const 只看未绑=!!($('dev-unbound')||{}).checked;
 const 可见=设备.filter(d=>(!关键字||d.deviceNo.includes(关键字))
   &&(!现楼||d.buildingName===现楼)&&(!现层||d.floorName===现层)
   &&(!只看未绑||d.roomId===null));
 if(设备.length===0){
  框.innerHTML='<p id="dev-empty">本店还没有设备台账记录。新增设备要等真实设备接入后再登记，本页不先行虚构设备行。</p>';
  return;
 }
 框.innerHTML='<table id="dev-table-inner" style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>'
  +['设备编号','绑定房间','楼栋 / 楼层','固件版本','最后维护','蓝牙状态',''].map(h=>'<th style="text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);font-weight:600">'+h+'</th>').join('')
  +'</tr></thead><tbody>'+可见.map(d=>'<tr data-device-no="'+esc(d.deviceNo)+'">'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)"><code>'+esc(d.deviceNo)+'</code></td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+(d.roomNo?esc(d.roomNo):'未绑定房间')+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+esc([d.buildingName,d.floorName].filter(Boolean).join(' / ')||'未设置')+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+(d.firmwareVersion?'<code>'+esc(d.firmwareVersion)+'</code>':'未记录')+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+(d.lastMaintainAt?esc(卡片北京时刻(d.lastMaintainAt)):'未记录')+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'+esc(蓝牙文案[d.bleStatus]||'状态未知')+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)"><button class="button secondary" style="padding:4px 9px;font-size:12px" data-dev-history="'+esc(String(d.deviceId))+'">历史</button></td>'
   +'</tr>').join('')+'</tbody></table>'
  +(可见.length?'':'<p>没有符合筛选条件的设备。请清空设备编号与楼栋 / 楼层筛选后，点「只读刷新」核对。</p>');
 框.querySelectorAll('[data-dev-history]').forEach(b=>b.onclick=()=>{void 打开设备历史(Number(b.dataset.devHistory));});
}

async function 刷新设备(){
 const 计=$('dev-stale');
 const 身份=auth;
 const owner=Object.freeze({operation:'device-ledger-read'});
 const 仍在本页=()=>auth===身份&&计&&$('dev-stale')===计&&busy===owner;
 if(busy){if(计)计.textContent='上一次操作还没结束，稍后再试。';return;}
 busy=owner;
 try{
  const 当前设备=await 载入设备();
  if(!仍在本页())return;
  设备=当前设备;
  绘制设备表();
  更新取电房间();
  /* 计数用真实行数；未绑定数量也如实说，不四舍五入成「全部已绑定」。 */
  const 未绑=设备.filter(d=>d.roomId===null).length;
  $('connected-status').textContent='本地设备台账 '+设备.length+' 条（未绑定房间 '+未绑+' 条）；不代表全部类别设备数量或当前在线数量。电量与信号未采集。';
  if(计)计.textContent='';
 }catch(e){
  if(!仍在本页())return;
  /* 404 要说清是「服务端还是旧构建」，而不是让操作员以为本店没设备。 */
  const 消息=/旧构建/.test(String(e.message))?e.message:e.message;
  设备=null;绘制设备表();更新取电房间();
  if(计)计.textContent='读取失败：'+消息;
  $('connected-status').textContent='设备台账读取失败：'+消息;
 }finally{if(busy===owner)busy=false;}
}

async function 打开设备历史(deviceId){
 if(!auth||busy||!Number.isSafeInteger(deviceId)||deviceId<=0)return;
 const identity=auth,page=$('connected-body'),pageAnchor=page?.firstElementChild,owner=Object.freeze({operation:'device-history-read'});
 busy=owner;let anchor=null;
 const alive=()=>auth===identity&&$('connected-body')===page&&page?.firstElementChild===pageAnchor&&$('preview-dialog').open&&$('dialog-body').firstElementChild===anchor;
 const owned=()=>alive()&&busy===owner;
 dialog('设备历史 · 只读查询','<p role="status">正在读取本酒店设备的原台账历史…</p><p>不连接厂家、不检测当前在线、不修改设备。</p>','关闭',close);
 anchor=$('dialog-body').firstElementChild;
 try{
  const data=await api('/api/devices/'+deviceId+'/history');
  if(!owned())return;
  if(!data||!Array.isArray(data.items))throw Error('设备历史响应不完整。');
  const seen=new Set(),records=data.items.map(h=>{
   if(!h||!Number.isSafeInteger(h.historyId)||h.historyId<=0||seen.has(h.historyId)||typeof h.eventType!=='string'||typeof h.occurredAt!=='string'||(h.occurredAt!==''&&!Number.isFinite(Date.parse(h.occurredAt)))||typeof h.operator!=='string'||(h.roomLabelSnapshot!=null&&typeof h.roomLabelSnapshot!=='string')||(h.note!=null&&typeof h.note!=='string'))throw Error('设备历史字段不完整，未显示。');
   seen.add(h.historyId);return {eventType:h.eventType,occurredAt:h.occurredAt,operator:h.operator,room:h.roomLabelSnapshot,note:h.note};
  });
  let kind='',pageIndex=0;
  const pageSize=20;
  function draw(){
   if(!alive()||(busy&&busy!==owner))return;
   const filtered=records.filter(x=>!kind||(kind==='unknown'?!Object.hasOwn(设备事件,x.eventType):x.eventType===kind));
   const pages=Math.max(1,Math.ceil(filtered.length/pageSize));pageIndex=Math.min(pageIndex,pages-1);
   const slice=filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize);
   $('dialog-body').innerHTML='<p>原台账本次返回 '+records.length+' 条；筛选 '+filtered.length+' 条。以下为已返回记录的本地分页，每页20条，不新增厂家或历史请求。</p><label>历史事项 <select id="dev-history-kind"><option value="">全部事项</option>'+Object.entries(设备事件).map(([k,v])=>'<option value="'+esc(k)+'"'+(kind===k?' selected':'')+'>'+esc(v)+'</option>').join('')+'<option value="unknown"'+(kind==='unknown'?' selected':'')+'>未识别事项</option></select></label>'+(slice.length?'<table id="dev-history-table" style="width:100%"><caption>设备原台账历史</caption><thead><tr>'+['事项','时间（北京时间）','操作人','当时房间','详情'].map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+slice.map(h=>'<tr><td>'+esc(Object.hasOwn(设备事件,h.eventType)?设备事件[h.eventType]:'未识别事项')+'</td><td>'+esc(h.occurredAt?卡片北京时刻(h.occurredAt):'未记录')+'</td><td>'+esc(h.operator||'未记录')+'</td><td>'+esc(h.room||'未记录')+'</td><td><details><summary>查看备注</summary><p>'+esc(h.note||'无备注')+'</p></details></td></tr>').join('')+'</tbody></table>':'<p role="status">'+(records.length?'没有符合事项筛选的历史。':'本次原台账没有历史记录；不代表设备从未安装或维修。')+'</p>')+'<p>本地第 '+(pageIndex+1)+' / '+pages+' 页</p><button type="button" id="dev-history-prev"'+(pageIndex===0?' disabled':'')+'>上一页</button> <button type="button" id="dev-history-next"'+(pageIndex+1>=pages?' disabled':'')+'>下一页</button><p>历史不代表当前在线、电量或信号；未执行任何设备控制。</p>';
   anchor=$('dialog-body').firstElementChild;
   const permitted=()=>alive()&&!busy;
   $('dev-history-kind').onchange=e=>{if(!permitted())return;kind=e.target.value;pageIndex=0;draw();};
   $('dev-history-prev').onclick=()=>{if(permitted()&&pageIndex>0){pageIndex--;draw();}};
   $('dev-history-next').onclick=()=>{if(permitted()&&pageIndex+1<pages){pageIndex++;draw();}};
  }
  draw();
 }catch(e){if(owned()){
  $('dialog-body').innerHTML='<p role="alert">设备历史未取得可信结果，请稍后从设备台账手动重试。不能据此判断没有记录或设备离线。</p><p>本次仅原接口只读查询，没有修改；不展示原始错误详情。</p>';
  anchor=$('dialog-body').firstElementChild;
 }}finally{if(busy===owner)busy=false;}
}


/* ------------------------------------------------------------------
 * 系统设置（只读核对）
 *
 * 这里**没有**可改的配置：本模式没有配置表，也不打算画一排看起来能开合的开关。
 * 一个假的「启用远程开门 ☑」比没有这个页面危险得多。
 * 页面只做一件事：把各条链路**当前真实处于什么状态**摆出来，让人知道哪些能用、哪些不能用。
 * ------------------------------------------------------------------ */
async function 绘制设置(){
 document.body.classList.remove('db-frontdesk');
 标记导航('lock-settings');
 $('connected-title').textContent='系统设置';$('breadcrumb').textContent='系统设置';
 $('connected-status').textContent='本模式没有可改的配置项。这一页只做接入状态核对：哪些链路真的通了、哪些没通，按实际读数显示。';
 $('connected-body').innerHTML='<section class="surface" style="padding:20px">'
  +'<h2 style="margin:0 0 6px">接入状态核对</h2>'
  +'<p style="background:#fff6e5;border:1px solid #f0d9a8;border-radius:6px;padding:9px 11px;font-size:12px;color:#6b4c00;margin:0 0 14px">'
  +'<b>本页不提供任何配置开关</b>：测试版没有配置表，写一个只在内存里生效的开关，会让人以为设置已经落到系统里。'
  +'厂商侧（数据库账号、门锁参数、发卡器驱动）的变更一律走正式实施流程，不在界面里改。</p>'
  +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px">'
  +'<button class="button secondary" id="set-reload">重新核对</button>'
  +'<button class="button secondary" id="set-ai" aria-label="系统设置AI帮助">AI</button>'
  +'<span class="db-side-note" id="set-count" role="status" style="margin:0"></span></div>'
  +'<div id="set-body"></div>'
  +'</section>';
 $('set-reload').onclick=()=>{void 核对设置();};
 $('set-ai').onclick=()=>{打开指导('系统设置','lock-settings','db-or-build-abnormal');};
 void 核对设置();
}

async function 核对设置(){
 const 计=$('set-count'),框=$('set-body');
 if(!框)return;
 if(busy){if(计)计.textContent='上一次操作还没结束，稍后再试。';return;}
 busy=true;if(计)计.textContent='正在核对各条链路…';
 /* 每一项都单独 try：一条链路读不到，不能让整页变成空白，
    也不能把「没读到」写成「未接入」——那是两件事。 */
 const 项=[];
 /* 三种状态必须分开：读到了 / 本次没读到 / 这个账号看不到。
    「没权限」被写成「未接入」，会让人去查链路；「没读到」被写成「未接入」，会让人去改配置。 */
 const 采=async(名,期望,跑)=>{
  try{const v=await 跑();项.push({名,期望,值:v?String(v):'—',读到:true,无权:false});}
  catch(e){项.push({名,期望,值:String(e.message),读到:false,无权:!!e.已拒绝});}
 };
 await 采('当前身份','工号 / 姓名 / 酒店号',async()=>{
  const me=await api('/api/auth/me');
  if(!me||typeof me.staffNo!=='string')throw Error('身份响应不完整');
  return me.staffNo+'（'+me.staffName+'）· 酒店 '+me.hotelId;
 });
 await 采('会话到期（北京时间）','会话有效期',async()=>{
  const me=await api('/api/auth/me');
  if(!me||typeof me.expiresAt!=='string'||!Number.isFinite(Date.parse(me.expiresAt)))throw Error('会话到期时间未读到');
  return 卡片北京时刻(me.expiresAt);
 });
 await 采('卡务写卡通道','可用 / 未接入',async()=>{
  const 能=await api('/api/hotels/'+auth.hotelId+'/manage-cards');
  if(!能||typeof 能.runtimeAvailable!=='boolean')throw Error('卡务能力表未读到');
  return 能.runtimeAvailable?'可用':'未接入（确认写卡会 503 且一次都不写）';
 });
 await 采('套门多房间卡','厂家最多4房 / 本软件验收状态',async()=> '厂家方式已确认；本软件选择、部署与现场验收未完成');

 await 采('房间台账','本店房间数',async()=>{
  const 房=await api('/api/hotels/'+auth.hotelId+'/frontdesk/rooms');
  if(!validRoomRows(房.items))throw Error('房间台账未读到');
  return 房.items.length+' 间';
 });
 await 采('设备台账','本地设备台账条数（不含其他设备类别或在线数）',async()=>{
  const 设=await api('/api/hotels/'+auth.hotelId+'/devices');
  if(!设||!Array.isArray(设.items))throw Error('设备台账未读到');
  return 设.items.length+' 台';
 });
 await 采('前台业务记录','最近记录条数',async()=>{
  const 记=await api('/api/hotels/'+auth.hotelId+'/frontdesk/events');
  if(!记||!Array.isArray(记.items))throw Error('业务记录未读到');
  return 记.items.length+' 条';
 });
 busy=false;
 框.innerHTML='<table id="set-table" style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>'
  +['项目','应有状态','实测（服务端读数）'].map(h=>'<th style="text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);font-weight:600">'+h+'</th>').join('')
  +'</tr></thead><tbody>'+项.map(r=>'<tr data-set-item="'+esc(r.名)+'">'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line)">'+esc(r.名)+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px;color:#5d6a60">'+esc(r.期望)+'</td>'
   +'<td style="padding:7px 8px;border-bottom:1px solid var(--line);font-size:12px">'
   +(r.读到?esc(r.值):(r.无权
      ?'<span style="color:#8a5a00">当前账号没有这项权限，未核对</span>'
      :'<span style="color:#b00020">本次没读到：'+esc(r.值)+'</span>'))+'</td>'
   +'</tr>').join('')+'</tbody></table>'
  +'<p class="db-side-note" style="margin-top:10px">「未接入」是按服务端口径读出来的，不是本页猜的；「本次没读到」只说明这次请求失败，不代表那条链路不可用。</p>'
  +'<p class="dialog-note">本页不改任何配置：没有配置表，就没有可改的项。</p>';
 if(计)计.textContent='已核对 '+项.length+' 项：'+项.filter(r=>r.读到).length+' 项读到，'
  +项.filter(r=>!r.读到&&!r.无权).length+' 项本次没读到，'+项.filter(r=>r.无权).length+' 项当前账号无权限核对。';
}












// Browser-only public receipt validation. No card UID, raw vendor payload or proof
// supplied by the browser can authorize readback persistence or operation closure.
function verifyPublicAuthorizationReadback(r,expected,now=Date.now()){
 // 采用服务端住单起止时间的秒级口径，只比较本地快照，不给读回请求增加字段。
 if(typeof expected?.arrivalAt!=='string'||r?.beginTime!==Math.floor(Date.parse(expected.arrivalAt)/1000))throw Error('public-readback-start-unconfirmed');
 if(!r||r.vendor!=='tongxin'||r.operationId!==expected.operationId||r.roomId!==expected.roomId||r.roomNo!==expected.roomNo||r.state!=='authorization-readback-verified'||r.readbackPersisted!==true||r.authorizationReadbackVerified!==true||r.cardNumberOmitted!==true||r.automaticRetry!==false||r.writeAuthorized!==false||r.releaseAuthorized!==false||r.physicalDoorOpenedVerified!==false||!Number.isSafeInteger(r.beginTime)||!Number.isSafeInteger(r.endTime)||r.beginTime<0||r.endTime<=r.beginTime||r.endTime!==Math.floor(Date.parse(expected.departureAt)/1000)||r.endTime*1000<=now||['cardNo','cardNumber','claimToken','raw','tokenId','expectedCardNo'].some(k=>Object.hasOwn(r,k)))throw Error('public-readback-unconfirmed');
 return Object.freeze({beginTime:r.beginTime,endTime:r.endTime,authorizationReadbackVerified:true});
}
function verifyPublicIssueClosure(r,expected){
 if(!r||r.vendor!=='tongxin'||r.operationId!==expected.operationId||r.roomId!==expected.roomId||r.state!=='operation-ended-confirmed'||r.closed!==true||r.cardAvailableForNewOperation!==true||r.historyPreserved!==true||r.automaticRetry!==false||['cardNo','cardNumber','claimToken','raw','tokenId','expectedCardNo'].some(k=>Object.hasOwn(r,k)))throw Error('public-close-unconfirmed');
 return true;
}
function verifyPublicUnsentCancellation(r,expected){
 if(!r||r.vendor!=='tongxin'||r.operationId!==expected.operationId||r.roomId!==expected.roomId||r.state!=='explicitly-unsent-cancelled'||r.cancelled!==true||r.requestNotSent!==true||r.cardMayBeModified!==false||r.roomReleased!==true||r.historyPreserved!==true||r.automaticRetry!==false||['cardNo','cardNumber','claimToken','raw','tokenId','expectedCardNo'].some(k=>Object.hasOwn(r,k)))throw Error('public-cancel-unconfirmed');
 return true;
}

// Pure UI state owner. Identity/room/operation stay captured from the original preview.
// All server bodies contain exactly operationId + confirmation, never expected/raw/UID.
function createTongxinIssueReconciliation({expected,current,post,onState=()=>{}}){
 if(typeof current!=='function'||typeof post!=='function'||typeof onState!=='function'||!expected||!Number.isSafeInteger(expected.roomId)||expected.roomId<=0||expected.roomNo!=='101'||typeof expected.operationId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(expected.operationId)||!(Date.parse(expected.arrivalAt)<Date.parse(expected.departureAt)))throw Error('original-issue-context-required');
 const held=Object.freeze({operationId:expected.operationId,roomId:expected.roomId,roomNo:expected.roomNo,arrivalAt:expected.arrivalAt,departureAt:expected.departureAt});
 let attempted=false,pending=false,sent=false,unsent=true,ended=false,cancelled=false,closeAttempted=false,cancelAttempted=false,readback=null,message='尚未读回授权；取消仅用于服务端能证明明确未发送的本操作。';
 const snapshot=()=>Object.freeze({pending,sent,ended,cancelled,closeAttempted,cancelAttempted,canReadback:!pending&&sent&&!ended&&!cancelled,canClose:!pending&&!ended&&!cancelled&&!closeAttempted&&!cancelAttempted&&readback?.operationCloseEligible===true,canCancel:!pending&&!ended&&!cancelled&&!cancelAttempted&&!closeAttempted&&unsent,message});
 const publish=()=>onState(snapshot());
 const live=()=>{if(!current())throw Error('original-issue-owner-changed')};
 const request=async(kind,confirmation)=>{
  live();const s=snapshot();if(pending||kind==='readback'&&!s.canReadback||kind==='close'&&!s.canClose||kind==='cancel'&&!s.canCancel)throw Error('explicit-reconciliation-action-unavailable');
  pending=true;if(kind==='readback')readback=null;if(kind==='close')closeAttempted=true;if(kind==='cancel')cancelAttempted=true;publish();
  const route={readback:'/readback-issued-authorization',close:'/confirm-operation-ended',cancel:'/cancel-explicit-unsent'};
  try{const r=await post(route[kind],{operationId:held.operationId,confirmation});live();
   if(kind==='readback'){const proof=verifyPublicAuthorizationReadback(r,held);if(typeof r.operationCloseEligible!=='boolean')throw Error('close-eligibility-unconfirmed');readback=Object.freeze({...proof,operationCloseEligible:r.operationCloseEligible});message='已读回本操作101授权，有效期起止与原住单一致。'+(r.operationCloseEligible?'可另行明确确认结束操作。尚未关闭，也未证明开门。':'发送结果仍不满足关闭条件；保留占用，不重写、不关闭。')}
   if(kind==='close'){verifyPublicIssueClosure(r,held);ended=true;message='本操作已核验结束，历史保留；卡片可按新操作流程再次使用。'}
   if(kind==='cancel'){verifyPublicUnsentCancellation(r,held);cancelled=true;message='服务端已确认本操作明确未发送并取消，历史保留；没有写卡。'}
  }catch(error){readback=null;message=kind==='readback'?'本次未取得有效授权读回证明；不重写、不关闭。放稳同一张卡后可再次单独确认读取。':kind==='close'?'结束操作回执未核实；不自动重试结束，不重写，请核查本操作状态。':'取消回执未核实；不自动重试取消，不重写，请核查本操作状态。';throw error}
  finally{pending=false;if(current())publish()}
  return snapshot();
 };
 return Object.freeze({snapshot,expected:held,
  markWriteAttempted(){live();if(attempted||pending||ended||cancelled||closeAttempted||cancelAttempted)throw Error('reconciliation-busy-or-ended');attempted=true;sent=true;unsent=false;publish()},
  markExplicitUnsent(){live();if(pending||ended||cancelled)throw Error('reconciliation-busy-or-ended');sent=false;unsent=true;publish()},
  readback:()=>request('readback','READ_BACK_ISSUED_CARD_AUTHORIZATION'),
  close:()=>request('close','CONFIRM_ISSUE_OPERATION_ENDED'),
  cancel:()=>request('cancel','CANCEL_EXPLICITLY_UNSENT_OPERATION')
 });
}


function 同欣建立结算(本轮,当,身份,体){
 if(本轮.同欣结算){if(本轮.同欣结算.expected.operationId!==当.operationId)throw Error('原操作上下文不一致');return;}
 本轮.同欣结算=createTongxinIssueReconciliation({expected:{operationId:当.operationId,roomId:本轮.roomId,roomNo:本轮.roomNo,arrivalAt:本轮.预期到店,departureAt:本轮.预期离店},current:()=>同欣单房当前(本轮,身份,体),
 post:async(suffix,body)=>{if(busy||!同欣单房当前(本轮,身份,体))throw Error('原操作会话已变化');const owner={operation:'同欣明确结算'};busy=owner;锁对话();绘制发卡();try{return await api(卡路径()+suffix,body)}finally{if(busy===owner)busy=false;if(同欣单房当前(本轮,身份,体)){解锁对话();绘制发卡();}}},
 onState:state=>{if(!同欣单房当前(本轮,身份,体))return;if(state.ended||state.cancelled||state.cancelAttempted||state.closeAttempted){本轮.同欣已提交=true;本轮.已读=null;}绘制发卡();}});
}
function 同欣结算挂载(体){
 const control=发卡?.同欣结算;if(!control)return;const state=control.snapshot();
 体.insertAdjacentHTML('beforeend','<section aria-label="本操作授权读回与结束"><h4>本操作授权核验</h4><p>操作号 '+esc(control.expected.operationId)+'；原房间 '+esc(control.expected.roomNo)+'；原入住 '+esc(时刻(control.expected.arrivalAt))+'；原离店 '+esc(时刻(control.expected.departureAt))+'。</p><p role="status">'+esc(state.message)+'</p>'+
 (state.ended||state.cancelled?'':'<p>制卡后请拿起同一张卡再放好，等待约3秒。以下读取不写卡。</p><label><input type="checkbox" id="tx-readback-consent">本人在场，已重新放好同一张卡，明确同意本次授权读回</label><button id="tx-readback" disabled>明确读取本卡授权一次</button>'+ (state.canClose?'<label><input type="checkbox" id="tx-close-consent">已核对本次101授权，明确确认结束本操作</label><button id="tx-close" disabled>确认结束本操作并保留历史</button>':'')+(state.canCancel?'<label><input type="checkbox" id="tx-cancel-consent">明确取消本操作；仅服务端证明未发送时生效</label><button id="tx-cancel" disabled>确认取消明确未发送的操作</button>':''))+'</section>');
 for(const [name,allowed,action]of [['readback',state.canReadback,()=>control.readback()],['close',state.canClose,()=>control.close()],['cancel',state.canCancel,()=>control.cancel()]]){const check=document.getElementById('tx-'+name+'-consent'),button=document.getElementById('tx-'+name);if(!check||!button)continue;check.disabled=!!busy||!allowed;check.onchange=()=>{button.disabled=!!busy||!allowed||!check.checked};button.onclick=async()=>{if(busy||button.disabled||!check.checked)return;button.disabled=true;check.checked=false;try{await action()}catch{};};}
}





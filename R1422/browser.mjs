import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright')
export async function exercise(client,run,row,hostCalls){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
 const cut=(a,b)=>{const start=client.indexOf(a),end=client.indexOf(b,start);if(start<0||end<0)throw Error(a);return client.slice(start,end)}
 const parts=[cut('const $=id','let sessionEpoch52'),cut('const names=','const main='),cut('function validRoomRows','function beginRoomRefresh'),cut('function beginRoomRefresh','async function load('),cut('function 房态查询匹配','/* 图例色'),cut('function dialog(','function close('),cut('function 本地分钟','/* 提交过程中'),cut('function checkin(','function checkout('),cut('function 锁对话','function 解锁对话'),cut('function 解锁对话','\n'),cut('function 卡时刻','\n'),cut('function 同欣单房当前','\n'),cut('function 同欣有效期限','async function 同欣单房证据确认'),cut('function 发卡有效','/* 原卡摘要'),cut('function 绘制发卡','async function 发卡读取()'),cut('function 打开发卡','/* ---------- 换房')]

 try{
 for(const scene of ['checkin','room']){
 const page=await browser.newPage()
 const errors=[],calls=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',r=>r.abort())
 await page.setContent('<div id="connected-title"></div><div id="breadcrumb"></div><div id="connected-body"></div><dialog id="preview-dialog"><h2 id="dialog-title"></h2><div id="dialog-body"></div><button id="dialog-confirm"></button><button id="dialog-close"></button><button id="dialog-cancel"></button></dialog>')
 let stay={roomId:176,roomNo:'101',state:'occupied',revision:1,guestLabel:'Fixture',stayId:'fixture',arrival:new Date(Date.now()-60000).toISOString(),departure:row.expires_at}
 await page.exposeFunction('offline',async(p,data)=>{
 calls.push(p.split('/').at(-1))
 if(p.endsWith('/transition'))return {eventId:'fixture'}
 if(p.endsWith('/rooms'))return {items:[stay]}
 if(p.endsWith('/evidence-preview'))return run(p,data).catch(e=>{console.log(e.message);throw e})
 throw Error('unexpected '+p)
 })
 await page.addScriptTag({content:`Date.now=()=>1800000000000;let seq=${scene==="room"?2000:1000};crypto.randomUUID=()=> '00000000-0000-4000-8000-'+String(++seq).padStart(12,'0');globalThis.当前卡务厂商='tongxin'
 const auth={hotelId:53,token:'fixture'},roomReviewPending=new Set(),api=offline,卡路径=()=>'/api/hotels/53/room-card'
 let rows=[${JSON.stringify(scene==='room'?stay:{...stay,state:'available',revision:0,departure:null})}],busy=false,发卡=null,buildingFilter='',floorFilter='',filter='all',selected=null,staleMsg='',roomTypeFilter=''
 const 标记导航=()=>{},重建图例=()=>{},挂导航开关=()=>{},挂待核实面板=()=>{},同欣结算挂载=()=>{},同欣客卡状态挂载=()=>{},close=()=>{},load=()=>{}
 ${parts.join('\n')}
 renderRooms()`})
 if(errors.length)throw Error(errors.join(';'))
 await page.locator(scene==='room'?'[data-db-issue]':'[data-db-checkin]').evaluate(b=>b.click())
 if(scene==='checkin'){
 await page.fill('#db-guest','Fixture',{timeout:1500})
 for(const [key,val] of [['arrival',stay.arrival],['departure',stay.departure]]){
 const local=new Date(Date.parse(val)+28800000).toISOString().slice(0,16)
 await page.fill('#db-'+key,local,{timeout:1500})
 stay[key]=new Date(Date.parse(local+':00+08:00')).toISOString()
 }
 row.expires_at=stay.departure
 await page.locator('#dialog-confirm').evaluate(b=>b.click())
 }
 await page.locator('#db-issue-prepare').evaluate(b=>b.click())
 if(errors.length)throw Error(errors.join(';'));const button=page.getByRole('button',{name:'确认房锁与单房策略'})
 await button.waitFor({timeout:5000})
 if(!await button.isDisabled())throw Error('unexpected enabled')
 await button.evaluate(b=>b.click())
 if(errors.length||calls.filter(x=>x==='evidence-preview').length!==1||calls.includes('evidence-confirm')||hostCalls())throw Error(JSON.stringify({calls,errors}))
 console.log('browser',scene,calls.join(','),'disabled confirm=0 host=0')
 await page.close()
 }
 }finally{await browser.close()}
}

import { env } from 'cloudflare:workers';
import { migrateDemoNames, applyAction, demoSession, emptySession, type Action, type Session } from '../../../lib/engine';
import {globalStandings, type StandingsCutoffs} from '../../../lib/global-standings';
import {globalLeaderboards, type LeaderboardSessionSource} from '../../../lib/leaderboards';
export const dynamic='force-dynamic';
const json=(data:unknown,status=200)=>Response.json(JSON.parse(JSON.stringify(data,(key,value)=>key==='checkInKey'?undefined:value)),{status,headers:{'Cache-Control':'no-store'}});
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(b=>b.toString(16).padStart(2,'0')).join('');
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
type Row={owner:string;id:string;payload:string;revision:number;created_at?:number};
async function withRealNames(db:D1Database,session:Session):Promise<Session>{
 const memberIds=[...new Set(session.players.map(player=>player.memberId).filter((value):value is string=>!!value))];
 if(memberIds.length){
  const roster=await db.prepare(`SELECT id,name FROM members WHERE id IN (${memberIds.map(()=>'?').join(',')})`).bind(...memberIds).all<{id:string;name:string}>();
  const realNames=new Map(roster.results.map(member=>[member.id,member.name]));
  for(const player of session.players)if(player.memberId)player.realName=realNames.get(player.memberId)||undefined;
 }
 return session;
}
async function rateLimit(db:D1Database,key:string,limit:number){const now=Date.now();await db.prepare('INSERT INTO login_attempts (id,count,reset_at) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN reset_at<? THEN 1 ELSE count+1 END, reset_at=CASE WHEN reset_at<? THEN ? ELSE reset_at END').bind(key,now+15*60000,now,now,now+15*60000).run();const r=await db.prepare('SELECT count FROM login_attempts WHERE id=?').bind(key).first<{count:number}>();return (r?.count||0)<=limit;}
async function issueToken(db:D1Database){const token=crypto.randomUUID()+crypto.randomUUID();await db.prepare('INSERT INTO admin_tokens (hash,session_id,expires_at) VALUES (?,NULL,?)').bind(await digest(token),Date.now()+12*3600000).run();return token;}
async function standingsRoot(db:D1Database, row:Row) {
 const state=JSON.parse(row.payload) as Session;
 const rootId=state.globalStandingsRoot??row.id;
 const root=await db.prepare('SELECT id,owner,payload,revision FROM sessions WHERE id=? AND owner=?').bind(rootId,row.owner).first<Row>();
 if(!root)throw Error('The global standings group could not be found.');
 return root;
}
async function readGlobalStandings(db:D1Database,row:Row){
 const root=await standingsRoot(db,row);
 const group=await db.prepare('SELECT payload FROM sessions WHERE owner=? AND deleted_at IS NULL').bind(row.owner).all<{payload:string}>();
 return globalStandings(group.results.flatMap(item=>{const state=JSON.parse(item.payload) as Session & {sessionType?:string};return state.sessionType==='competitive'?[]:[...(state.globalArchives??[]),state];}),JSON.parse(root.payload).globalStandingsCutoffs);
}

function addLeaderboardPhotos<T extends { classic: Array<{memberId:string}>; winPercentage: Array<{memberId:string}>; mostActiveBySessions: Array<{memberId:string}>; mostActiveByGames: Array<{memberId:string}>; dynamicDuos: Array<{memberIds:[string,string]}> }>(boards:T, photos:Record<string,string|null>) {
 return {
  ...boards,
  classic: boards.classic.map(row=>({...row,photo:photos[row.memberId]??null})),
  winPercentage: boards.winPercentage.map(row=>({...row,photo:photos[row.memberId]??null})),
  mostActiveBySessions: boards.mostActiveBySessions.map(row=>({...row,photo:photos[row.memberId]??null})),
  mostActiveByGames: boards.mostActiveByGames.map(row=>({...row,photo:photos[row.memberId]??null})),
  dynamicDuos: boards.dynamicDuos.map(row=>({...row,photos:[photos[row.memberIds[0]]??null,photos[row.memberIds[1]]??null] as [string|null,string|null]})),
 };
}

async function readIdentityMappings(db:D1Database):Promise<Record<string,Record<string,string>>>{
 const rows=await db.prepare("SELECT session_id,guest_player_id,member_id FROM player_identity_mappings WHERE undone_at IS NULL AND session_id IN (SELECT id FROM sessions WHERE deleted_at IS NULL AND COALESCE(json_extract(payload,'$.sessionType'),'socialMix')!='competitive' AND (json_extract(payload,'$.endedAt') IS NOT NULL OR COALESCE(json_array_length(json_extract(payload,'$.globalArchives')),0)>0))").all<{session_id:string;guest_player_id:string;member_id:string}>();
 const mappings:Record<string,Record<string,string>>={};
 for(const row of rows.results)(mappings[row.session_id]??={})[row.guest_player_id]=row.member_id;
 return mappings;
}
async function readInstanceLeaderboards(db:D1Database){
 // All-time leaderboards only use completed sessions and archived completed sessions.
 // Excluding active sessions in SQL avoids transferring and parsing their growing live payloads.
 const group=await db.prepare("SELECT id,payload FROM sessions WHERE deleted_at IS NULL AND COALESCE(json_extract(payload,'$.sessionType'),'socialMix')!='competitive' AND (json_extract(payload,'$.endedAt') IS NOT NULL OR COALESCE(json_array_length(json_extract(payload,'$.globalArchives')),0)>0)").all<{id:string;payload:string}>();
 const sources=group.results.flatMap(item=>{
  const state=JSON.parse(item.payload) as Session & {sessionType?:string};
  return state.sessionType==='competitive'?[]:[{id:item.id,...state}];
 }) as LeaderboardSessionSource[];
 const roster=await db.prepare('SELECT id,name,display_name,photo FROM members').all<{id:string;name:string;display_name:string|null;photo:string|null}>();
 const names=Object.fromEntries(roster.results.map(member=>[member.id,member.display_name||member.name]));
 const photos=Object.fromEntries(roster.results.map(member=>[member.id,member.photo||null]));
 const boards=addLeaderboardPhotos(globalLeaderboards(sources,names,await readIdentityMappings(db)),photos);
 try{
  await db.prepare('INSERT INTO trivia_snapshots (id,payload,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at')
   .bind('club',JSON.stringify(boards.trivia),Date.now()).run();
 }catch{
  // Keep all-time trivia optional until the trivia_snapshots migration is applied.
 }
 return boards;
}
async function readGlobalLeaderboards(db:D1Database,row:Row){
 await standingsRoot(db,row);
 const group=await db.prepare('SELECT id,payload FROM sessions WHERE owner=? AND deleted_at IS NULL').bind(row.owner).all<{id:string;payload:string}>();
 const sources=group.results.filter(item=>(JSON.parse(item.payload) as Session & {sessionType?:string}).sessionType!=='competitive').map(item=>({id:item.id,...JSON.parse(item.payload) as Session})) as LeaderboardSessionSource[];
 const roster=await db.prepare('SELECT id,name,display_name,photo FROM members').all<{id:string;name:string;display_name:string|null;photo:string|null}>();
 const names=Object.fromEntries(roster.results.map(member=>[member.id,member.display_name||member.name]));
 const photos=Object.fromEntries(roster.results.map(member=>[member.id,member.photo||null]));
 return addLeaderboardPhotos(globalLeaderboards(sources,names,await readIdentityMappings(db)),photos);
}
export async function GET(request:Request){
 try{
  const url=new URL(request.url),id=url.searchParams.get('id');
  if(!env.DB)return json({error:'Live sessions are temporarily unavailable.'},503);
  if(url.searchParams.get('active')==='1'){
   const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||'';
   const auth=await env.DB.prepare('SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?').bind(await digest(token),Date.now()).first();
   if(!auth)return json({error:'Organizer access is required.'},401);
   const rows=await env.DB.prepare("SELECT id,payload,created_at FROM sessions WHERE deleted_at IS NULL AND json_extract(payload,'$.endedAt') IS NULL ORDER BY created_at DESC LIMIT 50").all<{id:string;payload:string;created_at:number}>();
   return json({sessions:rows.results.map(row=>{const state=JSON.parse(row.payload) as Session & {sessionType?:string};return {id:row.id,title:state.title,club:state.club,sessionType:state.sessionType??'socialMix',createdAt:row.created_at};})});
  }
  if(url.searchParams.get('standings')==='leaderboards'&&!id)return json({leaderboards:await readInstanceLeaderboards(env.DB)});
  if(!id||!/^[a-f0-9-]{36}$/.test(id))return json({error:'Session not found.'},404);
  const row=await env.DB.prepare('SELECT id,owner,payload,revision FROM sessions WHERE id=? AND deleted_at IS NULL').bind(id).first<Row>();
  if(!row)return json({error:'This session link is unavailable. Check the link with your organizer.'},404);
  if(url.searchParams.get('standings')==='trivia'){
   try{
    const snapshot=await env.DB.prepare('SELECT payload FROM trivia_snapshots WHERE id=?').bind('club').first<{payload:string}>();
    const trivia=snapshot?JSON.parse(snapshot.payload):[];
    return json({trivia:Array.isArray(trivia)?trivia:[]});
   }catch{
    // A missing or unreadable trivia table must never affect the live session board.
    return json({trivia:[]});
   }
  }
  if(url.searchParams.get('standings')==='global')return json({rows:await readGlobalStandings(env.DB,row)});
  if(url.searchParams.get('standings')==='leaderboards')return json({leaderboards:await readGlobalLeaderboards(env.DB,row)});
  const metadata=JSON.parse(row.payload) as {sessionType?:string};if(metadata.sessionType==='competitive')return json({error:'This is a Competitive session. Open its Competitive board.'},400);const session=await withRealNames(env.DB,migrateDemoNames(JSON.parse(row.payload)) as Session);return json({session,serverTime:Date.now()});
 }catch{return json({error:'Unable to load the live session.'},503);}
}
export async function POST(request:Request){
 try{
  if(!env.DB)return json({error:'Live sessions are temporarily unavailable.'},503);const db=env.DB;
  if(new URL(request.url).origin!==new URL(request.headers.get('origin')||request.url).origin)return json({error:'Request origin is not allowed.'},403);
  const text=await request.text();if(text.length>450000)return json({error:'Request is too large.'},413);const body=JSON.parse(text);const ip=request.headers.get('cf-connecting-ip')||'local';
  if(body.type==='login'){
   const key='login:'+await digest(ip+':club');if(!await rateLimit(db,key,8))return json({error:'Too many PIN attempts. Try again in 15 minutes.'},429);
   const expected=env.ORGANIZER_PIN||'';
   if(!/^\d{4}$/.test(expected)||!/^\d{4}$/.test(body.pin||'')||!safeEqual(String(body.pin),expected))return json({error:'That organizer PIN is incorrect.'},401);
   await db.prepare('DELETE FROM login_attempts WHERE id=?').bind(key).run();return json({token:await issueToken(db)});
  }
  if(body.type==='logoutClub'){
   const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||'';
   await db.prepare('DELETE FROM admin_tokens WHERE hash=? AND session_id IS NULL').bind(await digest(token)).run();return json({ok:true});
  }
  if(body.type==='create'){
   const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||'';
   const auth=await db.prepare('SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?').bind(await digest(token),Date.now()).first();
   if(!auth)return json({error:'Unlock club organizer access before creating a session.'},401);
   let owner='guest:'+crypto.randomUUID(),rootId:string|undefined;
   if(body.previousSessionId){
    const previous=await db.prepare('SELECT id,owner,payload,revision FROM sessions WHERE id=? AND deleted_at IS NULL').bind(String(body.previousSessionId)).first<Row>();
    if(!previous)return json({error:'Previous session not found. Paste its session link.'},404);
    const root=await standingsRoot(db,previous);owner=previous.owner;rootId=root.id;
   }
   if(!await rateLimit(db,'create:'+await digest(ip),10))return json({error:'Too many sessions created. Please try again in 15 minutes.'},429);
   let s=body.withDemo?demoSession():emptySession();if(body.branding)s=applyAction(s,{...body.branding,type:'settings',title:body.title});if(body.matching){const m=body.matching;s=applyAction(s,{type:'queueSettings',queueMode:'atr',showStandings:m.showStandings,selfCheckin:false,capacityLimit:m.capacityLimit});if(s.queueMode==='clubs'&&body.withDemo)s=applyAction(s,{type:'demo'});}s.id=crypto.randomUUID();if(body.title)s.title=String(body.title).trim().slice(0,80)||s.title;
   s.globalStandingsRoot=rootId??s.id;
   await db.prepare('INSERT INTO sessions (id,owner,payload,revision,created_at) VALUES (?,?,?,?,?)').bind(s.id,owner,JSON.stringify(s),s.revision,Date.now()).run();return json({session:s,token:await issueToken(db),serverTime:Date.now()});
  }
  const id=String(body.id||'');const row=await db.prepare('SELECT id,owner,payload,revision FROM sessions WHERE id=? AND deleted_at IS NULL').bind(id).first<Row>();if(!row)return json({error:'Session not found.'},404);
  if((JSON.parse(row.payload) as {sessionType?:string}).sessionType==='competitive')return json({error:'Use the Competitive API for this session.'},400);
  if(body.type==='selfCheckin')return json({error:'Check-in is handled by the session organizer.'},403);
  const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||'';const auth=await db.prepare('SELECT hash FROM admin_tokens WHERE hash=? AND (session_id=? OR session_id IS NULL) AND expires_at>?').bind(await digest(token),id,Date.now()).first();if(!auth)return json({error:'Unlock organizer controls to make this change.'},401);
  if(body.type==='deleteGlobalPlayer'||body.type==='resetGlobalStandings'){
   const key=String(body.playerKey??'');
   if(body.type==='deleteGlobalPlayer'&&(!key.startsWith('p:')||key.length>140))return json({error:'Choose a player record.'},400);
   const deletedAt=Date.now();
   for(let attempt=0;attempt<3;attempt++){
    const root=await standingsRoot(db,row),state=JSON.parse(root.payload) as Session;
    const cutoffs:StandingsCutoffs={...state.globalStandingsCutoffs};
    if(body.type==='resetGlobalStandings'){cutoffs.resetAt=deletedAt;cutoffs.players={};}
    else cutoffs.players={...cutoffs.players,[key]:deletedAt};
    state.globalStandingsCutoffs=cutoffs;state.revision++;state.updatedAt=deletedAt;
    const result=await db.prepare('UPDATE sessions SET payload=?,revision=? WHERE id=? AND revision=?').bind(JSON.stringify(state),state.revision,root.id,root.revision).run();
    if(result.meta.changes)return json({rows:await readGlobalStandings(db,row)});
   }
   return json({error:'The records changed. Please try again.'},409);
  }
  if(body.type==='logout'){await db.prepare('DELETE FROM admin_tokens WHERE hash=?').bind(await digest(token)).run();return json({ok:true});}
  if(body.type!=='mutate')return json({error:'Unknown request.'},400);
  if(body.revision!==row.revision)return json({error:'Another organizer changed the session. The board has refreshed; try again.'},409);
  let action=body.action as Action;
  if(action.type==='queueSettings')action={...action,selfCheckin:false};
  if(action.type==='addPlayers'&&Array.isArray(action.memberIds)&&action.memberIds.length){
   const ids=[...new Set(action.memberIds.map(String))];if(ids.length>50)return json({error:'Select no more than 50 members at once.'},400);const currentState=JSON.parse(row.payload) as Session;if(currentState.players.some(player=>ids.includes(player.memberId||'')&&player.status!=='checkedOut'))return json({error:'A selected member is already checked in to this session.'},409);
   const slots=ids.map(()=>'?').join(',');
   const roster=await db.prepare(`SELECT id,name,display_name,photo FROM members WHERE show_on_checkin=1 AND id IN (${slots})`).bind(...ids).all<{id:string;name:string;display_name:string|null;photo:string|null}>();
   if(roster.results.length!==ids.length)return json({error:'One or more selected members are unavailable for check-in.'},400);
   const dropins=Array.isArray(action.names)?action.names.map(String):[];
   action={...action,names:[...dropins,...roster.results.map(m=>m.display_name||m.name)],memberIds:[...dropins.map(()=>''),...roster.results.map(m=>m.id)],photos:[...dropins.map(()=>''),...roster.results.map(m=>m.photo||'')]};
  }
  const s=applyAction(JSON.parse(row.payload),action);const updated=await db.prepare('UPDATE sessions SET payload=?,revision=? WHERE id=? AND revision=? AND deleted_at IS NULL').bind(JSON.stringify(s),s.revision,id,row.revision).run();if(!updated.meta.changes)return json({error:'Session changed. Refresh and try again.'},409);return json({session:await withRealNames(db,s),serverTime:Date.now()});
 }catch(error){return json({error:error instanceof Error&&!(error.message.includes('D1')||error.message.includes('SQL'))?error.message:'The session could not be updated. Please try again.'},400);}
}

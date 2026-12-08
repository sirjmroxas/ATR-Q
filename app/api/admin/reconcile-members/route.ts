import { env } from 'cloudflare:workers';
import type { Session } from '../../../../lib/engine';
export const dynamic = 'force-dynamic';
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
const isUuid = (value: string) => /^[a-f0-9-]{36}$/i.test(value);
const adminActor = 'club-admin';
async function authorized(request: Request) {
 const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
 if (!token || !env.DB) return false;
 return !!await env.DB.prepare('SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?').bind(await digest(token), Date.now()).first();
}
type SessionRow = { id: string; payload: string; created_at: number };
type MappingRow = { id: string; session_id: string; guest_player_id: string; member_id: string; created_at: number; created_by: string; undone_at: number | null; undone_by: string | null };

export async function GET(request: Request) {
 try {
  if (!env.DB) return json({ error: 'Reconciliation is temporarily unavailable.' }, 503);
  if (!await authorized(request)) return json({ error: 'Club-wide organizer access is required.' }, 401);
  const [sessionRows, memberRows, mappingRows] = await Promise.all([
   env.DB.prepare('SELECT id,payload,created_at FROM sessions WHERE deleted_at IS NULL AND (id IN (SELECT session_id FROM player_identity_mappings) OR id IN (SELECT id FROM sessions WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200)) ORDER BY created_at DESC').all<SessionRow>(),
   env.DB.prepare('SELECT id,name,display_name FROM members ORDER BY name COLLATE NOCASE').all<{id:string;name:string;display_name:string|null}>(),
   env.DB.prepare('SELECT id,session_id,guest_player_id,member_id,created_at,created_by,undone_at,undone_by FROM player_identity_mappings WHERE session_id IN (SELECT id FROM sessions WHERE deleted_at IS NULL) ORDER BY created_at DESC').all<MappingRow>(),
  ]);
  const parsed = new Map<string, Session>();
  const activeKeys = new Set(mappingRows.results.filter(row => row.undone_at === null).map(row => row.session_id + ':' + row.guest_player_id));
  const sessions = sessionRows.results.flatMap(row => {
   try {
    const session = JSON.parse(row.payload) as Session;
    if (!session.endedAt) return [];
    parsed.set(row.id, session);
    const appearances = new Map<string,{name:string;games:number}>();
    for (const game of session.history ?? []) for (let teamIndex=0; teamIndex<(game.teams ?? []).length; teamIndex++) {
     for (let playerIndex=0; playerIndex<(game.teams[teamIndex] ?? []).length; playerIndex++) {
      const playerId=game.teams[teamIndex][playerIndex], memberId=game.memberIds?.[teamIndex]?.[playerIndex]?.trim() || '';
      if (!playerId || memberId) continue;
      const current=appearances.get(playerId) ?? {name:game.names?.[teamIndex]?.[playerIndex] || playerId,games:0};
      current.games++; appearances.set(playerId,current);
     }
    }
    const guestPlayers=(session.players ?? []).flatMap(player=>{
     const appearance=appearances.get(player.id);
     if(player.memberId || !appearance || activeKeys.has(row.id+':'+player.id)) return [];
     return [{id:player.id,name:player.realName || player.name || appearance.name,games:appearance.games}];
    }).sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
    return [{id:row.id,title:session.title || 'Open play session',club:session.club || 'Atherton Pickleball Club',createdAt:session.createdAt || row.created_at,endedAt:session.endedAt,guestPlayers}];
   } catch { return []; }
  });
  const members=memberRows.results.map(member=>({id:member.id,name:member.name,displayName:member.display_name || member.name}));
  const memberNames=new Map(members.map(member=>[member.id,member.displayName]));
  const mappings=mappingRows.results.map(row=>{
   const source=parsed.get(row.session_id),guest=source?.players?.find(player=>player.id===row.guest_player_id);
   const game=source?.history?.find(item=>item.teams.flat().includes(row.guest_player_id));
   const guestIndex=game?.teams.flat().indexOf(row.guest_player_id) ?? -1;
   return {id:row.id,sessionId:row.session_id,sessionTitle:source?.title || 'Archived session',guestPlayerId:row.guest_player_id,
    guestName:guest?.name || (guestIndex>=0 ? game?.names.flat()[guestIndex] : '') || 'Unknown drop-in',
    memberId:row.member_id,memberName:memberNames.get(row.member_id) || 'Unknown member',createdAt:row.created_at,
    createdBy:row.created_by,undoneAt:row.undone_at,undoneBy:row.undone_by};
  });
  return json({sessions,members,mappings});
 } catch { return json({error:'Unable to load member reconciliation data.'},503); }
}

export async function POST(request: Request) {
 try {
  if (!env.DB) return json({error:'Reconciliation is temporarily unavailable.'},503);
  if (new URL(request.url).origin !== new URL(request.headers.get('origin') || request.url).origin) return json({error:'Request origin is not allowed.'},403);
  const text=await request.text(); if(text.length>10000) return json({error:'Request is too large.'},413);
  const body=JSON.parse(text) as Record<string,unknown>;
  if(!await authorized(request)) return json({error:'Club-wide organizer access is required.'},401);
  if(body.type==='undo'){
   const mappingId=String(body.mappingId || ''); if(!isUuid(mappingId)) return json({error:'Choose a valid mapping.'},400);
   const result=await env.DB.prepare('UPDATE player_identity_mappings SET undone_at=?,undone_by=? WHERE id=? AND undone_at IS NULL').bind(Date.now(),adminActor,mappingId).run();
   if(!result.meta.changes) return json({error:'This active mapping could not be found.'},404);
   return json({ok:true});
  }
  if(body.type!=='create') return json({error:'Unknown reconciliation action.'},400);
  const sessionId=String(body.sessionId || ''),guestPlayerId=String(body.guestPlayerId || ''),memberId=String(body.memberId || '');
  if(!isUuid(sessionId)||!isUuid(guestPlayerId)||!isUuid(memberId)) return json({error:'Choose a session, drop-in player, and registered member.'},400);
  const sessionRow=await env.DB.prepare('SELECT id,payload FROM sessions WHERE id=? AND deleted_at IS NULL').bind(sessionId).first<{id:string;payload:string}>();
  if(!sessionRow) return json({error:'The selected session could not be found.'},404);
  const session=JSON.parse(sessionRow.payload) as Session;
  if(!session.endedAt) return json({error:'Only completed sessions can be reconciled.'},400);
  const guest=session.players.find(player=>player.id===guestPlayerId);
  if(!guest || guest.memberId) return json({error:'The selected player is not an unlinked drop-in identity.'},400);
  let appearances=0;
  for(const game of session.history ?? []) for(let teamIndex=0;teamIndex<(game.teams ?? []).length;teamIndex++)
   for(let playerIndex=0;playerIndex<(game.teams[teamIndex] ?? []).length;playerIndex++)
    if(game.teams[teamIndex][playerIndex]===guestPlayerId && !(game.memberIds?.[teamIndex]?.[playerIndex]?.trim())) appearances++;
  if(!appearances) return json({error:'No historical game appearances were found for this drop-in player.'},400);
  const member=await env.DB.prepare('SELECT id FROM members WHERE id=?').bind(memberId).first();
  if(!member) return json({error:'The registered member could not be found.'},404);
  const existing=await env.DB.prepare('SELECT id FROM player_identity_mappings WHERE session_id=? AND guest_player_id=? AND undone_at IS NULL').bind(sessionId,guestPlayerId).first();
  if(existing) return json({error:'This drop-in identity is already reconciled.'},409);
  await env.DB.prepare('INSERT INTO player_identity_mappings (id,session_id,guest_player_id,member_id,created_at,created_by,undone_at,undone_by) VALUES (?,?,?,?,?,?,NULL,NULL)')
   .bind(crypto.randomUUID(),sessionId,guestPlayerId,memberId,Date.now(),adminActor).run();
  return json({ok:true});
 } catch { return json({error:'Unable to save the reconciliation. Refresh and try again.'},400); }
}

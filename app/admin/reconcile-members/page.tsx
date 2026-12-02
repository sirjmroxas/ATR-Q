'use client';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, Check, RefreshCw, Undo2, Users } from 'lucide-react';
type GuestPlayer={id:string;name:string;games:number};
type SessionOption={id:string;title:string;club:string;createdAt:number;endedAt:number;guestPlayers:GuestPlayer[]};
type MemberOption={id:string;name:string;displayName:string};
type Mapping={id:string;sessionId:string;sessionTitle:string;guestPlayerId:string;guestName:string;memberId:string;memberName:string;createdAt:number;createdBy:string;undoneAt:number|null;undoneBy:string|null};
type Data={sessions:SessionOption[];members:MemberOption[];mappings:Mapping[]};
type ApiResponse=Partial<Data>&{error?:string;ok?:boolean};
const dateTime=(value:number)=>new Date(value).toLocaleString([],{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const panel:CSSProperties={background:'white',border:'1px solid #e2e8f0',borderRadius:12,padding:22};
const field:CSSProperties={display:'grid',gap:7,color:'#60758f',fontSize:12,fontWeight:600};
const control:CSSProperties={width:'100%',minHeight:44,border:'1px solid #d9e2ee',borderRadius:7,padding:'9px 11px',background:'white',color:'#102f59',fontSize:14};
export default function ReconcileMembersPage(){
 const [data,setData]=useState<Data>({sessions:[],members:[],mappings:[]}),[sessionId,setSessionId]=useState(''),[guestPlayerId,setGuestPlayerId]=useState(''),[memberId,setMemberId]=useState('');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const token=sessionStorage.getItem('atr-club-token')||'';
   if(!token)throw new Error('Club-wide organizer access is missing or has expired. Return home and unlock organizer access.');
   const response=await fetch('/api/admin/reconcile-members',{headers:{Authorization:'Bearer '+token},cache:'no-store'});
   const result=await response.json() as ApiResponse;
   if(!response.ok)throw new Error(result.error||'Unable to load reconciliation data.');
   setData({sessions:result.sessions||[],members:result.members||[],mappings:result.mappings||[]});
  }catch(cause){setError(cause instanceof Error?cause.message:'Unable to load reconciliation data.');}
  finally{setLoading(false);}
 },[]);
 useEffect(()=>{void load();},[load]);
 const selectedSession=data.sessions.find(session=>session.id===sessionId),selectedGuest=selectedSession?.guestPlayers.find(player=>player.id===guestPlayerId),selectedMember=data.members.find(member=>member.id===memberId);
 async function createMapping(){
  if(!selectedSession||!selectedGuest||!selectedMember)return;
  setSaving(true);setError('');setNotice('');
  try{
   const token=sessionStorage.getItem('atr-club-token')||'';
   const response=await fetch('/api/admin/reconcile-members',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({type:'create',sessionId,guestPlayerId,memberId})});
   const result=await response.json() as ApiResponse;if(!response.ok)throw new Error(result.error||'Unable to reconcile this player.');
   setGuestPlayerId('');setMemberId('');setNotice('Drop-in identity reconciled. Historical leaderboards will now use the registered member identity.');await load();
  }catch(cause){setError(cause instanceof Error?cause.message:'Unable to reconcile this player.');}
  finally{setSaving(false);}
 }
 async function undoMapping(mapping:Mapping){
  if(!window.confirm('Undo the mapping for '+mapping.guestName+' → '+mapping.memberName+'? Historical game records will remain unchanged.'))return;
  setSaving(true);setError('');setNotice('');
  try{
   const token=sessionStorage.getItem('atr-club-token')||'';
   const response=await fetch('/api/admin/reconcile-members',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({type:'undo',mappingId:mapping.id})});
   const result=await response.json() as ApiResponse;if(!response.ok)throw new Error(result.error||'Unable to undo this mapping.');
   setNotice('Mapping undone. Historical leaderboards will return to their previous identities.');await load();
  }catch(cause){setError(cause instanceof Error?cause.message:'Unable to undo this mapping.');}
  finally{setSaving(false);}
 }
 return <div className="home-page" style={{'--primary':'#0b2e63','--accent':'#e8ff4d'} as CSSProperties}>
  <header className="home-header"><a className="home-brand" href="/"><img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club"/><span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span></a><span className="home-kicker">ADMIN · RECONCILE MEMBERS</span></header>
  <main className="home-main" style={{width:'min(100%, 1080px)',justifyContent:'flex-start',gap:24}}>
   <div className="home-subhead"><a className="home-back" href="/"><ArrowLeft size={14} style={{display:'inline',verticalAlign:'middle'}}/> Organizer workspace</a><span className="eyebrow">CLUB-WIDE IDENTITY MANAGEMENT</span><h2>Reconcile members</h2>
    <p style={{color:'var(--muted)',fontSize:13,lineHeight:1.7,marginTop:9}}>Link a drop-in identity from a completed session to the registered member it belongs to. Original session records stay unchanged.</p></div>
   <section className="surface" style={{...panel,width:'100%'}}>
    <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:8,color:'#102f59'}}><Users size={19}/><strong>New reconciliation</strong></div>
    <p style={{color:'#74869c',fontSize:12,lineHeight:1.7,margin:'0 0 20px'}}>Choose the session first. Only unlinked drop-in identities with recorded game appearances are listed.</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:14}}>
     <label style={field}>1. Session<select style={control} value={sessionId} onChange={event=>{setSessionId(event.target.value);setGuestPlayerId('');setMemberId('');}}><option value="">Choose a completed session</option>{data.sessions.map(session=><option key={session.id} value={session.id}>{session.title} · {dateTime(session.createdAt)}</option>)}</select></label>
     <label style={field}>2. Drop-in player<select style={control} value={guestPlayerId} disabled={!selectedSession||!selectedSession.guestPlayers.length} onChange={event=>setGuestPlayerId(event.target.value)}><option value="">Choose a drop-in identity</option>{selectedSession?.guestPlayers.map(player=><option key={player.id} value={player.id}>{player.name} · {player.games} games</option>)}</select></label>
     <label style={field}>3. Registered member<select style={control} value={memberId} onChange={event=>setMemberId(event.target.value)}><option value="">Choose the registered member</option>{data.members.map(member=><option key={member.id} value={member.id}>{member.displayName} ({member.name})</option>)}</select></label>
    </div>
    {selectedSession&&!selectedSession.guestPlayers.length&&<p style={{margin:'14px 0 0',color:'#75869a',fontSize:12}}>No unlinked drop-in identities with recorded games remain in this session.</p>}
    {selectedGuest&&selectedMember&&<div style={{marginTop:18,padding:15,borderRadius:8,background:'#f4f7fb',color:'#29415f',fontSize:13,lineHeight:1.8}}><strong>Confirm identity</strong><br/>{selectedGuest.name} ({selectedGuest.games} historical games) → {selectedMember.displayName}<p style={{margin:'5px 0 0',color:'#71839a',fontSize:11}}>This mapping applies to this guest ID in this session only. You can reconcile another session identity to the same member.</p></div>}
    <button type="button" disabled={saving||!selectedSession||!selectedGuest||!selectedMember} onClick={()=>void createMapping()} style={{marginTop:18,minHeight:43,border:0,borderRadius:7,padding:'0 17px',background:'#0b2e63',color:'white',fontWeight:650,cursor:'pointer',opacity:(saving||!selectedSession||!selectedGuest||!selectedMember)?0.5:1}}>{saving?'Saving…':'Confirm reconciliation'}</button>
   </section>
   <section className="surface" style={{...panel,width:'100%'}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,marginBottom:16}}><div><strong style={{color:'#102f59'}}>Existing mappings</strong><p style={{margin:'5px 0 0',color:'#74869c',fontSize:12}}>Active identity links and previously undone mappings.</p></div>
     <button type="button" onClick={()=>void load()} disabled={loading||saving} aria-label="Refresh mappings" style={{display:'inline-flex',alignItems:'center',gap:6,minHeight:36,border:'1px solid #d9e2ee',borderRadius:7,background:'white',color:'#29415f',padding:'0 10px',cursor:'pointer'}}><RefreshCw size={14}/> Refresh</button></div>
    {loading?<p style={{color:'#74869c',fontSize:13}}>Loading reconciliation data…</p>:!data.mappings.length?<p style={{color:'#74869c',fontSize:13}}>No mappings have been created yet.</p>:<div style={{display:'grid',gap:12}}>{data.mappings.map(mapping=><div key={mapping.id} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:12,alignItems:'center',padding:'12px 0',borderTop:'1px solid #edf1f6'}}>
      <div style={{minWidth:0,color:'#29415f',fontSize:13,lineHeight:1.7}}><strong>{mapping.guestName}</strong> <span style={{color:'#8292a6'}}>→</span> <strong>{mapping.memberName}</strong><div style={{color:'#7b8ca1',fontSize:11}}>{mapping.sessionTitle} · {dateTime(mapping.createdAt)} · Club admin</div>{mapping.undoneAt&&<div style={{color:'#a05a4e',fontSize:11}}>Undone {dateTime(mapping.undoneAt)}</div>}</div>
      {mapping.undoneAt?<span style={{color:'#9b6b62',fontSize:11,fontWeight:650}}>Undone</span>:<button type="button" disabled={saving} onClick={()=>void undoMapping(mapping)} style={{display:'inline-flex',alignItems:'center',gap:6,minHeight:36,border:'1px solid #e3c9c5',borderRadius:7,background:'white',color:'#984e46',padding:'0 10px',cursor:'pointer',opacity:saving?0.5:1}}><Undo2 size={14}/> Undo</button>}
     </div>)}</div>}
   </section>
   {error&&<div role="alert" style={{background:'#fff0f0',color:'#963f47',border:'1px solid #efcfd2',borderRadius:8,padding:13,fontSize:12,lineHeight:1.7}}>{error}</div>}
   {notice&&<div role="status" style={{background:'#f0f6e5',color:'#586f32',border:'1px solid #dbe8c6',borderRadius:8,padding:13,fontSize:12,lineHeight:1.7}}><Check size={14} style={{display:'inline',verticalAlign:'middle',marginRight:6}}/>{notice}</div>}
  </main><footer className="home-footer">Atherton Pickleball Club · Identity mappings can be undone without changing historical game records.</footer>
 </div>;
}

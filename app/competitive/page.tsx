"use client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import "./competitive.css";
import type { CompetitiveAction, CompetitiveState, CompetitiveMatch } from "../../lib/competitive/types";
type MemberOption = { id: string; name: string; displayName: string; photo: string | null };
type ApiData = { state?: CompetitiveState; members?: MemberOption[]; error?: string };
export default function CompetitivePage() {
  const [sessionId, setSessionId] = useState("");
  const [token, setToken] = useState("");
  const [state, setState] = useState<CompetitiveState | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [names, setNames] = useState("");
  const [firstLink, setFirstLink] = useState("");
  const [secondLink, setSecondLink] = useState("");
  const [scores, setScores] = useState<Record<string, [string, string]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(0);
  const isOrganizer = !!token;
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSessionId(params.get("session") || "");
    setToken(sessionStorage.getItem("atr-club-token") || "");
  }, []);
  const refresh = useCallback(async () => {
    if (!sessionId) return;
    try {
      const response = await fetch("/api/competitive?id=" + encodeURIComponent(sessionId), { cache: "no-store" });
      const data = await response.json() as ApiData;
      if (!response.ok) throw new Error(data.error || "Unable to load Competitive.");
      if (data.state) setState((current) => current?.revision === data.state?.revision ? current : data.state || null);
      setLastUpdated(Date.now()); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load Competitive."); }
  }, [sessionId]);
  useEffect(() => {
    if (!sessionId) return;
    void refresh();
    const interval = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(interval);
  }, [sessionId, refresh]);
  useEffect(() => {
    if (!sessionId || !token) return;
    void fetch("/api/members?checkin=1", { headers: { Authorization: "Bearer " + token } })
      .then(async (response) => response.ok ? response.json() : Promise.reject())
      .then((data) => setMembers(data.members || [])).catch(() => setMembers([]));
  }, [sessionId, token]);
  const playerById = useMemo(() => new Map((state?.players || []).map((player) => [player.id, player])), [state]);
  const queuePlayers = (state?.queue || []).map((id) => playerById.get(id)).filter((player): player is NonNullable<typeof player> => !!player);
  const currentMatches = useMemo(() => {
    if (!state?.currentRound) return [];
    return [state.matches.find((match) => match.id === state.currentRound?.championshipMatchId),
      state.matches.find((match) => match.id === state.currentRound?.challengeMatchId)]
      .filter((match): match is CompetitiveMatch => !!match);
  }, [state]);
  async function mutate(action: CompetitiveAction, success?: string) {
    if (!state || !isOrganizer) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/competitive", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ type: "mutate", sessionId, revision: state.revision, action }),
      });
      const data = await response.json() as ApiData;
      if (!response.ok || !data.state) throw new Error(data.error || "Unable to update Competitive.");
      setState(data.state); if (success) setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update Competitive."); void refresh(); }
    finally { setBusy(false); }
  }
  async function addPlayers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dropins = names.split(/[\n,;]+/).map((name) => name.trim()).filter(Boolean);
    const selected = members.filter((member) => selectedMembers.includes(member.id));
    await mutate({ type: "addPlayers",
      names: [...dropins, ...selected.map((member) => member.displayName || member.name)],
      memberIds: [...dropins.map(() => ""), ...selected.map((member) => member.id)],
      photos: [...dropins.map(() => ""), ...selected.map((member) => member.photo || "")] });
    setNames(""); setSelectedMembers([]);
  }
  function playerAvatar(id: string) {
    const player = playerById.get(id);
    const name = player?.name || "Player";
    return <span className="competitive-avatar" aria-hidden="true">
      {player?.photo ? <img src={player.photo} alt="" /> : name.split(/\\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join("").toUpperCase()}
    </span>;
  }
  function matchCard(match: CompetitiveMatch, index: number) {
    const [scoreA, scoreB] = scores[match.id] || ["", ""];
    const isChampionship = match.court === "championship";
    const isCompleted = match.status === "completed";
    return <article className="competitive-court" key={match.id}>
      <div className="competitive-court-top">
        <div><span className="competitive-court-number">{String(index + 1).padStart(2, "0")}</span><h3>{isChampionship ? "Championship Court" : "Challenge Court"}</h3></div>
        <span className={"competitive-court-badge " + (isCompleted ? "completed" : "live")}>{isCompleted ? "Completed" : "In play"}</span>
      </div>
      <div className="competitive-court-visual">
        <div className="competitive-court-lines"><span/><span/><span/></div>
        {match.teams.map((team, teamIndex) => <div className="competitive-court-team" key={teamIndex}>
          <span className="competitive-team-label">TEAM {teamIndex === 0 ? "A" : "B"}</span>
          {team.map((id) => <div className="competitive-court-player" key={id}>
            {playerAvatar(id)}
            <strong>{playerById.get(id)?.name || "Player"}</strong>
          </div>)}
        </div>)}
        <span className="competitive-net-vs">VS</span>
      </div>
      {isCompleted ? <div className="competitive-court-note"><strong>Final score</strong><span>{match.scoreA} – {match.scoreB}</span></div> : <>
        <div className="competitive-court-note">{isChampionship ? "Defending pair vs challengers" : "Next four from the queue"}</div>
        {isOrganizer && <div className="competitive-form competitive-score-form">
          <label>Team A score<input type="number" min="0" max="99" value={scoreA} onChange={(event) => setScores((current) => ({ ...current, [match.id]: [event.target.value, current[match.id]?.[1] || ""] }))} /></label>
          <label>Team B score<input type="number" min="0" max="99" value={scoreB} onChange={(event) => setScores((current) => ({ ...current, [match.id]: [current[match.id]?.[0] || "", event.target.value] }))} /></label>
          <button className="competitive-button" style={{ gridColumn: "1 / -1" }} disabled={busy || scoreA === "" || scoreB === ""} onClick={() => void mutate({ type: "finishMatch", matchId: match.id, scoreA: Number(scoreA), scoreB: Number(scoreB) }, "Score saved.")}>Record score</button>
        </div>}
      </>}
    </article>;
  }
  if (!sessionId) return <main className="competitive-page"><div className="competitive-shell"><p>Missing session link.</p><a href="/">Return home</a></div></main>;
  if (!state) return <main className="competitive-page"><div className="competitive-shell"><h1>Competitive</h1><p>{error || "Loading the courts…"}</p></div></main>;
  const linkedPlayers = state.players.filter((player) => player.linkedPartnerId && player.id < player.linkedPartnerId);
  const unlinkedWaiting = state.players.filter((player) => player.status === "waiting" && !player.linkedPartnerId && state.queue.includes(player.id));
  return <main className="competitive-page"><div className="competitive-shell">
    <header className="competitive-header"><a className="competitive-brand" href="/"><img src="/atherton-footer-crest.png" alt="" /><span><small>ATHERTON PICKLEBALL CLUB</small><strong>{state.title}</strong></span></a><span className="competitive-kicker">COMPETITIVE · KING OF THE COURT</span></header>
    <section className="competitive-intro"><span className="eyebrow">TWO COURTS. ONE LADDER.</span><h1>King of the Court</h1><p>Championship winners defend. Challenge winners advance. Both courts move together.</p></section>
    {error && <div className="competitive-alert" role="alert">{error}</div>}
    <div className="competitive-grid">
      <section className="competitive-card"><h2>Live courts</h2>
        {currentMatches.length ? <div className="competitive-courts">{currentMatches.map((match, index) => matchCard(match, index))}</div> :
          <div className="competitive-muted">{state.phase === "waiting" ? "Check in at least eight players, then start the opening round." :
            state.phase === "awaiting_players" ? "The winners are waiting for four more queue players before the next synchronized round." :
            state.phase === "ended" ? "This Competitive session has ended." : "Waiting for the current round to resolve."}</div>}
        {state.phase === "awaiting_players" && state.defendingPair && state.challengerPair &&
          <div className="competitive-success" style={{ marginTop: 14 }}>Championship pair: {state.defendingPair.map((id) => playerById.get(id)?.name).join(" & ")} · Challengers: {state.challengerPair.map((id) => playerById.get(id)?.name).join(" & ")}</div>}
        {isOrganizer && state.phase === "waiting" && <div className="competitive-toolbar"><button className="competitive-button" disabled={busy || queuePlayers.length < 8} onClick={() => void mutate({ type: "start" }, "King of the Court started.")}>Start King of the Court</button></div>}
        {isOrganizer && state.phase !== "ended" && <div className="competitive-toolbar"><button className="competitive-button danger" disabled={busy} onClick={() => { if (window.confirm("End this Competitive session?")) void mutate({ type: "endSession" }); }}>End session</button></div>}
      </section>
      <section className="competitive-card"><h2>Waiting queue <span>{queuePlayers.length}</span></h2><div className="competitive-queue">
        {queuePlayers.map((player, index) => <div className="competitive-queue-player" key={player.id}>
          <span className="competitive-queue-position">{index + 1}</span>
          {playerAvatar(player.id)}
          <span className="competitive-queue-identity"><strong>{player.name}</strong><small>{player.linkedPartnerId ? "Linked partnership" : "Waiting to play"}</small></span>
          <span className="competitive-queue-status">Waiting</span>
        </div>)}
        {!queuePlayers.length && <div className="competitive-queue-empty"><span className="competitive-muted">Nobody waiting right now.</span></div>}
      </div>{state.phase === "awaiting_players" && <p className="competitive-muted" style={{ marginTop: 12 }}>Four eligible players are needed to start the next round.</p>}
      <div className="competitive-muted" style={{ marginTop: 14 }}>{state.players.length} checked in · {state.players.filter((player) => player.status === "playing").length} on court</div></section>
    </div>
    {isOrganizer && <section className="competitive-card" style={{ marginTop: 18 }}><h2>Check in players</h2><form className="competitive-form" onSubmit={addPlayers}>
      {members.length > 0 && <label>Club members<select multiple value={selectedMembers} onChange={(event) => setSelectedMembers(Array.from(event.target.selectedOptions).map((option) => option.value))} size={Math.min(6, members.length)}>
        {members.map((member) => <option value={member.id} key={member.id}>{member.displayName || member.name}</option>)}</select></label>}
      <label>Drop-in names<textarea rows={3} value={names} onChange={(event) => setNames(event.target.value)} placeholder="One name per line" /></label>
      <button className="competitive-button" type="submit" disabled={busy || (!names.trim() && !selectedMembers.length)}>Check in players</button>
    </form></section>}
    {isOrganizer && <section className="competitive-card" style={{ marginTop: 18 }}><h2>Linked partnerships</h2>
      {linkedPlayers.map((player) => <div className="competitive-player-row" key={player.id}><span>{player.name} & {playerById.get(player.linkedPartnerId || "")?.name}</span>
        <button className="competitive-button secondary" disabled={busy} onClick={() => void mutate({ type: "unlinkPlayer", playerId: player.id })}>Unlink</button></div>)}
      <form className="competitive-form" style={{ gridTemplateColumns: "1fr 1fr auto", alignItems: "end", marginTop: 12 }} onSubmit={(event) => { event.preventDefault(); void mutate({ type: "linkPlayers", firstId: firstLink, secondId: secondLink }); setFirstLink(""); setSecondLink(""); }}>
        <label>First player<select value={firstLink} onChange={(event) => setFirstLink(event.target.value)}><option value="">Choose</option>{unlinkedWaiting.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
        <label>Second player<select value={secondLink} onChange={(event) => setSecondLink(event.target.value)}><option value="">Choose</option>{unlinkedWaiting.filter((player) => player.id !== firstLink).map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
        <button className="competitive-button" type="submit" disabled={busy || !firstLink || !secondLink}>Link players</button>
      </form><p className="competitive-muted">Links persist until the organizer unlinks the pair. Linked players always enter and leave the queue together.</p>
    </section>}
    <section className="competitive-card" style={{ marginTop: 18 }}><h2>Match history</h2><div className="competitive-history">
      {[...state.matches].reverse().map((match) => <div className="competitive-history-row" key={match.id}>
        <span>R{match.round} · {match.court === "championship" ? "Championship" : "Challenge"} · {match.teams.map((team) => team.map((id) => playerById.get(id)?.name || "Player").join(" & ")).join(" vs ")}</span>
        <strong>{match.status === "completed" ? match.scoreA + "–" + match.scoreB : "In progress"}</strong>
      </div>)}{!state.matches.length && <span className="competitive-muted">No matches played yet.</span>}
    </div><p className="competitive-muted">Last refreshed {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "—"}</p></section>
  </div></main>;
}

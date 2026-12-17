"use client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Search, X, UserPlus, Users, Crown, QrCode, Copy, ExternalLink, ChevronDown } from "lucide-react";
import qrGenerator from "../../lib/qr-generator";
import "./competitive.css";
import type { CompetitiveAction, CompetitiveState, CompetitiveMatch } from "../../lib/competitive/types";
type MemberOption = { id: string; name: string; displayName: string; photo: string | null };
type ApiData = { state?: CompetitiveState; members?: MemberOption[]; error?: string };
type ModalType = "checkin" | "link" | "winner" | "share" | null;
const initials = (name: string) => name.split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
function formatElapsed(startedAt: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}
function QR({ url, size = 240 }: { url: string; size?: number }) {
  const data = useMemo(() => { const qr = qrGenerator(0, "M"); qr.addData(url); qr.make(); let path = ""; const count = qr.getModuleCount(); for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`; return { path, size: count + 8 }; }, [url]);
  return <svg role="img" aria-label="Scan to open the live Competitive player view" width={size} height={size} viewBox={`0 0 ${data.size} ${data.size}`} shapeRendering="crispEdges"><rect width={data.size} height={data.size} fill="#fff"/><path d={data.path} fill="#06234a"/></svg>;
}
export default function CompetitivePage() {
  const [sessionId, setSessionId] = useState("");
  const [playerView, setPlayerView] = useState(false);
  const [token, setToken] = useState("");
  const [state, setState] = useState<CompetitiveState | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [names, setNames] = useState("");
  const [firstLink, setFirstLink] = useState("");
  const [secondLink, setSecondLink] = useState("");
  const [recordMatchId, setRecordMatchId] = useState("");
  const [winnerTeam, setWinnerTeam] = useState<0 | 1>(0);
  const [winnerScore, setWinnerScore] = useState("11");
  const [loserScore, setLoserScore] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(0);
  const [clockNow, setClockNow] = useState(0);
  const [modal, setModal] = useState<ModalType>(null);
  const [shareNotice, setShareNotice] = useState("");
  const [showRankings, setShowRankings] = useState(false);
  const isOrganizer = !!token && !playerView;
  const playerUrl = typeof window !== "undefined" && sessionId ? `${window.location.origin}/competitive?session=${encodeURIComponent(sessionId)}&view=board` : "";
  async function copyPlayerLink() {
    try { await navigator.clipboard.writeText(playerUrl); setShareNotice("Player link copied."); }
    catch { setShareNotice("Select and copy the player link above."); }
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSessionId(params.get("session") || "");
    setPlayerView(params.get("view") === "board");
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
    const tick = () => setClockNow(Date.now());
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, []);
  const playerById = useMemo(() => new Map((state?.players || []).map((player) => [player.id, player])), [state]);
  const sessionLeaderboard = useMemo(() => {
    if (!state) return [];
    const totals = new Map(state.players.map((player) => [player.id, {
      player,
      kingWins: player.kingWins ?? (player.id === state.kingId ? state.kingVictories || 1 :
        player.id === state.longestKingId ? state.longestKingVictories || 1 : 0),
      pointDifferential: 0,
    }]));
    for (const match of state.matches) {
      if (match.status !== "completed" || typeof match.scoreA !== "number" || typeof match.scoreB !== "number") continue;
      const differential = match.scoreA - match.scoreB;
      for (const id of match.teams[0]) {
        const row = totals.get(id);
        if (row) row.pointDifferential += differential;
      }
      for (const id of match.teams[1]) {
        const row = totals.get(id);
        if (row) row.pointDifferential -= differential;
      }
    }
    const sorted = [...totals.values()].sort((a, b) =>
      b.kingWins - a.kingWins || b.pointDifferential - a.pointDifferential ||
      a.player.name.localeCompare(b.player.name, undefined, { sensitivity: "base" }));
    let previous: { kingWins: number; pointDifferential: number } | undefined;
    let rank = 0;
    return sorted.map((row, index) => {
      if (!previous || row.kingWins !== previous.kingWins || row.pointDifferential !== previous.pointDifferential) rank = index + 1;
      previous = row;
      return { ...row, rank };
    });
  }, [state]);
  const queuePlayers = (state?.queue || []).map((id) => playerById.get(id)).filter((player): player is NonNullable<typeof player> => !!player);
  const currentMatches = useMemo(() => {
    if (!state?.currentRound) return [];
    return [state.matches.find((match) => match.id === state.currentRound?.championshipMatchId),
      state.matches.find((match) => match.id === state.currentRound?.challengeMatchId)]
      .filter((match): match is CompetitiveMatch => !!match);
  }, [state]);
  const linkedPlayers = (state?.players || []).filter((player) => player.linkedPartnerId && player.id < player.linkedPartnerId);
  const unlinkedWaiting = (state?.players || []).filter((player) => player.status === "waiting" && !player.linkedPartnerId && state?.queue.includes(player.id));
  const filteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLocaleLowerCase();
    return members.filter((member) => !query || member.displayName.toLocaleLowerCase().includes(query) || member.name.toLocaleLowerCase().includes(query))
      .sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name, undefined, { sensitivity: "base" }));
  }, [members, memberSearch]);
  async function mutate(action: CompetitiveAction, success?: string) {
    if (!state || !isOrganizer) return false;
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
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update Competitive."); void refresh(); return false; }
    finally { setBusy(false); }
  }
  async function openCheckin() {
    setError(""); setSelectedMembers([]); setNames(""); setMemberSearch(""); setModal("checkin");
    if (!members.length) {
      try {
        const response = await fetch("/api/members?checkin=1", { headers: { Authorization: "Bearer " + token } });
        if (!response.ok) throw new Error("Unable to load club members.");
        const data = await response.json() as ApiData;
        setMembers(data.members || []);
      } catch { setMembers([]); }
    }
  }
  async function addPlayers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dropins = names.split(/[\n,;]+/).map((name) => name.trim()).filter(Boolean);
    const selected = members.filter((member) => selectedMembers.includes(member.id));
    const ok = await mutate({ type: "addPlayers",
      names: [...dropins, ...selected.map((member) => member.displayName || member.name)],
      memberIds: [...dropins.map(() => ""), ...selected.map((member) => member.id)],
      photos: [...dropins.map(() => ""), ...selected.map((member) => member.photo || "")] });
    if (ok) { setNames(""); setSelectedMembers([]); setModal(null); }
  }
  async function linkPlayers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await mutate({ type: "linkPlayers", firstId: firstLink, secondId: secondLink });
    if (ok) { setFirstLink(""); setSecondLink(""); setModal(null); }
  }
  function playerAvatar(id: string) {
    const player = playerById.get(id);
    const name = player?.name || "Player";
    return <span className="competitive-avatar" aria-hidden="true">
      {player?.photo ? <img src={player.photo} alt="" /> : initials(name)}
    </span>;
  }
  function openWinnerModal(match: CompetitiveMatch) {
    setRecordMatchId(match.id);
    setWinnerTeam(0);
    setWinnerScore("11");
    setLoserScore("0");
    setError("");
    setModal("winner");
  }
  async function recordWinner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const winning = Number(winnerScore);
    const losing = Number(loserScore);
    if (!Number.isInteger(winning) || !Number.isInteger(losing) || winning < 0 || losing < 0 || winning > 99 || losing > 99 || winning === losing) {
      setError("Enter two different whole-number scores between 0 and 99.");
      return;
    }
    const scoreA = winnerTeam === 0 ? winning : losing;
    const scoreB = winnerTeam === 1 ? winning : losing;
    const ok = await mutate({ type: "finishMatch", matchId: recordMatchId, scoreA, scoreB });
    if (ok) setModal(null);
  }
  function matchCard(match: CompetitiveMatch, index: number) {
    const isChampionship = match.court === "championship";
    const isCompleted = match.status === "completed";
    const oneTrueKing = state?.oneTrueKing === true;
    const legacyDefender = !oneTrueKing && isChampionship && match.round > 1;
    const championshipMatch = state?.currentRound
      ? state.matches.find((item) => item.id === state.currentRound?.championshipMatchId)
      : undefined;
    const challengeReady = !isChampionship && isCompleted && state?.currentRound?.challengeMatchId === match.id &&
      championshipMatch?.status === "playing";
    return <article className={"competitive-court " + (isChampionship ? "championship" : "challenge")} key={match.id}>
      <div className="competitive-court-top">
        <div className="competitive-court-heading"><span className="competitive-court-number">{String(index + 1).padStart(2, "0")}</span><div className="competitive-court-title"><h3>{isChampionship && <Crown size={16} aria-hidden="true"/>}{isChampionship ? "Championship Court" : "Challenge Court"}</h3>{!isChampionship && <span className={"competitive-court-role next" + (challengeReady ? " ready" : "")}>{challengeReady ? "READY TO CHALLENGE" : "NEXT CHALLENGERS"}</span>}</div></div>
        <div className="competitive-court-status">
          <span className={"competitive-court-badge " + (challengeReady ? "ready" : isCompleted ? "completed" : "live")}>{challengeReady ? "Ready to challenge" : isCompleted ? "Completed" : "In play"}</span>
          <span className="competitive-court-timer" aria-label={`Match duration ${formatElapsed(match.startedAt, isCompleted ? match.endedAt || match.startedAt : clockNow)}`}>
            <small>{isCompleted ? "DURATION" : "ELAPSED"}</small>
            <strong>{formatElapsed(match.startedAt, isCompleted ? match.endedAt || match.startedAt : clockNow)}</strong>
          </span>
        </div>
      </div>
      <div className="competitive-court-visual">
        <div className="competitive-court-lines"><span/><span/><span/></div>
        {match.teams.map((team, teamIndex) => <div className={"competitive-court-team " + (challengeReady && teamIndex === match.winner ? "ready-to-challenge" : "")} key={teamIndex}>
          <span className={"competitive-team-label " + (challengeReady && teamIndex === match.winner ? "ready" : (legacyDefender && teamIndex === 0) || (oneTrueKing && !!state?.kingId && isChampionship && team.includes(state.kingId)) ? "defending" : "")}>{challengeReady ? (teamIndex === match.winner ? "READY TO CHALLENGE" : "RETURNED TO QUEUE") : legacyDefender ? (teamIndex === 0 ? "DEFENDING CHAMPIONS" : "CHALLENGERS") : oneTrueKing && !!state?.kingId && isChampionship ? (team.includes(state.kingId) ? "THE KING" : "CHALLENGER") : "TEAM " + (teamIndex === 0 ? "A" : "B")}</span>
          {team.map((id) => {
            const isKingPlayer = oneTrueKing ? isChampionship && id === state?.kingId : legacyDefender && teamIndex === 0;
            return <div className={"competitive-court-player " + (isKingPlayer ? "king" : "")} key={id}>
              {isKingPlayer ? <span className="competitive-king-avatar">
                <Crown className="competitive-king-crown" size={14} aria-label="Defending champion" />
                {playerAvatar(id)}
              </span> : playerAvatar(id)}
              <strong>{playerById.get(id)?.name || "Player"}</strong>
            </div>;
          })}
        </div>)}
        <span className="competitive-net-vs">VS</span>
      </div>
      {isChampionship && state?.pendingChallengeWinners && <div className="competitive-pending-challengers">
        <strong>Next challengers waiting</strong>
        <div>{state.pendingChallengeWinners.map((id) => <span key={id}>{playerAvatar(id)}<b>{playerById.get(id)?.name || "Player"}</b></span>)}</div>
      </div>}
      {isCompleted ? <div className="competitive-court-note"><strong>{challengeReady ? "Winners ready for Championship Court" : "Final score"}</strong><span>{match.scoreA} – {match.scoreB}</span></div> : <>
        <div className="competitive-court-note">{oneTrueKing ? (state?.kingId ? "" : match.round === 2 ? "Title qualification · winners advance from both courts" : match.round === 3 ? "Coronation · co-kings split with promoted challengers" : "King defense · court winners advance") : (isChampionship ? "Defending pair vs challengers" : "Next four from the queue") }</div>
        {isOrganizer && <button className="competitive-button competitive-record-winner" disabled={busy} onClick={() => openWinnerModal(match)}>Record winner</button>}
      </>}
    </article>;
  }
  if (!sessionId) return <main className="competitive-page"><div className="competitive-shell"><p>Missing session link.</p><a href="/">Return home</a></div></main>;
  if (!state) return <main className="competitive-page"><div className="competitive-shell"><h1>Competitive</h1><p>{error || "Loading the courts…"}</p></div></main>;
  return <main className="competitive-page"><div className="competitive-shell">
    <header className="competitive-header"><a className="competitive-brand" href="/"><img src="/atherton-footer-crest.png" alt="" /><span><small>ATHERTON PICKLEBALL CLUB</small><strong>{state.title}</strong></span></a><span className="competitive-kicker">{playerView ? "LIVE PLAYER VIEW · READ ONLY" : "COMPETITIVE · KING OF THE COURT"}</span></header>
    <section className="competitive-intro"><div><h1>King of the Court</h1></div>
      {isOrganizer && <div className="competitive-intro-actions"><button className="competitive-button secondary" onClick={() => { setShareNotice(""); setModal("share"); }}><QrCode size={16}/>Share player view</button><button className="competitive-button" onClick={() => void openCheckin()} disabled={busy}><UserPlus size={16}/>Check in players</button>{state.oneTrueKing !== true && <button className="competitive-button secondary" onClick={() => { setError(""); setFirstLink(""); setSecondLink(""); setModal("link"); }} disabled={busy}><Users size={16}/>Link players</button>}</div>}
    </section>
    {playerView && <details className="competitive-format-guide">
      <summary className="competitive-format-heading">
        <div>
        <div><span className="competitive-format-eyebrow">QUICK PLAYER GUIDE</span><h2>How this format works</h2></div>
        <span className="competitive-format-summary-meta"><span className="competitive-format-mode">{state.oneTrueKing === true ? "ONE TRUE KING" : "TEAM DEFENSE"}</span><span className="competitive-format-expand">Show guide <ChevronDown size={15} aria-hidden="true"/></span></span>
        </div>
      </summary>
      <div className="competitive-format-content">
      <p className="competitive-format-lead">{state.oneTrueKing === true
        ? "Two courts run at once. Win on the Championship Court to stay in the title race; win on the Challenge Court to earn a shot at it. The crown is individual, even though every game is doubles."
        : "Two courts run at once. The Championship pair defends its place; the Challenge pair that wins earns the next shot. The goal is to keep your team on the Championship Court."}</p>
      {state.oneTrueKing === true ? <div className="competitive-format-grid">
        <article className="competitive-format-step"><b>01 · OPENING ROUND</b><p>Eight players start: four on Championship Court and four on Challenge Court. The other players wait in the queue.</p></article>
        <article className="competitive-format-step"><b>02 · EARN YOUR WAY UP</b><p>The first Challenge Court winners are held as the next challengers. Challenge losers go back to the queue. Championship losers also return to the queue. Championship winners stay in the title race.</p></article>
        <article className="competitive-format-step"><b>03 · FIND THE CO-KINGS</b><p>The two pairs that won those opening matches are mixed across the Championship Court. The winning team becomes the two co-Kings. Meanwhile, the Challenge Court keeps producing the next pair of challengers.</p></article>
        <article className="competitive-format-step"><b>04 · CROWN THE KING</b><p>The co-Kings are split onto opposite teams and face the promoted challengers. Whichever side wins crowns the co-King on that side as the King. The other co-King is out of the title spot.</p></article>
        <article className="competitive-format-step"><b>05 · DEFEND THE CROWN</b><p>From then on, the King and the partner from the coronation are split across opposing teams, alongside the next challengers. If the King’s team wins, the King keeps the crown and gets a new partner. If the former partner’s team wins, that player takes the crown. The Challenge Court supplies the next challengers.</p></article>
        <article className="competitive-format-step"><b>THE IMPORTANT BIT</b><p>Challenge Court winners are promoted; losers rejoin the queue. The first set of Challenge winners for a round is the set that advances. A later Challenge game can keep running, but its players return to the queue rather than replacing those challengers.</p></article>
      </div> : <div className="competitive-format-grid">
        <article className="competitive-format-step"><b>01 · OPENING ROUND</b><p>Eight players start: four on Championship Court and four on Challenge Court. Linked partners stay together when they are drawn into the same group.</p></article>
        <article className="competitive-format-step"><b>02 · CHALLENGE COURT</b><p>The first Challenge Court winners are held as the next challengers. The losing pair returns to the queue. A fresh group may play on Challenge Court while Championship Court finishes.</p></article>
        <article className="competitive-format-step"><b>03 · CHAMPIONSHIP COURT</b><p>The Championship winners defend their spot. When that match ends, the winning pair stays and faces the held Challenge winners. The Championship losers return to the queue.</p></article>
        <article className="competitive-format-step"><b>04 · KEEP THE COURT</b><p>Win on Championship Court and your pair keeps defending. Lose and your pair goes back to the queue. The next held Challenge winners get their shot. This cycle repeats while players are available.</p></article>
        <article className="competitive-format-step"><b>THE IMPORTANT BIT</b><p>The first Challenge Court winners are the challengers for that round. A later Challenge game may run to keep players moving, but its result does not replace the held pair.</p></article>
        <article className="competitive-format-step"><b>WHAT THE LABELS MEAN</b><p>“Championship Court” is the title/defending court. “Challenge Court” is where the next challengers are decided. “Ready to challenge” means the winning pair is waiting for Championship Court to finish.</p></article>
      </div>}
      <div className="competitive-format-footer"><strong>In short:</strong> Championship Court decides who holds the top spot. Challenge Court decides who gets the next shot. Check the court labels and queue after every result.</div>
      </div>
    </details>}
    {isOrganizer && state.phase === "waiting" && <section className="competitive-mode-setting">
      <label><input type="checkbox" checked={state.oneTrueKing === true} disabled={busy} onChange={(event) => void mutate({ type: "setOneTrueKing", enabled: event.target.checked })}/><span><strong>One True King</strong><small>Individual crown and victory count. Turn off to use the original team-based format.</small></span></label>
    </section>}
    {state.oneTrueKing === true && <div className="competitive-king-summary">
      <section className="competitive-king-card reign-record" aria-label="Longest reign">
        <div className="competitive-king-card-crown"><Crown size={18}/></div>
        {state.longestKingId && <div className="competitive-king-card-avatar">{playerAvatar(state.longestKingId)}</div>}
        <div className="competitive-king-card-info">
          <span className="competitive-king-card-eyebrow">{state.phase === "ended" && state.longestKingId ? "SESSION RECORD" : "LONGEST REIGN"}</span>
          <strong>{state.longestKingId ? playerById.get(state.longestKingId)?.name || "Session leader" : "No reign recorded yet"}</strong>
          <small>{state.longestKingId ? "Most consecutive wins as King" : "The first crowned King will set the session record."}</small>
        </div>
        {state.longestKingId && <div className="competitive-king-card-record"><strong>{state.longestKingVictories || 1}</strong><span>WINS IN REIGN</span></div>}
        <button type="button" className="competitive-rankings-toggle" aria-expanded={showRankings} onClick={() => setShowRankings((open) => !open)}>
          {showRankings ? "Hide rankings" : "View rankings"} <ChevronDown size={15} aria-hidden="true"/>
        </button>
      </section>
      {showRankings && <section className="competitive-rankings-panel" aria-label="Session leaderboard">
        <div className="competitive-rankings-heading"><div><span>SESSION STANDINGS</span><small>King Wins rank first. Point Differential breaks ties.</small></div><span>{sessionLeaderboard.length} PLAYERS</span></div>
        <div className="competitive-rankings-table-wrap">
          <table className="competitive-rankings-table">
            <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">King W</th><th scope="col">PD</th></tr></thead>
            <tbody>
              {sessionLeaderboard.map((row) => <tr key={row.player.id} className={row.player.id === state.kingId ? "current-king-row" : ""}>
                <td>{row.rank}</td>
                <td><span className="competitive-rankings-player">{row.player.photo ? <img src={row.player.photo} alt=""/> : <span>{initials(row.player.name)}</span>}<strong>{row.player.name}</strong></span></td>
                <td>{row.kingWins}</td>
                <td className={row.pointDifferential > 0 ? "positive" : row.pointDifferential < 0 ? "negative" : ""}>{row.pointDifferential > 0 ? "+" : ""}{row.pointDifferential}</td>
              </tr>)}
              {!sessionLeaderboard.length && <tr><td colSpan={4} className="competitive-rankings-empty">No players checked in yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>}
    </div>}
    {error && <div className="competitive-alert" role="alert">{error}</div>}
    <div className="competitive-grid">
      <section className="competitive-card"><h2>Live courts</h2>
        {currentMatches.length ? <div className="competitive-courts">{currentMatches.map((match, index) => matchCard(match, index))}</div> :
          <div className="competitive-muted">{state.phase === "waiting" ? "Check in at least eight players, then start the opening round." :
            state.phase === "awaiting_players" ? (state.oneTrueKing === true && state.roundNumber >= 2 ? "Waiting for four queue players to fill the Challenge Court." : "The winners are waiting for four more queue players before the next synchronized round.") :
            state.phase === "ended" ? "This Competitive session has ended." : "Waiting for the current round to resolve."}</div>}
        {state.currentRound && !state.currentRound.challengeMatchId && <p className="competitive-muted" style={{ marginTop: 12 }}>Challenge Court is waiting for four eligible players. Championship Court progresses independently.</p>}
        {state.phase === "awaiting_players" && state.defendingPair && state.challengerPair &&
          <div className="competitive-success" style={{ marginTop: 14 }}>Championship pair: {state.defendingPair.map((id) => playerById.get(id)?.name).join(" & ")} · Challengers: {state.challengerPair.map((id) => playerById.get(id)?.name).join(" & ")}</div>}
        {isOrganizer && state.phase === "waiting" && <div className="competitive-toolbar"><button className="competitive-button" disabled={busy || queuePlayers.length < 8} onClick={() => void mutate({ type: "start" }, "King of the Court started.")}>Start King of the Court</button></div>}
      </section>
      <section className="competitive-card"><h2>Waiting queue <span>{queuePlayers.length}</span></h2><div className="competitive-queue">
        {queuePlayers.map((player, index) => <div className="competitive-queue-player" key={player.id}>
          <span className="competitive-queue-position">{index + 1}</span>
          {playerAvatar(player.id)}
          <span className="competitive-queue-identity"><strong>{player.name}</strong><small>{player.linkedPartnerId ? "Linked partnership" : "Waiting to play"}</small></span>
          <span className="competitive-queue-status">Waiting {formatElapsed(player.waitingSince ?? player.joinedAt, clockNow)}</span>
        </div>)}
        {!queuePlayers.length && <div className="competitive-queue-empty"><span className="competitive-muted">Nobody waiting right now.</span></div>}
      </div>{state.phase === "awaiting_players" && <p className="competitive-muted" style={{ marginTop: 12 }}>{state.oneTrueKing === true && state.roundNumber >= 2 ? "Four eligible players are needed for the Challenge Court; Championship winners and promoted challengers return automatically." : "Four eligible players are needed to start the next round."}</p>}
      <div className="competitive-muted" style={{ marginTop: 14 }}>{state.players.length} checked in · {state.players.filter((player) => player.status === "playing").length} on court</div></section>
    </div>
    <section className="competitive-card competitive-history-card" style={{ marginTop: 18 }}><details className="competitive-history-disclosure"><summary><h2>Match history</h2><span className="competitive-history-toggle"><span className="competitive-history-show">Show history</span><span className="competitive-history-hide">Hide history</span></span></summary><div className="competitive-history">
      {[...state.matches].reverse().map((match) => <div className="competitive-history-row" key={match.id}>
        <span>R{match.round} · {match.court === "championship" ? "Championship" : "Challenge"} · {match.teams.map((team) => team.map((id) => playerById.get(id)?.name || "Player").join(" & ")).join(" vs ")}</span>
        <strong>{match.status === "completed" ? match.scoreA + "–" + match.scoreB : "In progress"}</strong>
      </div>)}{!state.matches.length && <span className="competitive-muted">No matches played yet.</span>}
    </div><p className="competitive-muted">Last refreshed {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "—"}</p></details></section>
    {isOrganizer && state.phase !== "ended" && <div className="competitive-end-session-row"><button className="competitive-button danger" disabled={busy} onClick={() => { if (window.confirm("End this Competitive session?")) void mutate({ type: "endSession" }); }}>End session</button></div>}
  </div>
  {modal && <div className="competitive-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setModal(null); }}>
    <section className="competitive-modal" role="dialog" aria-modal="true" aria-labelledby="competitive-modal-title">
      <button className="competitive-modal-close" type="button" aria-label="Close dialog" disabled={busy} onClick={() => setModal(null)}><X size={20}/></button>
      {modal === "share" ? <>
        <span className="competitive-modal-eyebrow">LIVE PLAYER VIEW</span><h2 id="competitive-modal-title">Share the session.</h2>
        <p>Players can scan this QR code or open the link to follow the courts, waiting queue, King, and match history. The view refreshes automatically and has no organizer controls.</p>
        <div className="competitive-share-qr"><QR url={playerUrl} size={260}/></div>
        <label className="competitive-share-link">Player link<input readOnly value={playerUrl} onFocus={(event) => event.currentTarget.select()}/></label>
        <button className="competitive-button competitive-share-copy" type="button" onClick={() => void copyPlayerLink()}><Copy size={16}/>Copy player link</button>
        {shareNotice && <p className="competitive-share-notice" role="status">{shareNotice}</p>}
        <a className="competitive-share-open" href={playerUrl} target="_blank" rel="noreferrer">Open player view <ExternalLink size={15}/></a>
      </> : modal === "winner" ? <>
        <span className="competitive-modal-eyebrow">MATCH RESULT</span><h2 id="competitive-modal-title">Record winner</h2>
        <p>Select the winning team and confirm the final score. The winner defaults to 11 points; adjust either score if the game ended differently.</p>
        <form className="competitive-form competitive-modal-form" onSubmit={(event) => void recordWinner(event)}>
          <fieldset className="competitive-winner-picker">
            <legend>Which team won?</legend>
            {[0, 1].map((teamIndex) => <label className={"competitive-winner-option " + (winnerTeam === teamIndex ? "selected" : "")} key={teamIndex}>
              <input type="radio" name="winning-team" checked={winnerTeam === teamIndex} onChange={() => setWinnerTeam(teamIndex as 0 | 1)}/>
              <span><strong>Team {teamIndex === 0 ? "A" : "B"}</strong><small>{currentMatches.find((match) => match.id === recordMatchId)?.teams[teamIndex]?.map((id) => playerById.get(id)?.name || "Player").join(" & ")}</small></span>
            </label>)}
          </fieldset>
          <div className="competitive-result-score">
            <label>Winner score<input type="number" min="0" max="99" step="1" value={winnerScore} onChange={(event) => setWinnerScore(event.target.value)} required/></label>
            <span>–</span>
            <label>Other team<input type="number" min="0" max="99" step="1" value={loserScore} onChange={(event) => setLoserScore(event.target.value)} required/></label>
          </div>
          <button className="competitive-button" type="submit" disabled={busy || winnerScore === "" || loserScore === ""}>{busy ? "Recording…" : "Confirm result"}</button>
        </form>
      </> : modal === "checkin" ? <>
        <span className="competitive-modal-eyebrow">PLAYER ROSTER</span><h2 id="competitive-modal-title">Check in players</h2><p>Select club members or add drop-in players. Everyone checked in joins the Competitive waiting queue.</p>
        <form className="competitive-form competitive-modal-form" onSubmit={(event) => void addPlayers(event)}>
          {members.length > 0 && <fieldset className="competitive-member-picker"><legend>Club members</legend>
            <label className="competitive-member-search"><Search size={16}/><input aria-label="Search club members" placeholder="Search by name…" value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)}/></label>
            <div className="competitive-member-list">{filteredMembers.length ? filteredMembers.map((member) => <label className="competitive-member-option" key={member.id}>
              <input type="checkbox" checked={selectedMembers.includes(member.id)} onChange={(event) => setSelectedMembers((current) => event.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id))}/>
              {member.photo ? <img src={member.photo} alt=""/> : <span className="competitive-member-avatar">{initials(member.displayName || member.name)}</span>}
              <span><strong>{member.displayName || member.name}</strong><small>{member.name}</small></span>
            </label>) : <p className="competitive-muted">No members match that search.</p>}</div>
          </fieldset>}
          <label>Drop-in player names<textarea rows={4} maxLength={4000} value={names} onChange={(event) => setNames(event.target.value)} placeholder={"One name per line\nSeparate names with commas or semicolons"}/></label>
          <div className="competitive-modal-count">{selectedMembers.length + names.split(/[\n,;]+/).filter((name) => name.trim()).length} players to add</div>
          <button className="competitive-button" type="submit" disabled={busy || (!names.trim() && !selectedMembers.length)}>{busy ? "Checking in…" : "Check in players"}</button>
        </form>
      </> : state.oneTrueKing === true ? <>
        <span className="competitive-modal-eyebrow">PARTNERSHIPS DISABLED</span><h2 id="competitive-modal-title">Individual competition</h2><p>Player links are disabled while One True King mode is active.</p>
      </> : <>
        <span className="competitive-modal-eyebrow">PARTNERSHIPS</span><h2 id="competitive-modal-title">Link players</h2><p>Linked players enter and leave the queue together. Links remain until you unlink the pair.</p>
        {linkedPlayers.length > 0 && <div className="competitive-linked-list"><h3>Current partnerships</h3>{linkedPlayers.map((player) => <div className="competitive-linked-row" key={player.id}>
          <span>{player.name} &amp; {playerById.get(player.linkedPartnerId || "")?.name || "Player"}</span>
          <button type="button" className="competitive-button secondary" disabled={busy} onClick={() => void mutate({ type: "unlinkPlayer", playerId: player.id })}>Unlink</button>
        </div>)}</div>}
        <form className="competitive-form competitive-modal-form" onSubmit={(event) => void linkPlayers(event)}>
          <label>First player<select value={firstLink} onChange={(event) => { setFirstLink(event.target.value); if (event.target.value === secondLink) setSecondLink(""); }}><option value="">Choose a waiting player</option>{unlinkedWaiting.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
          <label>Second player<select value={secondLink} onChange={(event) => setSecondLink(event.target.value)}><option value="">Choose a waiting player</option>{unlinkedWaiting.filter((player) => player.id !== firstLink).map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
          <button className="competitive-button" type="submit" disabled={busy || !firstLink || !secondLink}>{busy ? "Linking…" : "Link players"}</button>
        </form>
      </>}
      {error && <p className="competitive-alert" role="alert">{error}</p>}
    </section>
  </div>}
  </main>;
}

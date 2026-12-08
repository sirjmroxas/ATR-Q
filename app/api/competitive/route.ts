import { env } from "cloudflare:workers";
import { applyCompetitiveAction } from "../../../lib/competitive/engine";
import type { CompetitiveAction, CompetitiveState } from "../../../lib/competitive/types";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
type SessionRow = { id: string; payload: string };
type CompetitiveRow = { session_id: string; payload: string; revision: number };
async function authorized(request: Request, sessionId: string): Promise<boolean> {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  if (!token) return false;
  const auth = await env.DB!.prepare("SELECT hash FROM admin_tokens WHERE hash=? AND (session_id=? OR session_id IS NULL) AND expires_at>?")
    .bind(await digest(token), sessionId, Date.now()).first();
  return !!auth;
}
export async function GET(request: Request) {
  try {
    if (!env.DB) return json({ error: "Live sessions are temporarily unavailable." }, 503);
    const sessionId = new URL(request.url).searchParams.get("id") || "";
    if (!/^[a-f0-9-]{36}$/.test(sessionId)) return json({ error: "Session not found." }, 404);
    const session = await env.DB.prepare("SELECT id,payload FROM sessions WHERE id=? AND deleted_at IS NULL").bind(sessionId).first<SessionRow>();
    if (!session) return json({ error: "Session not found." }, 404);
    const metadata = JSON.parse(session.payload) as { sessionType?: string };
    if (metadata.sessionType !== "competitive") return json({ error: "This is not a Competitive session." }, 400);
    const row = await env.DB.prepare("SELECT session_id,payload,revision FROM competitive_sessions WHERE session_id=?").bind(sessionId).first<CompetitiveRow>();
    if (!row) return json({ error: "Competitive data is unavailable. Apply migration 0004_competitive_sessions.sql." }, 503);
    return json({ state: JSON.parse(row.payload) as CompetitiveState, serverTime: Date.now() });
  } catch { return json({ error: "Unable to load the Competitive session." }, 503); }
}
export async function POST(request: Request) {
  try {
    if (!env.DB) return json({ error: "Live sessions are temporarily unavailable." }, 503);
    if (new URL(request.url).origin !== new URL(request.headers.get("origin") || request.url).origin) return json({ error: "Request origin is not allowed." }, 403);
    const raw = await request.text();
    if (raw.length > 450000) return json({ error: "Request is too large." }, 413);
    const body = JSON.parse(raw) as { type?: string; sessionId?: string; revision?: number; action?: CompetitiveAction };
    const sessionId = String(body.sessionId || "");
    const session = await env.DB.prepare("SELECT id,payload FROM sessions WHERE id=? AND deleted_at IS NULL").bind(sessionId).first<SessionRow>();
    if (!session) return json({ error: "Session not found." }, 404);
    const metadata = JSON.parse(session.payload) as { sessionType?: string };
    if (metadata.sessionType !== "competitive") return json({ error: "This is not a Competitive session." }, 400);
    if (!await authorized(request, sessionId)) return json({ error: "Organizer access is required." }, 401);
    if (body.type !== "mutate" || !body.action) return json({ error: "Unknown request." }, 400);
    const row = await env.DB.prepare("SELECT session_id,payload,revision FROM competitive_sessions WHERE session_id=?").bind(sessionId).first<CompetitiveRow>();
    if (!row) return json({ error: "Competitive data is unavailable. Apply migration 0004_competitive_sessions.sql." }, 503);
    if (body.revision !== row.revision) return json({ error: "Another organizer changed Competitive. Refresh and try again." }, 409);
    let action = body.action;
    if (action.type === "addPlayers" && action.memberIds?.some(Boolean)) {
      const ids = [...new Set(action.memberIds.filter(Boolean))];
      if (ids.length > 50) return json({ error: "Select no more than 50 club members at once." }, 400);
      const slots = ids.map(() => "?").join(",");
      const roster = await env.DB.prepare("SELECT id,name,display_name,photo FROM members WHERE show_on_checkin=1 AND id IN (" + slots + ")")
        .bind(...ids).all<{ id: string; name: string; display_name: string | null; photo: string | null }>();
      if (roster.results.length !== ids.length) return json({ error: "One or more selected members are unavailable for check-in." }, 400);
      const dropinCount = action.memberIds.filter((id) => !id).length;
      const dropins = action.names.slice(0, dropinCount);
      const currentState = JSON.parse(row.payload) as CompetitiveState;
      if (currentState.players.some((player) => ids.includes(player.memberId || "") && player.status !== "checkedOut")) return json({ error: "A selected member is already checked in to this session." }, 409);
      const byId = new Map(roster.results.map((member) => [member.id, member]));
      const selected = ids.map((id) => byId.get(id)!);
      action = { ...action, names: [...dropins, ...selected.map((member) => member.display_name || member.name)],
        memberIds: [...dropins.map(() => ""), ...selected.map((member) => member.id)],
        photos: [...dropins.map(() => ""), ...selected.map((member) => member.photo || "")] };
    }
    const current = JSON.parse(row.payload) as CompetitiveState;
    const next = applyCompetitiveAction(current, action, Date.now());
    const updated = await env.DB.prepare("UPDATE competitive_sessions SET payload=?,revision=?,updated_at=? WHERE session_id=? AND revision=? AND EXISTS (SELECT 1 FROM sessions WHERE id=? AND deleted_at IS NULL)")
      .bind(JSON.stringify(next), next.revision, next.updatedAt, sessionId, row.revision, sessionId).run();
    if (!updated.meta.changes) return json({ error: "Competitive changed. Refresh and try again." }, 409);
    if (action.type === "endSession") {
      const parent = JSON.parse(session.payload) as Record<string, unknown>;
      parent.endedAt = next.endedAt ?? Date.now();
      await env.DB.prepare("UPDATE sessions SET payload=? WHERE id=?").bind(JSON.stringify(parent), sessionId).run();
    }
    return json({ state: next, serverTime: Date.now() });
  } catch (cause) {
    const message = cause instanceof Error && !cause.message.includes("SQL") && !cause.message.includes("D1") ? cause.message : "The Competitive session could not be updated.";
    return json({ error: message }, 400);
  }
}

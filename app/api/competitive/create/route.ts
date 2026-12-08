import { env } from "cloudflare:workers";
import { createCompetitiveState } from "../../../../lib/competitive/engine";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
export async function POST(request: Request) {
  try {
    if (!env.DB) return json({ error: "Live sessions are temporarily unavailable." }, 503);
    if (new URL(request.url).origin !== new URL(request.headers.get("origin") || request.url).origin) return json({ error: "Request origin is not allowed." }, 403);
    const raw = await request.text();
    if (raw.length > 10000) return json({ error: "Request is too large." }, 413);
    const body = JSON.parse(raw) as { type?: string; title?: string };
    if (body.type !== "create") return json({ error: "Unknown request." }, 400);
    const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
    const auth = await env.DB.prepare("SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?")
      .bind(await digest(bearer), Date.now()).first();
    if (!auth) return json({ error: "Unlock club organizer access before creating a Competitive session." }, 401);
    const now = Date.now();
    const id = crypto.randomUUID();
    const title = String(body.title || "Competitive open play").trim().slice(0, 80) || "Competitive open play";
    const club = "Atherton Pickleball Club";
    const owner = "guest:" + crypto.randomUUID();
    // The parent row is shared session metadata only. Competitive gameplay is persisted separately.
    const metadata = { id, title, club, sessionType: "competitive", createdAt: now, revision: 0, endedAt: null };
    const state = createCompetitiveState(id, title, now);
    const token = crypto.randomUUID() + crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO sessions (id,owner,payload,revision,created_at) VALUES (?,?,?,?,?)")
        .bind(id, owner, JSON.stringify(metadata), 0, now),
      env.DB.prepare("INSERT INTO competitive_sessions (session_id,payload,revision,updated_at) VALUES (?,?,?,?)")
        .bind(id, JSON.stringify(state), state.revision, state.updatedAt),
      env.DB.prepare("INSERT INTO admin_tokens (hash,session_id,expires_at) VALUES (?,NULL,?)")
        .bind(await digest(token), now + 12 * 60 * 60 * 1000),
    ]);
    return json({ session: metadata, token, serverTime: now });
  } catch (cause) {
    const message = cause instanceof Error && !cause.message.includes("SQL") && !cause.message.includes("D1") ? cause.message : "Unable to create the Competitive session.";
    return json({ error: message }, 400);
  }
}

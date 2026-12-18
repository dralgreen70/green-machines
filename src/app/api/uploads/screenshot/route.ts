import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { ADMIN_COOKIE, canUpload, UPLOAD_COOKIE } from "@/lib/auth/session";
import {
  SCREENSHOT_LIMITS,
  SCREENSHOT_PROMPT,
  SCREENSHOT_SCHEMA,
  screenshotToSwims,
  type ScreenshotMediaType,
} from "@/lib/uploads/screenshot";

export const maxDuration = 60;

/** Override with SCREENSHOT_MODEL in the environment. */
const MODEL = process.env.SCREENSHOT_MODEL || "claude-opus-5-5";
/** Models that take server-side refusal fallbacks. */
const FALLBACK_MODELS = /^claude-(opus-5|sonnet-5-5|fable-5)/;

// Best effort: serverless instances don't share memory, so this slows a
// runaway browser down rather than setting a hard cap. The spend limit in
// the Anthropic console is the real cap.
const recent = new Map<string, number[]>();
function allow(key: string, now = Date.now()): boolean {
  const hour = now - 3_600_000;
  const times = (recent.get(key) ?? []).filter((t) => t > hour);
  if (times.length >= SCREENSHOT_LIMITS.perHour) {
    recent.set(key, times);
    return false;
  }
  times.push(now);
  recent.set(key, times);
  return true;
}

const fail = (status: number, code: string, error: string) => NextResponse.json({ code, error }, { status });

/**
 * Read results screenshots with Claude. Body: { images: [{ mediaType, data }] }
 * with base64 data. Returns parsed swims for the usual preview; saves nothing.
 */
export async function POST(request: NextRequest) {
  if (!canUpload(request.cookies)) return fail(401, "auth", "Please sign in again.");
  if (!process.env.ANTHROPIC_API_KEY) {
    return fail(503, "off", "Screenshot reading isn't turned on yet. Upload the results file, or ask for help.");
  }
  const session = request.cookies.get(UPLOAD_COOKIE)?.value ?? request.cookies.get(ADMIN_COOKIE)?.value ?? "";
  if (!allow(session)) return fail(429, "busy", "That's a lot of screenshots for one hour. Try again a bit later.");

  const body = (await request.json().catch(() => null)) as { images?: unknown } | null;
  const images = Array.isArray(body?.images) ? body.images : [];
  if (!images.length) return fail(400, "input", "Add a screenshot first.");
  if (images.length > SCREENSHOT_LIMITS.maxImages) {
    return fail(400, "input", `Up to ${SCREENSHOT_LIMITS.maxImages} screenshots at a time.`);
  }
  const blocks: Anthropic.Beta.BetaImageBlockParam[] = [];
  for (const raw of images) {
    const img = raw as { mediaType?: unknown; data?: unknown };
    const mediaType = SCREENSHOT_LIMITS.mediaTypes.find((t) => t === img.mediaType) as ScreenshotMediaType | undefined;
    const data = typeof img.data === "string" ? img.data : "";
    if (!mediaType || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return fail(400, "input", "That file isn't a picture we can read.");
    if ((data.length * 3) / 4 > SCREENSHOT_LIMITS.maxBytes) return fail(413, "input", "That picture is too big.");
    blocks.push({ type: "image", source: { type: "base64", media_type: mediaType, data } });
  }

  const client = new Anthropic();
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: SCREENSHOT_SCHEMA as unknown as Record<string, unknown> },
      },
      ...(FALLBACK_MODELS.test(MODEL)
        ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
        : {}),
      messages: [{ role: "user", content: [...blocks, { type: "text", text: SCREENSHOT_PROMPT }] }],
    });
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      console.error("screenshot read failed", error.status, error.type);
      if (error.status === 402 || error.type === "billing_error") {
        return fail(503, "credits", "Screenshot reading is paused (the account needs a top-up). Upload the results file instead.");
      }
      if (error.status === 401 || error.status === 403) {
        return fail(503, "off", "Screenshot reading isn't set up right. Upload the results file instead.");
      }
      if (error.status === 429 || error.status === 529 || error.status >= 500) {
        return fail(503, "busy", "The reader is busy right now. Try again in a minute.");
      }
      if (error.status === 400 || error.status === 413) {
        return fail(400, "input", "Those pictures couldn't be read. Try one screenshot at a time.");
      }
    }
    console.error("screenshot read failed", error);
    return fail(502, "error", "Something went wrong reading the screenshot. Try again.");
  }

  if (response.stop_reason === "refusal") {
    return fail(422, "unreadable", "Those pictures couldn't be read. Try a clearer screenshot of the results.");
  }
  if (response.stop_reason === "max_tokens") {
    return fail(422, "unreadable", "That's too many results in one go. Try fewer screenshots.");
  }
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(502, "error", "Something went wrong reading the screenshot. Try again.");
  }
  const { swims, dropped, problem } = screenshotToSwims(parsed);
  return NextResponse.json({ swims, dropped, problem });
}

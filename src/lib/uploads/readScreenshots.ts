import type { ParsedSwim } from "../race/types";
import { SCREENSHOT_LIMITS } from "./screenshot";

/** Long edge after shrinking: plenty for phone text, and keeps the request small. */
const MAX_EDGE = 2000;

export function isImage(file: File): boolean {
  return file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(file.name);
}

/** Shrink a picture in the browser and return it as base64 JPEG. */
async function shrink(file: File): Promise<{ mediaType: string; data: string }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} isn't a picture this browser can open. Try a PNG or JPG screenshot.`);
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't prepare the picture.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL("image/jpeg", 0.88);
  return { mediaType: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}

export interface ScreenshotRead {
  swims: ParsedSwim[];
  notes: string[];
  errors: string[];
  /** Set when the server can't read screenshots at all (not set up, out of credits). */
  unavailable?: boolean;
}

/** Send screenshots to the site to be read. Nothing is saved by this step. */
export async function readScreenshots(files: File[]): Promise<ScreenshotRead> {
  const out: ScreenshotRead = { swims: [], notes: [], errors: [] };
  for (let i = 0; i < files.length; i += SCREENSHOT_LIMITS.maxImages) {
    const batch = files.slice(i, i + SCREENSHOT_LIMITS.maxImages);
    let images: Array<{ mediaType: string; data: string }>;
    try {
      images = await Promise.all(batch.map(shrink));
    } catch (e) {
      out.errors.push(e instanceof Error ? e.message : "Couldn't open that picture.");
      continue;
    }
    const res = await fetch("/api/uploads/screenshot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      swims?: ParsedSwim[];
      dropped?: number;
      problem?: string;
      error?: string;
      code?: string;
    };
    const label = batch.length === 1 ? batch[0].name : `${batch.length} screenshots`;
    if (!res.ok) {
      out.errors.push(data.error ?? "Couldn't read the screenshot.");
      if (data.code === "off" || data.code === "credits") {
        out.unavailable = true;
        break;
      }
      continue;
    }
    const swims = data.swims ?? [];
    out.swims.push(...swims);
    if (swims.length) {
      out.notes.push(`${label}: read ${swims.length} ${swims.length === 1 ? "swim" : "swims"}`);
    } else {
      out.errors.push(`${label}: ${data.problem || "no swim results found"}`);
    }
    if (data.dropped) out.notes.push(`${data.dropped} unclear ${data.dropped === 1 ? "row was" : "rows were"} left out`);
  }
  return out;
}

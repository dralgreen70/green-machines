import type { RaceModel } from "./types";
import { DESIGN_H, DESIGN_W, drawBroadcastFrame, prepareBroadcast, type Broadcast } from "./render/broadcast";
import { renderSoundtrack } from "./render/audio";

export interface ExportResult {
  blob: Blob;
  filename: string;
  kind: "video" | "poster";
  truncated: boolean;
  message: string;
}

const FPS = 30;

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser could not open a canvas for the video.");
  return { canvas, ctx };
}

function speedNote(b: Broadcast, requested: number): string {
  return b.timeline.speed > requested + 0.01
    ? ` Long race, so it plays at ${b.timeline.speed.toFixed(1)}x to keep the clip short.`
    : "";
}

/**
 * Renders the broadcast frame by frame and encodes a 1080×1920 MP4 (H.264,
 * with sound) using WebCodecs. Faster than real time and never drops frames.
 */
async function encodeWithWebCodecs(
  b: Broadcast,
  requested: number,
  onProgress: (ratio: number) => void
): Promise<ExportResult | null> {
  if (typeof VideoEncoder === "undefined") return null;
  const mb = await import("mediabunny");
  const width = DESIGN_W;
  const height = DESIGN_H;
  const quality = mb.QUALITY_HIGH;

  let format: InstanceType<typeof mb.Mp4OutputFormat> | InstanceType<typeof mb.WebMOutputFormat>;
  let videoCodec: "avc" | "vp9" | "vp8";
  if (await mb.canEncodeVideo("avc", { width, height, quality })) {
    format = new mb.Mp4OutputFormat({ fastStart: "in-memory" });
    videoCodec = "avc";
  } else if (await mb.canEncodeVideo("vp9", { width, height, quality })) {
    format = new mb.WebMOutputFormat();
    videoCodec = "vp9";
  } else if (await mb.canEncodeVideo("vp8", { width, height, quality })) {
    format = new mb.WebMOutputFormat();
    videoCodec = "vp8";
  } else {
    return null;
  }
  const mp4 = videoCodec === "avc";
  const audioCodec = mp4
    ? (await mb.canEncodeAudio("aac")) ? "aac" : (await mb.canEncodeAudio("opus")) ? "opus" : null
    : (await mb.canEncodeAudio("opus")) ? "opus" : null;

  const { canvas, ctx } = canvasOf(width, height);
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const video = new mb.CanvasSource(canvas, { codec: videoCodec, quality });
  output.addVideoTrack(video, { frameRate: FPS });

  let soundtrack: AudioBuffer | null = null;
  let audio: InstanceType<typeof mb.AudioBufferSource> | null = null;
  if (audioCodec) {
    try {
      soundtrack = await renderSoundtrack(b);
      if (soundtrack) {
        audio = new mb.AudioBufferSource({ codec: audioCodec, quality: mb.QUALITY_HIGH });
        output.addAudioTrack(audio);
      }
    } catch {
      soundtrack = null;
      audio = null;
    }
  }

  await output.start();
  const frames = Math.ceil(b.timeline.total * FPS);
  for (let i = 0; i < frames; i += 1) {
    const t = i / FPS;
    drawBroadcastFrame(ctx, b, { width, height, videoTime: t });
    await video.add(t, 1 / FPS);
    if (i % 6 === 0) {
      onProgress((i / frames) * 0.96);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  video.close();
  if (audio && soundtrack) {
    await audio.add(soundtrack);
    audio.close();
  }
  await output.finalize();
  onProgress(1);
  const buffer = target.buffer;
  if (!buffer) throw new Error("The video encoder returned no data.");
  const extension = mp4 ? "mp4" : "webm";
  return {
    blob: new Blob([buffer], { type: mp4 ? "video/mp4" : "video/webm" }),
    filename: `green-machines-race.${extension}`,
    kind: "video",
    truncated: false,
    message:
      `Saved a 1080×1920 ${extension.toUpperCase()}${audio ? " with sound" : ""}.` +
      (mp4 ? " It's ready for Instagram, TikTok, or the family chat." : " This browser can't make MP4, so it saved WebM.") +
      speedNote(b, requested),
  };
}

/** Real-time fallback for browsers without WebCodecs. */
async function recordInRealTime(
  b: Broadcast,
  requested: number,
  onProgress: (ratio: number) => void
): Promise<ExportResult> {
  const width = 720;
  const height = 1280;
  const { canvas, ctx } = canvasOf(width, height);
  const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  const mime =
    typeof MediaRecorder === "undefined" ? null : types.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
  const stream = mime && typeof canvas.captureStream === "function" ? canvas.captureStream(FPS) : null;

  if (!mime || !stream) {
    drawBroadcastFrame(ctx, b, { width, height, videoTime: b.timeline.raceEndsAt + 3 });
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Could not create the poster image."))), "image/png");
    });
    onProgress(1);
    return {
      blob,
      filename: "green-machines-race.png",
      kind: "poster",
      truncated: false,
      message: "This browser can't record video, so it saved a 9:16 results poster instead. Chrome, Edge, and Safari can make the video.",
    };
  }

  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(250);
  const total = b.timeline.total;
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const frame = (now: number) => {
      const t = Math.min(total, (now - started) / 1000);
      drawBroadcastFrame(ctx, b, { width, height, videoTime: t });
      onProgress(t / total);
      if (t >= total) resolve();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((track) => track.stop());
  const extension = mime.includes("mp4") ? "mp4" : "webm";
  onProgress(1);
  return {
    blob: new Blob(chunks, { type: mime }),
    filename: `green-machines-race.${extension}`,
    kind: "video",
    truncated: false,
    message: `Saved a 9:16 ${extension.toUpperCase()} (recorded in real time).` + speedNote(b, requested),
  };
}

export async function exportVerticalRace(
  model: RaceModel,
  speed: number,
  onProgress: (ratio: number) => void
): Promise<ExportResult> {
  const requested = speed > 0 ? speed : 1;
  const broadcast = prepareBroadcast(model, requested);
  try {
    const encoded = await encodeWithWebCodecs(broadcast, requested, onProgress);
    if (encoded) return encoded;
  } catch (error) {
    console.error("WebCodecs export failed, recording in real time instead", error);
  }
  return recordInRealTime(broadcast, requested, onProgress);
}

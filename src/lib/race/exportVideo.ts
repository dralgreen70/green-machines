import type { RaceModel } from "./types";
import { DESIGN_H, DESIGN_W, drawBroadcastFrame, prepareBroadcast, type Broadcast } from "./render/broadcast";
import { renderSoundtrack } from "./render/audio";
import { load3D, release3D, status3D } from "./render3d";
import { drawReelFrame, prepareReel, renderReelSoundtrack } from "./render/reel";
import type { MeetRecap, RecapSwim, RecapSwimmer } from "@/lib/recap/recap";

export interface ExportResult {
  blob: Blob;
  filename: string;
  kind: "video" | "poster";
  truncated: boolean;
  message: string;
  /** Something the viewer should know, such as the video being 2D. */
  notice?: string;
}

export interface ExportOptions {
  /** Make the video with the 2D pool because the viewer chose it. */
  flat?: boolean;
}

/** 3D stopped partway: the video has to start over so it never changes style mid-race. */
class Lost3DError extends Error {}

const NOTICE_2D = "3D isn't available on this device right now, so this video uses the 2D pool. The times and results are the same."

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

/** Draw a frame, or stop if a 3D video would have to finish in 2D. */
function drawFrame(job: VideoJob, ctx: CanvasRenderingContext2D, width: number, height: number, t: number, flat: boolean) {
  job.draw(ctx, width, height, t, flat);
  if (!flat && status3D() !== "ready") throw new Lost3DError("3D stopped during the export");
}

/** Phones hold on to canvas memory until the size is zeroed. */
function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** Anything drawn frame by frame on the 9:16 canvas: one race, or a whole reel. */
export interface VideoJob {
  total: number;
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, videoTime: number, flat: boolean): void;
  soundtrack(): Promise<AudioBuffer | null>;
  /** Video second to use for a still poster when video can't be recorded. */
  posterTime: number;
  basename: string;
  /** Appended to the success message. */
  note: string;
}

function broadcastJob(b: Broadcast, requested: number): VideoJob {
  return {
    total: b.timeline.total,
    draw: (ctx, width, height, videoTime, flat) => drawBroadcastFrame(ctx, b, { width, height, videoTime, flat }),
    soundtrack: () => renderSoundtrack(b),
    posterTime: b.timeline.raceEndsAt + 3,
    basename: "lanereel-race",
    note: speedNote(b, requested),
  };
}

/**
 * Renders the broadcast frame by frame and encodes a 1080×1920 MP4 (H.264,
 * with sound) using WebCodecs. Faster than real time and never drops frames.
 */
async function encodeWithWebCodecs(
  job: VideoJob,
  onProgress: (ratio: number) => void,
  flat: boolean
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
      soundtrack = await job.soundtrack();
      if (soundtrack) {
        audio = new mb.AudioBufferSource({ codec: audioCodec, quality: mb.QUALITY_HIGH });
        output.addAudioTrack(audio);
      }
    } catch {
      soundtrack = null;
      audio = null;
    }
  }

  try {
    await output.start();
    const frames = Math.ceil(job.total * FPS);
    for (let i = 0; i < frames; i += 1) {
      const t = i / FPS;
      drawFrame(job, ctx, width, height, t, flat);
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
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  } finally {
    freeCanvas(canvas);
  }
  onProgress(1);
  const buffer = target.buffer;
  if (!buffer) throw new Error("The video encoder returned no data.");
  const extension = mp4 ? "mp4" : "webm";
  return {
    blob: new Blob([buffer], { type: mp4 ? "video/mp4" : "video/webm" }),
    filename: `${job.basename}.${extension}`,
    kind: "video",
    truncated: false,
    message:
      `Saved a 1080×1920 ${extension.toUpperCase()}${audio ? " with sound" : ""}.` +
      (mp4 ? " It's ready for Instagram, TikTok, or the family chat." : " This browser can't make MP4, so it saved WebM.") +
      job.note,
  };
}

/** Real-time fallback for browsers without WebCodecs. */
async function recordInRealTime(
  job: VideoJob,
  onProgress: (ratio: number) => void,
  flat: boolean
): Promise<ExportResult> {
  const width = 720;
  const height = 1280;
  const { canvas, ctx } = canvasOf(width, height);
  const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  const mime =
    typeof MediaRecorder === "undefined" ? null : types.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
  const stream = mime && typeof canvas.captureStream === "function" ? canvas.captureStream(FPS) : null;

  if (!mime || !stream) {
    drawFrame(job, ctx, width, height, job.posterTime, flat);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Could not create the poster image."))), "image/png");
    });
    freeCanvas(canvas);
    onProgress(1);
    return {
      blob,
      filename: `${job.basename}.png`,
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
  const total = job.total;
  const started = performance.now();
  try {
    await new Promise<void>((resolve, reject) => {
      const frame = (now: number) => {
        try {
          const t = Math.min(total, (now - started) / 1000);
          drawFrame(job, ctx, width, height, t, flat);
          onProgress(t / total);
          if (t >= total) resolve();
          else requestAnimationFrame(frame);
        } catch (error) {
          reject(error);
        }
      };
      requestAnimationFrame(frame);
    });
  } finally {
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    freeCanvas(canvas);
  }
  const extension = mime.includes("mp4") ? "mp4" : "webm";
  onProgress(1);
  return {
    blob: new Blob(chunks, { type: mime }),
    filename: `${job.basename}.${extension}`,
    kind: "video",
    truncated: false,
    message: `Saved a 9:16 ${extension.toUpperCase()} (recorded in real time).` + job.note,
  };
}

async function encode(job: VideoJob, onProgress: (ratio: number) => void, flat: boolean): Promise<ExportResult> {
  try {
    const encoded = await encodeWithWebCodecs(job, onProgress, flat);
    if (encoded) return encoded;
  } catch (error) {
    if (error instanceof Lost3DError) throw error;
    console.error("WebCodecs export failed, recording in real time instead", error);
  }
  return recordInRealTime(job, onProgress, flat);
}

/**
 * Make the video in one style from start to finish. If 3D can't run, or stops
 * partway, the whole video is made in 2D and the result says so.
 */
export async function exportVideoJob(
  job: VideoJob,
  onProgress: (ratio: number) => void,
  options: ExportOptions = {}
): Promise<ExportResult> {
  try {
    if (options.flat) return await encode(job, onProgress, true);
    if ((await load3D()) && status3D() === "ready") {
      try {
        return await encode(job, onProgress, false);
      } catch (error) {
        if (!(error instanceof Lost3DError)) throw error;
        console.warn("3D stopped during the export; making the video again in 2D");
        onProgress(0);
      }
    }
    return { ...(await encode(job, onProgress, true)), notice: NOTICE_2D };
  } finally {
    release3D();
  }
}

export async function exportVerticalRace(
  model: RaceModel,
  speed: number,
  onProgress: (ratio: number) => void,
  options: ExportOptions = {}
): Promise<ExportResult> {
  const requested = speed > 0 ? speed : 1;
  return exportVideoJob(broadcastJob(prepareBroadcast(model, requested), requested), onProgress, options);
}

/** A meet highlight reel: title card, each swim against the old best, summary. */
export async function exportHighlightReel(
  swimmer: RecapSwimmer,
  meet: MeetRecap,
  swims: RecapSwim[],
  onProgress: (ratio: number) => void,
  basename = "meet-recap"
): Promise<ExportResult> {
  const reel = prepareReel(swimmer, meet, swims);
  return exportVideoJob(
    {
      total: reel.total,
      draw: (ctx, width, height, videoTime, flat) => drawReelFrame(ctx, reel, { width, height, videoTime, flat }),
      soundtrack: () => renderReelSoundtrack(reel),
      posterTime: reel.total - 0.5,
      basename,
      note: "",
    },
    onProgress
  );
}

/** A single recap swim racing the previous best. */
export async function exportRecapSwim(
  model: RaceModel,
  onProgress: (ratio: number) => void,
  basename: string
): Promise<ExportResult> {
  const b = prepareBroadcast(model, 1);
  return exportVideoJob({ ...broadcastJob(b, 1), basename }, onProgress);
}

import { formatTime } from "@/lib/utils";
import { drawVerticalBroadcast, type PoolScene } from "./draw";
import { poolLengthFor } from "./events";
import { projectRace } from "./project";
import type { RaceModel } from "./types";

export interface ExportResult {
  blob: Blob;
  filename: string;
  kind: "video" | "poster";
  truncated: boolean;
  message: string;
}

function pickMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const types = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

function sceneFor(model: RaceModel, elapsed: number, waterTime: number): {
  scene: PoolScene;
  projection: ReturnType<typeof projectRace>;
} {
  const projection = projectRace(model, elapsed);
  return {
    projection,
    scene: {
      swimmers: projection.swimmers,
      cuts: projection.cuts,
      poolLength: poolLengthFor(model.course),
      course: model.course,
      waterTime,
    },
  };
}

function paint(
  ctx: CanvasRenderingContext2D,
  model: RaceModel,
  elapsed: number,
  waterTime: number,
  width: number,
  height: number
) {
  const { scene, projection } = sceneFor(model, elapsed, waterTime);
  drawVerticalBroadcast(ctx, {
    width,
    height,
    eventName: model.heatName || "Swim",
    course: model.course,
    clock: formatTime(Math.min(elapsed, projection.duration)),
    standings: projection.standings,
    scene,
    watermark: model.watermark,
  });
  return projection.duration;
}

export async function exportVerticalRace(
  model: RaceModel,
  speed: number,
  onProgress: (ratio: number) => void
): Promise<ExportResult> {
  const width = 720;
  const height = 1280;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("This browser could not open a canvas for the video.");
  }

  const playback = speed > 0 ? speed : 1;
  const duration = paint(ctx, model, 0, 0, width, height);
  const maxWallMs = 180000;
  const wallMs = Math.min(maxWallMs, (duration / playback) * 1000);
  const truncated = wallMs + 50 < (duration / playback) * 1000;
  const mime = pickMime();
  const stream =
    mime && typeof canvas.captureStream === "function" ? canvas.captureStream(30) : null;

  if (!mime || !stream) {
    paint(ctx, model, Math.min(duration * 0.45, duration), 1.2, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => {
        if (value) resolve(value);
        else reject(new Error("Could not create the poster image."));
      }, "image/png");
    });
    onProgress(1);
    return {
      blob,
      filename: "green-machines-race.png",
      kind: "poster",
      truncated: false,
      message:
        "This browser can't record video. Downloaded a 9:16 poster instead — Chrome, Edge, and Firefox can record the WebM.",
    };
  }

  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: 2_500_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(200);

  const started = performance.now();
  await new Promise<void>((resolve) => {
    const frame = (now: number) => {
      const wall = now - started;
      const raceTime = Math.min(duration, (wall / 1000) * playback);
      paint(ctx, model, raceTime, raceTime, width, height);
      onProgress(duration > 0 ? raceTime / duration : 1);
      if (wall >= wallMs) resolve();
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
    truncated,
    message: truncated
      ? "Recorded the first three minutes. Raise the speed if you want a long race to finish inside that window."
      : "Saved a 9:16 video. It includes the race, the scoreboard, and the watermark.",
  };
}

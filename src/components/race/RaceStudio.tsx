"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ProgressPanel, { type CutGroup } from "@/components/race/ProgressPanel";
import { PoolCanvas, type LiveRace, type RenderMode } from "@/components/race/PoolCanvas";
import { DEMO_STAR, SAMPLE_CSV, SAMPLE_MEET, createDemoHeat, createModeDemo, isDemoMode } from "@/lib/race/demo";
import { raceDrama } from "@/lib/race/render/drama";
import { LiveSound } from "@/lib/race/render/liveSound";
import { drawBroadcastFrame, prepareBroadcast } from "@/lib/race/render/broadcast";
import { load3D } from "@/lib/race/render3d";
import {
  eventTitle,
  lengthsFor,
  normalizeCourse,
  parseEventDescription,
  parseRaceTime,
  poolLengthFor,
  strokeFromText,
  strokeLabel,
} from "@/lib/race/events";
import { exportVerticalRace } from "@/lib/race/exportVideo";
import { parseHyTek } from "@/lib/race/hytek";
import { LANE_COLORS, NUM_LANES, emptyLane, laneIsActive } from "@/lib/race/lanes";
import { parseCsv } from "@/lib/race/csv";
import { raceLabel, safeDisplayName, shareLabel, studioName } from "@/lib/race/privacy";
import { shareOrigin } from "@/lib/site";
import { projectRace } from "@/lib/race/project";
import {
  applyShareToLane,
  decodeShare,
  encodeShare,
  ghostFromShare,
  shareFromModel,
} from "@/lib/race/share";
import { pastSelfHeat, progressionEvents, type Heat, type Milestone, type PastSwim } from "@/lib/race/progression";
import { formatGap, parseSplitField } from "@/lib/race/timing";
import type {
  Course,
  GhostMode,
  GhostSpec,
  HistorySwim,
  LaneEntry,
  ParseReport,
  ParsedSwim,
  RaceModel,
  Stroke,
  Visibility,
} from "@/lib/race/types";
import { formatTime } from "@/lib/utils";

interface RosterSwimmer {
  id: number;
  /** Spelled out only for your own family's swimmers. */
  firstName?: string;
  lastName?: string;
  displayName?: string;
  isMinor?: boolean;
  visibility?: Visibility;
  cuts?: CutGroup | null;
  _count?: { times: number };
}

interface ApiTime {
  id: number;
  eventName: string;
  timeInSeconds: number;
  date: string;
  meetName: string;
  course: string;
  splits: LaneEntry["splits"];
  swimmer?: { displayName?: string };
}

const SPEEDS = [0.5, 1, 1.5, 2];
const STROKES: Stroke[] = ["freestyle", "backstroke", "breaststroke", "butterfly", "im"];
const COURSES: Course[] = ["SCY", "SCM", "LCM"];

function initialModel(): RaceModel {
  return {
    heatName: "100 Yard Freestyle",
    course: "SCY",
    lanes: Array.from({ length: NUM_LANES }, (_, index) => emptyLane(index)),
    ghosts: [],
    revealFullNames: false,
    watermark: { enabled: true, text: "LaneReel" },
  };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function VerticalPreview({ model, elapsed, flat }: { model: RaceModel; elapsed: number; flat: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const broadcast = useMemo(() => prepareBroadcast(model, 1), [model]);
  const [stageReady, setStageReady] = useState(false);
  useEffect(() => {
    if (flat) return;
    let gone = false;
    void load3D().then(() => {
      if (!gone) setStageReady(true);
    });
    return () => void (gone = true);
  }, [flat]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { timeline, duration } = broadcast;
    // Paused at the start shows the lineup; at the end, the results card.
    const videoTime =
      elapsed <= 0
        ? timeline.intro * 0.55
        : elapsed >= duration
          ? timeline.raceEndsAt + 2.4
          : timeline.videoTimeAt(elapsed);
    drawBroadcastFrame(ctx, broadcast, { width: canvas.width, height: canvas.height, videoTime, live: true, flat });
  }, [broadcast, elapsed, stageReady, flat]);
  return (
    <canvas
      ref={ref}
      width={540}
      height={960}
      className="h-auto w-[200px] rounded-2xl border border-slate-700 shadow-xl"
      aria-label="9 by 16 race preview"
    />
  );
}

export default function RaceStudio() {
  const [lanes, setLanes] = useState<LaneEntry[]>(() => initialModel().lanes);
  const [ghosts, setGhosts] = useState<GhostSpec[]>([]);
  const [heatName, setHeatName] = useState("100 Yard Freestyle");
  const [course, setCourse] = useState<Course>("SCY");
  const [reveal, setReveal] = useState(false);
  const [watermarkOn, setWatermarkOn] = useState(true);
  const [watermarkText, setWatermarkText] = useState("LaneReel");
  const [roster, setRoster] = useState<RosterSwimmer[]>([]);
  const [rosterNote, setRosterNote] = useState("");
  const [timesCache, setTimesCache] = useState<Record<number, ApiTime[]>>({});
  const [selected, setSelected] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [ready, setReady] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [hytekText, setHytekText] = useState("");
  const [hytekFile, setHytekFile] = useState("");
  const [csvReport, setCsvReport] = useState<ParseReport | null>(null);
  const [hytekReport, setHytekReport] = useState<ParseReport | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportMessage, setExportMessage] = useState("");
  const [exportNotice, setExportNotice] = useState("");
  const [mode, setMode] = useState<RenderMode>("3d");
  const [shareMessage, setShareMessage] = useState("");
  const [ghostMode, setGhostMode] = useState<GhostMode>("past-self");
  const [ghostLane, setGhostLane] = useState(3);
  const [historyId, setHistoryId] = useState("");
  const [targetTime, setTargetTime] = useState("55.00");
  const [targetLabel, setTargetLabel] = useState("Goal");
  const [cutTime, setCutTime] = useState("55.00");
  const [cutLabel, setCutLabel] = useState("AA Cut");
  const [otherFirst, setOtherFirst] = useState("");
  const [otherLast, setOtherLast] = useState("");
  const [otherTime, setOtherTime] = useState("");
  const [otherMeet, setOtherMeet] = useState("");
  const [otherDate, setOtherDate] = useState("");
  const [otherStroke, setOtherStroke] = useState<Stroke>("freestyle");
  const [otherCourse, setOtherCourse] = useState<Course>("SCY");
  const [rosterGhostId, setRosterGhostId] = useState<number | "">("");
  /** "0.42s to A Cut", while the next-cut line is in the race. */
  const [cutCall, setCutCall] = useState<{ ghostId: string; text: string } | null>(null);
  const [previousTime, setPreviousTime] = useState("");
  const [previousDate, setPreviousDate] = useState("2025-11-09");

  const liveRef = useRef<LiveRace>({
    model: initialModel(),
    clock: { elapsed: 0, playing: false, speed: 1 },
  });

  const model = useMemo<RaceModel>(
    () => ({
      heatName,
      course,
      lanes,
      ghosts,
      revealFullNames: reveal,
      watermark: {
        enabled: watermarkOn,
        text: watermarkText.trim() || "LaneReel",
      },
    }),
    [heatName, course, lanes, ghosts, reveal, watermarkOn, watermarkText]
  );
  liveRef.current.model = model;

  const projection = useMemo(() => projectRace(model, elapsed), [model, elapsed]);
  const activeCount = lanes.filter(laneIsActive).length;

  const soundRef = useRef<LiveSound | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => {
    const sound = new LiveSound();
    soundRef.current = sound;
    try {
      if (localStorage.getItem("lanereel-sound") === "off") {
        sound.setOn(false);
        setSoundOn(false);
      }
    } catch {
      /* private browsing: sound stays on */
    }
    return () => {
      sound.dispose();
      soundRef.current = null;
    };
  }, []);
  const chooseSound = (on: boolean) => {
    soundRef.current?.unlock();
    soundRef.current?.setOn(on);
    setSoundOn(on);
    try {
      localStorage.setItem("lanereel-sound", on ? "on" : "off");
    } catch {
      /* the choice still works for this visit */
    }
  };

  const onFrame = useCallback((nextElapsed: number, nextPlaying: boolean) => {
    soundRef.current?.sync(liveRef.current.model, nextElapsed, nextPlaying);
    setElapsed(nextElapsed);
    setPlaying(nextPlaying);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/swimmers")
      .then((response) => response.json())
      .then((data: unknown) => {
        if (!cancelled && Array.isArray(data)) {
          setRoster(data as RosterSwimmer[]);
          setRosterNote(
            data.length
              ? "Roster loaded. Names on the board stay as first name and last initial unless you reveal them on this device."
              : "No roster yet. Type a time, or import a CSV or Hy-Tek file."
          );
        }
      })
      .catch(() => {
        if (!cancelled) setRosterNote("Roster unavailable. Manual entry, CSV, and Hy-Tek still work.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Remember the 3D or 2D choice on this device.
  useEffect(() => {
    try {
      if (localStorage.getItem("lanereel-pool") === "2d") setMode("2d");
    } catch {
      /* private browsing: just use 3D */
    }
  }, []);
  const chooseMode = useCallback((next: RenderMode) => {
    setMode(next);
    try {
      localStorage.setItem("lanereel-pool", next);
    } catch {
      /* the choice still works for this visit */
    }
  }, []);

  const loadTimes = useCallback(
    async (swimmerId: number) => {
      if (timesCache[swimmerId]) return timesCache[swimmerId];
      const response = await fetch(`/api/swimmers/${swimmerId}/times`);
      const data: unknown = await response.json();
      const times = Array.isArray(data) ? (data as ApiTime[]) : [];
      setTimesCache((current) => ({ ...current, [swimmerId]: times }));
      return times;
    },
    [timesCache]
  );

  const applyDemo = useCallback((at: number) => {
    const demo = createDemoHeat();
    setLanes(demo.lanes);
    setGhosts(demo.ghosts);
    setHeatName(demo.heatName);
    setCourse(demo.course);
    setSelected(DEMO_STAR);
    setHistoryId("star-prelims");
    liveRef.current.clock.elapsed = at;
    liveRef.current.clock.playing = false;
    setElapsed(at);
    setPlaying(false);
  }, []);

  /** Put a ready-made heat in the pool, at the start. */
  const loadHeat = useCallback((heat: Heat, nextGhosts: GhostSpec[] = []) => {
    setLanes(heat.lanes);
    setGhosts(nextGhosts);
    setHeatName(heat.heatName);
    setCourse(heat.course);
    setSelected(heat.focus);
    setHistoryId("");
    liveRef.current.clock.elapsed = 0;
    liveRef.current.clock.playing = false;
    setElapsed(0);
    setPlaying(false);
  }, []);

  const racePastSelf = useCallback(
    (swimmer: RosterSwimmer, milestones: Milestone<PastSwim>[]) => {
      const heat = pastSelfHeat(
        {
          swimmerId: swimmer.id,
          ...studioName(swimmer),
          displayName: safeDisplayName(studioName(swimmer).firstName, studioName(swimmer).lastName),
          isMinor: swimmer.isMinor !== false,
          visibility: swimmer.visibility ?? "private",
        },
        milestones
      );
      if (!heat) return false;
      loadHeat(heat);
      return true;
    },
    [loadHeat]
  );

  /** An empty pool to fill with your own swimmers. */
  const startBlank = () => {
    setLanes(Array.from({ length: NUM_LANES }, (_, index) => emptyLane(index, course)));
    setGhosts([]);
    setHeatName("My race");
    setSelected(3);
    setHistoryId("");
    liveRef.current.clock.elapsed = 0;
    liveRef.current.clock.playing = false;
    setElapsed(0);
    setPlaying(false);
    document.getElementById("lanes")?.scrollIntoView({ behavior: "smooth" });
  };

  const applySetup = useCallback((setup: ReturnType<typeof shareFromModel>) => {
    setHeatName(setup.event);
    setCourse(setup.course);
    setWatermarkOn(setup.watermark.enabled);
    setWatermarkText(setup.watermark.text);
    setLanes((current) =>
      current.map((lane, index) => {
        const shared = setup.lanes.find((item) => item.lane === index + 1);
        return shared
          ? applyShareToLane({ ...lane, color: LANE_COLORS[index]! }, shared)
          : emptyLane(index, setup.course);
      })
    );
    setGhosts(setup.ghosts.map(ghostFromShare));
    liveRef.current.clock.elapsed = 0;
    liveRef.current.clock.playing = false;
    setElapsed(0);
    setPlaying(false);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const at = Number(params.get("t"));
    const demoMode = params.get("demo");
    if (isDemoMode(demoMode)) {
      const demo = createModeDemo(demoMode);
      loadHeat(demo, demo.ghosts);
      if (demo.cut) void addNextCut(demo.cut, demo.lanes[demo.focus]!);
      // One tap from the homepage: go as soon as there's a pool to see.
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        void load3D().then(() => {
          const { clock } = liveRef.current;
          if (clock.elapsed > 0 || clock.playing) return;
          clock.playing = true;
          setPlaying(true);
        });
      }
    } else if (demoMode === "1") {
      applyDemo(Number.isFinite(at) ? at : 24);
    } else if (params.get("past")) {
      // From a swimmer's profile: /race?past=12&event=100 FR SCY
      const id = Number(params.get("past"));
      const wanted = params.get("event");
      applyDemo(0);
      void loadTimes(id)
        .then((times) => {
          const events = progressionEvents(times);
          const event = events.find((e) => e.eventName === wanted) ?? events[0];
          const displayName = times[0]?.swimmer?.displayName;
          if (!event || !displayName || !racePastSelf({ id, displayName }, event.milestones)) {
            setShareMessage("There aren't two best times to race yet, so here's the demo.");
          }
        })
        .catch(() => setShareMessage("Couldn't load those times, so here's the demo."));
    } else if (params.get("r")) {
      const decoded = decodeShare(params.get("r") ?? "");
      if ("error" in decoded) setShareMessage(decoded.error);
      else applySetup(decoded);
    } else if (params.get("share")) {
      fetch(`/api/races/share/${params.get("share")}`)
        .then(async (response) => {
          const data: unknown = await response.json();
          if (!response.ok) {
            const message =
              data && typeof data === "object" && "error" in data
                ? String((data as { error: unknown }).error)
                : "Could not open that share link.";
            setShareMessage(message);
            return;
          }
          const decoded = decodeShare(encodeShare(data as ReturnType<typeof shareFromModel>));
          if ("error" in decoded) setShareMessage(decoded.error);
          else applySetup(decoded);
        })
        .catch(() => setShareMessage("Could not open that share link."));
    } else {
      // Nobody should land on an empty pool.
      applyDemo(0);
    }
    setReady(true);
    // Only the address this page was opened with matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      event.preventDefault();
      const clock = liveRef.current.clock;
      soundRef.current?.unlock();
      if (clock.elapsed >= projectRace(liveRef.current.model, 0).duration - 0.05) {
        clock.elapsed = 0;
      }
      clock.playing = !clock.playing;
      setPlaying(clock.playing);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function updateLane(index: number, partial: Partial<LaneEntry>) {
    setLanes((current) =>
      current.map((lane, laneIndex) => (laneIndex === index ? { ...lane, ...partial } : lane))
    );
  }

  function refreshSplits(index: number, lane: LaneEntry, splitsText: string, time: number | null) {
    const distance = Math.max(1, lane.lengths) * poolLengthFor(lane.course);
    updateLane(index, {
      splitsText,
      splits: time ? parseSplitField(splitsText, time, distance) : [],
    });
  }

  async function chooseRosterSwimmer(swimmer: RosterSwimmer) {
    const isMinor = swimmer.isMinor !== false;
    const visibility = swimmer.visibility ?? "private";
    updateLane(selected, {
      swimmerId: swimmer.id,
      ...studioName(swimmer),
      label: undefined,
      isMinor,
      visibility,
      query: raceLabel(studioName(swimmer).firstName, studioName(swimmer).lastName, { revealFullName: reveal }),
    });
    await loadTimes(swimmer.id);
  }

  function chooseEvent(eventName: string) {
    const lane = lanes[selected];
    if (!lane) return;
    const parsed = parseEventDescription(eventName);
    const nextCourse = parsed.course ?? lane.course;
    const stroke = parsed.stroke ?? strokeFromText(eventName) ?? lane.stroke;
    const lengths = parsed.distance ? lengthsFor(parsed.distance, nextCourse) : lane.lengths;
    updateLane(selected, { eventName, course: nextCourse, stroke, lengths, timeId: null, timeInSeconds: null });
    if (parsed.course) setCourse(parsed.course);
    if (!heatName || heatName === "100 Yard Freestyle") setHeatName(eventName);
  }

  function chooseTime(time: ApiTime) {
    const lane = lanes[selected];
    if (!lane?.swimmerId) return;
    const times = timesCache[lane.swimmerId] ?? [];
    const nextCourse = normalizeCourse(time.course, lane.course);
    const history: HistorySwim[] = times
      .filter((item) => item.eventName === time.eventName && item.id !== time.id)
      .map((item) => ({
        id: String(item.id),
        date: item.date.slice(0, 10),
        meetName: item.meetName,
        timeInSeconds: item.timeInSeconds,
        splits: item.splits ?? [],
        eventName: item.eventName,
        course: normalizeCourse(item.course, nextCourse),
        stroke: lane.stroke,
      }));
    const distance = parseEventDescription(time.eventName).distance;
    const lengths = distance ? lengthsFor(distance, nextCourse) : lane.lengths;
    updateLane(selected, {
      timeId: time.id,
      timeInSeconds: time.timeInSeconds,
      course: nextCourse,
      lengths,
      splits: time.splits ?? [],
      splitsText: (time.splits ?? []).map((split) => split.splitTime.toFixed(2)).join(", "),
      meetName: time.meetName,
      date: time.date.slice(0, 10),
      history,
    });
  }

  function addPreviousSwim() {
    const lane = lanes[selected];
    const time = parseRaceTime(previousTime);
    if (!lane || time == null) return;
    const history: HistorySwim = {
      id: `manual-${selected}-${previousDate}-${time}`,
      date: previousDate,
      meetName: "Earlier swim",
      timeInSeconds: time,
      splits: [],
      eventName: lane.eventName,
      course: lane.course,
      stroke: lane.stroke,
    };
    updateLane(selected, { history: [...lane.history, history] });
    setHistoryId(history.id);
    setGhostLane(selected);
    setPreviousTime("");
  }

  function placeSwims(swims: ParsedSwim[]) {
    setLanes((current) => {
      const next = current.map((lane) => ({ ...lane }));
      for (const swim of swims) {
        let index = swim.lane != null ? swim.lane - 1 : next.findIndex((lane) => !laneIsActive(lane));
        if (index < 0 || index > 9 || (swim.lane == null && laneIsActive(next[index]!))) {
          index = next.findIndex((lane) => !laneIsActive(lane));
        }
        if (index < 0) break;
        const distance = swim.distance && swim.distance > 0 ? swim.distance : 100;
        const lengths = lengthsFor(distance, swim.course);
        next[index] = {
          ...emptyLane(index, swim.course),
          color: LANE_COLORS[index]!,
          query: safeDisplayName(swim.firstName, swim.lastName),
          firstName: swim.firstName,
          lastName: swim.lastName,
          isMinor: swim.isMinor,
          eventName: swim.eventName,
          course: swim.course,
          stroke: swim.stroke,
          timeInSeconds: swim.timeInSeconds,
          lengths,
          splits: swim.splits,
          splitsText: swim.splits.map((split) => split.splitTime.toFixed(2)).join(", "),
          meetName: swim.meetName,
          date: swim.date,
        };
      }
      return next;
    });
    const first = swims[0];
    if (first) {
      setHeatName(first.eventName || eventTitle(first.distance, first.stroke, first.course));
      setCourse(first.course);
    }
  }

  function togglePlay() {
    soundRef.current?.unlock();
    const clock = liveRef.current.clock;
    const duration = projectRace(liveRef.current.model, 0).duration;
    if (clock.elapsed >= duration - 0.05) clock.elapsed = 0;
    clock.playing = !clock.playing;
    setPlaying(clock.playing);
    setElapsed(clock.elapsed);
  }

  function restart() {
    soundRef.current?.unlock();
    liveRef.current.clock.elapsed = 0;
    liveRef.current.clock.playing = activeCount > 0;
    setElapsed(0);
    setPlaying(activeCount > 0);
  }

  function seek(value: number) {
    liveRef.current.clock.elapsed = value;
    setElapsed(value);
  }

  function changeSpeed(next: number) {
    liveRef.current.clock.speed = next;
    setSpeed(next);
  }

  function addGhost(ghost: GhostSpec) {
    setGhosts((current) => [
      ...current.filter((item) => {
        if (ghost.mode === "cut") return item.mode !== "cut";
        return !(item.mode === ghost.mode && item.laneIndex === ghost.laneIndex);
      }),
      ghost,
    ]);
  }

  function addPastSelf() {
    const lane = lanes[ghostLane];
    const swim = lane?.history.find((item) => item.id === historyId);
    if (!lane || !swim) return;
    addGhost({
      id: `past-${ghostLane}-${swim.id}`,
      mode: "past-self",
      label: `${safeDisplayName(lane.firstName, lane.lastName)} · ${swim.date.slice(0, 4) || "past"}`,
      timeInSeconds: swim.timeInSeconds,
      splits: swim.splits,
      lengths: lane.lengths,
      stroke: swim.stroke,
      course: swim.course,
      laneIndex: ghostLane,
      color: "#e2e8f0",
      meetName: swim.meetName,
      date: swim.date,
    });
  }

  function addTarget() {
    const time = parseRaceTime(targetTime);
    const lane = lanes[ghostLane];
    if (time == null || !lane) return;
    addGhost({
      id: `target-${ghostLane}-${time}`,
      mode: "target",
      label: targetLabel.trim() || "Goal",
      timeInSeconds: time,
      splits: [],
      lengths: lane.lengths || 4,
      stroke: lane.stroke,
      course: lane.course,
      laneIndex: ghostLane,
      color: "#bbf7d0",
    });
  }

  function addCut() {
    const time = parseRaceTime(cutTime);
    if (time == null) return;
    const sample = lanes.find(laneIsActive);
    addGhost({
      id: `cut-${time}`,
      mode: "cut",
      label: cutLabel.trim() || "Cut",
      timeInSeconds: time,
      splits: [],
      lengths: sample?.lengths || 4,
      stroke: sample?.stroke || "freestyle",
      course: sample?.course || course,
      laneIndex: null,
      color: "#fbbf24",
    });
  }

  /** The selected lane if it has a time, or the fastest one. */
  const cutLane = useMemo(() => {
    const current = lanes[selected];
    if (current && laneIsActive(current)) return current;
    return lanes.filter(laneIsActive).sort((a, b) => a.timeInSeconds! - b.timeInSeconds!)[0] ?? null;
  }, [lanes, selected]);

  async function addNextCut(group: CutGroup, cutLane: LaneEntry | null): Promise<string> {
    if (!cutLane?.timeInSeconds) return "Pick a lane with a time first.";
    const { cutCallout, nextCut, standardsFor } = await import("@/lib/standards");
    const event = {
      ...group,
      course: cutLane.course,
      distance: cutLane.lengths * poolLengthFor(cutLane.course),
      stroke: cutLane.stroke,
    };
    if (!standardsFor(event)) return "USA Swimming has no standards for this event in that age group.";
    const cut = nextCut(event, cutLane.timeInSeconds);
    if (!cut) return "Already faster than the AAAA cut, the top one. Try a target time instead.";
    const id = `next-cut-${cut.level}-${cut.time}`;
    addGhost({
      id,
      mode: "cut",
      label: `${cut.level} Cut ${formatTime(cut.time)}`,
      timeInSeconds: cut.time,
      splits: [],
      lengths: cutLane.lengths,
      stroke: cutLane.stroke,
      course: cutLane.course,
      laneIndex: null,
      color: "#fbbf24",
    });
    const text = cutCallout(cut);
    setCutCall({ ghostId: id, text });
    return `${text}. ${cut.has ? `Already has the ${cut.has}.` : ""} The gold line swims the ${cut.level} pace.`.replace("  ", " ");
  }

  function addOtherSwimmer(partial: {
    firstName: string;
    lastName: string;
    time: number;
    meetName: string;
    date: string;
    stroke: Stroke;
    course: Course;
    splits: LaneEntry["splits"];
    isMinor?: boolean;
  }) {
    const parsed = parseEventDescription(heatName);
    const distance = parsed.distance ?? 100;
    addGhost({
      id: `other-${ghostLane}-${partial.time}-${partial.date}`,
      mode: "swimmer",
      label: shareLabel(partial.firstName, partial.lastName, {
        isMinor: partial.isMinor !== false,
        visibility: "private",
      }),
      timeInSeconds: partial.time,
      splits: partial.splits,
      lengths: lengthsFor(distance, partial.course),
      stroke: partial.stroke,
      course: partial.course,
      laneIndex: ghostLane,
      color: "#fde68a",
      meetName: partial.meetName,
      date: partial.date,
    });
  }

  async function shareRace() {
    const setup = shareFromModel(liveRef.current.model);
    const encoded = encodeShare(setup);
    const origin = shareOrigin(window.location.origin);
    let url = `${origin}/race?r=${encoded}`;
    let message = "Copied a link with this heat built in. Minor names stay as first name and last initial.";
    try {
      const response = await fetch("/api/races/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setup),
      });
      if (response.ok) {
        const data = (await response.json()) as { id?: string };
        if (data.id) {
          url = `${origin}/race?share=${data.id}`;
          message = "Copied a short link. Anyone with it can replay this heat, with minor names kept private.";
        }
      }
    } catch {
      // The encoded link still works without the database.
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareMessage(message);
    } catch {
      setShareMessage(url);
    }
  }

  async function exportVideo() {
    setExporting(true);
    setExportProgress(0);
    setExportNotice("");
    setExportMessage("Rendering the broadcast: lineup, race, slow-motion finish, and results…");
    try {
      const result = await exportVerticalRace(liveRef.current.model, liveRef.current.clock.speed || 1, setExportProgress, {
        flat: mode === "2d",
      });
      downloadBlob(result.blob, result.filename);
      setExportMessage(result.message);
      setExportNotice(result.notice ?? "");
    } catch (error) {
      setExportMessage(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  const lane = lanes[selected] ?? emptyLane(selected);
  const laneTimes =
    lane.swimmerId && lane.eventName
      ? (timesCache[lane.swimmerId] ?? []).filter((time) => time.eventName === lane.eventName)
      : [];
  const laneEvents = lane.swimmerId
    ? [...new Set((timesCache[lane.swimmerId] ?? []).map((time) => time.eventName))]
    : [];
  const rosterMatches = roster.filter((swimmer) => {
    const query = lane.query.toLowerCase().trim();
    if (!query) return true;
    const haystack = `${swimmer.firstName ?? ""} ${swimmer.lastName ?? ""} ${swimmer.displayName ?? ""}`.toLowerCase();
    return haystack.includes(query);
  });

  const pass = raceDrama(model).leadChanges.find((c) => elapsed >= c.time && elapsed < c.time + 2.4);

  return (
    <main
      className="min-h-screen bg-gradient-to-b from-sky-50 to-white"
      data-studio-ready={ready ? "true" : "false"}
    >
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-green-700">
              LaneReel
            </p>
            <h1 className="text-4xl font-extrabold text-slate-900">Race Studio</h1>
            <p className="mt-1 max-w-2xl text-slate-500">
              A 10-lane heat with animated swimmers, a broadcast board, ghosts, and a vertical video for the family chat.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={startBlank}
              className="rounded-full bg-green-700 px-4 py-2 text-sm font-bold text-white shadow hover:bg-green-800"
            >
              Build your own race
            </button>
            <button
              type="button"
              onClick={() => applyDemo(0)}
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:border-slate-400"
            >
              Demo race
            </button>
          </div>
        </div>

        <section id="heat" className="scroll-mt-4 overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 text-white shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-950 to-emerald-950 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold tracking-[0.22em] text-emerald-300">LIVE HEAT</div>
              <input
                aria-label="Event name"
                value={heatName}
                onChange={(event) => setHeatName(event.target.value)}
                className="w-full bg-transparent text-xl font-extrabold outline-none"
              />
            </div>
            <select
              aria-label="Course"
              value={course}
              onChange={(event) => setCourse(event.target.value as Course)}
              className="rounded-full bg-emerald-400 px-3 py-1 text-sm font-extrabold text-emerald-950"
            >
              {COURSES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <div className="text-right">
              <div className={`text-[11px] font-bold tracking-[0.18em] ${playing ? "text-red-400" : "text-slate-400"}`}>
                {playing ? "● LIVE" : elapsed > 0 ? "PAUSED" : "READY"}
              </div>
              <div className="font-mono text-3xl tabular-nums">{formatTime(elapsed)}</div>
            </div>
          </div>
          <div className="relative">
          <PoolCanvas liveRef={liveRef} onFrame={onFrame} focusLane={selected} mode={mode} onMode={chooseMode} />
            {pass && (
              <p className="pointer-events-none absolute inset-x-0 top-3 text-center">
                <span className="inline-block rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 shadow-xl sm:text-base">
                  {pass.name} takes the lead
                </span>
              </p>
            )}
            {ready && !playing && elapsed === 0 && activeCount > 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-0 grid aspect-[1040/620] place-items-center">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="pointer-events-auto flex items-center gap-3 rounded-full bg-emerald-400 px-6 py-4 text-lg font-black text-emerald-950 shadow-2xl hover:bg-emerald-300"
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
                    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
                  </svg>
                  Start the race
                </button>
              </div>
            )}
          </div>
          <div className={`grid gap-px bg-slate-800 sm:grid-cols-2 ${projection.standings.length > 3 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
            {projection.standings.length === 0 ? (
              <div className="bg-slate-900 px-4 py-3 text-sm text-slate-400 sm:col-span-2 lg:col-span-4">
                Add at least one time. The board will show place, the gap to the leader, and the live split.
              </div>
            ) : (
              projection.standings.slice(0, 4).map((row) => (
                <div key={row.lane} className="bg-slate-900 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold text-slate-950" style={{ background: row.color }}>
                      {row.place}
                    </span>
                    <span className="truncate text-sm font-bold">L{row.lane} {row.name}</span>
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-sm">
                    <span className={row.place === 1 ? "text-emerald-300" : "text-white"}>
                      {row.finished ? formatTime(row.timeInSeconds) : formatGap(row.gapSeconds, row.place)}
                    </span>
                    <span className="text-slate-300">{row.finished ? "FIN" : row.splitLabel}</span>
                  </div>
                </div>
              ))
            )}
          </div>
          {cutCall && ghosts.some((g) => g.id === cutCall.ghostId) && (
            <p className="bg-amber-400 px-4 py-2 text-center text-lg font-black text-amber-950">{cutCall.text}</p>
          )}
          {projection.deltas.length > 0 && (
            <div className="flex flex-wrap gap-3 bg-slate-900 px-4 py-2 text-xs text-emerald-100">
              {projection.deltas
                .filter(
                  (delta) =>
                    delta.laneIndex == null ||
                    projection.standings.some((row) => row.laneIndex === delta.laneIndex)
                )
                .map((delta) => {
                const who =
                  delta.laneIndex == null
                    ? "Leader"
                    : projection.standings.find((row) => row.laneIndex === delta.laneIndex)?.name ?? "Swimmer";
                const amount = Math.abs(delta.aheadBySeconds).toFixed(2);
                const text =
                  Math.abs(delta.aheadBySeconds) < 0.02
                    ? `${who} is even with ${delta.label}`
                    : delta.aheadBySeconds > 0
                      ? `${who} is ${amount}s ahead of ${delta.label}`
                      : `${who} is ${amount}s behind ${delta.label}`;
                return <span key={delta.id}>{text}</span>;
              })}
            </div>
          )}
        </section>

        <section id="playback" className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow">
          <button type="button" onClick={restart} className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-bold text-white">
            Restart
          </button>
          <button
            type="button"
            onClick={togglePlay}
            disabled={activeCount === 0}
            className="rounded-xl bg-green-600 px-4 py-2 text-sm font-bold text-white disabled:bg-slate-300"
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            aria-pressed={soundOn}
            onClick={() => chooseSound(!soundOn)}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:border-slate-400"
          >
            {soundOn ? "Sound on" : "Sound off"}
          </button>
          <input
            aria-label="Race timeline"
            type="range"
            min={0}
            max={projection.duration}
            step={0.01}
            value={Math.min(elapsed, projection.duration)}
            onChange={(event) => seek(Number(event.target.value))}
            className="min-w-[180px] flex-1 accent-green-600"
          />
          <span className="font-mono text-sm tabular-nums text-slate-600">
            {formatTime(elapsed)} / {formatTime(projection.duration)}
          </span>
          <div className="flex gap-1">
            {SPEEDS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={speed === item}
                onClick={() => changeSpeed(item)}
                className={`rounded-lg px-2 py-1 text-sm font-bold ${speed === item ? "bg-green-700 text-white" : "bg-slate-100 text-slate-700"}`}
              >
                {item}x
              </button>
            ))}
          </div>
        </section>

        <ProgressPanel roster={roster} loadTimes={loadTimes} onRace={(s, m) => {
            if (racePastSelf(s, m)) document.getElementById("heat")?.scrollIntoView({ behavior: "smooth" });
          }} lane={cutLane} onCut={(group) => addNextCut(group, cutLane)} />

        <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <section id="ghosts" className="rounded-2xl border border-slate-200 bg-white p-4 shadow">
            <h2 className="text-lg font-extrabold text-slate-900">Ghost matchups</h2>
            <p className="mt-1 text-sm text-slate-500">
              Race a swimmer against an earlier swim, a goal or cut, or someone from another meet.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(
                [
                  ["past-self", "Past self"],
                  ["target", "Target time"],
                  ["cut", "Cut line"],
                  ["swimmer", "Other swimmer"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setGhostMode(mode)}
                  className={`rounded-full px-3 py-1 text-sm font-bold ${ghostMode === mode ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {ghostMode !== "cut" && (
              <label className="mt-3 block text-sm font-semibold text-slate-700">
                Lane
                <select
                  value={ghostLane}
                  onChange={(event) => setGhostLane(Number(event.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2"
                >
                  {lanes.map((item, index) => (
                    <option key={index} value={index}>
                      Lane {index + 1}
                      {item.firstName ? ` · ${safeDisplayName(item.firstName, item.lastName)}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {ghostMode === "past-self" && (
              <div className="mt-3 space-y-2">
                <select
                  aria-label="Earlier swim"
                  value={historyId}
                  onChange={(event) => setHistoryId(event.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm"
                >
                  <option value="">Choose an earlier swim</option>
                  {(lanes[ghostLane]?.history ?? []).map((swim) => (
                    <option key={swim.id} value={swim.id}>
                      {swim.date.slice(0, 4)} {swim.meetName} {formatTime(swim.timeInSeconds)}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={addPastSelf} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-bold text-white">
                  Overlay past self
                </button>
              </div>
            )}
            {ghostMode === "target" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <input aria-label="Target time" value={targetTime} onChange={(event) => setTargetTime(event.target.value)} placeholder="55.00" className="w-28 rounded-lg border px-2 py-2 text-sm" />
                <input aria-label="Target label" value={targetLabel} onChange={(event) => setTargetLabel(event.target.value)} className="w-32 rounded-lg border px-2 py-2 text-sm" />
                <button type="button" onClick={addTarget} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-bold text-white">Add target</button>
              </div>
            )}
            {ghostMode === "cut" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <input aria-label="Cut time" value={cutTime} onChange={(event) => setCutTime(event.target.value)} className="w-28 rounded-lg border px-2 py-2 text-sm" />
                <input aria-label="Cut label" value={cutLabel} onChange={(event) => setCutLabel(event.target.value)} className="w-36 rounded-lg border px-2 py-2 text-sm" />
                <button type="button" onClick={addCut} className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-bold text-amber-950">Show cut line</button>
              </div>
            )}
            {ghostMode === "swimmer" && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <input aria-label="Other first name" placeholder="First" value={otherFirst} onChange={(event) => setOtherFirst(event.target.value)} className="rounded-lg border px-2 py-2 text-sm" />
                <input aria-label="Other last name" placeholder="Last" value={otherLast} onChange={(event) => setOtherLast(event.target.value)} className="rounded-lg border px-2 py-2 text-sm" />
                <input aria-label="Other time" placeholder="59.80" value={otherTime} onChange={(event) => setOtherTime(event.target.value)} className="rounded-lg border px-2 py-2 text-sm" />
                <input aria-label="Other meet" placeholder="Meet" value={otherMeet} onChange={(event) => setOtherMeet(event.target.value)} className="rounded-lg border px-2 py-2 text-sm" />
                <input aria-label="Other date" type="date" value={otherDate} onChange={(event) => setOtherDate(event.target.value)} className="rounded-lg border px-2 py-2 text-sm" />
                <select aria-label="Other stroke" value={otherStroke} onChange={(event) => setOtherStroke(event.target.value as Stroke)} className="rounded-lg border px-2 py-2 text-sm">
                  {STROKES.map((item) => (
                    <option key={item} value={item}>{strokeLabel(item)}</option>
                  ))}
                </select>
                <select aria-label="Other course" value={otherCourse} onChange={(event) => setOtherCourse(event.target.value as Course)} className="rounded-lg border px-2 py-2 text-sm">
                  {COURSES.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const time = parseRaceTime(otherTime);
                    if (time == null || !otherFirst.trim()) return;
                    addOtherSwimmer({
                      firstName: otherFirst.trim(),
                      lastName: otherLast.trim(),
                      time,
                      meetName: otherMeet,
                      date: otherDate,
                      stroke: otherStroke,
                      course: otherCourse,
                      splits: [],
                      isMinor: true,
                    });
                  }}
                  className="rounded-lg bg-green-700 px-3 py-2 text-sm font-bold text-white"
                >
                  Add other swimmer
                </button>
                <label className="text-sm sm:col-span-2">
                  Or use a roster time from another meet
                  <select
                    aria-label="Roster ghost swimmer"
                    value={rosterGhostId}
                    onChange={async (event) => {
                      const id = Number(event.target.value);
                      setRosterGhostId(Number.isFinite(id) ? id : "");
                      if (Number.isFinite(id) && id > 0) await loadTimes(id);
                    }}
                    className="mt-1 w-full rounded-lg border px-2 py-2"
                  >
                    <option value="">Select swimmer</option>
                    {roster.map((swimmer) => (
                      <option key={swimmer.id} value={swimmer.id}>
                        {swimmer.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                {rosterGhostId !== "" && (
                  <select
                    aria-label="Roster ghost time"
                    className="rounded-lg border px-2 py-2 text-sm sm:col-span-2"
                    onChange={(event) => {
                      const id = Number(rosterGhostId);
                      const time = (timesCache[id] ?? []).find((item) => item.id === Number(event.target.value));
                      const swimmer = roster.find((item) => item.id === id);
                      if (!time || !swimmer) return;
                      addOtherSwimmer({
                        ...studioName(swimmer),
                        time: time.timeInSeconds,
                        meetName: time.meetName,
                        date: time.date.slice(0, 10),
                        stroke: strokeFromText(time.eventName) ?? "freestyle",
                        course: normalizeCourse(time.course, course),
                        splits: time.splits ?? [],
                        isMinor: swimmer.isMinor !== false,
                      });
                    }}
                  >
                    <option value="">Select a meet time</option>
                    {(timesCache[Number(rosterGhostId)] ?? []).map((time) => (
                      <option key={time.id} value={time.id}>
                        {time.eventName} {formatTime(time.timeInSeconds)} · {time.meetName} {time.date.slice(0, 10)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <ul className="mt-4 space-y-2">
              {ghosts.map((ghost) => (
                <li key={ghost.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span>
                    <strong className="uppercase tracking-wide text-slate-500">{ghost.mode}</strong>{" "}
                    {ghost.label} · {formatTime(ghost.timeInSeconds)}
                    {ghost.laneIndex != null ? ` · lane ${ghost.laneIndex + 1}` : ""}
                  </span>
                  <button type="button" onClick={() => setGhosts((current) => current.filter((item) => item.id !== ghost.id))} className="text-slate-400 hover:text-red-500">
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section id="export" className="rounded-2xl border border-slate-200 bg-white p-4 shadow">
            <h2 className="text-lg font-extrabold text-slate-900">Share and 9:16 export</h2>
            <p className="mt-1 text-sm text-slate-500">
              A broadcast-style 1080×1920 video with a lineup intro, a camera that follows the race, split call-outs, a slow-motion finish, results, and sound. It is made right in your browser. The watermark is on by default and can be renamed or turned off.
            </p>
            <div className="mt-3 flex gap-4">
              <VerticalPreview model={model} elapsed={elapsed} flat={mode === "2d"} />
              <div className="min-w-0 flex-1 space-y-3">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={watermarkOn} onChange={(event) => setWatermarkOn(event.target.checked)} />
                  Watermark
                </label>
                <input
                  aria-label="Watermark text"
                  value={watermarkText}
                  onChange={(event) => setWatermarkText(event.target.value)}
                  disabled={!watermarkOn}
                  className="w-full rounded-lg border px-2 py-2 text-sm disabled:bg-slate-100"
                />
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={reveal} onChange={(event) => setReveal(event.target.checked)} />
                  Show full names on this device
                </label>
                <p className="text-xs text-slate-500">
                  Share links keep minors, and anyone who is not explicitly public, as first name and last initial.
                </p>
                <button type="button" onClick={shareRace} disabled={activeCount === 0} className="w-full rounded-xl bg-slate-900 px-3 py-2 text-sm font-bold text-white disabled:bg-slate-300">
                  Copy share link
                </button>
                <button type="button" onClick={exportVideo} disabled={exporting || activeCount === 0} className="w-full rounded-xl bg-green-700 px-3 py-2 text-sm font-bold text-white disabled:bg-slate-300">
                  {exporting ? `Rendering ${Math.round(exportProgress * 100)}%` : "Download 9:16 video"}
                </button>
                {exporting && (
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full bg-green-600" style={{ width: `${Math.round(exportProgress * 100)}%` }} />
                  </div>
                )}
                {exportNotice && (
                  <p role="status" className="rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950">
                    {exportNotice}
                  </p>
                )}
                {exportMessage && <p className="text-xs text-slate-600">{exportMessage}</p>}
                {shareMessage && <p className="break-all text-xs text-slate-600">{shareMessage}</p>}
              </div>
            </div>
          </section>
        </div>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-extrabold text-slate-900">Lanes</h2>
            <p className="text-xs text-slate-500">{rosterNote}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {lanes.map((item, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setSelected(index)}
                className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-left text-sm ${selected === index ? "border-green-600 bg-green-50" : "border-slate-200"}`}
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: item.color }}>
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {item.label ?? (item.firstName ? raceLabel(item.firstName, item.lastName, { revealFullName: reveal }) : "Empty")}
                  </span>
                  <span className="font-mono text-xs text-slate-500">
                    {item.timeInSeconds ? formatTime(item.timeInSeconds) : "No time"}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              Roster search
              <input
                value={lane.query}
                onChange={(event) => updateLane(selected, { query: event.target.value })}
                placeholder="Search the roster, or type a name below"
                className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
              />
            </label>
            {lane.query && rosterMatches.length > 0 && !lane.swimmerId && (
              <div className="max-h-36 overflow-auto rounded-lg border md:col-span-2">
                {rosterMatches.slice(0, 8).map((swimmer) => (
                  <button
                    key={swimmer.id}
                    type="button"
                    onClick={() => chooseRosterSwimmer(swimmer)}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-green-50"
                  >
                    {swimmer.displayName}
                    <span className="ml-2 text-xs text-slate-400">{swimmer._count?.times ?? 0} times</span>
                  </button>
                ))}
              </div>
            )}
            <label className="text-sm font-semibold">
              First name
              <input value={lane.firstName} onChange={(event) => updateLane(selected, { firstName: event.target.value, swimmerId: null, label: undefined })} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal" />
            </label>
            <label className="text-sm font-semibold">
              Last name
              <input value={lane.lastName} onChange={(event) => updateLane(selected, { lastName: event.target.value, swimmerId: null, label: undefined })} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal" />
            </label>
            <label className="text-sm font-semibold">
              Event
              <input
                value={lane.eventName}
                onChange={(event) => {
                  const eventName = event.target.value;
                  const parsed = parseEventDescription(eventName);
                  updateLane(selected, {
                    eventName,
                    stroke: parsed.stroke ?? lane.stroke,
                    course: parsed.course ?? lane.course,
                    lengths: parsed.distance ? lengthsFor(parsed.distance, parsed.course ?? lane.course) : lane.lengths,
                  });
                }}
                placeholder="100 Free SCY"
                className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
              />
            </label>
            {laneEvents.length > 0 && (
              <label className="text-sm font-semibold">
                Saved events
                <select value={lane.eventName} onChange={(event) => chooseEvent(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal">
                  <option value="">Select</option>
                  {laneEvents.map((eventName) => (
                    <option key={eventName}>{eventName}</option>
                  ))}
                </select>
              </label>
            )}
            {laneTimes.length > 0 && (
              <label className="text-sm font-semibold md:col-span-2">
                Saved times
                <select
                  value={lane.timeId ?? ""}
                  onChange={(event) => {
                    const time = laneTimes.find((item) => item.id === Number(event.target.value));
                    if (time) chooseTime(time);
                  }}
                  className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
                >
                  <option value="">Select a time</option>
                  {laneTimes.map((time) => (
                    <option key={time.id} value={time.id}>
                      {formatTime(time.timeInSeconds)} · {time.date.slice(0, 10)} · {time.meetName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-sm font-semibold">
              Time
              <input
                key={`${selected}-${lane.timeId ?? "manual"}-${lane.date}`}
                defaultValue={lane.timeInSeconds == null ? "" : formatTime(lane.timeInSeconds)}
                onBlur={(event) => {
                  const raw = event.target.value;
                  const time = parseRaceTime(raw);
                  if (time == null) {
                    if (!raw.trim()) updateLane(selected, { timeInSeconds: null, timeId: null, splits: [] });
                    return;
                  }
                  updateLane(selected, { timeInSeconds: time, timeId: null });
                  refreshSplits(selected, { ...lane, timeInSeconds: time }, lane.splitsText, time);
                }}
                placeholder="58.42 or 1:02.15"
                className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-semibold">
              Splits
              <input
                value={lane.splitsText}
                onChange={(event) => refreshSplits(selected, lane, event.target.value, lane.timeInSeconds)}
                placeholder="28.10, 30.32"
                className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-semibold">
              Course
              <select
                value={lane.course}
                onChange={(event) => {
                  const nextCourse = event.target.value as Course;
                  const distance = parseEventDescription(lane.eventName).distance;
                  updateLane(selected, {
                    course: nextCourse,
                    lengths: distance ? lengthsFor(distance, nextCourse) : lane.lengths,
                  });
                }}
                className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
              >
                {COURSES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">
              Stroke
              <select value={lane.stroke} onChange={(event) => updateLane(selected, { stroke: event.target.value as Stroke })} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal">
                {STROKES.map((item) => (
                  <option key={item} value={item}>{strokeLabel(item)}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">
              Lengths
              <input
                type="number"
                min={1}
                max={40}
                value={lane.lengths}
                onChange={(event) => updateLane(selected, { lengths: Math.max(1, Number(event.target.value) || 1) })}
                className="mt-1 w-full rounded-lg border px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-semibold">
              Meet
              <input value={lane.meetName} onChange={(event) => updateLane(selected, { meetName: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal" />
            </label>
            <label className="text-sm font-semibold">
              Date
              <input type="date" value={lane.date} onChange={(event) => updateLane(selected, { date: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 font-normal" />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={lane.isMinor} onChange={(event) => updateLane(selected, { isMinor: event.target.checked })} />
              Minor (private name on share links)
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <input aria-label="Previous time" value={previousTime} onChange={(event) => setPreviousTime(event.target.value)} placeholder="2025 time" className="w-28 rounded-lg border px-2 py-2 text-sm" />
              <input aria-label="Previous date" type="date" value={previousDate} onChange={(event) => setPreviousDate(event.target.value)} className="rounded-lg border px-2 py-2 text-sm" />
              <button type="button" onClick={addPreviousSwim} className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-bold text-white">
                Save past swim
              </button>
              <button type="button" onClick={() => updateLane(selected, emptyLane(selected, course))} className="rounded-lg px-3 py-2 text-sm font-bold text-red-600">
                Clear lane
              </button>
            </div>
          </div>
        </section>

        <section id="import" className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow">
          <h2 className="text-lg font-extrabold text-slate-900">CSV and Hy-Tek</h2>
          <p className="mt-1 text-sm text-slate-500">
            Import a heat without the USA Swimming scraper. CSV needs a header. Hy-Tek accepts .hy3, .cl2, .sd3, or pasted Meet Manager results.
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div>
              <div className="mb-2 flex gap-2">
                <button type="button" onClick={() => { setCsvText(SAMPLE_CSV); setCsvReport(parseCsv(SAMPLE_CSV)); }} className="rounded-lg bg-slate-100 px-3 py-1 text-sm font-bold">
                  Load CSV sample
                </button>
                <label className="rounded-lg bg-slate-100 px-3 py-1 text-sm font-bold">
                  Upload CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      file.text().then((text) => {
                        setCsvText(text);
                        setCsvReport(parseCsv(text));
                      });
                    }}
                  />
                </label>
              </div>
              <textarea
                aria-label="CSV times"
                value={csvText}
                onChange={(event) => {
                  setCsvText(event.target.value);
                  setCsvReport(event.target.value.trim() ? parseCsv(event.target.value) : null);
                }}
                rows={8}
                className="w-full rounded-xl border px-3 py-2 font-mono text-xs"
                placeholder="lane,name,event,course,stroke,time,splits"
              />
              <ReportView report={csvReport} onApply={() => csvReport && placeSwims(csvReport.swims)} />
            </div>
            <div>
              <div className="mb-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => { setHytekText(SAMPLE_MEET); setHytekFile("results.txt"); setHytekReport(parseHyTek(SAMPLE_MEET, "results.txt")); }} className="rounded-lg bg-slate-100 px-3 py-1 text-sm font-bold">
                  Load Meet Manager sample
                </button>
                <label className="rounded-lg bg-slate-100 px-3 py-1 text-sm font-bold">
                  Upload .hy3 / .cl2 / .sd3
                  <input
                    type="file"
                    accept=".hy3,.cl2,.sd3,.txt"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      file.text().then((text) => {
                        setHytekText(text);
                        setHytekFile(file.name);
                        setHytekReport(parseHyTek(text, file.name));
                      });
                    }}
                  />
                </label>
              </div>
              <textarea
                aria-label="Hy-Tek results"
                value={hytekText}
                onChange={(event) => {
                  setHytekText(event.target.value);
                  setHytekReport(event.target.value.trim() ? parseHyTek(event.target.value, hytekFile) : null);
                }}
                rows={8}
                className="w-full rounded-xl border px-3 py-2 font-mono text-xs"
                placeholder="Paste Meet Manager results or a Hy-Tek export"
              />
              <ReportView report={hytekReport} onApply={() => hytekReport && placeSwims(hytekReport.swims)} />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function ReportView({ report, onApply }: { report: ParseReport | null; onApply: () => void }) {
  if (!report) return null;
  return (
    <div className="mt-2 space-y-2 text-sm">
      {report.warnings.map((warning) => (
        <p key={warning} className="text-amber-800">{warning}</p>
      ))}
      {report.errors.map((error) => (
        <p key={error} className="text-red-700">{error}</p>
      ))}
      {report.swims.length > 0 && (
        <>
          <div className="max-h-36 overflow-auto rounded-lg border">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-2 py-1">Lane</th>
                  <th className="px-2 py-1">Swimmer</th>
                  <th className="px-2 py-1">Event</th>
                  <th className="px-2 py-1">Time</th>
                </tr>
              </thead>
              <tbody>
                {report.swims.slice(0, 12).map((swim, index) => (
                  <tr key={`${swim.lastName}-${index}`} className="border-t">
                    <td className="px-2 py-1">{swim.lane ?? "—"}</td>
                    <td className="px-2 py-1">{safeDisplayName(swim.firstName, swim.lastName)}</td>
                    <td className="px-2 py-1">{swim.eventName}</td>
                    <td className="px-2 py-1 font-mono">{formatTime(swim.timeInSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={onApply} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-bold text-white">
            Fill lanes
          </button>
        </>
      )}
    </div>
  );
}

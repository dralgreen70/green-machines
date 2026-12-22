"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { formatTime } from "@/lib/utils";

interface SwimTime {
  id: number;
  eventName: string;
  timeInSeconds: number;
  date: string;
  meetName: string;
  course: string;
}

export default function ProgressionChart({
  times,
  eventName,
  dark = false,
}: {
  times: SwimTime[];
  /** Heading above the graph, if the page doesn't already have one. */
  eventName?: string;
  dark?: boolean;
}) {
  if (times.length === 0) return null;

  const sorted = [...times].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const data = sorted.map((t) => ({
    at: new Date(t.date).getTime(),
    date: new Date(t.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
    time: t.timeInSeconds,
    meetName: t.meetName,
    formatted: formatTime(t.timeInSeconds),
  }));

  const allTimes = data.map((d) => d.time);
  const minTime = Math.min(...allTimes);
  const maxTime = Math.max(...allTimes);
  const padding = (maxTime - minTime) * 0.15 || 2;

  const axis = { fontSize: 12, fill: dark ? "#94a3b8" : "#6b7280" };
  const line = dark ? "#34d399" : "#16a34a";

  return (
    <div className={dark ? "" : "bg-white rounded-xl p-4 shadow-sm border border-gray-100"}>
      {eventName && <p className="text-sm font-medium text-gray-500 mb-3">{eventName}</p>}
      <ResponsiveContainer width="100%" height={250}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke={dark ? "#1e293b" : "#e5e7eb"} vertical={false} />
          <XAxis
            dataKey="at"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            padding={{ left: 12, right: 12 }}
            minTickGap={40}
            tickFormatter={(v: number) =>
              new Date(v).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })
            }
            tick={axis}
            tickLine={false}
          />
          <YAxis
            domain={[minTime - padding, maxTime + padding]}
            tick={axis}
            tickFormatter={(v: number) => formatTime(v)}
            tickLine={false}
            width={65}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload;
              return (
                <div className="bg-white shadow-lg rounded-lg border border-gray-200 p-3 text-sm">
                  <p className="font-bold text-green-700">{d.formatted}</p>
                  <p className="text-gray-500">{d.meetName}</p>
                  <p className="text-gray-400">{d.date}</p>
                </div>
              );
            }}
          />
          <Line
            type="linear"
            dataKey="time"
            stroke={line}
            strokeWidth={2.5}
            dot={{ r: 5, fill: line, stroke: dark ? "#0f172a" : "#fff", strokeWidth: 2 }}
            activeDot={{ r: 7, fill: line }}
          />
        </LineChart>
      </ResponsiveContainer>
      <p className={`mt-1 text-center text-xs ${dark ? "text-slate-400" : "text-gray-500"}`}>Lower is faster</p>
    </div>
  );
}

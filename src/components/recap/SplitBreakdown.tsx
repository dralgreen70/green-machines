"use client";

import { useState } from "react";
import { breakdown, type BreakdownRow, type EventShape, type SplitSwim } from "@/lib/race/breakdown";
import { formatTime } from "@/lib/utils";

const signed = (n: number) => `${n > 0 ? "-" : n < 0 ? "+" : ""}${Math.abs(n).toFixed(2)}`;
const place = (row: BreakdownRow) => row.stroke || `${row.from}-${row.to}`;

/** Seconds gained or lost in each stretch. Up is faster. */
function GainChart({ rows, focus }: { rows: BreakdownRow[]; focus: number | null }) {
  const [active, setActive] = useState<number | null>(null);
  const width = 560;
  const height = 170;
  const top = 26;
  const bottom = 26;
  const most = Math.max(0.05, ...rows.map((r) => r.gained ?? 0));
  const least = Math.min(0, ...rows.map((r) => r.gained ?? 0));
  const y = (v: number) => top + ((most - v) / (most - least)) * (height - top - bottom);
  const slot = width / rows.length;
  const bar = Math.min(24, slot - 2);
  const every = Math.ceil(rows.length / 10);
  const shown = active ?? focus;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full" role="img" aria-label="Seconds gained or lost in each part of the race. The same numbers are in the table below.">
      <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#475569" strokeWidth={1} />
      {rows.map((row, i) => {
        const gained = row.gained ?? 0;
        const x = slot * i + (slot - bar) / 2;
        const tall = Math.abs(y(gained) - y(0));
        const r = Math.min(4, tall, bar / 2);
        const up = gained >= 0;
        const end = y(gained);
        const path = up
          ? `M${x},${y(0)}V${end + r}q0,${-r} ${r},${-r}H${x + bar - r}q${r},0 ${r},${r}V${y(0)}Z`
          : `M${x},${y(0)}V${end - r}q0,${r} ${r},${r}H${x + bar - r}q${r},0 ${r},${-r}V${y(0)}Z`;
        return (
          <g key={row.to} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}>
            <rect x={slot * i} y={0} width={slot} height={height} fill="transparent" />
            {tall > 0.5 && <path d={path} fill={up ? "#10b981" : "#ea580c"} opacity={shown == null || shown === i ? 1 : 0.45} />}
            {shown === i && (
              <text
                x={Math.min(width - 60, Math.max(60, x + bar / 2))}
                y={up ? end - 8 : end + 16}
                textAnchor="middle"
                className="fill-slate-100 text-[13px] font-bold"
              >
                {place(row)}: {gained === 0 ? "even" : `${Math.abs(gained).toFixed(2)}s ${up ? "faster" : "slower"}`}
              </text>
            )}
            {i % every === 0 && y(0) >= height - bottom - 1 && (
              <text x={slot * i + slot / 2} y={height - 8} textAnchor="middle" className="fill-slate-400 text-[11px]">{row.to}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** "Where the time went": splits for one swim, next to an earlier one when there is one. */
export default function SplitBreakdown({
  swim,
  against,
  event,
  againstLabel = "Old best",
}: {
  swim: SplitSwim;
  against: SplitSwim | null;
  event: EventShape;
  againstLabel?: string;
}) {
  const b = breakdown(swim, against, event);
  if (!b) return <p className="text-sm text-slate-400">No splits were posted for this swim.</p>;
  const compared = b.rows[0]!.gained != null;
  const cell = "px-2 py-1.5 text-right tabular-nums";
  return (
    <div>
      {b.summary && <p className="font-semibold text-slate-100">{b.summary}</p>}
      {b.missing && (
        <p className="mt-1 text-sm text-slate-400">
          {b.missing === "other" ? "The earlier swim has no splits to compare with." : "The two swims were split at different distances, so they can't be compared."}
        </p>
      )}
      {compared && b.rows.length > 1 && <GainChart rows={b.rows} focus={b.key} />}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[18rem] text-sm">
          <thead>
            <tr className="border-b border-slate-700 text-xs text-slate-400">
              <th scope="col" className="px-2 py-1.5 text-left font-semibold">Part</th>
              <th scope="col" className={`${cell} font-semibold`}>This swim</th>
              {compared && (
                <>
                  <th scope="col" className={`${cell} font-semibold`}>{againstLabel}</th>
                  <th scope="col" className={`${cell} font-semibold`}>Change</th>
                  <th scope="col" className={`${cell} font-semibold`}>So far</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((row, i) => (
              <tr key={row.to} className={`border-b border-slate-800/70 ${i === b.key ? "bg-slate-800/60 font-bold" : ""}`}>
                <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-semibold text-slate-300">
                  {row.from}-{row.to}
                  {row.stroke && <span className="ml-1.5 font-normal text-slate-400">{row.stroke}</span>}
                </th>
                <td className={cell}>{formatTime(row.time)}</td>
                {compared && (
                  <>
                    <td className={`${cell} text-slate-300`}>{formatTime(row.before!)}</td>
                    <td className={cell}>{signed(row.gained!)}</td>
                    <td className={`${cell} text-slate-300`}>{signed(row.ahead!)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
          {b.halves && b.rows.length > 2 && (
            <tfoot className="text-slate-300">
              {(["first", "second"] as const).map((half) => (
                <tr key={half}>
                  <th scope="row" className="px-2 py-1.5 text-left font-semibold">{half === "first" ? "First half" : "Second half"}</th>
                  <td className={cell}>{formatTime(b.halves![half])}</td>
                  {compared && b.halvesBefore && (
                    <>
                      <td className={cell}>{formatTime(b.halvesBefore[half])}</td>
                      <td className={cell}>{signed(b.halvesBefore[half] - b.halves![half])}</td>
                      <td />
                    </>
                  )}
                </tr>
              ))}
            </tfoot>
          )}
        </table>
      </div>
      {compared && <p className="mt-1.5 text-xs text-slate-400">Minus is faster. The first part includes the dive.</p>}
    </div>
  );
}

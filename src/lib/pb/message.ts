import { escape, type Message } from "../email/messages";
import { formatTime } from "../utils";

/** One new best, ready to show. Names are first name and last initial. */
export interface PbLine {
  swimmer: string;
  /** "100 Yard Freestyle" */
  event: string;
  oldTime: number;
  newTime: number;
  meet: string;
  /** "0.42s to A Cut"; only for the people who manage the swimmer. */
  cut: string | null;
  raceUrl: string;
}

export const MAX_LINES = 12;

const drop = (line: PbLine) => (Math.round((line.oldTime - line.newTime) * 100) / 100).toFixed(2);

function subjectFor(lines: PbLine[]): string {
  const names = [...new Set(lines.map((l) => l.swimmer))];
  const [first] = lines;
  if (lines.length === 1) return `New PB: ${first!.swimmer} dropped ${drop(first!)} in the ${first!.event}`;
  if (names.length === 1) return `${names[0]} has ${lines.length} new PBs`;
  return `${lines.length} new PBs: ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;
}

/** The New PB email: one for a whole run, however many bests there were. */
export function pbMessage(lines: PbLine[], links: { settings: string; unsubscribe: string }): Message {
  const shown = lines.slice(0, MAX_LINES);
  const more = lines.length - shown.length;
  const title = lines.length === 1 ? "New personal best!" : `${lines.length} new personal bests!`;
  const card = (l: PbLine) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #e2e8f0;border-radius:14px;border-collapse:separate">
<tr><td style="padding:18px 18px 4px;font-size:18px;font-weight:800;color:#0f172a">${escape(l.swimmer)}</td></tr>
<tr><td style="padding:0 18px;font-size:14px;color:#475569">${escape(l.event)}${l.meet ? ` at ${escape(l.meet)}` : ""}</td></tr>
<tr><td style="padding:12px 18px 0;font-size:16px;color:#64748b"><span style="text-decoration:line-through">${formatTime(l.oldTime)}</span> <span style="color:#94a3b8">&rarr;</span> <strong style="font-size:30px;color:#047857">${formatTime(l.newTime)}</strong></td></tr>
<tr><td style="padding:6px 18px 0;font-size:15px;font-weight:700;color:#0f172a">Dropped ${drop(l)} seconds${l.cut ? ` <span style="display:inline-block;margin-left:6px;padding:2px 10px;border-radius:999px;background:#fbbf24;color:#451a03;font-size:13px">${escape(l.cut)}</span>` : ""}</td></tr>
<tr><td style="padding:16px 18px 18px"><a href="${escape(l.raceUrl)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:12px 20px;border-radius:999px">Watch new vs. old</a></td></tr>
</table>`;
  const footer = "You get this because you manage or follow these swimmers on LaneReel.";
  return {
    subject: subjectFor(lines).replace(/[\r\n]+/g, " ").slice(0, 150),
    text: [
      title,
      ...shown.map((l) =>
        [
          `${l.swimmer}: ${l.event}${l.meet ? ` at ${l.meet}` : ""}`,
          `${formatTime(l.oldTime)} -> ${formatTime(l.newTime)}, dropped ${drop(l)} seconds${l.cut ? `. ${l.cut}` : ""}`,
          `Watch new vs. old: ${l.raceUrl}`,
        ].join("\n")
      ),
      ...(more > 0 ? [`And ${more} more on LaneReel: ${links.settings}`] : []),
      footer,
      `Turn these emails off: ${links.unsubscribe}`,
      "LaneReel",
    ].join("\n\n"),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head><body style="margin:0;background:#f1f5f9;padding:24px 12px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0f172a">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:24px 20px">
<p style="margin:0 0 16px;font-size:20px;font-weight:800">Lane<span style="color:#059669">Reel</span></p>
<h1 style="margin:0 0 18px;font-size:26px;line-height:1.2;font-weight:900">${escape(title)}</h1>
${shown.map(card).join("\n")}
${more > 0 ? `<p style="margin:0 0 16px;font-size:15px">And <a href="${escape(links.settings)}" style="color:#047857">${more} more on LaneReel</a>.</p>` : ""}
<p style="margin:8px 0 0;font-size:13px;line-height:1.6;color:#475569">${escape(footer)}<br><a href="${escape(links.unsubscribe)}" style="color:#475569">Turn these emails off</a> or <a href="${escape(links.settings)}" style="color:#475569">change settings</a>.</p>
</div></body></html>`,
  };
}

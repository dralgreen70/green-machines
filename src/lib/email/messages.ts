/** The words of every email LaneReel sends. Swimmers appear by public name only. */
export interface Message {
  subject: string;
  text: string;
  html: string;
}

export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function message(subject: string, paragraphs: string[], button: { label: string; url: string }, footer: string): Message {
  // Names come from what people typed, so they must not add lines to the subject.
  const oneLine = subject.replace(/[\r\n]+/g, " ").slice(0, 150);
  return {
    subject: oneLine,
    text: [...paragraphs, `${button.label}: ${button.url}`, footer, "LaneReel"].join("\n\n"),
    html: `<!doctype html><html><body style="margin:0;background:#f1f5f9;padding:24px 12px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px">
<p style="margin:0 0 20px;font-size:20px;font-weight:800">Lane<span style="color:#059669">Reel</span></p>
${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${escape(p)}</p>`).join("\n")}
<p style="margin:24px 0"><a href="${escape(button.url)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:12px 22px;border-radius:999px">${escape(button.label)}</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#475569">${escape(footer)}</p>
</div></body></html>`,
  };
}

export function resetMessage(url: string, minutes: number): Message {
  return message(
    "Reset your LaneReel password",
    ["Someone asked to reset the password for this LaneReel account.", `Use the button to choose a new one. It works once, for ${minutes} minutes.`],
    { label: "Choose a new password", url },
    "If this wasn't you, ignore this email. Your password stays the same."
  );
}

export function requestMessage(swimmer: string, requester: string, accountUrl: string): Message {
  return message(
    `Someone wants to help manage ${swimmer} on LaneReel`,
    [
      `${requester} asked to help manage ${swimmer}'s profile, which you manage.`,
      "Say yes only if you know them. They'd see the full name, and could add times and hide the profile.",
    ],
    { label: "Answer the request", url: accountUrl },
    "Nothing changes unless you approve it."
  );
}

export function approvedMessage(swimmer: string, accountUrl: string): Message {
  return message(
    `You can now manage ${swimmer} on LaneReel`,
    [`Your request was approved. You can add ${swimmer}'s times and see their progress.`],
    { label: "Open My swimmers", url: accountUrl },
    "You're getting this because you asked to manage this swimmer."
  );
}

export function testMessage(siteUrl: string): Message {
  return message(
    "LaneReel email is working",
    ["This is the test email you sent from the LaneReel admin page."],
    { label: "Open LaneReel", url: siteUrl },
    "Password resets and requests will now arrive by email."
  );
}

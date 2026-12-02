/**
 * Email alerts for new enquiries, sent through the Resend HTTP API.
 * (HTTP rather than SMTP: free hosting tiers commonly block SMTP ports.)
 * Does nothing unless RESEND_API_KEY and ALERT_EMAIL_TO are set, and never throws,
 * so a mail problem can't fail a visitor's enquiry.
 */
export async function sendAlert({ subject, fields, replyTo }) {
  const { RESEND_API_KEY, ALERT_EMAIL_TO, ALERT_EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !ALERT_EMAIL_TO) {
    console.warn('[mailer] RESEND_API_KEY / ALERT_EMAIL_TO not set; alert skipped');
    return false;
  }

  // Plain text only, so visitor input is never interpreted as HTML.
  const text = Object.entries(fields)
    .map(([label, value]) => `${label}: ${value === undefined || value === null || value === '' ? '-' : value}`)
    .join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: ALERT_EMAIL_FROM || 'Majestic Miles <onboarding@resend.dev>',
        to: ALERT_EMAIL_TO.split(',').map((e) => e.trim()).filter(Boolean),
        subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
        text,
        ...(replyTo ? { reply_to: replyTo } : {})
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) console.error('[mailer] Resend error', res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error('[mailer] Could not send alert:', e.message);
    return false;
  }
}

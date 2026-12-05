# Integrations

Every integration is **mock-first**. It goes `live` only when *all* of its env vars are set; otherwise it runs in `mock` mode, which writes the action to the **Outbox** (`/automations`) as "would have sent…". In live mode it really sends and still logs the message with status `sent` or `failed` + error. Integrations never throw into a user action: failures are logged, marked `failed`, and shown as a small toast.

**Only message the owner.** Slack/Telegram go to your own workspace or chat, email only to `RESEND_TO`, WhatsApp only to `WHATSAPP_TO`. No addresses or numbers live in code or committed files, and the Outbox stores a label ("my inbox"), never the raw address.

<!-- INTEGRATIONS:START -->
| Tool | What it does in this app | Env vars | Free tier | Docs |
|---|---|---|---|---|
| Slack alerts | Posts the daily stock-out alert: how many SKU × store lines run out within 7 days, the revenue at risk, and the top 3 actions. | `SLACK_WEBHOOK_URL` | Incoming webhooks are free | [docs](https://api.slack.com/messaging/webhooks) |
| Telegram alerts | The same stock-out alert, to a personal Telegram chat (alternative to Slack). | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Bots are free | [docs](https://core.telegram.org/bots/api#sendmessage) |
| Email (Resend) | Reorder desk “Approve & email me”: sends the purchase order as a CSV with an AI-drafted supplier note. Also carries the daily stock-out list. | `RESEND_API_KEY`, `RESEND_TO`, `RESEND_FROM (optional)` | 100/day, 3,000/month. Until a domain is verified, the test sender only delivers to your own Resend account email | [docs](https://resend.com/docs/api-reference/emails/send-email) |
| WhatsApp (Cloud API) | Sends the owner a short WhatsApp line with today’s stock-out count and revenue at risk. | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO` | Meta’s free test number can message up to 5 verified recipients | [docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages) |
| Langfuse tracing | Records each AI call (recommendation phrasing, supplier email, memo) with task, model, time, tokens and cache hit. | `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Hobby plan: free, 50k units/month | [docs](https://langfuse.com/docs/observability/sdk/instrumentation) |
| FX rates (Frankfurter) | Converts the USD prices in the sales data to ₹ at the latest central-bank rate, with a fixed fallback. | none | Free, no key | [docs](https://frankfurter.dev) |
| Calendar invites (.ics) | Builds a calendar reminder for each “order by” date. | none | No API | [docs](https://datatracker.ietf.org/doc/html/rfc5545) |
| WhatsApp share links | Adds a “share on WhatsApp” link to the memo, opened on the viewer’s own phone. | none | No API (wa.me link) | [docs](https://faq.whatsapp.com/5913398998672934) |
<!-- INTEGRATIONS:END -->

## Slack (`lib/integrations/notify.ts`)
- **Does:** `notify({title, text, level, link, fields, source})` posts a Block Kit message (header, text, fields, button).
- **Get it:** https://api.slack.com/messaging/webhooks → create an app → Incoming Webhooks → add to a channel → copy the URL into `SLACK_WEBHOOK_URL`.
- **Free tier:** incoming webhooks are free.
- **Mock:** Outbox row `slack`, label `#ops-alerts`, status `mocked`.

## Telegram (same `notify()`)
- **Get it:** message `@BotFather` → `/newbot` → token. Send your bot a message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` to find `chat.id`.
- **Env:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Slack wins if both are set.
- **Free tier:** bots are free.

## Email: Resend (`email.ts`)
- **Does:** `sendEmail({subject, html, text, attachments[], source})` over the REST API; attachments are base64 (CSV, PPTX, PDF, ICS).
- **Get it:** https://resend.com/api-keys. Set `RESEND_TO` to your own email. `RESEND_FROM` defaults to `onboarding@resend.dev`.
- **Free tier:** 100/day, 3,000/month. **Until you verify a domain, the test sender only delivers to your own Resend account email.**
- **Mock:** Outbox row `email`, label `my inbox`, attachment names/sizes only.

## WhatsApp Cloud API (`whatsapp.ts`)
- **Does:** `sendWhatsApp({text, source})`, `sendTemplate('hello_world')`. Errors are mapped to plain English: 131030 → recipient not on the allow-list; 131047 → outside the 24-hour window (reply to the test number from your phone first). On 131047 the module falls back to the `hello_world` template.
- **Get it:** https://developers.facebook.com/apps → create a Business app → WhatsApp → API setup. Copy the temporary token (expires in ~24 h) and the phone-number id; add and verify your own phone as a recipient.
- **Env:** `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`; optional `WHATSAPP_API_VERSION` (default `v23.0`; Meta retires versions after ~2 years, so bump it if calls start failing).
- **Free tier:** the test number can message up to 5 verified recipients.

## FX rates: Frankfurter (`fx.ts`)
- `getRate('USD','INR')` → `{rate, date, source}`. Calls `https://api.frankfurter.dev/v2/rates?base=USD&quotes=INR` (returns `[{date, base, quote, rate}]`), caches per day in `fx_rates`, falls back to fixed rates in `config/fx.json` if offline. `describeRate()` gives "1 USD = 92.83 INR at the 6 Dec ECB/central-bank rate". No key. `FX_OFFLINE=1` forces the fallback.

## Langfuse tracing (`trace.ts`)
- **Does:** every `generateJSON`/`generateText` call becomes a generation trace (task, model, latency, tokens, cache hit, mode); `span(name, data)` records app steps such as guard decisions. A no-op without keys.
- **Get it:** https://cloud.langfuse.com → project → Settings → API keys. Env: `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`.
- **Free tier:** Hobby, 50k units/month. Needs Node ≥ 22 for `@langfuse/otel`.

## No-API helpers
- `ics.ts`: `buildIcs({title, start, durationMin, ...})` → `.ics` text (attach it with `sendEmail`).
- `walink.ts`: `waLink(text)` → `https://wa.me/?text=…`, opens WhatsApp on the viewer's phone.

## Scheduled jobs
Jobs live in `lib/app-jobs.ts` (`{id, title, description, scheduleHuman, cron, run}`); ship one example, `daily-digest`. `vercel.json` schedules `/api/cron/<job>` **once a day** (Hobby allows at most daily, with timing anywhere in the hour). The cron route requires `Authorization: Bearer $CRON_SECRET` and rejects everything when `CRON_SECRET` is unset. "Run now" (`POST /api/jobs/run`) is open in mock mode; once any channel is live it requires `DEMO_PASSCODE`.

## Red-team evals
`npm run eval:redteam` bundles the app's agent (`lib/agent.ts`) and runs promptfoo through `npx` (not a dependency; ~65 MB) against `evals/promptfoo/promptfooconfig.yaml`: 5 adversarial cases plus 1 benign control. It stores "Attacks blocked %" in `eval_results` (suite `template demo · red-team`). Mock mode mainly exercises the guard layer; set `AI_MODE=live` to test the model too. Needs Node ≥ 22.22 and network on first run.

# n8n — keys, where each one lives, and the contracts (batch l21)

Source: owner package v4.5, file 02 «مفاتيح وعقود ربط n8n». This page lists **names only**. Values never go into Git or into a hand-off file. They are set on the server (or inside n8n's own credentials) through a private channel.

## 1. Keys and where each one lives

| Variable / credential | Where | What it does |
|---|---|---|
| `N8N_AI_BASE_URL` | platform server env | Base of the AI workflow webhooks. The app calls `{N8N_AI_BASE_URL}/nzamy-ai/<tool>` (src/lib/ai/n8nClient.ts). |
| `NZAMY_AI_KEY` | platform server env + n8n credential «NZAMY AI · inbound» (Header Auth) | Sent by the app as `X-Nzamy-Key` on every call to n8n. Every n8n webhook checks it before any node runs. |
| `NZAMY_AI_CALLBACK_KEY` | platform server env + n8n credential «NZAMY AI · callback» | Sent by n8n as `X-Nzamy-Key` to **`/api/v1/ai/callback`** (the owner's file calls it `/api/v1/ai/n8n-callback`; the real route is `/api/v1/ai/callback`). It is a different secret from `NZAMY_AI_KEY`. |
| Gemini key used by n8n | n8n credentials only | Runs the drafter / assistant model nodes. It is separate from the platform's `GEMINI_API_KEY`. |
| `GEMINI_API_KEY` + `LAWYER_LICENCE_AI=on` | platform server env | «التحقق الآلي من الرخصة» (src/lib/lawyerSignup/providerConfig.ts). |
| `ZERNIO_API_KEY` + `ZERNIO_WHATSAPP_ACCOUNT_ID` | platform server env (+ n8n where a workflow sends) | WhatsApp templates, phase 1 only. |
| `N8N_WEBHOOK_BASE_URL` + `N8N_WEBHOOK_SECRET` | platform server env | Signed event webhooks from the app to n8n (n8n/README.md). |
| `N8N_API_KEY` | the operator's own machine only | Importing / updating workflows with `scripts/n8n-staging-import.mjs` (dry by default). Never on the platform server. |

**Red line:** the database's full-access key is **never** placed in n8n. Every read or write by n8n goes through a protected platform endpoint with limited rights (`/api/v1/ai/callback` today). `src/lib/ai/n8nNoServiceKey.test.ts` fails if such a key name appears anywhere under `n8n/`.

Rotate the n8n API / MCP tokens on the schedule the operator keeps (n8n → Settings → API / MCP).

## 2. Webhook contracts

| Path | Direction | Purpose | Payload (short) |
|---|---|---|---|
| `nzamy-ai/legal-drafter-v2` | platform → n8n | The Sayegh v2 drafter (staging branch). | `run_id`, `memo_type`, `prompts.<stage>`, `models`, `model_tier`, `deadline_at`, `on_stage_error` |
| `/api/v1/ai/callback` | n8n → platform | Each stage (`stage_done`) and the final result. | `run_id`, `stage`, `memo`, `structured`, `citations[]`, `usage`, … |
| `nzamy-ai/secretary` | platform → n8n | The smart assistant (deferred, track 2). | `message`, `allowed_tools[]`, `confirmed_action`, `live_context` |
| `nzamy-ops/lawyer30-day3-reminder` | platform cron → n8n | Day-3 WhatsApp for the free memo (opt-in only). Built by the memo builder; the n8n workflow is an operator step. | `user_id`, `name_two_part`, `phone`, `days_left`, `cta_url` |
| `nzamy-ops/verified-review-alert` | platform → n8n | A new verified review waits for approval. Built by the counter builder; the n8n workflow is an operator step. | `review_id`, `user_id`, `rating`, `role_badge`, `excerpt` |

## 3. «حالة الربط» in the admin settings

`/dashboard/admin/settings` → «حالة الربط» (super admin only), from `GET /api/v1/admin/integrations/status`:

- one green / red line per link, with the variable **names** each needs and which are missing (never a value, URL or host);
- the time the last AI job result came back (the newest succeeded `ai_runs` job);
- whether points are charged (`platform_settings.points_enforcement`);
- «فحص الاتصال الآن»: the n8n server's own `GET /healthz` on the origin of `N8N_AI_BASE_URL`. No workflow and no webhook of ours is called.

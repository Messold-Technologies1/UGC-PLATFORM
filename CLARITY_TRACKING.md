# Microsoft Clarity

Session replay and heatmaps via [Microsoft Clarity](https://clarity.microsoft.com/), using the official `@microsoft/clarity` npm SDK.

- **Loader** — `ClarityInit` in `client/components/clarity.tsx` calls `Clarity.init(projectId)` once on the client, mounted from `client/app/layout.tsx`.
- **User linkage** — `ClarityUserSync` (same file) calls `Clarity.identify(user.id, …, role)` whenever the signed-in user changes, so sessions group per user. Only the **opaque user id** is sent — never email or other PII. The role is also set as a Clarity tag.
- **Helpers** — `client/lib/clarity.ts` (`identifyClarityUser`, `CLARITY_MASK`).

It is **env-gated**: leave `NEXT_PUBLIC_CLARITY_PROJECT_ID` empty and the SDK never initializes — every Clarity call becomes a silent no-op, no code change needed.

## PII masking

On top of Clarity's dashboard masking mode, sensitive UI is force-masked in code via the `data-clarity-mask="true"` attribute (spread from the `CLARITY_MASK` constant). Masked surfaces:

| Surface | File |
|---|---|
| Chat message thread | `client/features/messages/components/messages-chat-thread.tsx` |
| Creator payout details | `client/features/account/components/creator-account/dashboard-payout-details.tsx` |
| Admin banking details | `client/features/admin/components/creator-banking-details-card.tsx` |
| Shipping address | `client/features/orders/components/brand-order-detail/order-shipping/shipping-address-card.tsx` |
| Creator profile phone/email | `client/features/account/components/creator-account/creator-account-profile-view.tsx` |

Add `{...CLARITY_MASK}` to any new element that renders user PII.

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLARITY_PROJECT_ID` | client, **build time** | Clarity project ID, 10 characters. Empty = Clarity disabled. |

**In production it comes from the repository secret of the same name**, which `deploy-client.yml` exports during the build. It is deliberately not in `client/.env.production`: this repo is public, and that file is committed.

That keeps the id out of the source. It does **not** make it secret — like every `NEXT_PUBLIC_` value it is compiled into the bundle and readable by anyone who views source on the site. A client-side analytics tag cannot be hidden from the client. Treat it as "not advertised", not as a credential.

For local development, put it in `client/.env.local` (gitignored).

### It is read at BUILD time, not at runtime

`next build` replaces `process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID` with a string literal inside the client bundle. Setting it on the host — in `/etc/gocollab/client.env`, in the pm2 config, or in the shell — has **no effect**: the browser runs a bundle that was compiled in CI, long before that file is read. `deploy-client.sh` says the same thing in a comment above its `source`.

Changing the id therefore needs a **rebuild and redeploy**, not a restart.

## Removal

Delete `client/components/clarity.tsx`, `client/lib/clarity.ts`, the two `<Clarity* />` mounts in `client/app/layout.tsx`, the `clarityProjectId` entry in `client/lib/env.ts`, and the `{...CLARITY_MASK}` attributes, then `npm remove @microsoft/clarity`.

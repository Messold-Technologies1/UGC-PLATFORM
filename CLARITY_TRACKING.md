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

Set in `client/.env.production`, which `deploy-client.yml` sources into the build. For local work use `client/.env.local` (gitignored).

### It is read at BUILD time, not at runtime

This one catches people on a self-hosted box. `next build` replaces
`process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID` with a string literal inside the
client bundle:

```js
clarityProjectId:"xxxxxxxxxx".trim()||""
```

`ClarityInit` runs in the browser, from that bundle. There is no `process.env`
lookup left for anything to answer, so putting the variable in
`/etc/gocollab/client.env`, in the pm2 config or in the instance's shell has
**no effect whatsoever**. `deploy-client.sh` says the same in a comment above
its `source` line.

The env file on the instance is for server-side values — `API_URL` and the
like, which survive the build as a real `process.env` read and are resolved
when the process starts.

Changing the Clarity id means a **rebuild and redeploy**, not a restart.

(One subtlety, in case it ever matters: a `NEXT_PUBLIC_` variable read from a
*server* component does keep a runtime lookup in the server build. That value
still never reaches the browser unless something passes it down as a prop, and
Clarity does not — it initialises client-side.)

### It is not a secret

The id is compiled into the bundle, so anyone who views source on the site can
read it. Keeping it out of this repo would not change that; a client-side
analytics tag is handed to the client by definition.

## Removal

Delete `client/components/clarity.tsx`, `client/lib/clarity.ts`, the two `<Clarity* />` mounts in `client/app/layout.tsx`, the `clarityProjectId` entry in `client/lib/env.ts`, and the `{...CLARITY_MASK}` attributes, then `npm remove @microsoft/clarity`.

# GoCollab mobile

Flutter client for the GoCollab platform. It talks to the **existing NestJS
API** in `../server` — no business logic is reimplemented in Dart. This app is
screens, state and a typed HTTP client.

Screens follow the `GoCollab mobile app` design canvas (28 boards at 393×852),
and colours and type come from the same design-system tokens the web client
uses, so the two stay in step.

## Running it

You need the API up first:

```bash
cd ../server && npm run start:dev
```

Then, from this directory:

```bash
flutter run --dart-define=GC_API_BASE_URL=http://10.0.2.2:3000/api
```

`10.0.2.2` is how an **Android emulator** reaches the host machine. Use
`http://localhost:3000/api` on an **iOS simulator**, and your machine's LAN
address (`http://192.168.x.x:3000/api`) on a **physical device**.

Add `--dart-define=GC_LOG_NETWORK=true` to log every request and response.
It is off by default so a release build cannot print session cookies.

## How auth works

The app signs in exactly the way the web client does, and needed **no server
change** to do it.

`JwtAuthGuard.extractToken` (`server/src/auth/guards/jwt-auth.guard.ts`) reads
the `accessToken` cookie first and falls back to an `Authorization: Bearer`
header. `POST /auth/refresh` reads the refresh token from the cookie alone. So
the app keeps a **persistent cookie jar** (`PersistCookieJar`, stored in the
app's private directory) and every one of the server's guarded routes works
untouched. `httpOnly` and `SameSite` are browser rules; a native HTTP client
is not bound by them.

`AuthInterceptor` retries a 401 once, after a single refresh, and collapses
concurrent refreshes into one — the server rotates the refresh token on every
call, so parallel refreshes would race and sign the user out.

If you later want bearer tokens instead (useful for sharing a session with a
native SDK), add a login route that returns the tokens in the body; the guard
already accepts them.

## Layout

```
lib/
  main.dart
  src/
    app.dart                  root widget; switches on auth state
    core/
      env.dart                --dart-define config
      network/
        api_client.dart       Dio + cookie jar + interceptors
        auth_interceptor.dart single-flight refresh and replay
        api_exception.dart    every failure, normalised for the UI
    theme/
      gc_colors.dart          GENERATED from the design tokens
      gc_typography.dart      GENERATED
      gc_spacing.dart         4pt grid and radii
      gc_theme.dart           tokens -> Material ThemeData
    features/
      auth/        login, session restore, role
      creators/    discovery list (GET /creators)
      orders/      every order, upload and chat endpoint, typed
      shell/       the signed-in frame and its tabs
design/gocollab.tokens.json   design-system export
tool/gen_tokens.mjs           tokens -> Dart
```

Each feature is `data/` (API), `domain/` (models), `application/`
(Riverpod controllers), `presentation/` (widgets).

## What is built, and what is not

Working end to end: sign in, session restore across restarts, single-flight
token refresh, sign out, and paginated creator discovery with pull-to-refresh
and infinite scroll.

`OrdersApi` has every order, delivery-upload and chat endpoint written down and
typed, but their screens are placeholders — each tab says which endpoint it
will read. The remaining 24 boards on the canvas are the work queue.

## Before shipping

Four things need server or platform work. None of them is a rewrite:

1. **Push notifications.** `server/src/push` is Web Push (VAPID) only, which
   does not reach iOS or Android. Add an FCM transport beside
   `web-push.transport.ts` plus a device-token table. This is the only genuinely
   new backend piece.
2. **Payments.** Use `razorpay_flutter` for checkout. The existing
   `POST /orders/checkout` and the Razorpay webhook stay as they are — the app
   never marks an order paid itself.
3. **Realtime.** `socket_io_client` is already a dependency. Get a handshake
   token from `GET /auth/ws-token` (`AuthApi.socketToken`) and pass it as
   `auth.token`.
4. **Fonts.** Satoshi and Figtree live in `client/app/fonts` as `.woff2`, which
   Flutter cannot load. Convert to `.otf`/`.ttf`, drop them in `assets/fonts/`,
   and declare them in `pubspec.yaml`. Until then the type scale is correct and
   only the letterforms differ.

## Commands

```bash
flutter analyze                  # clean
flutter test                     # widget tests, no server needed
dart run build_runner build      # after editing a model
node tool/gen_tokens.mjs         # after re-exporting design tokens
dart format lib test tool
```

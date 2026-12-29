# tool/

## `gen_tokens.mjs`

Turns `design/gocollab.tokens.json` into `lib/src/theme/gc_colors.dart` and
`gc_typography.dart`.

```bash
node tool/gen_tokens.mjs
```

The token file is exported from the GoCollab design system, which is itself
synced from `client/app/globals.css`. Re-export it, drop it in `design/`, and
re-run the script — never hand-edit the generated Dart.

Colours arrive as a mix of hex and CSS `oklch()`. Flutter has no `oklch`, so
the script converts through Oklab → linear sRGB → gamma-encoded sRGB, the same
path a browser takes. Spot-check: `oklch(0.637 0.237 25.33)` (`destructive`)
comes out `#FB2C36`, which is what Chrome renders.

## Generating the full API client

`lib/src/features/*/data/*_api.dart` is hand-written and covers auth, creator
discovery and orders. The server has ~330 endpoints across 41 controllers, and
it already publishes an OpenAPI document — so generate the rest rather than
typing it.

With the API running locally (Swagger is on whenever `NODE_ENV !== production`,
or set `SWAGGER_ENABLED=true`):

```bash
curl -s http://localhost:3000/docs-json > /tmp/gocollab-openapi.json
```

Then either:

```bash
dart pub global activate openapi_generator_cli
openapi-generator generate -i /tmp/gocollab-openapi.json -g dart-dio -o build/api
```

or add [`openapi_generator`](https://pub.dev/packages/openapi_generator) as a
`build_runner` builder so the client regenerates with the rest of the codegen.

Point the generated client at the same `Dio` instance `ApiClient` builds, so it
inherits the cookie jar and the refresh interceptor instead of holding its own
session.

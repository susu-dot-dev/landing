# susu-landing

The susu.dev frontend: a static, client-side React 19 + TypeScript SPA built with Rsbuild and Tailwind CSS v4. Auth and identity endpoints live in `../authsu`.

## Where to look

| If you are...                                              | Read                             |
| ---------------------------------------------------------- | -------------------------------- |
| Designing or changing any UI, layout, copy, or interaction | [docs/DESIGN.md](docs/DESIGN.md) |
| Understanding stack choices, routing, or styling setup     | [docs/stack.md](docs/stack.md)   |
| Looking up scripts, dev proxy, or CI jobs                  | [README.md](README.md)           |

**Always read [docs/DESIGN.md](docs/DESIGN.md) before designing or implementing any UI feature.**

## Commands

| Command              | Purpose                                                                             |
| -------------------- | ----------------------------------------------------------------------------------- |
| `pnpm dev:mock`      | Run locally with mocked `/api/*` (`dev/mockApi.ts`) for visual exploration          |
| `pnpm run lint`      | Biome lint, format, and import-order check (`pnpm run lint:fix` to auto-fix)        |
| `pnpm run typecheck` | TypeScript type check (`tsc --noEmit`)                                              |
| `pnpm run coverage`  | Run Rstest suite with Istanbul coverage (must stay at 100%)                         |
| `pnpm run check`     | Pre-commit gate: `lint`, `typecheck`, `coverage`                                    |
| `pnpm run ci`        | Full CI gate: `check` + production `build` (note: use `pnpm run ci`, not `pnpm ci`) |

## Key Conventions

- **Explore visually early**: Update `dev/mockApi.ts` as needed and preview UI changes in a live browser at both desktop and narrow viewports before hardening tests.
- **100% coverage**: `rstest.config.ts` enforces 100% statements, branches, functions, and lines across `src/` (excluding `src/index.tsx` and `src/env.d.ts`).
- **Injectable clients**: Modules in `src/lib/` never throw and accept an optional `fetchFn` for deterministic unit tests.
- **CORS CSRF header on backend calls**: Every non-`GET`/`HEAD` request to `authsu` (`POST`, `PATCH`, `PUT`, `DELETE`), even without a body (e.g. `.../begin`, `logout`, `DELETE`), must send `Content-Type: application/json` (and `Accept: application/json`). `authsu` enforces `Content-Type: application/json` on unsafe methods as its CSRF defence and answers `415 Unsupported Media Type` otherwise.
- **Palettes**: All profile and landing UI inherits CSS custom properties from `.landing-stage[data-palette]` (`sumi`, `twilight`, `nocturne`) — never hardcode light-only or dark-only colors.

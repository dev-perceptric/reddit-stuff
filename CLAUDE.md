# reddit-stuff

Read `docs/plan.md` first. "Rules it keeps" there is fixed: never add code that presses Reddit's Comment button, posts by itself, or gets around the reply limits.

- Next.js here is newer than your training: read `node_modules/next/dist/docs/` before using an API.
- A search is paid for when it's sent. Never resend one that may have gone through.
- Every server action goes through `act()` in `src/app/actions.ts`, which checks the sign-in.
- The look comes from Xcalibruh: flat ruled pages, serif titles, ink pills, square state marks, one main button per screen. Use `src/components/ui.tsx`.
- Changed anything in `extension/`? Raise the version in its `manifest.json` and `EXTENSION` in `src/lib/rules.ts`, so people are told to reload it.
- Words in the app are plain and short.
- Before pushing: `npm run lint && npm run typecheck && npm test && npm run build`.

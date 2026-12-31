# reddit-stuff

Finds Reddit threads where your product honestly fits, scores them, drafts a reply and puts it in the comment box. You press Comment.

## Start

You need Node 22.13 or newer, and Chrome.

```bash
npm install
npm run setup
```

`setup` prints your password and makes `.env.local`. Add your [Claude key](https://platform.claude.com/settings/keys) and your [DataForSEO API login](https://app.dataforseo.com/api-access) there, then:

```bash
npm run build && npm start
```

Open http://127.0.0.1:3000 and sign in. In **Setup**, add your product, press **Suggest places** and approve what fits. Then press **Search now** on Threads. After that it runs by itself every morning while the app is on.

## The extension

1. Open `chrome://extensions` and turn on Developer mode.
2. Choose **Load unpacked** and pick the `extension` folder.
3. Press its icon on a Reddit page and paste the token from the app's Settings.

## Update

```bash
git pull && npm install && npm run build && npm start
```

Then press the reload arrow on reddit-stuff in `chrome://extensions`.

## Cost

A Google search is about $0.0006, so 50 a day is about $0.90 a month. AI spend is shown in Settings and has a daily limit, $3 to start. `AI_MODEL` in `.env.local` picks a cheaper model.

## Work on it

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

The tests use stand-ins for DataForSEO and Claude, so they cost nothing. How it all works, and what happens when things go wrong: [docs/plan.md](docs/plan.md).

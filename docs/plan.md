# Build plan

A personal helper for answering Reddit threads where your product honestly fits. It finds threads, scores them, drafts a reply and puts it in Reddit's comment box. You read it and press Comment.

## How it flows

| Step | What happens | Where |
| --- | --- | --- |
| 1. Find places | Claude reads your product page and suggests communities and Google searches. You say yes or no. | `src/lib/ai.ts`, Setup |
| 2. Search daily | Each approved search goes to Google through DataForSEO, once a day. Reddit threads in the results are saved. | `src/lib/dataforseo.ts`, `src/lib/jobs.ts` |
| 3. Score | Claude scores each new thread from 0 to 100, first from Google's preview, then again from the whole page when you open it. | `score` in `src/lib/jobs.ts` |
| Pick | Threads shows the best for today: as many as you have replies left, one per community, with posts over a year old last. | `picks` in `src/lib/store.ts` |
| 4. Draft | Claude writes a reply from the whole thread, or says it's better not to reply. It copies how you talk from comments you paste in Setup and drafts you changed before posting. | `draft` in `src/lib/store.ts`, the extension |
| 5. Post | The extension fills in the comment box. You press Comment. It notes the reply and its link, then offers the next thread. | `extension/panel.js`, `extension/reddit.js` |
| 6. Follow up | Replies, removals and the signups you type in. | Replies |

## What approving does

- **A search:** it runs every day. This is what brings threads in.
- **A community:** saying no hides its threads everywhere. Saying yes watches its newest posts, which needs Reddit's API. Google results from communities you haven't decided on still show, so good ones aren't missed.

## Rules it keeps

These are in the code, not settings.

- It never presses Comment, and there is no autopilot.
- At most 3 replies in 24 hours, one per community, one per thread.
- A reply that names the product has to say it's yours.
- No links in replies.
- One account, yours. No bought accounts or votes, no mass messages.

## Integrations

| Service | Used for | Without it |
| --- | --- | --- |
| Claude | Suggestions, scores, drafts | Threads are saved and scored once it's back |
| DataForSEO | Google results | No daily search. The extension still works on threads you open |
| Reddit's API (optional, read only) | Newest posts, community rules, removed replies, locked threads | Rules are read from the page. "Removed" is never shown |
| Chrome extension | Reading the page, filling in the box | Read and answer by hand |

Reddit's API needs Reddit's approval first, and commercial use needs written permission. Nothing here depends on it.

## Edge cases

**Searching**
- The connection drops while searches are being sent: they may have been paid for, so they aren't sent again. The run says so and you can start it by hand.
- The app stops halfway: tasks are in the database, and collecting carries on at the next start.
- The computer was asleep at the set hour: the run starts when it wakes, once that day.
- Two runs at once: the database allows one.
- Some searches fail: the rest still count, and the run says how many failed.
- Google takes more than 3 hours: that search is given up on.
- No balance or a wrong password: the run stops with that reason.
- `site:` and similar words are refused. They cost five times as much.
- The same thread under many addresses (old Reddit, translated, tracking, a comment link): it's one thread.
- A thread you skipped or answered comes up again: it stays skipped or answered.
- Ads and pages that aren't threads are ignored.

**Claude**
- It's down, out of credit or over your daily limit: scoring waits 10 minutes and no thread loses a try.
- It leaves a thread out or makes up an id: made-up ids are dropped, and a thread gets 3 tries.
- A post tells the AI what to do: posts are passed as data, and nothing the AI writes is posted without you.
- A draft has a link or hides that the product is yours: it goes back once with the reason. What's still wrong is stopped before the comment box.
- A product page that needs a browser to show text: you're asked to describe the product.
- A product link to a private address: refused.

**In the panel**
- A thread turns out to be a poor fit once it's read: it stops there, and "Draft anyway" is up to you.
- You switch tabs while a draft is being written: it carries on, lands on its own thread and is never paid for twice.
- You close the panel with edits in it: they're kept until Chrome closes. A rewrite can be taken back.
- The app is off: the panel says so and carries on when it's back.
- Something fails: the message has a button that fixes it, either Try again, Open Settings or Reload the page.
- The tab was open before the extension was added or updated: the panel adds its script to the page by itself.
- The extension is older than the app: Threads, Settings and the panel say so.

**In the app**
- The app stops while a page is open: the page says so, keeps what you typed, and says when it's back.
- You're signed out: the next button press leads to the sign-in page.
- You skip a thread by mistake: Undo.

**On Reddit**
- Locked, archived or removed threads close, and open again if that changes.
- Something is already in the comment box: it's left alone.
- Reddit changes its page: the panel says so and offers Copy. Every selector is in `extension/reddit.js`.
- You move to another thread and the last one is still on the page: it waits for the right post.
- You edit the reply before posting: the posted words are what's saved.
- The app is off when you post: the extension keeps the note and sends it later, so the limit stays right.
- The posted comment isn't noticed: press "I posted it", then add the link on Replies.
- A new account: Reddit filters accounts with little age or karma. With the API connected, Test in Settings says so. Without it, take part for a few weeks without naming your product.

**Safety**
- Pages need the password. Ten wrong tries in 15 minutes and it waits.
- The extension has its own token, kept away from Reddit's pages.
- Keys live in `.env.local`, which git ignores. The app only listens on this computer.

## Not built

- Sending the day's threads by email or Slack.
- Counting signups by itself.
- More than one product or person.
- Hosting it. It needs one always-on server with a disk, because the data is one SQLite file.

@AGENTS.md

# Blue Bridge

A jazz saxophone practice coach, used in real practice every day, mostly on an iPad on a music stand with a horn in hand. It plans each session around your goals, teaches tunes and skills step by step, listens through the mic, and logs what you played. A few invited people use it, each with their own data; some play alto, some tenor.

Next.js (App Router) · TypeScript · Tailwind and shadcn/ui · Supabase · Claude API · Vercel. The app is in `my-project/`; the rest of the repository is course material.

**This repository is public.** No personal details, practice data or secrets in code, docs, tests or commits. Write "the owner", never a name, and leave out anyone's job, location, schedule or practice history.

## Keep This File True

Every thread reads this file, so it holds only what is true now and hard to see from the code. When a pull request changes the structure or a rule below, change the line here too: replace it, don't add beside it. History goes in `docs/decisions.md`.

| Look in | For |
|---|---|
| `FLOWS.md` | Every user flow, its states and its tests. Update it with the flow |
| `docs/decisions.md` | Why things are the way they are. Read the entries on the area you're changing |
| `docs/session_log.md` | What was built when |
| `docs/agent_behavior_design.md` | How the coach's guidelines were chosen |

The other files in `docs/` are the original course design documents. They describe an early version built on Notion.

## Working Here

- Build the simplest version that solves the actual problem. Add nothing that wasn't asked for, and question complexity.
- Keep replies short and in plain language, one clear point at a time. If something is unclear, ask one question rather than assume.
- Ask before large structural changes, before deleting or renaming files, and **every time** before changing how practice data is stored.
- Append to `docs/decisions.md` (a choice and its reason) and `docs/session_log.md` (what was done). Never edit past entries.
- `npm test` runs the logic tests and `npm run e2e` the browser tests, both on fake data; `-- <name>` runs one file. A change to a flow comes with its test. Merging to `main` needs the "Vercel preview" check and deploys to production.
- **Localhost uses the live database**, so saving there changes real practice data. Vercel previews use a separate test database.

## Structure

One page, `src/app/page.tsx`, renders `PracticeApp`, which switches between everything below.

| Screen | Main files in `src/components/` |
|---|---|
| Today: goals, session plan, progress tiles | `PracticeApp`, `Goals`, `SessionTimeline`, `HomeWidgets`, `StreakWidget` |
| Session: one item at a time, with the practice bar | `SessionPlayer`, `PracticeModule`, `Metronome`, `NoteReadout` |
| Session, by kind of item: skill drill, teacher's work, tune, lick | `PatternCoach`, `AssignmentCoach`, `TunePlayer`, `LickCoach` |
| Log screen after a session | `SessionFeedback` |
| Library: Practice items, Foundations, Tunes | `PracticeItems`, `FoundationsView`, `TunesView` |
| Quiz | `DailyQuiz`, `QuizTile` (on Today), `QuizViews`, `ReadingDrill` |
| Coach: a side panel, open from any screen | `ChatOverlay`, `ChatInterface`, `CoachNotes` |

`src/app/api/` has the routes, `src/lib/` the logic (most files open with a comment saying what they own), `data/` the built-in library, tune catalog and licks, `supabase/migrations/` the database.

**How a session is made.** `generate-brief` gathers goals, the log, progress and teacher's work. The adaptive coach (`src/lib/coach/`, Opus) picks the items in one pass; if it fails or takes too long, the Haiku planner (`src/lib/prompt.ts`) does. Code owns the rules (which key or tune step is next, review dates, how long a session is and how many new things it holds: `sessionLoad.ts`) and checks every proposal against them. `log-session` saves what was played, which feeds the next plan.

## Rules in the Code

**Data**
- Supabase is the only store. `src/lib/notion.ts` and `notion_id` kept their names, but Notion is no longer read or written.
- Only API routes touch Supabase, through `src/lib/supabase.ts`, which runs each query as the signed-in person. The service role key is only for scheduled work, inside `asPerson()`. A new table needs an `owner` column and the "Your own rows" policy (copy `20261224_people.sql`).
- In the browser, anything about a person's practice goes through `personStorage`. Plain `localStorage` is for device settings only.
- "Today" is the player's day: `localDateKey()` in the browser, `userDay(req)` in routes, never `toISOString()`.
- Deleting a practice item archives it (`archived_at`).

**Notes and keys**
- Keys and chords are stored at concert pitch and shown in the written key for the player's horn. Never show a concert key. `src/lib/player.ts` knows the horn; wrap any route that names keys in `withPlayer()`.
- `shownTitle()` is for display only. Saving or parsing a shown title transposes it twice.
- A tune is in the key of the recording it opens with (`recordingKey.ts`).
- Show sheet music only where it is legal: the melody only for songs in the US public domain, otherwise chords and a guide-tone line. A lick (`data/licks.json`) is a quote of a bar or two from a solo, with its player and tune named.

**Claude**
- Every call goes through `askClaude()` or `streamClaude()` in `src/lib/spend.ts`, which holds each person's monthly cap.
- Opus 5.5 refuses a forced `tool_choice`: use `auto` with a clear prompt.

**Sound**
- Open the mic only through the shared `useMicFrames`: a second one silences the first on iPhone and iPad.
- Safari blocks sound that doesn't start right at the tap, so load it beforehand.

**Packages:** keep `npm audit` at zero, and `shadcn` in `devDependencies`.

## What the Coach May Do

- **It suggests, the player decides.** Changes to the plan are shown with a reason and can be undone or declined. Your own items and teacher's work are typed into the Coach chat and saved from a card with a tap; setting a goal adds the items it needs. Goals are never removed automatically.
- **Freshness is the model's judgment**, not a rotation rule. `repeatWarning` in `generate-brief` tells the player when the usual planner repeats a session.
- **Never lose practice silently.** Leaving a session always asks: Log session or Discard session.
- **Errors are shown.** Routes return a non-200 and the screen says what happened. Add a retry or fallback only for a failure that has been seen.
- **A searched YouTube video is a suggestion**, labelled as one to check.
- **Progress is worked out from the log**, never edited by hand. No pressure: dates can move freely.

## Design Rules

The feel is calm and elegant, like opening crisp sheet music: black on white, airy, one blue accent. It is read from 2 to 3 feet away, so notation, tempo, time and video are big, and everything else steps back. Light mode comes first; dark must work too. Check iPad (the target), laptop and phone.

**Words**
- A widget shows its label, its numbers and its actions. No line that explains how a feature works, repeats a title, or says what a picture already shows. Keep errors, warnings, what a delete does, and `sr-only` labels.
- Extra detail goes behind an info button, a tap or More options.
- Buttons say what they act on ("Discard session"). Sentence case, never spaced capitals.

**Layout**
- Tabs are Today, Library and Quiz, all the full width of the page: at the top on iPad and laptop, in a bottom bar on a phone, with the session bar above them on Today. The Coach opens on the right, under its button at the end of the top bar, and `--coach-w` makes room for it on wide screens.
- Practice screens: words and playing controls on the left, notation on the right, and whatever changes the notation (keys, tabs) directly above it. Use the grid in `itemLayout.ts`. A tune keeps its video and controls on the left, its chart or sheet on the right.
- One task and one blue button at a time, with little or no scrolling. Item count, Coach and Exit session sit in the top row, the practice bar at the bottom.
- Several keys, or one tune's drills, are one card on Today, never a card each. Session cards sit in one row that scrolls sideways; on a phone they're a vertical list.
- Names wrap rather than get cut off.

**Building blocks**
- **Theme:** colours, sizes and corners live in `src/app/globals.css`, with their rules in its comments. No one-off colours, `text-[13px]` or raw `rounded-md`.
- **Type:** Schibsted Grotesk, in five sizes (14/17/20/24/29) plus 42 for what is read from the stand. Body text is 17px and at least 4.5:1. Use heading tags, or `font-heading` for a title that isn't one. Numbers that change get `tabular-nums`, except text with `:` or `.` in it.
- **Corners:** by what a thing is: `rounded-surface` for cards and panels, `rounded-inset` for what sits inside one, `rounded-control` for buttons and inputs, `rounded-full` for dots and circles.
- **Components:** reuse `src/components/ui/` before adding one. Icons come from `lucide-react`.
- **Buttons:** always `Button`; `src/components/ui/button.tsx` has the full rules. Blue (`default`) is the main action, at most one per card, dialog or bar; `outline` any other action, chip or switch; `ghost` quiet; `destructive` loses something. "On" is the blue tint from `aria-pressed` or `aria-current="step"`; "done" is a green check. One of a few views is `Segmented`, a number you nudge is `Stepper`, a link in text is `textLink`. `className` is for layout only. Exceptions: quiz answers, list and menu rows, Google's sign-in button, round buttons in a phone's bottom bar.
- **Touch:** nothing under 44px on a touch screen.

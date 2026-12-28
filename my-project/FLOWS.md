# Flows

Every journey through Blue Bridge, start to finish, with the states that usually get skipped.
Each flow has end-to-end tests in `e2e/` (Playwright). When a flow changes, change it here and
in its test file in the same pull request.

**How the tests work.** Playwright opens a real browser and clicks through the app. Every `/api`
call the page makes is answered by a fake backend (`e2e/support/mockApi.ts`), so the tests never
read or write your real Notion, Supabase or Claude data, even on a Vercel preview that is wired to
them. Sign-in and the "no data without signing in" checks are the exception: they use the real
server, and only read. Every test also fails if the browser console shows a red error, or if the
page calls an API the fake backend doesn't know (so a new call can't slip in untested).

```
npm run e2e                                  # starts a local server and runs everything
npm run e2e -- today-plan                    # one flow
npm run e2e:ui                               # watch it click through, step by step
E2E_BASE_URL=https://… npm run e2e           # a deployment (also needs the E2E_… settings in e2e/support/test.ts)
```

Devices: every test runs on a desktop Chrome window; tests tagged `@mobile` also run on an iPad
Pro 11 (the target device) and an iPhone 13.

## Accounts

Everyone signs in with their own Google account, and only people on the invite list get in (the
`invites` table in Supabase). There is no sign-up form and no password to reset. Each person sees
only their own practice: every query runs as the signed-in person and the database checks the owner
of every row (`supabase/migrations/20261224_people.sql`). What the browser remembers (today's plan, a
session in progress, listens) is kept per person too.

## States checked for every flow

| State | What it means here |
|---|---|
| Happy | The journey works start to finish and saves what it should |
| Empty | No data yet: a brand-new Practice Log, no goals, no sessions |
| Loading | Something shows while a slow call (Claude, Notion) is under way |
| Error | The server fails (500) or the network drops; the page says what happened and how to go on |
| Bad input | Empty or wrong form input is stopped with a message, nothing is saved |
| Logged out | Opening the page or its API without signing in |
| Keyboard | Done with Tab, Enter, Space, Escape and shortcuts only |
| Mobile | iPad and phone size: nothing cut off, buttons named and big enough to tap |

---

## 1. Sign in and out · `e2e/auth.spec.ts`

Open the app → sign-in page → Sign in with Google → choose an account → the page you were going to.
The first time: Welcome asks for your name, saxophone (alto or tenor) and lesson day and time.
Account menu (top right) → change any of those and Save, practice days a week, dark mode, Log out.
Profile tests are in `e2e/profile.spec.ts`; the menu's own settings are in `e2e/navigation.spec.ts`.

A test can't sign in to Google, so tests marked "local" use a stand-in (`e2e/support/fakeSupabase.mjs`)
and are skipped on a deployment.

| State | Expected | Test |
|---|---|---|
| Happy | `/?view=tunes` while signed out → sign-in → back on Tunes, not Today | ✓ local |
| Not invited | "That Google account isn't on the invite list", and no data | ✓ local |
| Cancelled at Google | Back on sign-in with a message, still going to the same page after | ✓ local |
| First sign-in | Name, saxophone and lesson, then the app in that saxophone's written keys. No lessons is fine; no saxophone chosen is stopped | ✓ local |
| Another saxophone | Saving makes a new plan in the new saxophone's written keys, also on another device that still holds the old plan. A session already open stays. The menu says attached pictures aren't transposed | ✓ local |
| Changing your profile | Save appears once something changed. A new saxophone drops today's plan. Friends don't get Add from YouTube | ✓ local |
| Saving fails | The form keeps what you typed and says so | ✓ local |
| Practice days a week | Changes the week on Today at once and is remembered | ✓ |
| Two people, one device | After Log out, the next person gets their own plan and only their own data | ✓ local |
| Session about to run out | Renewed without signing in again | ✓ local |
| Before accounts | The owner's saved plan and settings in this browser carry over | ✓ local |
| Logged out / forged | A made-up session, or one signed with another key, counts as signed out | ✓ |
| Logged out: API | Every data API answers 401 without a session (reads and writes) | ✓ (11 routes) |
| Safety | `?next=https://other.site` or `//other.site` never sends you off the site after signing in | ✓ |
| Google's reply arrives twice (Safari) | If one copy signed you in, you get in; no error is shown | ✓ |
| Google's button | Follows Google's branding rules, with the logo loaded from Google | ✓ deployment |
| Keyboard | Tab reaches Sign in with Google | ✓ |

## 2. Today's plan · `e2e/today-plan.spec.ts`

Open the app → the plan builds itself (Claude) in the Session tile, under your goals → Edit to adjust minutes or remove items, or regenerate → it is
kept for the rest of the day, also after a refresh.

| State | Expected | Test |
|---|---|---|
| Happy | 3 items, total minutes; + and × change the total and count | ✓ |
| How much is new | At most 35 minutes and four new things, counted together: the tune's next step, one new drill key, two new keys of teacher's work (four keys a session), items you added. A day with a new lick stops at 30 minutes. The tune comes before teacher's work; the quiz's weak spot joins only when there's room | ✓ unit |
| Coach used up for the month | A friend past $10 gets a plan built without Claude, and a line saying when the coach is back | ✓ |
| Refresh | The edited plan comes back without calling Claude again | ✓ |
| Evening | When it's already tomorrow in UTC, the plan is still for today: the browser sends its time zone | ✓ |
| Regenerate | A fresh plan is asked for | ✓ |
| Layout | Goals above the session; its title, minutes and buttons on one line (stacked on a phone); Regenerate and Start session side by side, same height (Edit and Regenerate are icons) | ✓ |
| Time bar | One segment per item, as wide as its minutes, with the same gap between all of them and the same space above and below | ✓ |
| Many items | The cards stay in one row that scrolls sideways when they don't fit; on a phone they're a list, one under the other. After Edit, dragging a card's top edge or using the arrow keys reorders. The recap's cards do the same | ✓ (recap not tested) |
| Check: something missing | An item that needs sheet music, a video or a recording and has none is listed above the cards, with a way to add it; Start still works | ✓ |
| Check: on the card | Only a card that's missing something has an icon for it | ✓ |
| Cards | Each shows what to play, for which tune and how long, under a bar of its own width (beside it on a phone) in the colour of its part; "New" marks what you've never played. A tap opens why it's there, its rating and when you last played it | ✓ |
| A tune's drills | Side by side in the plan (scale, major II–V–I, minor II–V–I, guide tones) and on one card, listed with commas and their minutes added up; still played and logged one by one | ✓ |
| Edit | One icon button brings the minutes, order and remove controls, on the same cards at the same size; a tune's drills change, move and go together. Done editing puts them away. Not offered while a session is in progress, which has its own copy of the plan | ✓ |
| Check: add sheet music | The image is saved on the item, the flag goes, and the session shows it; a failed upload says why | ✓ |
| Check: Not needed | The flag goes and stays gone after a refresh | ✓ |
| Loading | A count-in loader with what the coach is doing ("Your coach is reading your recent sessions…") and a placeholder (`aria-busy`); one Opus pass can take 10 to 20 seconds | ✓ |
| Error: server | "Couldn't build today's plan", the reason, and Try again, which works | ✓ |
| Error: network | Same message, not a blank tile | ✓ |
| Empty | New user: Streak "No sessions yet", Last session "Nothing logged yet.", goal slots to add | ✓ |
| Already practised today | Shows the recap, doesn't build a plan | ✓ |
| This week | Days practiced out of the days you mean to, and a bar per day that rises on load, over a 30 minute line; the chart fills the card. Tapping a bar shows what was played that day and fades the other days; the lesson day says so | ✓ |
| Streak | The streak in days, and this month as a calendar with today in blue. On a practiced day a sticker takes the date's place, with the date in a small badge: the cover of the tune with the most minutes, or a note when there was no tune. Tapping a sticker shows what was played that day. The first session logged today sticks today's sticker on while you watch | ✓ |
| Last session | As many items as fit the card's height (at least five), with their minutes, last played first; none is cut in half; an item played in many keys is one row with its minutes added up. No ratings, no total | ✓ |

**On a phone** (`e2e/session-bar.spec.ts`) the Session tile is a bar at the bottom of Today, above the tabs:
a capsule with the minutes, items and goal, and a round Start button. Tap the summary → a sheet with the whole plan
(the same content as the tile) → adjust, regenerate or start from there → close it to go back.

| State | Expected | Test |
|---|---|---|
| Happy | The bar stays at the bottom while you scroll; Start opens the first item | ✓ |
| Details | The sheet shows every item; changing minutes there updates the bar | ✓ |
| Loading | The bar says Planning… | ✓ |
| Something missing | The bar says what (No sheet music); the sheet has the way to add it | ✓ |
| Error | "Couldn't build today's plan" with Try again on the bar | ✓ |
| Half-done session | The bar says Item 2 of 3 and Resume | ✓ |
| Already practised today | "Nice work today" and the minutes; the sheet has the recap | ✓ |
| A goal's Practise now, with an edited plan | The sheet opens to ask before replacing it | ✓ |
| iPad and laptop | No bar, the tile as before | ✓ |

## 3. Practice session · `e2e/practice-session.spec.ts`

Start session → each item (timer, metronome, notation) → Done → rate items 1–5 if you like
(optional) → Log session → saved to Notion and the session history → straight back to Today, with a
"Session logged" message that goes by itself and the recap.

| State | Expected | Test |
|---|---|---|
| Happy | Every item logged once to both places, with its rating | ✓ |
| No rating | The rating is optional: Log session works without one, and the last rating is kept | ✓ |
| Timer and metronome | Big enough to read from the stand; the timer is a button between Back and Done, whose border empties as the item's time runs out, with the time left beside the icon; the line under the tempo shows each beat; a paused clock is grey; holding plus or minus keeps going; nothing runs off the screen or under the Coach | ✓ |
| Short timer | The question takes the place of the bottom bar, "Only 00:01 on the clock", with two choices: skip, or keep practicing | ✓ |
| Layout | Item number, Coach and Exit session on the top row, then the session strip. Wide: what to do and the controls for playing it on the left; the notes on the right, with whatever changes them (keys, tabs, Replace image) right above, on one screen. The top row stays in view when a long item scrolls. On a phone they stack: the notes come before the explanation, and the metronome and your note share a row | ✓ |
| Sheet music | Can be attached to a teacher's item or a song you added; one already there always shows, on every card that opens the same tune. On a wide screen a tall page is two halves side by side, with nothing to scroll | ✓ |
| Quiz weak spot | Shows the notes to play, with Hear it | ✓ |
| Coach | Opens from the top of the session, beside Exit session; the bottom bar holds only practice controls | ✓ |
| Error: one save fails | Says which part didn't save; Retry sends only that part (Notion is never written twice) | ✓ |
| Leaving mid-session | A pop-up asks: log what you've done, or discard. The clock waits while it's open, and closing it keeps you in the session. With under 30 seconds on every item it still asks, but Log session is off | ✓ |
| Refresh mid-session | Today offers "Resume · item 2 of 3", with Start over beside it | ✓ |
| A card holding several keys | Step through the keys on one card (tap a key). The log screen has the keys you stayed on for 10 seconds or more picked, to correct; each picked key is logged as its own play | ✓ |
| Keys you skipped | They come first next session, on scales, drills and teacher's work alike | ✓ unit |
| Keyboard | Start and move through items with Enter and Space | ✓ |
| Mobile | Start on iPad and phone; Done is on screen | ✓ |

### 3b. Scored runs in a session · `e2e/mic-scoring.spec.ts`

Score me → the mic is ready → a bar of count-in (4, 3, 2, 1) → the click carries on while you play → the mic scores the run. 9 of 10 notes in
time is clean. Teacher's work (and your own breakdowns) is scored key by key, like the pattern coach. In a
tune, Roots, Guide tones, Arpeggios and Other keys are scored; the recording is paused during a run, because the mic can't
tell it from your horn. Sing, Melody by ear, Over the recording, Improv and Review aren't scored: the app
doesn't have those notes.

| State | Expected | Test |
|---|---|---|
| Happy: teacher's work | A clean run is counted, a miss steps the tempo down, the next key starts fresh | ✓ |
| Happy: tune | A clean run of the roots counts on the part's tempo ladder | ✓ |
| Two days | A key clean at the target on an earlier day is done after a clean run today | ✓ |
| Error | A save that fails is kept on the device, and says so | ✓ |
| No mic | Says so; after the run it asks How did it go?, Clean or Missed | ✓ |
| While you play | 4, 3, 2, 1 on the beat, then the note heard and the sound as bars. Under them the bar you're playing, a box per note, with the next bar below it (never more than two): blue moves along with the click, green when heard, dashed when missed. Afterwards only the bars with a missed note stay, two at most | ✓ |
| Steady tempo | The clicks, the boxes and the notes' times share one clock. The metronome stops and its tempo is held until the run is over | ✓ |
| The mic got it wrong | After a miss, Count as clean takes it back. A clean run asks nothing | ✓ |
| What a drill shows | Its name in the key you're on, the tune, one line to play, the tempo and the buttons. Why it's in the plan and the keys learned are behind the info button | ✓ |
| One tempo | The metronome shows and clicks the drill's tempo; changing either changes both. No Notation tab beside the pattern coach | ✓ |

### 3c. The tune player in a session · `e2e/tune-player.spec.ts`

On the left, the video with one main button (Play bars 1–8), the speed, and Score me on the steps it can score. Which
recording, which bars, call and response and the clean count are behind More options. On the right, what you read: the
step as one task, and the chart. On a phone they stack: step, video, controls, chart.

| State | Expected | Test |
|---|---|---|
| What to press | The step says one thing to do and how. Only Play is blue; recording, bars and ways to practice wait behind More options | ✓ |
| Keeps playing | On every step the recording plays the whole part without stopping, then starts again | ✓ |
| Guided stages | Sing and Melody by ear go one short task at a time (listen, sing or find each half, then the whole part). Next pauses the video and sets the bars and speed; Mark step done comes at the last one | ✓ |
| Call and response | Off until you turn it on. The recording stops after each phrase (4 bars, or 2 on a slow tune), the last one in the loop too, and says when it's your turn | ✓ |
| Happy | Loop, play, pause, speed, another part, two bars from the chart and Score me all work from the player | ✓ |
| Sheet music | Switching tabs moves nothing and the recording keeps playing; the sheet (or Add sheet music) takes the chart's place, and a tap enlarges it. Phone: the sheet comes right under the tabs | ✓ |
| Sheet music, written by the app | A tune with no page attached opens a sheet in the recording's key, with its chords: the melody when the song is out of copyright, a guide-tone line and a Buy the melody link otherwise. The bar that's playing is marked; Use my own replaces it | ✓ |
| Melody from your own file | Where the transcriber runs (`transcriber/`, not the live site) and the recording's bars are known: Write out the melody takes your audio file and shows the chorus as notes. Fix notes: tap one, then a half step up or down, earlier, later, add, remove, undo. Saved as you go, per recording and chorus, so it's there after a refresh and on devices without the transcriber. Delete melody asks first, then the guide tones are back | ✓ |
| Error: writing out | Another recording's file is refused before anything is sent; a transcriber that isn't running says so. The sheet stays as it was | ✓ |
| Error: saved melodies | A save that fails says so, with Try again. If they can't be loaded, writing out waits, so a saved one is never replaced by accident | ✓ |
| Sizes | Every control is the same height, and no label is wider than its button | ✓ |
| Larger video | The video grows, and stays larger after a refresh | ✓ |
| Mobile | iPad: the video and its controls are left of the step and chart, with Play on screen from the start. Phone: it comes before the chart, and nothing runs off the side | ✓ |

### 3d. Warm-ups: notes and tuner · `e2e/tuner.spec.ts`

Every warm-up has its notes written out (`data/routine.json`), with Hear it. Start tuner → hold a note → its written name shows large, with a needle that leans left when you're flat and
right when you're sharp. Within 5 cents of A = 440 is in tune.

| State | Expected | Test |
|---|---|---|
| Happy | Names the written note; says how many cents flat or sharp, or In tune | ✓ |
| Quiet | "Play a note" until one is heard; metronome clicks are ignored | ✓ |
| Next time | Starts by itself on this device until you stop it | ✓ |
| In the practice bar | On every item: the note you're playing, with a marker left for flat, right for sharp, green in the middle for in tune. With no note it rests grey in the middle and says Mic off or Play a note. It stays on from item to item, and shares one switch and one mic with the large tuner | ✓ |
| No mic | Says so | ✓ |
| Notes | Whole notes, eighths and sixteenths as they're played, within low Bb to high F, so they fit alto and tenor. iPad and laptop: notes on the right, words, Hear it and the tuner on the left, on one screen. Phone: the notes first | ✓ |
| Which items | The large tuner: every warm-up, and long tones you added; nothing else | ✓ |

### 3e. Licks · `e2e/licks.spec.ts`

A session with a goal has a lick by a famous player, or one everybody knows: hear it, read it, play it back. A new one comes
before the goal's main item, in one key. That day has no separate fun ending. After that it closes
the next sessions, in the keys you've played, and after three sessions the next one comes.

| State | Expected | Test |
|---|---|---|
| Happy | The lick in its own rhythm, Hear it with Loop at the metronome's tempo, a link to find the recording, a drone to improvise over. Nothing is scored | ✓ |
| Keys | Today's keys sit above the notes, named by the lick's chord in the written key. The log has each key you stayed on | ✓ |
| A new lick | Once the last one has had three sessions. It takes the place of that day's new drill key, and waits while an item you added does, or until the goal's first drill is started | ✓ unit |
| The ending | None on the day a new lick comes, unless a tune is due for review. Otherwise the lick you're on, in the keys you've played; else the known one played longest ago; else "play something you know" | ✓ unit |
| A tune is due for review | The review takes the lick's place | ✓ unit |
| A lick that was removed | Says so | ✓ |
| Mobile | iPad: beside the words. Phone: a bar a line, and nothing runs off the side | ✓ |

## 4. Goals · `e2e/goals.spec.ts`

Today opens with goals, one strip of chips above the session: active goals in rank order share the width,
up to 320px each (cover, name, progress and count; today's focus is tinted), then Up next (quieter), then +.
Tap a chip to edit the goal; ⋮ has Practise now, Mark done, priority moves and Remove. A chip shows
its date only when it is due within a week or behind.

| State | Expected | Test |
|---|---|---|
| Happy | Active and Up next goals are chips; tapping one opens its goal sheet | ✓ |
| Menu | Practise now builds a plan around that goal; Mark done saves it | ✓ |
| Width | A single goal stays at most 320px wide, on any screen | ✓ |
| Add | + opens the goal picker; with three active goals there is no + | ✓ |
| Empty | One "Add a goal" button | ✓ |
| Done | Finished goals open from Done; All goals shows every name in full, on a phone too | ✓ |

Dragging a chip to reorder is **not yet tested end to end** (the rules are in `tests/goals.test.ts`).

## 5. Adding practice (Coach chat) · `e2e/adding-practice.spec.ts`

Everything is added through the Coach chat. Tell it what you're working on → a breakdown card
(notation, keys, steps) → pick **My own practice** or **From my teacher** → Save to my sessions.
Teacher's work becomes an assignment, listed under Library › Practice items (not on Today); your own becomes a practice
item, and the chat asks "Make it a goal too?".

| State | Expected | Test |
|---|---|---|
| Happy: teacher's work | Saved as an assignment and listed in Library › Practice items, not on Today | ✓ |
| Happy: own practice | Saved as a practice item with its breakdown, then the goal question | ✓ |
| It's unsure | The card's question has answers to tap, the last one is your own; the first keeps the card, any other reads it again | ✓ |
| Refresh | The card and what you changed stay; a saved card can't be saved again | ✓ |
| Whose is it | The card guesses from your words; you can switch before saving | ✓ |
| Error | The save error shows, the card stays, saving again works | ✓ |
| Teacher's work (Library) | Done marks it finished; Remove asks a second time | ✓ |
| Empty | The tile says to tell the Coach chat | ✓ |

## 6. Quiz · `e2e/quiz.spec.ts`

Today tile → answer all of today's questions in the tile, Next after each → Finish → the score → Try
again if you like. On the Quiz tab the same set runs as a page (tap, or keys 1–4 / A–D, Enter for
next), with misses to go over at the end. Practice by type is only on the Quiz tab.

| State | Expected | Test |
|---|---|---|
| Happy | Each answer shows if it was right, is saved once and adds a sticker; after the last one the tile shows the score | ✓ |
| Try again | The same set starts over in the tile. It's practice: only the first try is saved | ✓ |
| Listening | The answers are locked until you tap the speaker to hear it; then tap one of 12 piano keys, one name each. The same on the Quiz tab, for keys and the horn too | ✓ |
| Started earlier today | The tile carries on from there | ✓ |
| Done for today | The tile shows the score and Try again | ✓ |
| Quiz tab: layout | As wide as Today, on the same grid; a round is too, with the question and answers on the left and the notes or play button on the right when there's room | ✓ (width) |
| Practice by type | Pick 5 or 10 cards, then Start on Notation, Ear, Sequences or Mixed | ✓ |
| Quiz tab | A miss comes back at the end; number keys answer, Enter goes on, Escape closes | ✓ |
| Error | The tile and the Quiz page both say why the quiz didn't load | ✓ |

## 7. Practice items (Library) · `e2e/practice-items.spec.ts`

Library → Practice items → edit or delete an item (adding is in the Coach chat, flow 5).

| State | Expected | Test |
|---|---|---|
| No Add here | There is no Add item button | ✓ |
| Happy: edit | The change is sent for that item | ✓ |
| Delete | Asks first; Cancel keeps it, Delete removes it | ✓ |
| Bad input: no name | Clearing the name shows "Give the item a name", nothing saved | ✓ |
| Empty | "No practice items yet", and Pick a tune goes to Tunes | ✓ |
| Error | The reason shows instead of the table | ✓ |
| Keyboard | The edit dialog opens with Enter, the first field has focus, Escape closes | ✓ |

## 8. Tunes (Library) · `e2e/library.spec.ts`

Library → Tunes → search → open a tune → play a snippet with the button below its cover, set it as a goal.
The snippet is about 30 seconds from the start of the melody. Its video takes the cover's place while it plays.
The full tune player opens inside a session (Play along), not from here.

Fixed while writing these: opening a tune from its link (or refreshing on one) on a laptop left an
invisible layer over the page that blocked every click.

| State | Expected | Test |
|---|---|---|
| Happy | Search narrows the grid; a tune opens and Back closes it | ✓ |
| Link | `?view=tunes&tune=airegin` opens that tune | ✓ |
| Scroll | On iPad landscape and laptop the open tune stays in view while the grid scrolls | ✓ |
| Snippet | Play is below the cover: the album's recording plays from the melody, then the cover comes back; Stop, in the same place, ends it early | ✓ |
| Snippet: touch | Play and Stop work by tap on iPad and phone, and are 44 px tall | ✓ |
| Phone | Two large covers a row, nearly the full width of the page; in an opened tune the cover fills the sheet with Play still on screen | ✓ |
| Snippet: keyboard | Enter plays, Enter again stops; the focus stays on the button | ✓ |
| Snippet: error | A recording that won't play here is skipped for the next one; when none will, it says so. Any other YouTube error shows its number | ✓ |
| Snippet: Safari | The video is ready, silent, under the cover before Play, and the click itself starts it | ✓ |
| Snippet: blocked | When the browser won't let the video start by itself, a line says to press play on it; it still ends by itself | ✓ |
| No recordings | No Play button | ✓ |
| Artist | Every tile shows the artist under the title; search finds artists too | ✓ |
| Empty search | "No tunes match." | ✓ |
| Error | The built-in catalog still shows | ✓ |

## 9. Foundations (Library) · `e2e/library.spec.ts`

Library → Foundations → pick a concept → formula, chords, notes to play, ways to practise.
The menu has a section each for Scales, Chords, Progressions and Intervals.
Below 1024px the concept's name is a dropdown that opens the menu.

| State | Expected | Test |
|---|---|---|
| Happy | A concept opens beside the menu | ✓ |
| Sections | Each expands and collapses on its own; the open concept's section starts expanded | ✓ |
| Small screens | The concept's name opens the menu as a dropdown; picking a concept closes it | ✓ |
| Empty search | "Nothing matches." | ✓ |

## 10. Coach chat · `e2e/coach-chat.spec.ts`

Coach → type a question → the answer streams in (it can also add items, propose plan changes or
read a teacher's assignment).

| State | Expected | Test |
|---|---|---|
| Happy | The answer shows; the coach is sent today's plan | ✓ |
| Bad input: empty | Send is disabled | ✓ |
| Error: network | "Something went wrong. Try again." | ✓ |
| Error: server | Same, not an empty bubble | ✓ |
| Refresh, or starting a session | Today's conversation is still there, even an answer still arriving; it's kept per person on this device and starts fresh each day | ✓ |
| In a session | The coach is told the card on screen (and always your goals, quiz weak spots and weekly review) | ✓ |
| The coach asks something | Likely answers as buttons, the last one is "My own answer" | ✓ |
| A plan change | Applied, or "Not changed" with the reason | ✓ |
| Open / close | The Coach button says whether the panel is open | ✓ |
| Panel | Only the latest weekly review sits above the chat, by itself, and nothing when there is none; adaptive coaching is always on | ✓ |

Fixed while writing these: a server error from the chat left an empty bubble with no message.

## 11. Getting around · `e2e/navigation.spec.ts`

| State | Expected | Test |
|---|---|---|
| Tabs | Today, Library, Quiz change the screen and the address; Back and Forward follow | ✓ |
| Tabs on a phone | At the bottom of every screen, not in the top bar; the page's end scrolls clear of them | ✓ |
| Bookmark / refresh | A screen in the address opens again on refresh | ✓ |
| Unknown screen | `?view=nope` falls back to Today | ✓ |
| Dead link | An unknown page answers 404 | ✓ |
| Keyboard | Tab reaches the tabs; Enter switches | ✓ |
| Dark mode | The switch in the account menu changes it, and it stays after a refresh | ✓ |

## 12. Phone and iPad · `e2e/mobile.spec.ts` (tagged `@mobile`)

| State | Expected | Test |
|---|---|---|
| Names | Every top button has a name a screen reader can say | ✓ |
| Layout | Nothing on Today is wider than the screen | ✓ |
| Tap size | Start session and the tabs are at least 44 px tall on touch screens | ✓ |
| Session | A session starts and Done is on screen | ✓ |

Fixed while writing these: on a phone the Coach button had no name for screen readers (its word
is hidden at that size).

## Not covered yet

- Goals: dragging to reorder, and saving a new goal from the picker (flow 4).
- Tune player: real YouTube playback (the tests use a stand-in), and rating a step.
- Pattern coach Score me and "Play to answer". The scoring itself is unit-tested (`tests/onePass.test.ts`), and
  `e2e/support/horn.ts` can stand in for a horn. A real horn in a real room is only tested by hand.
- Weekly review: the scheduled run is unit-tested only; how it shows in
  the Coach panel, and not on Today, is in `e2e/weekly-review.spec.ts`.
- The adaptive coach's changes on the plan.
- Add from YouTube, sheet-music and recording uploads.
- Notation images have no text alternative yet: a screen reader hears "image" on a quiz card.

---

## Before each release: a 10-minute manual pass

Automated tests catch broken flows, not confusing ones. Before merging something you'll use
tonight, click through on the laptop and on the iPad (or the phone):

1. **Sign in** in a private window with Google, then sign out.
2. **Today**: does the plan make sense? Change a minute, remove an item, refresh.
3. **Session**: start it, play one item with the metronome and notation, exit halfway and pick
   "Log session". Can you read it from 2–3 ft with the horn in hand?
4. **Quiz**: do today's set with the keyboard only, then with touch on the iPad.
5. **Library**: open a tune, a Foundations concept and Practice items.
6. **Coach**: ask one real question, and add one thing to practise (save it, then delete it from Practice items).
7. **Dev tools open** (Console tab) the whole time: any red error is a bug, even if the page looks fine.
8. **Screen reader**: on the key screens (sign-in, Today, session, quiz) run ANDI
   (ssa.gov/accessibility/andi) or a quick VoiceOver / JAWS pass: every button says what it
   does, focus is visible, and errors are read out.
9. **Dark mode** once, on Today and in a session.

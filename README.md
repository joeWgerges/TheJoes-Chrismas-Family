<p align="center"><img src="docs/images/social.jpg" alt="The Joes Christmas - Teta Sweeter PARTY. Welcome Fady, We love you. Let's play together! No Fights Gracie and Queena Huh?" width="820"></p>

<p align="center">Welcome Fady, We love you. Let's play together! No Fights Gracie and Queena Huh?<br>The TV is the board, and everyone's phone is the controller.</p>

<p align="center">
  <a href="#the-games">The games</a> |
  <a href="#start-a-party">Start a party</a> |
  <a href="#put-it-online">Put it online</a> |
  <a href="#make-it-yours">Make it yours</a>
</p>

<p align="center"><img src="docs/images/play.webp" alt="Four games being played on a TV and phones: a reindeer race, a snowball fight, slicing presents and flicking snowballs" width="800"></p>

Open the big screen on a TV or laptop. People scan the code, type a name, and they are in. The phones install nothing, because everything runs in the browser.

Whoever you pick as admin starts the games from their own phone, and plays too. Points add up all night, until somebody wins Christmas.

## The games

Choose from 16 games. The admin can pick a mode on the TV or phone before pressing **Start**.

**[Christmas Whispers](HOW_TO_RUN.md#christmas-whispers)** (3–24 players) turns secret sentences into drawings and guesses. Watch each story unfold, tap once to pick the funniest one and save a PNG before leaving. You can also skip voting. [Browse 120 prompts](docs/christmas-whispers-prompts.md)

**[Save Santa!](HOW_TO_RUN.md#save-santa)** (2–24 players) gives everyone a repair request that only a teammate can complete. Keep the sleigh in the sky through three timed missions.

**[Bible Clue Race](HOW_TO_RUN.md#bible-clue-race)** (2–24 players) gives three clues about each of six people or places. Correct guesses score more when they come first or use fewer hints.

**One More Present** (2–24 players) starts everyone with 100 points per round. Keep them or risk them on the next present. Everyone who takes the risk shares the surprise. Once you’re safe, you can send reactions to the TV. [How to play](HOW_TO_RUN.md#one-more-present)

**Who Knows the Joes?** (2–24 players) gives each person two turns in the spotlight. Pick a secret answer on your phone while the family guesses. The TV reads the question and choices aloud with sound enabled, then reveals everyone’s picks after a countdown. [How to play](HOW_TO_RUN.md#who-knows-the-joes) · [Browse the 180 questions](docs/who-knows-the-joes.md)

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/race.jpg" alt="Kimos Race on the TV, with a phone that says Santa saw that"><br><b>Kimos Race</b> (2 or more)<br>Tap left, right, left, right. Freeze when Santa looks up, or you slide back.</td>
<td width="50%" valign="top"><img src="docs/images/snow.jpg" alt="Snowball Fight arena on the TV, with a phone as the controller"><br><b>Snowball Fight</b> (2 or more)<br>Drag to run and hold to throw, both at once. Three hits and you are out, and the storm keeps closing in.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/slice.jpg" alt="Present Slice scores on the TV, with presents being cut on a phone"><br><b>Present Slice</b> (2 or more)<br>Everyone gets the same presents at the same moment. Swipe through them and leave the coal alone.</td>
<td width="50%" valign="top"><img src="docs/images/flick.jpg" alt="Snowball Flick hills on the TV, with a snowball leaving a phone"><br><b>Snowball Flick</b> (2 or more)<br>Flick a snowball off your phone and it lands on the TV. Do not hit Santa.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/duel.jpg" alt="Quick Draw with Santa on the TV and on a phone"><br><b>Quick Draw</b> (2 or more)<br>A knockout tournament. Tap the moment Santa appears, and not at the decoys.</td>
<td width="50%" valign="top"><img src="docs/images/tug.jpg" alt="Tug of War rope on the TV, with a phone that says Perfect"><br><b>Tug of War</b> (4 or more)<br>Two teams, one rope. Pull on the beat. Mashing slows your team down.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/impostor.jpg" alt="Shanab clue order on the TV, with a phone that says You are the impostor"><br><b>Shanab</b> (3 or more)<br>Everyone knows the secret word except one person, who has to bluff.</td>
<td width="50%" valign="top"><img src="docs/images/wordle.jpg" alt="Wordle Race boards on the TV, with guesses on a phone"><br><b>Wordle Race</b> (2 or more)<br>Same word, own board, no clock. The first to solve it gets the most points.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/charades.jpg" alt="Reverse Charades on the TV, with a phone that says Santa stuck in a chimney"><br><b>Reverse Charades</b> (3 or more)<br>One person guesses. Everyone else acts out the word on their phone, together.</td>
<td width="50%" valign="top"><img src="docs/images/sketch.jpg" alt="Six drawings of a penguin DJ on the TV, with one being drawn on a phone"><br><b>Sketch-Off</b> (3 or more)<br>Everyone draws the same prompt. The drawings go up with no names, and you vote.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/trivia.jpg" alt="Christmas Bible Trivia progress on the TV, with a question on a phone"><br><b><a href="HOW_TO_RUN.md#bible-trivia">Bible Trivia</a></b> (2 or more)<br>Ten self-paced questions from the Christmas, Family, Funny Bible Facts or Kids deck. The Kids deck has three choices and a read-aloud button.</td>
<td width="50%" valign="top"><img src="docs/images/lobby.jpg" alt="The lobby with a QR code on the TV, and the list of games on the admin's phone"><br><b>The lobby</b><br>Scan the code to join. The scores and the next game live here.</td>
</tr>
</table>

The names in these pictures are made up. The screens are from real games, played by a script.

## Start a party

You need [Node](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/michaelshimeles/ugly-sweater-party.git
cd ugly-sweater-party
npm ci
npm start
```

On a Mac the big screen opens by itself, and next time you can double-click `Start Party.command` instead. On Windows or Linux, open http://localhost:4477/host.

Phones join through a temporary public link, so they do not need your Wi-Fi. That link comes from `cloudflared` (`brew install cloudflared` on a Mac), and its QR code takes about 15 seconds to appear. Without `cloudflared`, phones have to be on the same Wi-Fi as the computer.

- The game runs on this computer, so plug it in and leave the lid open. Closing the lid pauses the party.
- Press Ctrl+C or close the window to stop. The link changes each time you start, and scores reset.
- If phones cannot load the page, click "Not loading? Use the Wi-Fi code" on the big screen.

## Put it online

Host it and no computer has to stay on. Any host that runs Node and allows WebSockets will do. The start command is `npm start`.

| Variable | What it does |
|---|---|
| `PUBLIC_URL` | The address phones use, such as `https://party.example.com`. Railway and Render fill this in for you. |
| `HOST_KEY` | The password for the big screen. Set a stable private value in the hosting dashboard. If omitted, the fallback TV link changes on restart. |
| `PORT` | The port to listen on. The default is 4477. |
| `SCORE_STORE_URL` | Optional private Redis or Valkey address. The hosted party uses a separate Render Key Value instance in the same region. |
| `SCORE_STORE_SECRET` | Stable, randomly generated secret used only by the server to encrypt scores. Required when using the store. Keep this value separate from the TV invitation. |

Phones use the plain address. For the private TV link, append `/tv#key=` and the URL-encoded `HOST_KEY`. Keep that link with the host and share only the phone link with guests. Older `/host?key=` links still work.

On Render, use one Node web service, `npm ci --omit=dev` as the build command and `node server.js` as the start command. Render supplies the public address. Set `HOST_KEY` privately. For score recovery, configure the two score variables above before the first game. Keep external cache connections disabled. Deploy between games so a round is never interrupted.

Each server holds one party with 24 seats, and anyone who has the address can join. Share it only with guests. Keep one replica for live rounds and timers.

### Breaks and saved scores

The signed-in TV and joined phones synchronize their clocks with the server every three minutes. The TV requests a screen wake lock where supported. Close these pages when you finish playing to conserve [Render's free hours](https://render.com/docs/free). Without participants, the web service can sleep after 15 minutes. Its first load may take about a minute.

With the score store enabled, the TV says **Scores saved** once the store has acknowledged a save. Players, scores, statistics and admin choice return to the lobby on a server restart. No idle timeout clears this scoreboard. Only completed scoring events count. Drawings, answers and live round timers stay in the current process.

The free cache can also restart and lose its contents. The TV keeps a second encrypted copy in its browser. Open the private link in the same TV browser first if the cache ever loses data. The server accepts an intact TV copy only when the scoreboard is missing and the room is empty. A saved reset or removal takes priority over an old TV copy. Keep the same storage secret across deploys. Clearing browser data removes the fallback copy.

After a party, use **Crown the winner** and **Reset scores** to start over. Remove players from the TV if you also want to free their seats.

On Railway, name the service `party`, set `HOST_KEY`, link this folder to the project, and publish with `npm run deploy`. It waits for the lobby so it does not interrupt a game, then carries the players, scores and admin over. If a game is still going after 90 seconds, it publishes nothing. Plain `railway up` works too, but brings back whatever party was saved last, up to 12 hours old.

## Make it yours

Edit [`content.js`](content.js) and restart. It holds the secret words, Wordle answers, charades, drawing prompts and trivia questions.

Edit [`who-knows-the-joes.js`](who-knows-the-joes.js) for the family game. Keep a unique ID, one `{name}` in the question and four choices per card. The featured player decides the answer each time.

### Bible question sources

The four Bible Trivia decks have 350 questions. The Christmas collection in [content.js](content.js) has 150, [Family](bible-family.js) has 100, [Funny Bible Facts](bible-fun.js) has 40 and [Kids](bible-kids.js) has 60. The first answer in each card is correct. Phones shuffle the options. [Bible Clue Race](bible-clues.js) has 64 mysteries and 192 clues. Each hint has its own reference.

The [World English Bible](https://ebible.org/engwebp/) is the source for checking passages. The game uses paraphrases and Bible references, and the funny wrong options are invented. No network lookup is needed to play. To check verse ranges or review the text alongside the cards, extract the text file from the [verse-per-line edition](https://ebible.org/Scriptures/engwebp_vpl.zip) and run the optional check below.

```sh
node test/check-scripture.mjs /path/to/engwebp_vpl.txt --review
```

## How it works

The server is plain Node with one WebSocket library, and there is no build step. The screens use Preact. The art is drawn as knit stitches on a canvas and the sounds are synthesised, so the game loads no image or audio files.

| File | What is in it |
|---|---|
| `server.js` | Pages, sockets, QR codes and the public link |
| `game.js` | The party itself, including players, scores, admin, and the slower games |
| `score-store.js` | Encrypted score snapshots with ordered writes, retries and recovery |
| `joes.js`, `public/joes.js`, `public/joes.css` | Family questions, scoring, TV reveals and phone controls |
| `present.js`, `public/present-*` | One More Present rules, TV, phones and sound |
| `snow.js`, `duel.js`, `tug.js`, `slice.js`, `flick.js` | One fast game each |
| `whispers.js`, `whispers-prompts.js`, `public/whispers-*` | Story rotation, drawing, replay, votes and memory export |
| `rescue.js`, `public/rescue-*` | Santa’s missions, controls, squads and sleigh |
| `bible-games.js`, `public/bible.js`, `public/modes.js` | Scripture decks, hint race, kids read-aloud and mode selection |
| `public/host.js` | The big screen |
| `public/play.js` | The phones |
| `public/flight.js` | Motion and scoring that the server and both screens share |

## Checks

```sh
npm test        # rules and scoring
npm run e2e     # plays every game in real browsers, and needs Google Chrome
```

The browser checks save screenshots to `.artifacts/`. Run `sh test/all.sh whispers-browser rescue-browser bible-browser "crowd clues"` for the new games. Set `E2E_JOBS=1` to run one test server at a time. To run only some of them, name them: `sh test/all.sh "e2e flick" "crowd flick"`.

## Credits

`words5.txt` is the list of guesses Wordle Race accepts. It comes from the MIT-licensed `an-array-of-english-words` package. The fonts are Bowlby One and Familjen Grotesk, both under the SIL Open Font License. The tune is Jingle Bells, from 1857.

### Testing recovery

Run `npm test` with Node 24. To exercise a real crash, restart, empty cache and TV recovery, set `VALKEY_SERVER` to an absolute path to a local Valkey server executable. The integration test starts its own temporary server on loopback and never contacts the hosted store.

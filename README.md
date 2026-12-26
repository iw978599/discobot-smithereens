# Smithereens

Break a drum recording into pieces and put them back together as a new beat: https://iw978599.github.io/discobot-smithereens/

- **Open** a recording of your own, record something, or take one of three breaks played on Discobot's own drums. It finds
  the hits, the tempo and which are kicks, snares and hats. Each hit is a piece, with a crack on each side.
- **Smash** makes a new beat of the same pieces. Wildness says how much is thrown about. A kick stays at the front of the
  bar and snares stay where they hold it up.
- **By hand:** press a step, then the piece to put there. Each step can be backwards, rolled, tuned or quieter.
- **The recording's cracks** can be dragged, added and mended. If the tempo was heard wrong, type the right one.
- **Sound:** a new tempo keeps the pitch, because only the pieces move. Played feel keeps the drummer's timing or lets it go.
- **Take it away** as a loop (WAV), as the pieces (a zip of WAVs), or as a
  [Discobot](https://iw978599.github.io/discobot/) project: each sound on a drum row with its steps, ready to change.
  Squash and Played feel stay behind, as Discobot's drums have neither; swing, tempo, rolls and loudness go along.

Nothing opened or recorded leaves the browser. A recording may be up to a minute; the last one is kept in this browser.

## How it works

| Where | What |
|---|---|
| `src/cut/listen.ts` | Where the hits are (how fast every frequency gets louder), how fast it goes, and what each hit is |
| `src/cut/beat.ts` | What a beat is, and smashing one |
| `src/cut/render.ts` | One plain function that makes the whole loop; what is saved is what was heard |
| `src/cut/demos.ts` | The three breaks, played by Discobot's drum engine |
| `src/project.ts` | The Discobot project |
| `src/main.ts`, `src/engine.ts` | The page, and playing |

The tests know when every drum in the three breaks was struck, and hold the listening to it. They also check that a beat
left as it was played is the recording, and that Discobot's own checks accept the project.

Discobot is a submodule: clone with `--recurse-submodules`. Node 22 or later. `npm ci`, `npm run dev`, `npm run typecheck`,
`npm test`; `npm run test:browser` runs Playwright. Pushing to `main` publishes once the checks pass. GPL-3.0. The typefaces
are Truculenta and Rethink Sans (SIL Open Font License). The recorded drums are Karoryfer Samples and the Versilian
Community Sample Library, given away under CC0.

<!--
  A room full of people talking at once. Every line is written by a language
  model and spoken by a speech model, both running in this tab. party.ts has the
  party, crew.ts the workers and the sound, and picture/ the page of text.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { Place } from "./cocktail-party/acoustics";
  import { LiveCrew } from "./cocktail-party/crew";
  import { guestList } from "./cocktail-party/guests";
  import { findAdapter } from "./cocktail-party/lfm2/device";
  import { WEIGHTS_BYTES } from "./cocktail-party/lfm2/source";
  import { type Caption, Party, type Remark } from "./cocktail-party/party";
  import { readInks } from "./cocktail-party/picture/inks";
  import { portray, roomFor } from "./cocktail-party/picture/portrait";
  import { makePress, type Press } from "./cocktail-party/picture/press";
  import { CELL_ASPECT, makeSheet, SCALE, type Sheet } from "./cocktail-party/picture/sheet";
  import { makeTypewriter } from "./cocktail-party/picture/typewriter";
  import { rehearse } from "./cocktail-party/rehearsal";
  import type { Telling } from "./cocktail-party/rumours";
  import { cleanName, cleanRumour, listNames } from "./cocktail-party/talk";
  import { VOICE_NAMES, type VoiceName, VOICES } from "./cocktail-party/voices/voices";

  // Letters are sized to put about this many across the stage.
  const COLUMNS = 150;
  const LETTER_PX = { least: 6.4, most: 15 };
  const FRAME_MS = 1000 / 30;
  // With reduced motion the picture is a series of stills.
  const STILL_MS = 1600;
  const HOLD_MS = 280;
  const STEP_METRES = 0.45;
  const IDLE_MS = 3500;
  const KEEPSAKES = 6;
  const megabytes = (bytes: number) => Math.round(bytes / 1e6);

  type Writer =
    | { kind: "none" }
    | { kind: "coming"; bytes: number }
    | { kind: "here" }
    | { kind: "lost"; message: string };

  let where = $state<"outside" | "inside">("outside");
  let failure = $state("");
  let name = $state("");
  let improvise = $state(true);
  let canImprovise = $state(true);
  let smallDevice = $state(false);
  let gossip = $state("");
  let news = $state("");

  let voiceBytes = $state(0);
  let writer: Writer = $state({ kind: "none" });
  let captions: Caption[] = $state([]);
  let tellings: Telling[] = $state([]);
  let remarks: Remark[] = $state([]);
  let crowd = $state(20);
  let fullHouse = $state(30);
  let figures = $state({ guests: 0, talking: 0, noise: 0, scenes: 0, pass: 0, speed: 0 });
  let leaningIn = $state(false);
  let wandering = $state(true);
  let music = $state(true);
  let hushed = $state(false);
  let fullscreen = $state(false);
  let idle = $state(false);

  let figure: HTMLElement;
  let stage: HTMLElement;
  let canvas: HTMLCanvasElement;
  let tale: HTMLElement | undefined = $state();
  let wayIn: HTMLButtonElement | undefined = $state();

  let press: Press | null = null;
  let sheet: Sheet = makeSheet(1, 1);
  let letterPx = LETTER_PX.least;
  let party: Party | undefined;
  let crew: LiveCrew | undefined;
  let speech = { seconds: 0, took: 0 };
  let onScreen = false;
  let request = 0;
  let lastFrame = 0;
  let lastDrawn = 0;
  let wakeLock: WakeLockSentinel | undefined;
  let still = false;

  const voices = $derived<readonly VoiceName[]>(
    smallDevice ? VOICE_NAMES.slice(0, 5) : VOICE_NAMES,
  );
  const voicesTotal = $derived(voices.reduce((sum, voice) => sum + VOICES[voice], 0));
  const guestsComing = $derived(where === "inside" && voiceBytes < voicesTotal);

  /** As many as the room has space for, if there are that many people. */
  const mostGuests = ({ fullHouse: space }: Party) => Math.min(space, guestList(voices).length);

  // ---- The picture ----

  function fit() {
    const { clientWidth, clientHeight } = stage;
    if (!clientWidth || !clientHeight) return;
    const ratio = devicePixelRatio;
    const wanted = Math.min(LETTER_PX.most, Math.max(LETTER_PX.least, clientWidth / COLUMNS));
    const cellWidth = Math.max(1, Math.round(wanted * ratio));
    const cellHeight = Math.round(cellWidth * CELL_ASPECT);
    const cols = Math.floor((clientWidth * ratio) / cellWidth);
    const rows = Math.floor((clientHeight * ratio) / cellHeight);
    letterPx = cellWidth / ratio;
    canvas.style.inlineSize = `${(cols * cellWidth) / ratio}px`;
    canvas.style.blockSize = `${(rows * cellHeight) / ratio}px`;
    if (sheet.cols === cols && sheet.rows === rows && canvas.width === cols * cellWidth) return;
    sheet = makeSheet(cols, rows);
    press?.resize(cols, rows, cellWidth, cellHeight);
    if (where === "inside") {
      if (party) {
        party.resize(roomFor(cols, rows));
        fullHouse = mostGuests(party);
        crowd = Math.min(crowd, fullHouse);
        party.setCrowd(crowd);
      }
      draw();
    } else {
      // Once the window has stopped changing size.
      clearTimeout(posing);
      posing = setTimeout(() => void pose(), party ? 150 : 0);
    }
  }

  /** The door's picture: a moment from a party that isn't happening. */
  async function pose() {
    const room = roomFor(sheet.cols, sheet.rows);
    const pretend = await rehearse(room);
    if (where !== "outside") return;
    party = pretend;
    fullHouse = mostGuests(pretend);
    crowd = Math.round(fullHouse * 0.85);
    draw();
  }

  function draw() {
    if (!party || !press) return;
    portray(party, sheet, where === "inside");
    press.print(sheet);
  }

  function frame(now: number) {
    request = requestAnimationFrame(frame);
    if (now - lastFrame < FRAME_MS - 2) return;
    party?.frame(Math.min(1, (now - lastFrame) / 1000));
    lastFrame = now;
    if (still && now - lastDrawn < STILL_MS) return;
    lastDrawn = now;
    draw();
  }

  function sync() {
    const run = where === "inside" && onScreen && !document.hidden;
    if (run && !request) {
      lastFrame = performance.now();
      request = requestAnimationFrame(frame);
    } else if (!run && request) {
      cancelAnimationFrame(request);
      request = 0;
    }
    // Phones stop the sound while they're doing something else.
    if (!document.hidden && crew?.sound.context.state !== "running") {
      void crew?.sound.context.resume();
    }
  }

  // ---- Going in and going home ----

  function goIn(event: SubmitEvent) {
    event.preventDefault();
    failure = "";
    remarks = [];
    voiceBytes = 0;
    speech = { seconds: 0, took: 0 };
    const present: VoiceName[] = [];
    crew = new LiveCrew(voices, {
      voiceBytes: (count) => (voiceBytes += count),
      voiceReady(voice) {
        present.push(voice);
        party?.invite(guestList(voices.filter((v) => present.includes(v))));
      },
      voicesFailed(message) {
        if (present.length > 0) return;
        void goHome();
        failure = `Nobody could get in (${message}). Check your connection and try again.`;
      },
      writerBytes(count) {
        if (writer.kind === "coming") writer.bytes += count;
      },
      writerReady() {
        writer = { kind: "here" };
        news = "The language model is here, and the guests are making it up as they go.";
      },
      writerFailed(message) {
        writer = { kind: "lost", message };
        party?.writerLost();
      },
      wrote: (lines, done) => party?.receive(lines, done),
      tick: update,
      spoke(seconds, took) {
        speech.seconds += seconds;
        speech.took += took;
      },
      pace: (scenes, pass) => Object.assign(figures, { scenes, pass }),
    });
    const room = roomFor(sheet.cols, sheet.rows);
    party = new Party(crew, room);
    name = cleanName(name);
    party.setName(name);
    party.setCrowd(crowd);
    if (improvise && canImprovise) {
      writer = { kind: "coming", bytes: 0 };
      crew.hireWriter(smallDevice ? 8 : 16);
    }
    if (music) void crew.sound.playMusic({ x: 0.7, y: 0.5 });
    where = "inside";
    sync();
    void tick().then(() => stage.focus({ preventScroll: true }));
  }

  async function goHome() {
    party?.end();
    remarks = party?.remarks.slice(-KEEPSAKES) ?? [];
    const leaving = crew;
    crew = undefined;
    where = "outside";
    writer = { kind: "none" };
    leaningIn = false;
    wandering = true;
    hushed = false;
    captions = [];
    tellings = [];
    news = "You've gone home.";
    sync();
    if (fullscreen) leaveFullscreen();
    void pose();
    void tick().then(() => wayIn?.focus());
    await leaving?.dismiss();
  }

  /** What the page shows, ten times a second. */
  function update() {
    if (!party || where !== "inside") return;
    party.tick();
    const { people } = party.floor;
    figures.guests = people.length;
    figures.talking = people.filter(({ talk }) => talk).length;
    figures.noise = Math.round(party.noise);
    figures.speed = speech.took > 0 ? Math.round((speech.seconds * 1000) / speech.took) : 0;
    captions = party.captions.map((caption) => ({ ...caption, words: [...caption.words] }));
    hushed = party.hushed;
    wandering = party.wandering;
    if (tellings.length === party.rumour.tellings.length) return;
    tellings = [...party.rumour.tellings];
    void tick().then(() => tale?.scrollTo({ top: tale.scrollHeight }));
  }

  // ---- What you can do there ----

  function whisper(event: SubmitEvent) {
    event.preventDefault();
    const text = cleanRumour(gossip);
    if (!party || !text) return;
    const first = party.startRumour(text);
    if (!first) return;
    news = `You told ${first.guest.name}.`;
    gossip = "";
    tellings = [];
  }

  function leanIn(on: boolean) {
    if (!party) return;
    leaningIn = on;
    party.leaningIn = on;
  }

  function toggleWandering() {
    if (party) party.wandering = !party.wandering;
    wandering = party?.wandering ?? false;
  }

  function toggleMusic() {
    music = !music;
    if (music) void crew?.sound.playMusic({ x: 0.7, y: 0.5 });
    else crew?.sound.stopMusic();
  }

  let holding: ReturnType<typeof setTimeout> | undefined;

  function pointed({ clientX, clientY }: PointerEvent): Place {
    const { left, top } = canvas.getBoundingClientRect();
    const metre = letterPx * SCALE.cellsPerMetre;
    return { x: (clientX - left) / metre, y: (clientY - top) / metre };
  }

  /** A tap walks you over. Holding on leans in as well. */
  function grab(event: PointerEvent) {
    if (where !== "inside" || event.button !== 0) return;
    stage.setPointerCapture(event.pointerId);
    party?.walkTo(pointed(event));
    clearTimeout(holding);
    holding = setTimeout(leanIn, HOLD_MS, true);
  }

  function drag(event: PointerEvent) {
    if (stage.hasPointerCapture(event.pointerId)) party?.walkTo(pointed(event));
  }

  function release() {
    clearTimeout(holding);
    if (holding !== undefined && leaningIn) leanIn(false);
    holding = undefined;
  }

  const STEPS: Record<string, Place> = {
    ArrowLeft: { x: -STEP_METRES, y: 0 },
    ArrowRight: { x: STEP_METRES, y: 0 },
    ArrowUp: { x: 0, y: -STEP_METRES },
    ArrowDown: { x: 0, y: STEP_METRES },
  };

  function keydown(event: KeyboardEvent) {
    if (where !== "inside" || !party) return;
    const step = STEPS[event.key];
    if (step) party.walkTo({ x: party.you.goal.x + step.x, y: party.you.goal.y + step.y });
    else if (event.key === " ") leanIn(true);
    else return;
    event.preventDefault();
  }

  function keyup(event: KeyboardEvent) {
    if (event.key === " ") leanIn(false);
  }

  // ---- Full screen ----

  async function toggleFullscreen() {
    if (fullscreen) return leaveFullscreen();
    fullscreen = true;
    // iPhones have no full screen for a page's elements, so it's only as big
    // as the window there.
    await figure.requestFullscreen?.().catch(() => {});
    stirred();
    await stayAwake();
  }

  /** Browsers let the screen sleep again whenever the page is hidden. */
  async function stayAwake() {
    if (!fullscreen || document.hidden) return;
    const lock = await navigator.wakeLock?.request("screen").catch(() => undefined);
    if (fullscreen) wakeLock = lock;
    else void lock?.release();
  }

  function leaveFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    fullscreen = false;
    idle = false;
    void wakeLock?.release();
    wakeLock = undefined;
  }

  let settling: ReturnType<typeof setTimeout> | undefined;
  let posing: ReturnType<typeof setTimeout> | undefined;

  /** The controls come back when you move, and go away when you don't. */
  function stirred() {
    idle = false;
    clearTimeout(settling);
    if (fullscreen) settling = setTimeout(() => (idle = fullscreen), IDLE_MS);
  }

  function measureWindow() {
    figure.style.setProperty("--window", `${document.documentElement.clientWidth}px`);
  }

  onMount(() => {
    measureWindow();
    addEventListener("resize", measureWindow);
    const coarse = matchMedia("(pointer: coarse)").matches;
    const { connection, deviceMemory = 8 } = navigator as {
      connection?: { saveData?: boolean };
      deviceMemory?: number;
    };
    // Each voice takes up about 60 MB while it's in use.
    smallDevice = (coarse && Math.min(screen.width, screen.height) < 700) || deviceMemory <= 4;
    const saveData = connection?.saveData ?? false;
    // Nobody wants the language model on their phone bill by surprise.
    improvise = !smallDevice && !saveData;
    void findAdapter().then((adapter) => (canImprovise = adapter !== undefined));

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const settle = () => (still = reduced.matches);
    settle();
    reduced.addEventListener("change", settle);
    const show = () => {
      sync();
      void stayAwake();
    };
    document.addEventListener("visibilitychange", show);
    const change = () => {
      if (!document.fullscreenElement && fullscreen) leaveFullscreen();
    };
    document.addEventListener("fullscreenchange", change);
    const escape = ({ key }: KeyboardEvent) => {
      if (key === "Escape" && fullscreen) leaveFullscreen();
    };
    document.addEventListener("keydown", escape);
    for (const type of ["pointermove", "pointerdown", "keydown", "focusin"]) {
      figure.addEventListener(type, stirred);
    }

    const fontFamily = getComputedStyle(canvas).fontFamily;
    const sizes = new ResizeObserver(fit);
    const sight = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    // The letters are drawn from the page's own mono, so it has to be here.
    const weights = [300, 500, 800].map((weight) =>
      document.fonts.load(`${weight} 16px ${fontFamily}`),
    );
    void Promise.allSettled(weights).then(() => {
      if (!canvas) return;
      sizes.observe(stage);
      sight.observe(stage);
      const options = { fontFamily, ...readInks(stage) };
      press = makePress(canvas, options) ?? makeTypewriter(canvas, options);
    });

    return () => {
      party?.end();
      void crew?.dismiss();
      cancelAnimationFrame(request);
      removeEventListener("resize", measureWindow);
      clearTimeout(holding);
      clearTimeout(settling);
      clearTimeout(posing);
      sizes.disconnect();
      sight.disconnect();
      press?.destroy();
      reduced.removeEventListener("change", settle);
      document.removeEventListener("visibilitychange", show);
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", escape);
    };
  });
</script>

<figure
  class="party"
  class:fullscreen
  class:idle
  aria-label="Cocktail party"
  data-pagefind-ignore
  bind:this={figure}
>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="stage"
    role={where === "inside" ? "application" : "presentation"}
    aria-label={where === "inside" ? "The room" : undefined}
    aria-describedby={where === "inside" ? "party-help" : undefined}
    tabindex={where === "inside" ? 0 : -1}
    bind:this={stage}
    onpointerdown={grab}
    onpointermove={drag}
    onpointerup={release}
    onpointercancel={release}
    onkeydown={keydown}
    onkeyup={keyup}
    oncontextmenu={(event) => where === "inside" && event.preventDefault()}
  >
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
    {#if where === "outside"}
      <div class="frame doorway">
        <form class="door" onsubmit={goIn}>
          <div class="tag">
            <label for="party-name">Hello, my name is</label>
            <input
              id="party-name"
              type="text"
              bind:value={name}
              maxlength="20"
              autocomplete="given-name"
              spellcheck="false"
              aria-describedby="party-name-hint"
            />
          </div>
          <p id="party-name-hint">
            You don't have to say, but if you do, somebody will bring you up. It doesn't leave this
            page.
          </p>
          <label class="choice">
            <input
              type="checkbox"
              bind:checked={() => improvise && canImprovise, (on) => (improvise = on)}
              disabled={!canImprovise}
            />
            <span>
              {#if canImprovise}
                Let them make it up as they go. Needs a language model, a
                {megabytes(WEIGHTS_BYTES)} MB download.
              {:else}
                This browser can't run a language model, so they'll stick to a script.
              {/if}
            </span>
          </label>
          <button type="submit" class="go" bind:this={wayIn}>Go in</button>
          <p class="cost">{megabytes(voicesTotal)} MB of voices to begin with. Headphones help.</p>
          {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
        </form>
      </div>
    {/if}
  </div>

  {#if where === "inside"}
    <div class="below">
      <div class="frame heard">
        <section aria-labelledby="party-captions">
          <h2 id="party-captions">What you can make out</h2>
          <!-- Too quick to announce, so it's there to be read, not read out. -->
          <div class="captions" role="log" aria-live="off">
            {#each captions as { id, name: speaker, words } (id)}
              <p>
                <b>{speaker}</b>
                {#each words as { text, clear, marked }, i (i)}
                  {" "}{#if clear}
                    <span class:marked>{text}</span>
                  {:else}
                    <span class="lost" aria-label="inaudible">
                      {"·".repeat(Math.max(2, text.length))}
                    </span>
                  {/if}
                {/each}
              </p>
            {:else}
              <p class="quiet">
                {guestsComing ? "People are still arriving." : "Walk up to somebody."}
              </p>
            {/each}
          </div>
        </section>
        <section aria-labelledby="party-rumour">
          <h2 id="party-rumour">The rumour so far</h2>
          <ol class="tale" bind:this={tale}>
            {#each tellings as { by, to, text }, i (i)}
              <li><b>{by}</b> told {listNames(to)}: {text}.</li>
            {:else}
              <li class="quiet">Nobody has heard anything. Yet.</li>
            {/each}
          </ol>
          <form class="whisper" onsubmit={whisper}>
            <label for="party-gossip">Start a better one</label>
            <input
              id="party-gossip"
              type="text"
              bind:value={gossip}
              maxlength="120"
              autocomplete="off"
              placeholder="the host has gone to bed"
            />
            <button type="submit" disabled={!gossip.trim()}>Whisper it</button>
          </form>
        </section>
      </div>
      <div class="frame controls">
        <button type="button" aria-pressed={leaningIn} onclick={() => leanIn(!leaningIn)}>
          Lean in
        </button>
        <button type="button" onclick={() => void party?.tapGlass()} disabled={hushed}>
          Tap your glass
        </button>
        <button type="button" aria-pressed={wandering} onclick={toggleWandering}>Wander</button>
        <button type="button" aria-pressed={music} onclick={toggleMusic}>Music</button>
        <label class="crowd">
          <span>{crowd} guests</span>
          <input
            type="range"
            min="2"
            max={fullHouse}
            bind:value={crowd}
            oninput={() => party?.setCrowd(crowd)}
          />
        </label>
        <button type="button" class="far" onclick={() => void toggleFullscreen()}>
          {fullscreen ? "Leave full screen" : "Full screen"}
        </button>
        <button type="button" onclick={() => void goHome()}>Go home</button>
      </div>
      <p class="frame figures" id="party-help">
        Tap the floor or use the arrow keys to walk about. Hold down, or hold Space, to lean in to
        the nearest conversation.
      </p>
      <p class="frame figures">
        {#if writer.kind === "coming"}
          They're reading from a script until the language model gets here ({Math.floor(
            (100 * writer.bytes) / WEIGHTS_BYTES,
          )}%).
        {:else if writer.kind === "here"}
          They're making it up as they go: every {figures.pass.toFixed(0)} ms, the next word in all
          of their conversations at once.
        {:else if writer.kind === "lost"}
          The language model couldn't stay ({writer.message}), so they're reading from a script.
        {:else}
          They're reading from a script.
        {/if}
        It's {figures.noise} dB in here, with {figures.talking} of {figures.guests} talking.
        {#if figures.speed}Their voices are made {figures.speed} times faster than they talk.{/if}
      </p>
    </div>
  {/if}
  {#if where === "outside" && remarks.length > 0}
    <section class="frame remarks" aria-labelledby="party-remarks">
      <h2 id="party-remarks">What they said about you</h2>
      <ul>
        {#each remarks as { by, text }, i (i)}
          <li><b>{by}</b> {text}</li>
        {/each}
      </ul>
    </section>
  {/if}
  <p class="visually-hidden" role="status">{news}</p>
</figure>

<style>
  /* The room runs the width of the page, like the site's pictures. What's
     under it keeps to the page's own column. */
  .party {
    clear: both;
    max-inline-size: none;
    margin-block: 2rem;
    /* 100vw counts the scrollbar, which would put everything out of line with
       the page; the script measures what's left. */
    margin-inline: calc((100% - var(--window, 100vw)) / 2);
    background: var(--background-color);
  }

  .stage {
    position: relative;
    display: grid;
    place-content: center;
    block-size: clamp(26rem, 74svh, 44rem);
    overflow: hidden;
    border-block: 1px solid var(--divider);
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
    /* A finger can still scroll the page past it. */
    touch-action: pan-y;
  }

  .stage[tabindex="0"] {
    cursor: pointer;
  }

  .stage:focus-visible {
    outline-offset: -3px;
  }

  canvas {
    display: block;
    font-family: var(--font-family-mono);
  }

  /* The door: a name tag to fill in, and the way in. */
  .doorway {
    position: absolute;
    inset: 0;
    display: grid;
    align-items: center;
    inline-size: 100%;
  }

  .door {
    display: grid;
    gap: 0.75rem;
    inline-size: min(100%, 21rem);
    padding: 1rem;
    border: 1px solid var(--text-color);
    background: var(--background-color);
    font-size: var(--step--1);
    line-height: 1.4;
  }

  .door p {
    margin: 0;
    color: var(--text-2);
  }

  .tag {
    display: grid;
    border: 0.35rem solid var(--text-color);
    border-block-start-width: 0;
    background: var(--background-color);
  }

  .tag label {
    padding: 0.4rem 0.35rem 0.5rem;
    background: var(--text-color);
    color: var(--background-color);
    font-size: var(--step-0);
    font-weight: 620;
    text-align: center;
  }

  .tag input {
    inline-size: 100%;
    padding: 0.7rem 0.5rem;
    border: 0;
    background: none;
    color: var(--text-color);
    font-family: var(--font-family-mono);
    font-size: 1.7rem;
    font-weight: 700;
    text-align: center;
  }

  .tag input:focus-visible {
    outline-offset: -4px;
  }

  .choice {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.55rem;
    align-items: start;
    color: var(--text-2);
  }

  .choice input {
    inline-size: 1.05rem;
    block-size: 1.05rem;
    margin: 0.1rem 0 0;
  }

  .door .failure {
    color: var(--ink-oxblood);
  }

  button {
    min-block-size: 2rem;
    padding: 0.3rem 0.75rem;
    border: 1px solid var(--text-3);
    border-radius: 0;
    background: var(--background-color);
    color: var(--text-color);
    font-size: var(--step--1);
    cursor: pointer;
  }

  button:hover:not(:disabled) {
    border-color: var(--text-color);
  }

  button:disabled {
    color: var(--text-3);
    cursor: default;
  }

  /* On, or the thing to do: reversed out, like a name tag. */
  button[aria-pressed="true"],
  .go {
    border-color: var(--text-color);
    background: var(--text-color);
    color: var(--background-color);
  }

  .go {
    padding-block: 0.55rem;
    font-size: var(--step-0);
    font-weight: 620;
  }

  .go:hover {
    background: var(--accent-ink);
  }

  /* What you hear, and what's going round. */
  .heard {
    display: grid;
    gap: 1rem 3rem;
    padding-block: 0.9rem;
  }

  h2 {
    margin: 0 0 0.3rem;
    font-size: var(--step--1);
    font-weight: 620;
  }

  .captions,
  .tale {
    margin: 0;
    padding: 0;
    overflow-y: auto;
    font-size: var(--step--1);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  /* The latest at the foot, like subtitles; older lines go off the top. */
  .captions {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    block-size: 5lh;
    overflow: hidden;
    font-family: var(--font-family-mono);
  }

  .captions p {
    margin: 0;
  }

  b {
    font-weight: 700;
  }

  .marked {
    font-weight: 800;
  }

  .lost,
  .quiet {
    color: var(--text-3);
  }

  .tale {
    block-size: 4lh;
    list-style: none;
    scrollbar-width: thin;
  }

  .tale li {
    margin: 0;
  }

  /* How it started stays in sight, over how it's going. */
  .tale li:first-child {
    position: sticky;
    inset-block-start: 0;
    background: var(--background-color);
  }

  .remarks {
    padding-block: 0.9rem;
  }

  .remarks ul {
    margin: 0;
    padding: 0;
    list-style: none;
    font-family: var(--font-family-mono);
    font-size: var(--step--1);
    line-height: 1.45;
  }

  .remarks li {
    margin: 0;
  }

  .whisper {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.5rem;
    align-items: center;
    margin-block-start: 0.4rem;
    font-size: var(--step--1);
  }

  .whisper input {
    flex: 1 1 12rem;
    min-inline-size: 0;
    min-block-size: 2rem;
    padding: 0.2rem 0.4rem;
    border: 0;
    border-block-end: 1px solid var(--text-3);
    background: none;
    color: var(--text-color);
    /* Any smaller and an iPhone zooms in on it. */
    font-size: 1rem;
  }

  .whisper input::placeholder {
    color: var(--text-3);
    opacity: 1;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .crowd {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin-inline: 0.5rem;
    font-size: var(--step--1);
    font-variant-numeric: tabular-nums;
  }

  .crowd span {
    min-inline-size: 5rem;
    text-align: end;
  }

  .crowd input {
    inline-size: 8rem;
    accent-color: var(--text-color);
  }

  .far {
    margin-inline-start: auto;
  }

  .figures {
    margin-block: 0.7rem 0;
    font-size: var(--step--1);
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }

  @media (width >= 56rem) {
    .heard {
      grid-template-columns: 1fr 1fr;
    }
  }

  @media (width < 40rem) {
    .stage {
      block-size: clamp(28rem, 82svh, 40rem);
    }

    .doorway {
      align-items: end;
      padding-block-end: 1rem;
    }

    .crowd {
      flex: 1 1 100%;
      order: 1;
      margin-inline: 0;
    }

    .crowd input {
      flex: 1;
    }

    .far {
      margin-inline-start: 0;
    }

    /* There's no room for the start of a rumour as well as its latest. */
    .fullscreen .tale li:first-child {
      position: static;
    }
  }

  /* Full screen: the picture is everything, and the rest is laid over the
     foot of it until you stop moving. */
  .fullscreen {
    position: fixed;
    inset: 0;
    z-index: 1000;
    margin: 0;
  }

  .fullscreen .stage {
    block-size: 100%;
    border: 0;
    touch-action: none;
  }

  .fullscreen .below {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    padding-block-end: 0.9rem;
    border-block-start: 1px solid var(--text-color);
    /* Not quite opaque: Chrome can leave a hole in a canvas that has
       something opaque over part of it. */
    background: color-mix(in oklab, var(--background-color) 95%, transparent);
    transition: opacity 0.3s;
  }

  .fullscreen .captions,
  .fullscreen .tale {
    block-size: 3lh;
  }

  .idle .stage {
    outline: none;
    cursor: none;
  }

  /* Gone, so that a tap goes through to the floor. */
  .idle .below:not(:has(:focus-visible)) {
    opacity: 0;
    pointer-events: none;
  }

  @media print {
    .party {
      display: none;
    }
  }
</style>

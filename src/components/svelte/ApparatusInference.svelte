<script lang="ts">
  import { onMount } from "svelte";
  import { PerceptronApparatus, type BoardConfig } from "perceptron-apparatus";
  import PixelDrawingPad from "./PixelDrawingPad.svelte";
  import {
    ComputationAnimator,
    sampleDigits,
    mnistWeights,
    type StepInfo,
    type MultiplyAccumulateStep,
  } from "perceptron-apparatus/widgets";

  const ANIM_DURATION = 300;

  let containerEl: HTMLDivElement;
  let apparatusEl: HTMLDivElement;
  let apparatus: PerceptronApparatus | null = null;
  let animator: ComputationAnimator | null = null;
  let abortController: AbortController | null = null;

  let inputPixels = $state<number[]>(new Array(36).fill(0));
  let loadedPreset = $state<number | null>(null);
  let isFullscreen = $state(false);
  let isRunning = $state(false);
  let stepDescription = $state("");
  let prediction = $state<number | null>(null);
  let progress = $state(0);
  let currentMac = $state<MultiplyAccumulateStep | null>(null);

  $effect(() => {
    inputPixels; // track
    pushInputToApparatus();
  });

  const config: BoardConfig = {
    size: 1000,
    nInput: 36,
    nHidden: 6,
    nOutput: 10,
  };

  function onStep(info: StepInfo) {
    stepDescription = info.description;
    progress = info.progress;
    if (info.step?.type === "multiply-accumulate") {
      currentMac = info.step;
    } else {
      currentMac = null;
    }
  }

  async function run(mode: "step" | "fast") {
    if (!animator || isRunning) return;
    abort();
    prediction = null;
    currentMac = null;
    stepDescription = "Setting weights...";
    progress = 0;
    isRunning = true;
    abortController = new AbortController();

    try {
      const result = await animator.compute(inputPixels, {
        mode,
        stepDuration: mode === "step" ? 400 : 0,
        signal: abortController.signal,
        onStep,
      });
      prediction = result.prediction;
      currentMac = null;
    } catch {
      // aborted
    } finally {
      isRunning = false;
    }
  }

  function abort() {
    abortController?.abort();
    abortController = null;
    isRunning = false;
  }

  async function reset() {
    abort();
    inputPixels = new Array(36).fill(0);
    loadedPreset = null;
    prediction = null;
    currentMac = null;
    stepDescription = "";
    progress = 0;
    apparatus?.clearSlideRuleMarkers();
    await resetSliders();
  }

  async function resetSliders() {
    if (!apparatus) return;
    const values: Record<string, number> = {};
    for (let j = 0; j < 6; j++) values[`C${j}`] = 0;
    for (let k = 0; k < 10; k++) values[`E${k}`] = 0;
    await apparatus.setSliders(values, { duration: ANIM_DURATION });
    await apparatus.setLogRingRotation(0, { duration: ANIM_DURATION });
  }

  function setWeightSliders() {
    if (!apparatus) return;
    const values: Record<string, number> = {};
    for (let j = 0; j < 6; j++) {
      for (let i = 0; i < 36; i++) {
        values[`B${j}-${i}`] = mnistWeights.B[i][j];
      }
    }
    for (let k = 0; k < 10; k++) {
      for (let j = 0; j < 6; j++) {
        values[`D${k}-${j}`] = mnistWeights.D[j][k];
      }
    }
    apparatus.setSliders(values);
  }

  function pushInputToApparatus() {
    if (!apparatus) return;
    const values: Record<string, number> = {};
    for (let i = 0; i < inputPixels.length; i++) {
      values[`A${i}`] = inputPixels[i];
    }
    apparatus.setSliders(values, { duration: 0 });
  }

  function toggleFullscreen() {
    if (!containerEl) return;
    if (!document.fullscreenElement) {
      containerEl.requestFullscreen().catch((err) => console.error("Fullscreen failed:", err));
    } else {
      document.exitFullscreen();
    }
  }

  function onFullscreenChange() {
    isFullscreen = !!document.fullscreenElement;
  }

  function clearStaleRunState() {
    if (prediction === null && progress === 0) return;
    prediction = null;
    currentMac = null;
    stepDescription = "";
    progress = 0;
    apparatus?.clearSlideRuleMarkers();
    resetSliders().catch((err) => {
      console.error("resetSliders failed:", err);
    });
  }

  // Teardown returns from onMount rather than living in onDestroy: onDestroy is
  // the one lifecycle hook Svelte also runs during SSR, so touching document
  // there breaks the server render.
  onMount(() => {
    apparatus = new PerceptronApparatus(apparatusEl, config);
    animator = new ComputationAnimator(apparatus, mnistWeights);
    setWeightSliders();
    pushInputToApparatus();
    document.addEventListener("fullscreenchange", onFullscreenChange);

    return () => {
      abort();
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  });
</script>

<div bind:this={containerEl} class="apparatus-inference" class:fullscreen={isFullscreen}>
  <button
    class="fullscreen-button"
    onclick={toggleFullscreen}
    title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
    aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
  >
    {#if !isFullscreen}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path
          d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"
        />
      </svg>
    {:else}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path
          d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"
        />
      </svg>
    {/if}
  </button>
  <div class="controls">
    <div class="digit-picker">
      <span class="label">Input digit:</span>
      <div class="digits">
        {#each sampleDigits as digit, i}
          <button
            class="digit-button"
            class:selected={loadedPreset === i}
            onclick={() => {
              abort();
              clearStaleRunState();
              inputPixels = [...sampleDigits[i].pixels];
              loadedPreset = i;
            }}
            title="Digit {digit.label}"
          >
            <svg viewBox="0 0 6 6" class="digit-grid">
              {#each { length: 36 } as _, pi}
                <rect
                  x={pi % 6}
                  y={Math.floor(pi / 6)}
                  width="1"
                  height="1"
                  fill={
                    digit.pixels[pi] > 0.15
                      ? `rgba(190, 46, 221, ${0.3 + digit.pixels[pi] * 0.7})`
                      : "transparent"
                  }
                />
              {/each}
            </svg>
            <span class="digit-label">{digit.label}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="drawing-pad-wrapper">
      <PixelDrawingPad
        pixels={inputPixels}
        rows={6}
        cols={6}
        onChange={(next) => {
          if (isRunning) abort();
          clearStaleRunState();
          inputPixels = next;
          loadedPreset = null;
        }}
      />
    </div>

    <div class="playback">
      <button onclick={() => run("step")} disabled={isRunning}>▶ Step through</button>
      <button onclick={() => run("fast")} disabled={isRunning}>⏩ Instant</button>
      <button
        onclick={reset}
        disabled={!isRunning && prediction === null && inputPixels.every((v) => v === 0)}
      >
        ↺ Reset
      </button>
    </div>

    <div class="status">
      <div
        class="progress-bar"
        role="progressbar"
        aria-label={stepDescription || "Inference progress"}
        aria-valuenow={Math.round(progress * 100)}
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div class="progress-fill" style="transform: scaleX({progress})"></div>
      </div>
      <span class="step-description">{stepDescription}&nbsp;</span>
      {#if currentMac}
        <div class="hud">
          <span class="hud-op">
            <span class="hud-label">{currentMac.inputSlider}</span>
            <span class="hud-value">{currentMac.inputValue.toFixed(3)}</span>
            ×
            <span class="hud-label">{currentMac.weightSlider}</span>
            <span class="hud-value">{currentMac.weightValue.toFixed(3)}</span>
            =
            <span class="hud-value">{currentMac.product.toFixed(3)}</span>
          </span>
          <span class="hud-acc">{currentMac.target} = {currentMac.accumulator.toFixed(3)}</span>
        </div>
      {/if}
      <div class="prediction">
        {#if prediction !== null}
          Prediction: <strong>{prediction}</strong>
          {#if loadedPreset !== null}
            {#if prediction === sampleDigits[loadedPreset].label}
              <span class="correct">✓</span>
            {:else}
              <span class="incorrect">✗ (expected {sampleDigits[loadedPreset].label})</span>
            {/if}
          {/if}
        {:else}
          &nbsp;
        {/if}
      </div>
    </div>
  </div>

  <div bind:this={apparatusEl} class="apparatus-container"></div>
</div>

<style>
  .apparatus-inference {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .apparatus-inference:fullscreen,
  .apparatus-inference.fullscreen {
    width: 100vw;
    height: 100vh;
    padding: 1rem;
    background: var(--background-color, #1a1a1a);
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr;
    gap: 1.5rem;
  }

  .apparatus-inference:fullscreen .apparatus-container,
  .apparatus-inference.fullscreen .apparatus-container {
    grid-row: 1;
    grid-column: 1;
    width: auto;
    height: 100%;
    max-width: none;
    aspect-ratio: 1;
    margin: 0 auto;
  }

  .apparatus-inference:fullscreen .controls,
  .apparatus-inference.fullscreen .controls {
    grid-row: 1;
    grid-column: 2;
    overflow-y: auto;
  }

  .apparatus-inference:fullscreen .drawing-pad-wrapper,
  .apparatus-inference.fullscreen .drawing-pad-wrapper {
    width: min(50vh, 100%);
    height: min(50vh, 100%);
    aspect-ratio: 1;
  }

  .fullscreen-button {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0.4rem;
    background: var(--bg-soft, #252525);
    color: var(--text-color, #e0e0e0);
    border: 1px solid var(--divider, #333);
    border-radius: var(--radius-md);
    cursor: pointer;
    z-index: 10;
    transition: background 0.15s;
  }

  .fullscreen-button:hover {
    background: var(--divider, #333);
  }

  .fullscreen-button svg {
    width: 100%;
    height: 100%;
  }

  .controls {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .digit-picker .label {
    font-size: 0.875rem;
    color: var(--text-2, #aaa);
  }

  .digits {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.25rem;
  }

  .digit-button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    padding: 0.375rem;
    background: var(--bg-soft, #252525);
    border: 2px solid var(--divider, #333);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: border-color 0.15s;
  }

  .digit-button:hover {
    border-color: var(--text-3, #666);
  }

  .digit-button.selected {
    border-color: var(--highlight-color, #be2edd);
  }

  .digit-grid {
    width: 36px;
    height: 36px;
  }

  .drawing-pad-wrapper {
    width: 150px;
    height: 150px;
    margin-top: 0.5rem;
  }

  .digit-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-color, #e0e0e0);
  }

  .playback {
    display: flex;
    gap: 0.5rem;
  }

  .playback button {
    padding: 0.5rem 1rem;
    background: var(--bg-soft, #252525);
    color: var(--text-color, #e0e0e0);
    border: 1px solid var(--divider, #333);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-size: 0.875rem;
    transition: background 0.15s;
  }

  .playback button:hover:not(:disabled) {
    background: var(--divider, #333);
  }

  .playback button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .status {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-height: 3.5rem;
  }

  .progress-bar {
    height: 4px;
    background: var(--bg-soft, #252525);
    border-radius: 2px;
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    width: 100%;
    background: var(--highlight-color, #be2edd);
    transform-origin: 0 50%;
    transition: transform 0.3s ease;
  }

  .step-description {
    font-family: var(--font-family-mono, monospace);
    font-size: 0.8rem;
    color: var(--text-2, #aaa);
  }

  .hud {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    font-family: var(--font-family-mono, monospace);
    font-size: 0.8rem;
    color: var(--text-2, #aaa);
    padding: 0.375rem 0.5rem;
    background: var(--bg-soft, #252525);
    border-radius: 4px;
  }

  .hud-label {
    font-weight: 600;
    color: var(--text-color, #e0e0e0);
  }

  .hud-value {
    color: var(--highlight-color, #be2edd);
    font-variant-numeric: tabular-nums;
  }

  .hud-acc {
    color: var(--text-3, #666);
  }

  .prediction {
    font-size: 1.1rem;
  }

  .prediction strong {
    font-size: 1.5rem;
    color: var(--highlight-color, #be2edd);
  }

  .correct {
    color: #b8bb26;
  }

  .incorrect {
    color: #fb4934;
  }

  .apparatus-container {
    width: 100%;
    aspect-ratio: 1;
    max-width: 800px;
    margin: 0 auto;
    overflow: hidden;
    border-radius: var(--radius-lg);
    background: var(--background-color, #1a1a1a);
    color: var(--text-color, #e0e0e0);
    --pa-highlight: var(--highlight-color, #be2edd);
  }

  .apparatus-container :global(svg) {
    width: 100%;
    height: 100%;
  }
</style>

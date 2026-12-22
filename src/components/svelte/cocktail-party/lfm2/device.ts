// Finding a graphics card to run the language model on.

/** Undefined if there isn't one, or it's only imitated on the CPU. */
export async function findAdapter(): Promise<GPUAdapter | undefined> {
  // Chrome can answer null while its GPU process is still starting.
  for (let attempt = 0; attempt < 3; attempt++) {
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    if (adapter) return adapter.info.isFallbackAdapter ? undefined : adapter;
    if (!navigator.gpu) return undefined;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return undefined;
}

/** A device with no more than the defaults, and half-precision if it has it. */
export async function requestDevice(): Promise<GPUDevice | undefined> {
  const adapter = await findAdapter();
  return adapter?.requestDevice({
    requiredFeatures: adapter.features.has("shader-f16") ? ["shader-f16"] : [],
  });
}

// WebGPU's flag constants, which TypeScript's DOM library leaves out.

declare const GPUBufferUsage: {
  readonly MAP_READ: 0x0001;
  readonly COPY_SRC: 0x0004;
  readonly COPY_DST: 0x0008;
  readonly STORAGE: 0x0080;
};

declare const GPUMapMode: { readonly READ: 0x0001 };

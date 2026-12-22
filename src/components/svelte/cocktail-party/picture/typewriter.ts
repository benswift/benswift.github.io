// Types a sheet of text on a canvas a letter at a time, for browsers without
// WebGL 2. Only the cells that have changed are typed over.

import { BASELINE, type Press, type PressOptions, WEIGHTS } from "./press";
import { type Sheet, TONES } from "./sheet";

export function makeTypewriter(
  canvas: HTMLCanvasElement,
  { fontFamily, inks, paper }: PressOptions,
): Press | null {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return null;

  let width = 1;
  let height = 1;
  // What's in each cell already.
  let typed = new Int32Array(0);

  function type(sheet: Sheet, i: number) {
    const x = (i % sheet.cols) * width;
    const y = Math.floor(i / sheet.cols) * height;
    const ink = inks[sheet.inks[i]][sheet.tones[i]];
    const reversed = sheet.reversed[i] === 1;
    const weight = WEIGHTS[Math.floor((sheet.tones[i] * WEIGHTS.length) / TONES)];
    context!.save();
    context!.beginPath();
    context!.rect(x, y, width, height);
    context!.clip();
    context!.fillStyle = reversed ? ink : paper;
    context!.fillRect(x, y, width, height);
    context!.fillStyle = reversed ? paper : ink;
    context!.font = `${weight} ${width / 0.6}px ${fontFamily}`;
    context!.textAlign = "center";
    context!.fillText(String.fromCharCode(sheet.chars[i]), x + width / 2, y + height * BASELINE);
    context!.restore();
  }

  return {
    resize(cols, rows, cellWidth, cellHeight) {
      canvas.width = cols * cellWidth;
      canvas.height = rows * cellHeight;
      width = cellWidth;
      height = cellHeight;
      typed = new Int32Array(cols * rows).fill(-1);
      context.fillStyle = paper;
      context.fillRect(0, 0, canvas.width, canvas.height);
    },
    print(sheet) {
      if (typed.length !== sheet.chars.length) return;
      for (let i = 0; i < typed.length; i++) {
        const cell =
          sheet.chars[i] |
          (sheet.tones[i] << 8) |
          (sheet.inks[i] << 16) |
          (sheet.reversed[i] << 24);
        if (cell === typed[i]) continue;
        typed[i] = cell;
        type(sheet, i);
      }
    },
    destroy() {},
  };
}

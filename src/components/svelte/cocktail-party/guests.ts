// Who can turn up. Nine voices make thirty-six guests: each voice belongs to
// four people, told apart by playing it a little faster or slower, which
// shifts its pitch and the size of the throat it seems to come from.

import { type VoiceName } from "./voices/voices";

export interface Guest {
  name: string;
  voice: VoiceName;
  // Playback rate: above 1 is a smaller, higher voice.
  rate: number;
  // How quickly they talk, against the voice's natural pace.
  tempo: number;
}

const CAST: Record<VoiceName, readonly [string, string, string, string]> = {
  maeve: ["Maeve", "Priya", "Nell", "Tilly"],
  miles: ["Miles", "Omar", "Otto", "Desmond"],
  bryony: ["Bryony", "Vera", "Dot", "Imogen"],
  hugh: ["Hugh", "Finn", "Ned", "Tomas"],
  wren: ["Wren", "June", "Cleo", "Asha"],
  trevor: ["Trevor", "Luis", "Bo", "Ravi"],
  hadley: ["Hadley", "Kit", "Mina", "Ingrid"],
  edwin: ["Edwin", "Hal", "Kenji", "Angus"],
  everly: ["Everly", "Rosa", "Nadia", "Frankie"],
};

const SIZES = [
  { rate: 1, tempo: 1.04 },
  { rate: 0.91, tempo: 1.1 },
  { rate: 1.09, tempo: 1.02 },
  { rate: 0.955, tempo: 1.16 },
] as const;

/**
 * Everyone who could come, in the order they'd be invited: one person from
 * each voice before anybody's voice is used twice.
 */
export function guestList(voices: readonly VoiceName[]): Guest[] {
  return SIZES.flatMap((size, i) =>
    voices.map((voice) => ({ name: CAST[voice][i], voice, ...size })),
  );
}

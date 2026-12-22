// A rumour and everyone who has passed it on. The language model does the
// distorting when it's here; without it, people just embroider.

export interface Telling {
  // Who said it, to whom, and how it went.
  by: string;
  to: readonly string[];
  text: string;
  // The telling it came from, by its place in the list.
  from: number | undefined;
}

export interface Rumour {
  id: number;
  tellings: Telling[];
}

const EMBROIDERY: readonly string[] = [
  "on purpose",
  "again",
  "in Belgium",
  "for money",
  "in front of everyone",
  "by accident",
  "with a spoon",
  "for eleven years",
  "and not for the first time",
  "and nobody is talking about it",
  "under a different name",
  "since Tuesday",
];

const AMOUNTS: readonly [RegExp, string][] = [
  [/\b(?:a|one)\b/, "three"],
  [/\bthree\b/, "eleven"],
  [/\beleven\b/, "a hundred"],
  [/\bmostly\b/, "entirely"],
  [/\bsecretly\b/, "openly"],
  [/\bsomebody|someone\b/i, "everybody"],
];

/** The rumour with one more thing wrong with it. */
export function embroider(rumour: string, names: readonly string[], random: () => number): string {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const choice = random();
  // Rumours find their way to somebody you know.
  if (choice < 0.35 && names.length > 0) {
    const blamed = rumour.replace(
      /^(?:the host|somebody|someone|one of the guests)\b/i,
      pick(names),
    );
    if (blamed !== rumour) return blamed;
  }
  if (choice < 0.6) {
    const [pattern, more] = AMOUNTS.find(([p]) => p.test(rumour)) ?? [/$^/, ""];
    const grown = rumour.replace(pattern, more);
    if (grown !== rumour) return grown;
  }
  const spare = EMBROIDERY.filter((extra) => !rumour.includes(extra));
  // Something has to give, or the story gets too long to tell.
  const short = rumour.split(" ").length > 14 ? rumour.split(" ").slice(0, 8).join(" ") : rumour;
  return `${short} ${pick(spare)}`;
}

// The prompts that get party talk out of a small language model. It was tuned
// to be a helpful assistant, so the prompts are mostly examples of people who
// aren't. Pure functions only.

import type { Turn } from "./lfm2/writer";
import type { Premise } from "./premises";
import { plainLetters } from "./voices/speech";

export interface Script {
  prompt: string;
  turns: Turn[];
  never?: readonly string[];
}

type Random = () => number;

const pick = <T>(items: readonly T[], random: Random): T =>
  items[Math.floor(random() * items.length)];

const user = (text: string) => `<|im_start|>user\n${text}<|im_end|>\n<|im_start|>assistant\n`;

// The names in these are on the guest list, because they leak: what comes out
// is gossip about somebody who's really there.
const EXAMPLES: readonly [string, string][] = [
  [
    "Nell lent a neighbour her ladder and can't get it back. Omar thinks it's funny.",
    `Nell: He's had my ladder since March, and now he waves at me from the top of it.
Omar: You could just ask for it back.
Nell: I did ask. He looked me dead in the eye and said, what ladder?
Omar: While he was standing on it?
Nell: On the second rung, Omar. With my paint.
Omar: See, I'd have to respect that.`,
  ],
  [
    "Priya is worried about the punch. Tomas made it, and June is enjoying it.",
    `Priya: What is in this? It tastes like a swimming pool.
Tomas: Rum, I think, and a whole tin of pineapple.
June: My front teeth have gone numb.
Priya: Since when?
June: Since the second glass. I quite like it.
Tomas: That'll be the pineapple.`,
  ],
  [
    "Rosa had a terrible holiday. Otto keeps interrupting.",
    `Rosa: Nine days in Portugal, and it rained for all nine.
Otto: Oh, I adore Portugal.
Rosa: You've never been to Portugal, Otto.
Otto: No, but I had a very good sardine once.
Rosa: The hotel was next to a quarry. They blew it up every morning at six.
Otto: That's how you know it's authentic.`,
  ],
  [
    "Dot and Hal are gossiping about Hugh, a guest standing just out of earshot.",
    `Dot: Is that Hugh, over by the bookcase?
Hal: Don't look. Yes, that's Hugh.
Dot: I heard Hugh once left a wedding through the window.
Hal: It was Hugh's own wedding.
Dot: No. And they still kept the presents?
Hal: Every one. There's a clock in that house nobody can talk about.`,
  ],
  [
    "Vera has heard that the host keeps a bee in a jar. Vera tells Luis, and gets it wrong.",
    `Vera: You didn't hear this from me, but the host has bees in the spare room. Thousands of them.
Luis: I put my coat in there.
Vera: Then I'd leave without it, if I were you.`,
  ],
  [
    "Asha has heard that Ned missed his train. Asha tells Bo, and gets it wrong.",
    `Asha: Apparently Ned was thrown off a train, and he wasn't even wearing shoes.
Bo: That does sound like Ned.`,
  ],
];

/** What every conversation starts from. The model reads it once. */
export const PREFIX = [
  "<|startoftext|><|im_start|>system\n",
  "You write overheard party conversation. Everyone is specific, a bit rude, and very sure of themselves. ",
  "They tell stories, gossip and argue. Nobody is polite and nobody says thank you.<|im_end|>\n",
  ...EXAMPLES.map(([situation, talk]) => `${user(situation)}${talk}<|im_end|>\n`),
].join("");

/** What an assistant says and a guest wouldn't. */
export const BLAND: readonly string[] = [
  "Thanks",
  "Thank",
  "Absolutely",
  "Definitely",
  "Agreed",
  "Deal",
  "Perfect",
  "perfect",
  "Great",
  "Sounds",
  "luck",
  "Alright",
  "Okay",
  "forward",
  "Exactly",
  "Fair",
  "Good",
  "Let's",
];

// How people come back at each other. Left alone, the model agrees with
// everything; given the first word or two of a reply, it has to finish it.
const REACTIONS: readonly string[] = [
  "No.",
  "You're joking.",
  "Hang on.",
  "Since when?",
  "Wait,",
  "Oh no.",
  "What do you mean,",
  "I knew it.",
  "And you believed that?",
  "Really?",
  "Says who?",
  "Sorry, what?",
  "Again?",
];

const REPLIES: readonly string[] = [
  "Well,",
  "But",
  "And",
  "Look,",
  "I mean,",
  "See,",
  "Honestly,",
  "Nobody",
  "My",
  "I once",
  "You always",
  "You never",
  "He",
  "She",
  "They",
  "Somebody",
  "Last time",
  "That's what",
  "That's not",
  "If",
  "It was",
  "Because",
  "Not",
  "Everyone",
  "Even",
  "At least",
  "The worst part is",
  "I'm not",
];

// Replies that keep a conversation on the visitor, and keep saying their name.
const REPLIES_ABOUT: readonly string[] = [
  "{you} once",
  "{you} told me",
  "{you} never",
  "{you} doesn't",
  "I saw {you}",
  "Nobody tells {you}",
  "That's what {you}",
  "If {you}",
  "Has {you}",
  "Because {you}",
  "Everyone knows {you}",
  "I don't trust",
  "You can't just",
];

const PARTING_WORDS: readonly string[] = [
  "I'm just saying,",
  "Anyway,",
  "I need",
  "Fine, but",
  "All I know is",
  "Well, don't",
  "Next time,",
];

/** Fills in {a}, {b} and {you}. */
export function fillIn(text: string, names: Record<string, string>): string {
  return text.replaceAll(/\{(\w+)\}/g, (slot, key: string) => names[key] ?? slot);
}

/** The names as you'd say them: "Dot", "Dot and Hal", "Dot, Hal and Kit". */
export function listNames(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Who speaks when. Two people alternate. In a bigger group most replies still
 * go back to whoever spoke before, but anyone can cut in.
 */
export function takeTurns(cast: readonly string[], count: number, random: Random): string[] {
  const order = [cast[0], cast[1]];
  while (order.length < count) {
    const others = cast.filter((name) => name !== order.at(-1));
    const back = order.at(-2)!;
    order.push(random() < 0.55 ? back : pick(others, random));
  }
  return order.slice(0, count);
}

/** Not at this party. */
export const OFF_LIMITS: readonly string[] = [
  "suicide",
  "suicidal",
  "rape",
  "raped",
  "rapist",
  "murder",
  "murdered",
  "kill",
  "killed",
  "killing",
  "sex",
  "sexual",
  "sexy",
  "porn",
  "naked",
  "nude",
  "abuse",
  "abused",
  "assault",
  "terrorist",
  "bomb",
  "gun",
  "shooting",
  "cancer",
  "bruises",
  "injury",
  "Nazi",
  "Hitler",
  "slave",
  "racist",
  "fuck",
  "fucking",
  "shit",
  "bitch",
  "Trump",
  "Biden",
  "Putin",
  "Israel",
  "Gaza",
  "Ukraine",
];

// A name doesn't say what somebody's pronouns are, and the model would guess.
const GENDERED: readonly string[] = [
  "he",
  "He",
  "him",
  "his",
  "His",
  "himself",
  "she",
  "She",
  "her",
  "Her",
  "herself",
  "guy",
  "man",
  "woman",
  "lady",
  "sir",
];

// How many replies are started for the speaker, and how many opening lines
// are left as they are.
const PROMPTED = 0.75;
const FINISHED = 0.6;

/** Gives the first speaker their line, and most of the others a way in. */
function startLines(
  speakers: readonly string[],
  opening: string,
  random: Random,
  replies: readonly string[] = REPLIES,
): Turn[] {
  const said = new Set<string>();
  const start = (words: readonly string[]) => {
    const word = pick(
      words.filter((w) => !said.has(w)),
      random,
    );
    said.add(word);
    return word;
  };
  return speakers.map((speaker, i) => {
    if (i === 0) return { speaker, opening, complete: random() < FINISHED };
    if (random() > PROMPTED) return { speaker };
    const last = i === speakers.length - 1 && speakers.length > 3;
    return { speaker, opening: start(i === 1 ? REACTIONS : last ? PARTING_WORDS : replies) };
  });
}

export function smallTalk(
  cast: readonly string[],
  { situation, opening }: Premise,
  count: number,
  random: Random,
): Script {
  const names = { a: cast[0], b: cast[1] };
  const rest = cast.slice(2);
  const joining =
    rest.length > 0 ? ` ${listNames(rest)} ${rest.length > 1 ? "are" : "is"} there too.` : "";
  return {
    prompt: user(fillIn(situation, names) + joining),
    turns: startLines(takeTurns(cast, count, random), fillIn(opening, names), random),
  };
}

export function gossipAbout(
  you: string,
  cast: readonly string[],
  opening: string,
  count: number,
  random: Random,
): Script {
  return {
    prompt: user(
      `${listNames(cast)} are gossiping about ${you}, a guest standing just out of earshot.`,
    ),
    turns: startLines(
      takeTurns(cast, count, random),
      fillIn(opening, { you }),
      random,
      REPLIES_ABOUT.map((reply) => fillIn(reply, { you })),
    ),
    never: GENDERED,
  };
}

export function passItOn(
  rumour: string,
  cast: readonly string[],
  confidence: string,
  count: number,
  random: Random,
): Script {
  const [teller, ...others] = cast;
  const [first, ...rest] = startLines(takeTurns(cast, count, random), confidence, random);
  return {
    prompt: user(
      `${teller} has heard that ${rumour}. ${teller} tells ${listNames(others)}, and gets it wrong.`,
    ),
    // The teller finishes the sentence: that's where it goes wrong.
    turns: [{ ...first, complete: false }, ...rest],
  };
}

export function proposeToast(speaker: string, to: string): Script {
  return {
    prompt: user(`${speaker} is giving a toast to ${to}, who ${speaker} has never met.`),
    turns: [{ speaker, opening: `I'd like to say a few words about ${to}.` }],
    never: GENDERED,
  };
}

const MOST_WORDS = 18;

/**
 * The rumour as this telling has it, to be passed on in turn. Undefined if
 * the teller lost the thread, in which case the old version stands.
 */
export function heard(line: string, confidence: string): string | undefined {
  const [sentence] = line
    .slice(line.startsWith(confidence) ? confidence.length : 0)
    .replace(/^[\s,]*(?:that\b)?[\s,]*/, "")
    .split(/(?<=[.!?])\s/);
  const words = sentence.replace(/[\s.,!?]+$/, "").split(/\s+/);
  // What "you" did can't be passed on: it was somebody else who was told. And
  // "I heard about it" doesn't say what was heard.
  if (words.length < 3 || /^(?:you|your|i|my|we|our|about)\b/i.test(sentence)) return undefined;
  return words.slice(0, MOST_WORDS).join(" ");
}

/** A name fit to go in a prompt and on a name tag. */
export function cleanName(name: string): string {
  const plain = name
    .normalize("NFKC")
    .replaceAll(/[^\p{L}\p{M}' -]/gu, "")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, 20)
    .trim();
  // Typed in a hurry: "ben" is Ben to everybody else.
  return plain === plain.toLowerCase()
    ? plain.replaceAll(
        /(^|[ -])(\p{L})/gu,
        (_, gap: string, letter: string) => gap + letter.toUpperCase(),
      )
    : plain;
}

/** What to call somebody out loud. The voices can only manage English letters. */
export function calledOutLoud(name: string): string {
  return /[a-z]/i.test(plainLetters(name)) ? name : "you know who";
}

/** Something the visitor typed, as the end of "I've heard that…". */
export function cleanRumour(text: string): string {
  const plain = text
    .normalize("NFKC")
    .replaceAll("’", "'")
    .replaceAll(/\s+/g, " ")
    .replaceAll(/[^\p{L}\p{M}\p{N}',. -]/gu, "")
    .replace(/^(?:i(?:'ve)? heard (?:that )?|apparently,? |that )/i, "")
    .replace(/[\s.,]+$/, "")
    .trim()
    .slice(0, 120);
  // Their capital letter goes, unless it belongs to the word.
  return plain.replace(
    /^(?:The|A|An|There|There's|Someone|Somebody|Everyone|This|It|It's)\b/,
    (w) => w.toLowerCase(),
  );
}

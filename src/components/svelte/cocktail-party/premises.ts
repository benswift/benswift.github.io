// What the guests talk about. Each premise is a situation with some
// disagreement in it, for the language model to work from, and the first thing
// that {a} says about it. Everything after that line is made up on the spot.

export interface Premise {
  situation: string;
  opening: string;
}

const premise = ([situation, opening]: readonly [string, string]): Premise => ({
  situation,
  opening,
});

/** For any two guests, with anyone else in the group chipping in. */
export const PREMISES: readonly Premise[] = (
  [
    [
      "{a}'s neighbour starts his leaf blower at six in the morning. {b} is on the neighbour's side.",
      "He's out there at six in the morning, blowing the same four leaves.",
    ],
    [
      "{a} is worried about the pigeons. {b} thinks {a} should let it go.",
      "I just don't think the pigeons are happy any more.",
    ],
    [
      "{a}'s sourdough starter died while {b} was looking after it.",
      "You had one job. Feed the jar.",
    ],
    [
      "{a} has bought a chair that cost more than a car. {b} has sat in it.",
      "It's not a chair, it's an investment you can sit on.",
    ],
    [
      "{a} has taken up the trombone. {b} lives downstairs.",
      "I'm on lesson three, and I can already do the sad noise.",
    ],
    [
      "{a} went to a wedding with no food. {b} was the caterer.",
      "Four hours, two speeches and not so much as a cracker.",
    ],
    [
      "{a} thinks the moon looks closer than it used to. {b} is a dentist.",
      "Tell me that moon isn't closer than it was last week.",
    ],
    [
      "{a} fell asleep in a job interview. {b} wants every detail.",
      "In my defence, it was a very comfortable chair.",
    ],
    [
      "{b}'s cat keeps letting itself into {a}'s house.",
      "Your cat was in my kitchen again, and it didn't even say hello.",
    ],
    [
      "{a} has been learning Italian from an app. {b} is Italian.",
      "Go on, ask me where the library is.",
    ],
    [
      "{a} thinks the house is haunted. {b} sold {a} the house.",
      "It's not the footsteps I mind, it's that they're faster than mine.",
    ],
    [
      "{a} is training for a marathon and talks about nothing else. {b} came here by taxi.",
      "I'm up to eleven kilometres, if you count the walk back.",
    ],
    [
      "{a} and {b} are trying to remember the name of an actor.",
      "You know him. Tall. He was in the one with the boat.",
    ],
    [
      "{a} quit a job by email and regrets one word of it. {b} has read the email.",
      "I stand by all of it except the word goblin.",
    ],
    [
      "{a} has owed {b} forty dollars for years, and they both know it.",
      "I've been meaning to talk to you about the forty dollars.",
    ],
    [
      "{a} thinks the painting on the wall is upside down. {b} painted it.",
      "Is it me, or is that painting upside down?",
    ],
    [
      "{a} has started keeping bees on a balcony. {b} has the next balcony along.",
      "They're very friendly, once they've made up their minds about you.",
    ],
    [
      "{a} is on page nine of a very long novel. {b} has finished it.",
      "Don't tell me how it ends. Does it end?",
    ],
    [
      "{a} was lost in a furniture shop for three hours. {b} thinks {a} is exaggerating.",
      "I slept in one of the beds. A family walked past.",
    ],
    [
      "{a} has a theory about why nobody dances any more. {b} would like to dance.",
      "It's the shoes. Nobody's got the shoes for it.",
    ],
    [
      "{a}'s phone keeps calling {b} by itself.",
      "I listened to four minutes of your pocket on Tuesday.",
    ],
    [
      "{a} brought a casserole to the party and nobody has touched it. {b} knows why.",
      "I'm not upset about the casserole.",
    ],
    [
      "{a} is allergic to something here, and {b} is helping to work out what.",
      "My ear's gone hot. Is your ear hot?",
    ],
    [
      "{a} thinks the thermostat has a mind of its own. {b} keeps turning it down in secret.",
      "Every time I set it to twenty, it's eighteen again.",
    ],
    [
      "{a} has finally met the neighbours and regrets it. {b} is one of the neighbours.",
      "They had us over to look at their hedge.",
    ],
    [
      "{a} put the wrong fuel in a hire car. {b} was in the passenger seat.",
      "In my defence, the handle was the same colour.",
    ],
    [
      "{a} and {b} have run out of things to say about the weather.",
      "Well. It's stopped raining, then.",
    ],
    [
      "{a} gave {b} a plant last year and wants to know how it is. It is dead.",
      "How's my plant? And don't say resting.",
    ],
    [
      "{a} has invented a board game that takes nine hours. {b} is being asked to play it.",
      "So, everybody starts with a goat.",
    ],
    [
      "{a} is thinking of moving to the country. {b} grew up there and hated it.",
      "I just want to wake up and hear nothing.",
    ],
    [
      "{a} was on television once, for four seconds. {b} has seen the tape many times.",
      "If you pause it, that's my elbow.",
    ],
    [
      "{a} can't stand the music at this party. {b} chose it.",
      "Who put this on? It sounds like a lift.",
    ],
    [
      "{a} has a new haircut and is waiting for {b} to mention it.",
      "Do you notice anything different?",
    ],
    [
      "{a} is sure that one bus driver has a grudge. {b} drives a bus.",
      "He looked right at me, and he closed the doors.",
    ],
    [
      "{a} is trying to describe a smell to {b}.",
      "It's not bad, exactly. It's more like an old tent.",
    ],
    [
      "{a} went to the opera by mistake. {b} sings in the opera.",
      "I thought it was the queue for the bar.",
    ],
    [
      "{a} has planned a holiday on a spreadsheet. {b} has to go on it.",
      "You're down for snorkelling from two until two forty.",
    ],
    [
      "{a} has been to see a fortune teller. {b} thinks it's nonsense.",
      "She said I'd meet somebody tall, near water, with a grudge.",
    ],
    [
      "{a} has started making candles. {b} has been given eleven of them.",
      "This one's meant to smell like a library.",
    ],
    [
      "{a} says soup is a drink. {b} is furious about it.",
      "If you can drink it, it's a drink. That's all I'm saying.",
    ],
    [
      "{a} had dinner with an old flame. {b} is trying to look relaxed about it.",
      "It was perfectly nice. We split the bill and cried a bit.",
    ],
    ["{a} wants to go into politics. {b} knows {a} too well.", "I've already got a slogan."],
    [
      "{a}'s dog has failed obedience school again. {b} runs the school.",
      "You gave him a certificate, but it just says attended.",
    ],
    [
      "{a} thinks the swans in the park are organised. {b} feeds the swans.",
      "There's always one swan on the bridge. They take shifts.",
    ],
    ["{a} has bought a boat with {b}'s money.", "Before you say anything, it's a very small boat."],
    [
      "{a} has to give a speech at the funeral of someone nobody liked. {b} is helping.",
      "What's a nice way of saying punctual?",
    ],
    [
      "{a} keeps a diary, and {b} wants to know what's in it.",
      "You're in it. Not by name, but you're in it.",
    ],
    [
      "{a} tried to fix a tap and now there's no kitchen. {b} is a plumber.",
      "Technically, the tap has stopped dripping.",
    ],
    ["{a} has met a very rude parrot. {b} used to own it.", "It knew my middle name."],
    ["{a} has forgotten {b}'s name and is trying to hide it.", "There you are! It's you!"],
    ["{a} starts a vow of silence tomorrow. {b} can't wait.", "So I'm getting it all out tonight."],
    [
      "{a} is afraid of lifts and lives on the ninth floor. {b} mends lifts.",
      "I've got calves like a mountain goat.",
    ],
    [
      "{a} and {b} went camping, and no longer agree on what happened.",
      "There was no bear. I'm telling you, there was no bear.",
    ],
    [
      "{a} collects other people's shopping lists. {b} finds this alarming.",
      "The best one I ever found just said candles, rope, milk.",
    ],
    [
      "{a} has found the good cheese and is telling only {b}.",
      "Don't turn around, but there's a second cheese.",
    ],
    ["{a} is a magician who won't stop working. {b} is tired of it.", "Is this your olive?"],
    [
      "{a} did a DNA test and got a dog's results. {b} thinks they might be right.",
      "According to this I'm mostly Norwegian, and partly spaniel.",
    ],
    [
      "{a} has written a memoir that nobody will publish. {b} is in chapter four.",
      "They said it needed a plot.",
    ],
    [
      "{a} and {b} went to the same school and remember it very differently.",
      "You were not the captain of anything.",
    ],
    ["{a} is learning to drive at last. {b} is the instructor.", "I only hit the one."],
    [
      "{a} found a note in the pocket of an old coat. {b} wrote it.",
      "All it says is, not Tuesday.",
    ],
    [
      "{a} is worried about the noise the fridge makes. {b} plays the cello.",
      "It hums in G. It used to hum in F.",
    ],
    ["{a} can't tell when {b} is joking.", "When you said you'd been to prison, was that a joke?"],
    ["{a} would like to go home, but {b} is driving.", "What time did you say we were leaving?"],
    [
      "{a} has been up since four because of a rooster. It's {b}'s rooster.",
      "It doesn't even live there. It visits.",
    ],
    [
      "{a} has written a musical about the tax office. {b} works there.",
      "The second act is mostly receipts.",
    ],
    [
      "{a} was thrown out of a silent retreat. {b} is still upset about it.",
      "Apparently I was breathing at people.",
    ],
    [
      "{a} is a cybernetician, and {b} has asked what that is.",
      "It's about steering, mostly. And thermostats.",
    ],
    [
      "{a} is writing a paper about parties. {b} doesn't want to be in it.",
      "Carry on. Pretend I'm not here.",
    ],
    [
      "{a} thinks the party is getting louder. {b} has to shout to disagree.",
      "Is it me, or is everybody shouting?",
    ],
    [
      "{a} has taught a computer to make small talk. {b} isn't impressed.",
      "It just says the next likely thing. Like your brother.",
    ],
    [
      "{a} suspects that nobody at this party is real. {b} is eating a sandwich.",
      "Have you noticed that nobody here ever leaves?",
    ],
    [
      "{a} can't remember anything before tonight. {b} thinks that's normal.",
      "What did you do before this? I can't think of a thing.",
    ],
    [
      "{a} keeps listening to somebody else's conversation. {b} has noticed.",
      "Sorry, I was listening to them. What did you say?",
    ],
    [
      "{a} thinks someone at the party is a spy. {b} is nervous.",
      "One of us isn't who they say they are. Statistically.",
    ],
    ["{a} and {b} can't remember who invited them.", "I thought you knew them."],
    ["{a} is telling a joke that {b} has heard before.", "So, a horse walks into a chemist's."],
    [
      "{a} and {b} are looking at the host's bookshelf.",
      "Nobody's read these. The spines are perfect.",
    ],
    [
      "{a} is showing {b} holiday photos, and they're all of food.",
      "And this is the soup from the other side.",
    ],
    [
      "{a} and {b} are in a band that has never played.",
      "We need a name before we need a drummer.",
    ],
    [
      "{a} and {b} are splitting a bill from last week, and somebody had the lobster.",
      "Somebody had the lobster. I'm not going to say who.",
    ],
    [
      "{a} is planning a robbery, mostly as a joke. {b} has a van.",
      "We'd need a van. Who's got a van?",
    ],
    [
      "{a} and {b} disagree about how to cook an egg.",
      "Vinegar. You have to put vinegar in the water.",
    ],
    ["{a} is trying to get {b} to play charades.", "It's not childish. The French do it."],
    ["{a} and {b} are hiding from somebody by the door.", "Is she still by the door? Don't look."],
  ] as const
).map(premise);

/** For a pair with something to say about the visitor. */
export const GOSSIP: readonly string[] = [
  "So that's {you}. I expected somebody louder.",
  "Don't look now, but {you} is standing right there.",
  "Has anyone actually spoken to {you}?",
  "I heard {you} came alone.",
  "{you} keeps looking over here.",
  "Somebody told me {you} is only here for the cheese.",
  "What does {you} do, exactly?",
  "I like {you}. I couldn't tell you why.",
  "How long has {you} been standing there?",
  "I'm sure {you} is lovely, but still.",
];

/** Going around already, until the visitor starts a better one. */
export const RUMOURS: readonly string[] = [
  "the host has gone to bed",
  "the punch is mostly mouthwash",
  "there's a second party upstairs",
  "somebody is hiding in the wardrobe",
  "the cheese came from the moon",
  "one of the guests is a detective",
  "the piano is full of sand",
  "the house used to be a zoo",
];

/** How people start telling you something they shouldn't. */
export const CONFIDENCES: readonly string[] = [
  "You didn't hear this from me, but",
  "Apparently",
  "Did you hear that",
  "Someone told me",
  "Don't repeat this, but",
];

/** What's still being said, a second after everyone else has gone quiet. */
export const STRAGGLERS: readonly string[] = [
  "And that's why I'm not allowed back in the aquarium.",
  "So I said, that's not my foot.",
  "Which is how I found out we were cousins.",
  "It was only a small fire.",
  "So now I have to pretend to be Swedish.",
  "And that was the last time I trusted a goat.",
  "I've never really liked anyone here.",
  "But it turned out he'd been dead the whole time.",
  "I just think the host is a bit much.",
  "And I was still wearing the costume.",
];

/** Between two topics. */
export const SEGUES: readonly string[] = [
  "Anyway.",
  "Oh, that reminds me.",
  "Speaking of which.",
  "Before I forget.",
  "Can I just say something?",
  "Listen.",
];

/** Said on joining a circle. */
export const APPEARANCES: readonly string[] = [
  "What did I miss?",
  "Hello, hello.",
  "Is this the queue for something?",
  "Don't stop on my account.",
  "Who are we talking about?",
  "There you all are.",
  "Can I hide over here with you?",
  "It's quieter over here.",
];

/** Said on leaving one. */
export const EXCUSES: readonly string[] = [
  "I need another drink.",
  "Back in a minute.",
  "Excuse me.",
  "I'll leave you to it.",
  "I've just seen somebody I know.",
  "Hold that thought.",
  "I'm going to find the cheese.",
  "Don't say anything interesting while I'm gone.",
];

/** Said when the person you're gossiping about walks up. */
export const AWKWARD: readonly string[] = [
  "Oh! Hello, {you}.",
  "{you}! We were just talking about boats.",
  "Anyway. Lovely weather.",
  "Nothing. Nobody. Hello.",
  "Shh. So, how about those pigeons?",
  "Ahem. Nice shoes, {you}.",
  "And that's why I never eat prawns. Oh, {you}!",
];

/** Said on being told a rumour. */
export const SYMPATHY: readonly string[] = [
  "No!",
  "I knew it.",
  "That explains the smell.",
  "Who told you that?",
  "You can't tell anyone.",
  "I heard the same thing, but worse.",
  "Well, that's my evening ruined.",
];

/** For when the language model can't think of anything to say about {you}. */
export const TOASTS: readonly string[] = [
  "I've never met {you}, but I've heard the footsteps.",
  "I've been watching {you} stand very still, and I respect it.",
  "Whoever invited {you} has a lot to answer for.",
  "I don't know what {you} does, but it's clearly working.",
  "I haven't heard a word from {you} all night, and frankly it's been a relief.",
];

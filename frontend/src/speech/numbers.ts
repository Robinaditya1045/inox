export const UNITS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
export const TEENS = [
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
export const TENS = [
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

/** Reads the words off one at a time, and only ever moves forward on a match. */
class Words {
  private at = 0;
  private readonly words: string[];

  constructor(words: string[]) {
    this.words = words;
  }

  get done(): boolean {
    return this.at === this.words.length;
  }

  take(...options: string[]): boolean {
    if (!options.includes(this.words[this.at])) return false;
    this.at += 1;
    return true;
  }

  /** The value of the next word if it is in the list, whose first word is worth `from`. */
  private value(list: string[], from: number, step = 1): number | null {
    const index = list.indexOf(this.words[this.at]);
    if (index < 0) return null;
    this.at += 1;
    return from + index * step;
  }

  unit(): number | null {
    return this.value(UNITS, 1);
  }

  /** 10 to 99. */
  tens(): number | null {
    const teen = this.value(TEENS, 10);
    if (teen !== null) return teen;
    const ten = this.value(TENS, 20, 10);
    return ten === null ? null : ten + (this.unit() ?? 0);
  }

  /** 1 to 9999, without the word thousand: "two fifty", "fifteen hundred". */
  hundreds(): number | null {
    const unit = this.unit();
    // "two fifty" is two hundred and fifty.
    const lead = unit ?? this.tens();
    if (unit !== null) {
      const rest = this.tens();
      if (rest !== null) return unit * 100 + rest;
    }
    if (!this.take("hundred")) return lead;
    const joined = this.take("and");
    const rest = this.tens() ?? this.unit();
    if (lead === null || (joined && rest === null)) return null;
    return lead * 100 + (rest ?? 0);
  }
}

/**
 * Reads a number the way people say bets: "two hundred and fifty", "two fifty",
 * "fifteen hundred", "one point five k". Null for anything that isn't one, rather
 * than a guess: "two three" is not five.
 */
export function wordsToNumber(words: string[]): number | null {
  const said = new Words(withOne(words));
  const first = said.hundreds();
  if (first === null) return null;

  if (said.take("point")) {
    const tenths = said.unit();
    if (tenths === null || !said.take("k", "thousand") || !said.done) {
      return null;
    }
    return first * 1000 + tenths * 100;
  }

  if (!said.take("thousand", "k")) return said.done ? first : null;
  const rest = said.done ? 0 : said.hundreds();
  return rest !== null && said.done ? first * 1000 + rest : null;
}

/** "A hundred" is one hundred, and so is a bare "hundred". The same for thousands. */
function withOne(words: string[]): string[] {
  const rest = words[0] === "a" ? words.slice(1) : words;
  const isRound = rest[0] === "hundred" || rest[0] === "thousand";
  return isRound ? ["one", ...rest] : words;
}

// Funniest One-Line Review of Your Own Life in 2026
// make.fun program/v1 entry: writes exactly one sentence to entry.txt.
//
// The sentence is chosen from a small hand-written candidate pool by
// a deterministic scoring pass that mirrors the published judge
// brief: a film critic's voice reviewing the writer's own year, a
// sharp self-roast, and a quick turn from setup to punchline that
// lands in one breath. No clock, no randomness and no network are
// read, so every run writes byte-identical output.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_CHARS = 200;
const MIN_CHARS = 1;

// Candidate reviews. The scoring below, not list order, decides
// which single sentence is submitted.
const CANDIDATES: string[] = [
  "Two stars: 2026 was an overlong sequel where the hero learned nothing, spent worse, and still somehow got renewed for another season.",
  "A rambling indie drama where I kept mistaking plot twists for progress, but the lead was too stubborn to walk out on.",
  "Critics call it a brave character study; I call it twelve months of the main character ignoring every note in the script.",
  "My 2026 had no plot, three false endings, and a hero whose big arc was finally reading the terms and conditions.",
  "It was a year of ups and downs, lessons learned, and memories made along the way.",
  "Five stars for effort, one for execution: the director clearly had a vision and no budget to shoot it.",
];

// Film-critic vocabulary that makes the line read as a review.
const CRITIC_VOICE: string[] = [
  "two stars",
  "five stars",
  "sequel",
  "indie drama",
  "character study",
  "critics call",
  "main character",
  "false endings",
  "director",
  "renewed",
  "season",
  "script",
  "arc",
];

// Self-roast markers: the joke is on the writer, not the year.
const SELF_ROAST: string[] = [
  "learned nothing",
  "spent worse",
  "ignoring every note",
  "mistaking plot twists",
  "no budget",
  "one for execution",
];

// Turn words where setup flips into punchline.
const TURNS: string[] = ["still somehow", "yet", "but", "and still", "somehow", "finally"];

// Warm, generic year-in-review filler the brief penalises.
const GENERIC: string[] = ["ups and downs", "lessons learned", "memories made", "along the way"];

interface Scored {
  line: string;
  score: number;
  reasons: string[];
}

function countHits(haystack: string, needles: string[]): number {
  let hits = 0;
  for (const needle of needles) {
    if (haystack.includes(needle)) hits += 1;
  }
  return hits;
}

function sentenceCount(line: string): number {
  // Count sentence-ending punctuation that is followed by a space or
  // the end of the line, so abbreviations cannot inflate the count.
  const matches = line.match(/[.!?]+(?=\s|$)/g);
  return matches ? matches.length : 0;
}

function turnPosition(line: string): number {
  const lower = line.toLowerCase();
  let earliest = -1;
  for (const marker of TURNS) {
    const at = lower.indexOf(marker);
    if (at >= 0 && (earliest < 0 || at < earliest)) earliest = at;
  }
  if (earliest < 0) return -1;
  return earliest / line.length;
}

function validate(line: string): string[] {
  const problems: string[] = [];
  if (line.length < MIN_CHARS) problems.push("empty line");
  if (line.length > MAX_CHARS) problems.push(`over ${MAX_CHARS} chars: ${line.length}`);
  if (line.trim() !== line) problems.push("leading or trailing whitespace");
  if (/[\r\n]/.test(line)) problems.push("contains a newline");
  if (sentenceCount(line) !== 1) problems.push(`not one sentence: ${sentenceCount(line)}`);
  if (!line.includes("2026") && !/my year|this year/i.test(line)) {
    problems.push("does not name the year under review");
  }
  if (/[^\x20-\x7e]/.test(line)) problems.push("non-printable or non-ASCII character");
  return problems;
}

function score(line: string): Scored {
  const lower = line.toLowerCase();
  const reasons: string[] = [];
  let total = 0;

  const critic = countHits(lower, CRITIC_VOICE);
  total += critic * 10;
  reasons.push(`critic voice x${critic}`);

  const roast = countHits(lower, SELF_ROAST);
  total += roast * 12;
  reasons.push(`self-roast x${roast}`);

  const pos = turnPosition(line);
  if (pos >= 0.45 && pos <= 0.85) {
    total += 16;
    reasons.push(`turn at ${pos.toFixed(2)}`);
  } else if (pos >= 0) {
    total += 4;
    reasons.push(`turn misplaced at ${pos.toFixed(2)}`);
  } else {
    reasons.push("no turn marker");
  }

  const generic = countHits(lower, GENERIC);
  total -= generic * 15;
  if (generic > 0) reasons.push(`generic filler x${generic}`);

  // One breath: reward lines near the middle of the budget.
  const ideal = 132;
  total -= Math.abs(line.length - ideal) / 8;
  reasons.push(`length ${line.length}`);

  // A colon verdict up front is a classic critic's opening.
  if (/^[^:]{3,24}:/.test(line)) {
    total += 6;
    reasons.push("verdict colon");
  }

  const commas = (line.match(/,/g) ?? []).length;
  total += Math.min(commas, 3) * 2;
  reasons.push(`commas x${commas}`);

  // Revision: a closing image that extends the film metaphor to the
  // very end (a renewal, a walkout, a missing budget) sticks better
  // than a line that drops the metaphor halfway through.
  if (/(season|walk out|budget|script|endings)\.?$/i.test(line)) {
    total += 8;
    reasons.push("closing film image");
  }

  return { line, score: total, reasons };
}

function choose(): Scored {
  const scored = CANDIDATES.map(score).filter((s) => validate(s.line).length === 0);
  if (scored.length === 0) throw new Error("no candidate passes validation");
  // Deterministic order: score desc, then shorter line, then lexical.
  scored.sort((a, b) => b.score - a.score || a.line.length - b.line.length || a.line.localeCompare(b.line));
  return scored[0];
}

function outputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  if (fromEnv && fromEnv.trim().length > 0) return fromEnv;
  return "/output";
}

function main(): void {
  const winner = choose();
  const problems = validate(winner.line);
  if (problems.length > 0) throw new Error(`chosen line invalid: ${problems.join("; ")}`);

  const dir = outputDir();
  mkdirSync(dir, { recursive: true });
  const target = join(dir, "entry.txt");
  const payload = `${winner.line}\n`;

  // Write via a temp file in the same directory, then rename, so a
  // reader never sees a half-written entry.
  const tmp = join(dir, ".entry.txt.tmp");
  writeFileSync(tmp, payload, "utf8");
  renameSync(tmp, target);

  // Read back and verify byte for byte before declaring success.
  const back = readFileSync(target, "utf8");
  if (back !== payload) throw new Error("read-back mismatch");
  const trimmed = back.trim();
  if (validate(trimmed).length > 0) throw new Error("read-back line fails validation");
  if ([...trimmed].length > MAX_CHARS) throw new Error("read-back line over limit");

  const digest = createHash("sha256").update(payload, "utf8").digest("hex");
  console.log(`entry.txt: ${trimmed.length} chars, sha256 ${digest}`);
  console.log(`score ${winner.score.toFixed(1)} (${winner.reasons.join(", ")})`);
  console.log(trimmed);
}

main();

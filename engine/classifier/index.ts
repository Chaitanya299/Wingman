// engine/classifier/index.ts: the rule-based classifier (plan/06, Classifier output). Pure: the prompt and session
// context go in, a ClassifierResult comes out; no I/O and no model call. Trigger words and points live in rules.json.
import type { ClassifierResult, Framework, Gate, MissingFact, Modifier, TaskType, Tier } from "../types.ts";
import rulesJson from "./rules.json";

type R = ClassifierResult;
type Size = R["size"];
type Risk = R["risk"];

interface TypeRule {
  framework: Framework;
  tier: Tier;
  tier_small?: Tier;
  size: Size;
  risk: Risk;
  output: R["output_kind"];
  context: R["context_need"];
  domain: R["domain"];
  needs: MissingFact[];
  signals: Record<string, number>;
}

export interface Rules {
  confidence: {
    base: number;
    per_point: number;
    cap: number;
    rival_penalty: number;
    min: number;
    close_ratio: number;
    single_signal_max: number;
  };
  default_type: TaskType;
  gate: { commands: string[]; reply: string[] };
  verbs: string[];
  lead_ins: string[];
  question_openers: string[];
  checks: { done: string[]; scope: string[]; vague: string[]; target: string[] };
  facts: Record<string, string[]>;
  risk: { high: string[]; medium: string[]; opus_outputs: R["output_kind"][] };
  size: { large: string[]; tiny: string[]; small: string[] };
  context: { outside_docs: string[]; whole_repo: string[] };
  output: { command: string[] };
  domains: Record<string, Record<string, number>>;
  symbol_stoplist: string[];
  hard_reasoning: TaskType[];
  types: Record<TaskType, TypeRule>;
}

export const RULES = rulesJson as unknown as Rules;

/** What the session knows. All optional: the first turn has none of it. */
export interface SessionContext {
  /** Claude's last reply, so the gate can tell an answer to its question from a new task. */
  last_reply?: string;
  /** Wingman's own commands; defaults to rules.json gate.commands. */
  commands?: string[];
  /** The previous classified prompt's mentions, for topic_shift. */
  previous?: { files: string[]; symbols: string[] } | null;
  /** Set only by the pipeline, from the Haiku call; never from the prompt. An unknown name is ignored. */
  task_type?: TaskType | null;
  /** Set only by the pipeline, from the Haiku call; never from the prompt. Kept only if valid and not task_type. */
  second_type?: TaskType | null;
}

// ---- Compiled once at load. Every config pattern matches whole words, case-insensitively. ----

// (?:^|\W) and not a lookbehind: same answer for .test(), and about 17x faster in Bun's regex engine.
const word = (src: string) => `(?:^|\\W)(?:${src})(?!\\w)`;
const anyOf = (srcs: string[]) => new RegExp(srcs.map(word).join("|"), "i");
const points = (m: Record<string, number>) =>
  Object.entries(m)
    .filter(([k]) => !k.startsWith("_"))
    .map(([src, n]) => [new RegExp(word(src), "i"), n] as const);
const score = (sig: ReturnType<typeof points>, text: string) => {
  let pts = 0;
  let hits = 0;
  for (const [re, p] of sig) if (re.test(text)) [pts, hits] = [pts + p, hits + 1];
  return { pts, hits };
};
const entries = <T>(o: Record<string, T>) => Object.entries(o).filter(([k]) => !k.startsWith("_"));

const TYPES = (entries(RULES.types) as [TaskType, TypeRule][]).map(([name, t]) => ({ name, ...t, sig: points(t.signals) }));
type TypeEntry = (typeof TYPES)[number];
const DOMAINS = entries(RULES.domains).map(([d, m]) => ({ d: d as R["domain"], sig: points(m) }));

const LEAD = `(?:\\s*(?:${RULES.lead_ins.join("|")})(?!\\w))*`;
// The end of a verb: not a longer word, and not a file or path named like a verb (deploy.sh, test-utils.ts, build/x,
// build/test/x.ts, deploy/). A verb that ends a sentence ("Then deploy.") or starts a slash chain of listed verbs that
// itself ends like a verb (deploy/rollback, add/remove/rename) still counts. A shorter part of a chain is always
// followed by "/" and a letter, which the inner check rejects, so backtracking cannot let a path in; time stays linear.
const VERBS = RULES.verbs.join("|");
const FILE_AFTER = `\\.\\w|-[\\w-]*\\.\\w`; // .sh, -utils.ts
const VERB_END = `(?![\\w']|${FILE_AFTER}|\\/(?!(?:${VERBS})(?:\\/(?:${VERBS}))*(?![\\w']|${FILE_AFTER}|\\/\\w)))`;
// A job starts a clause (prompt start, a comma or full stop, "and", "then") with an action verb.
const JOB_RE = new RegExp(`(?:^|[,;\\n]|[.!?:](?=\\s)|\\s(?:and|then|also|plus)(?=\\s))${LEAD}\\s*(?:${VERBS})${VERB_END}`, "gi");
const QUESTION_RE = new RegExp(`^${LEAD}\\s*(?:${RULES.question_openers.join("|")})(?![\\w'])`, "i");
const OPENS_WITH_JOB = new RegExp(`^${LEAD}\\s*(?:${VERBS})${VERB_END}`, "i");
const JOINER = /^[,;\n.!?:]?\s*(?:(?:and|then|also|plus)\s)?/i;
const CLAUSE_END = /[,;\n]|[.!?:](?=\s|$)|\s(?:and|then|also|plus)\s/i;

/** Does the text open with an action verb, after lead-ins such as "please"? */
export const opensWithJob = (text: string) => OPENS_WITH_JOB.test(text.trim());

const DONE = anyOf(RULES.checks.done);
const DONE_ALL = new RegExp(DONE.source, "gi");
const SCOPE = anyOf(RULES.checks.scope);
const VAGUE = anyOf(RULES.checks.vague);
const TARGET = anyOf(RULES.checks.target);
const FACTS = Object.fromEntries(entries(RULES.facts).map(([k, v]) => [k, anyOf(v)]));
const RISK_HIGH = anyOf(RULES.risk.high);
const RISK_MEDIUM = anyOf(RULES.risk.medium);
const LARGE = anyOf(RULES.size.large);
const TINY = anyOf(RULES.size.tiny);
const SMALL = anyOf(RULES.size.small);
const OUTSIDE = anyOf(RULES.context.outside_docs);
const WHOLE = anyOf(RULES.context.whole_repo);
const COMMAND = anyOf(RULES.output.command);
const STOP = new Set(RULES.symbol_stoplist.map((s) => s.toLowerCase()));

const SIZES: Size[] = ["tiny", "small", "medium", "large"];
const RISKS: Risk[] = ["low", "medium", "high"];
const TIERS: Tier[] = ["haiku", "sonnet", "opus", "fable"];

// ---- Mentions: files, symbols ----

const EXT =
  "ts|tsx|js|jsx|mjs|cjs|py|go|rs|rb|java|kt|swift|c|cc|cpp|h|hpp|cs|php|css|scss|sass|less|html|vue|svelte|json|jsonl|md|mdx|ya?ml|toml|ini|sql|sh|bash|zsh|csv|tsv|txt|lock|xml|graphql|proto|tf|lua|ex|exs|dart|ipynb|gradle";
const W = "\\p{L}\\p{N}_"; // \w with letters and digits of any script, so café.ts counts
const FILE_RE = new RegExp(
  [
    `(?<![${W}/.-])(?:~?\\.{0,2}\\/)?(?:[${W}.-]+\\/)*[${W}-]+(?:\\.[${W}-]+)*\\.(?:${EXT})(?![${W}-])`, // a/b.ts, utils.py
    `(?<![${W}:/.])\\/[${W}.-]+(?:\\/[${W}.-]+)+`, // /api/search, /Users/me/app
    `(?<![${W}/])(?:~|\\.{1,2})\\/[${W}./-]+`, // ./src, ~/bin
    `(?<![${W}.])\\.(?:env|gitignore|github|npmrc|nvmrc|eslintrc|prettierrc)[${W}./-]*`,
    `\\b(?:Dockerfile|Makefile|Procfile|Gemfile|Jenkinsfile)\\b`,
  ].join("|"),
  "gu",
);
// `code`, camelCase, PascalCase with two humps, snake_case, SCREAMING_SNAKE, name()
const SYMBOL_RE =
  /`([^`\n]+)`|\b([a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[a-z][a-z0-9]*_[a-z0-9_]*[a-z0-9]|[A-Z][A-Z0-9]*_[A-Z0-9_]+|\w+(?=\(\)))\b/g;

const uniq = <T>(xs: T[]) => [...new Set(xs)];

function mentions(text: string) {
  const plain = text.replace(/https?:\/\/\S+/g, " ");
  const files = uniq([...plain.matchAll(FILE_RE)].map((m) => m[0]).filter((f) => !STOP.has(f.toLowerCase())));
  const symbols = uniq(
    [...plain.matchAll(SYMBOL_RE)]
      .map((m) => (m[1] ?? m[2] ?? "").trim())
      .filter((s) => s && !STOP.has(s.toLowerCase()) && !files.includes(s)),
  );
  return { files, symbols };
}

// ---- Task type scores ----

type Ranked = { t: TypeEntry; pts: number; hits: number };
const rank = (text: string): [Ranked, Ranked, ...Ranked[]] =>
  TYPES.map((t) => ({ t, ...score(t.sig, text) })).sort((a, b) => b.pts - a.pts) as [Ranked, Ranked, ...Ranked[]];

const atLeast = <T>(order: T[], a: T, b: T) => (order.indexOf(a) >= order.indexOf(b) ? a : b);

/** The gate for a clarity score: 5 sends as written, 3 or 4 a light rewrite, 0 to 2 a full rewrite. */
export const gateFor = (score: number): Gate => (score >= 5 ? "send_as_written" : score >= 3 ? "light_rewrite" : "full_rewrite");

/** Labels a typed prompt on the seven axes, with the clarity score and gate. Call only after the gate's control check. */
export function classify(prompt: string, ctx: SessionContext = {}): ClassifierResult {
  const text = prompt.replace(/[ \t]+/g, " ").trim();
  const { files, symbols } = mentions(text);
  const named = files.length > 0 || symbols.length > 0 || TARGET.test(text);
  const has_check = DONE.test(text);
  const scoped = SCOPE.test(text);

  // Jobs: clauses that open with an action verb. A later clause that only states the done-check ("test suite must
  // pass", "make sure npm test passes") is not a job. Two jobs of different types give a main type and a
  // second_type; the main one is the job on the higher tier, the first one on a tie.
  const starts = [...text.matchAll(JOB_RE)]
    .map((m) => m.index)
    .filter((s, i) => i === 0 || !DONE.test(text.slice(s).replace(JOINER, "").split(CLAUSE_END)[0] ?? ""));
  const question = starts.length === 0 && (QUESTION_RE.test(text) || text.endsWith("?"));
  const one_action = starts.length === 1 || question;
  // "Ask only if unclear" (developer, 5 December 2026): two clear actions are a main job plus a second job, so the
  // action is not missing. The clarity test still scores only one action as clear.
  const clear_action = one_action || starts.length === 2;
  // Type scores leave out the done-check words of later clauses, so "test suite must pass" does not vote for tests,
  // while the clause's own action ("rename X so npm test passes") still does.
  let ranked = rank(
    text
      .split(CLAUSE_END)
      .map((c, i) => (i === 0 ? c : c.replace(DONE_ALL, " ")))
      .join(", "),
  );
  let second_type: TaskType | null = null;
  if (starts.length > 1) {
    const jobs = starts.map((s, i) => rank(text.slice(s, starts[i + 1]))).filter((r) => r[0].pts > 0);
    const byTier = jobs.sort((a, b) => TIERS.indexOf(b[0].t.tier) - TIERS.indexOf(a[0].t.tier));
    const main = byTier[0];
    const other = main && byTier.find((r) => r[0].t.name !== main[0].t.name);
    if (main && other) [ranked, second_type] = [main, other[0].t.name];
  }

  const [top, next] = ranked;
  const c = RULES.confidence;
  let raw = top.pts === 0 ? c.base : Math.min(c.cap, c.base + c.per_point * top.pts) - c.rival_penalty * (next.pts / top.pts);
  if (top.hits === 1) raw = Math.min(raw, c.single_signal_max); // one trigger word is a guess, not a decision
  const confidence = Math.round(raw * 100) / 100;
  const close = top.pts > 0 && next.pts / top.pts >= c.close_ratio;
  // The value comes from a model's reply, so only a known type name counts.
  const known = (name: unknown) => TYPES.find((x) => x.name === name);
  const chosen = known(ctx.task_type);
  const t = chosen ?? (top.pts > 0 ? top.t : known(RULES.default_type)!);
  if (chosen) second_type = known(ctx.second_type)?.name ?? null;
  if (second_type === t.name) second_type = null;

  // A question about fix-type work wants an answer, not a change.
  const output_kind = COMMAND.test(text) ? "command" : question && t.output === "code_change" ? "answer" : t.output;
  // An answer cannot have a done-check or a scope, so it is not marked down or asked for them.
  const answers = output_kind === "answer";
  const hasFact = (f: MissingFact): boolean =>
    f === "action"
      ? clear_action
      : f === "target"
        ? named
        : f === "done_check"
          ? has_check || answers
          : f === "scope"
            ? scoped || answers
            : (FACTS[f]?.test(text) ?? false);
  const missing = uniq<MissingFact>([...(clear_action ? [] : (["action"] as const)), ...t.needs.filter((f) => !hasFact(f))]);

  // The clarity test, one point each. ponytail: "fix X" with no symptom counts as vague, which is what makes
  // plan/06's "fix the login" score 1; widen to other types if the evaluation set says so.
  const vague = VAGUE.test(text) || (/\bit\b/i.test(text) && !named) || (t.needs.includes("symptom") && !hasFact("symptom"));
  const clarity_score = [one_action, named, hasFact("done_check"), hasFact("scope"), !vague].filter(Boolean).length;
  const ambiguity = clarity_score >= 5 ? "clear" : clarity_score >= 3 ? "partly_clear" : "vague";

  const size: Size = LARGE.test(text)
    ? "large"
    : TINY.test(text)
      ? "tiny"
      : SMALL.test(text)
        ? "small"
        : files.length === 1 && SIZES.indexOf(t.size) > 1
          ? "small"
          : t.size;
  const risk = atLeast(RISKS, t.risk, RISK_HIGH.test(text) ? "high" : RISK_MEDIUM.test(text) ? "medium" : "low");
  const context_need = OUTSIDE.test(text)
    ? "outside_docs"
    : WHOLE.test(text)
      ? "whole_repo"
      : files.length || symbols.length
        ? "named_files"
        : t.context;
  // The type's default domain gets one point, so it wins ties and prompts with no domain words.
  const domain = DOMAINS.map(({ d, sig }) => ({ d, pts: score(sig, text).pts + (d === t.domain ? 1 : 0) })).sort(
    (a, b) => b.pts - a.pts,
  )[0]!.d;

  let tier_hint = t.tier_small && (size === "tiny" || size === "small") ? t.tier_small : t.tier;
  if (RULES.risk.opus_outputs.includes(output_kind) && (risk === "high" || size === "large")) tier_hint = atLeast(TIERS, tier_hint, "opus");

  // plan/06, How the axes change the brief, in its order. Rule 1 asks only when a fact is missing. Rule 5 (a file to
  // copy) comes from the pipeline's input and rule 7 (the role line) from `domain`, so neither is a modifier.
  const ask = ambiguity === "vague" && missing.length > 0;
  const modifiers = uniq(
    [
      ask ? (size === "large" ? "interview" : "ask_one_question") : null,
      ...(risk === "high" ? (["guardrails", "plan_before_edit", "reviewer_pass"] as const) : []),
      ...(size === "large" ? (["plan_step", "subagents"] as const) : []),
      context_need === "whole_repo" ? "scout_first" : context_need === "outside_docs" ? "docs_lookup" : null,
      RULES.hard_reasoning.includes(t.name) ? "hypotheses_first" : null,
    ].filter((m): m is Modifier => m !== null),
  );

  // ponytail: a topic shift is named files or symbols with no overlap with the previous prompt's; a model call or
  // embeddings would catch shifts that name nothing.
  const prev = ctx.previous;
  const before = prev ? [...prev.files, ...prev.symbols] : [];
  const now = [...files, ...symbols];
  const topic_shift = before.length > 0 && now.length > 0 && !now.some((x) => before.includes(x));

  return {
    prompt,
    clarity_score,
    gate: gateFor(clarity_score),
    task_type: t.name,
    second_type,
    framework: t.framework,
    size,
    risk,
    ambiguity,
    context_need,
    output_kind,
    domain,
    confidence,
    decided_by: chosen ? "haiku" : confidence < c.min || close ? "needs_model" : "rules",
    missing,
    mentions: { files, symbols, has_check },
    modifiers,
    tier_hint,
    topic_shift,
  };
}

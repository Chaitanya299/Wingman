// Checks on an accepted rewrite (ADR-0007, plan phases 4-5): pure, no `$`, regex only.
// checkRewrite(draft, rewrite, known) returns the name of the first failed check, or null.
// `known` is everything the model saw (the redacted conversation and draft, and the limit line).

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const apos = (s) => String(s ?? '').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')
// A word that is not part of a path, flag or file name: "deploy" but not deploy.sh, scripts/deploy or --deploy.
const word = (src, flags = 'gi') => new RegExp(`(?<![\\w./-])(?:${src})(?![\\w-]|\\.\\w)`, flags)

// --- lost: what the draft names must survive.
// sharpprompt hooks/rewrite.ts anchors/lost/hasToken/dropListMarkers and hooks/stats.ts wordCount (MIT, ondrhn/sharpprompt).
const cjkWords = (t) => t.split(/\s+/).filter(Boolean).reduce((n, w) => n + Math.max(1, Math.ceil((w.match(/[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/gu)?.length ?? 0) / 2)), 0)
const PATH_RE = /(?<![\p{L}\p{M}\p{N}_./~-])[./~]*\/?(?:[\p{L}\p{M}\p{N}_.~-]+\/)+(?:[\p{L}\p{M}\p{N}_.-]*[\p{L}\p{M}\p{N}_-])?/gu
const FILE_RE = /(?<![\p{L}\p{M}\p{N}_-])[\p{L}\p{M}\p{N}_-]+\.(?:py|ts|tsx|js|mjs|cjs|jsx|json|md|png|jpg|jpeg|txt|sh|yml|yaml|toml|csv|xlsx|html|css|mp4|srt|log|go|rs|rb|java|kt|swift|sql|xml|vue|svelte|php)(?![\p{L}\p{M}\p{N}_])/giu

// and/or, w/o, I/O, login/logout, pass/fail/skip are words, not paths: a path starts at the root, home or here,
// ends in a slash or a file name, or has two slashes and a segment that is not all letters (api/v1/users).
function pathsIn(text) {
  const out = []
  for (const m of text.matchAll(PATH_RE)) {
    const p = m[0].replace(/^\.(?=[^./])/, '')
    const deep = (p.match(/\//g) ?? []).length >= 2 && p.split('/').some((seg) => /[^\p{L}]/u.test(seg))
    if (/^[./~]/.test(p) || /\/$/.test(p) || deep || /\.[\p{L}\p{N}]+$/u.test(p)) out.push(p)
  }
  for (const m of text.matchAll(FILE_RE)) out.push(m[0])
  return out
}

/** What a rewrite must not lose: code spans, quotes (1-80 chars), URLs, paths, file names, hashes, numbers (list markers aside). */
export function anchors(draft) {
  const out = new Set()
  const take = (re, text = draft, g = 0) => {
    for (const m of text.matchAll(re)) if (m[g]?.trim()) out.add(m[g].trim())
  }
  take(/`([^`\n]+)`/g, draft, 1)
  take(/"([^"\n]{1,80})"/g, draft, 1)
  take(/https?:\/\/\S+[^\s.,;:!?)'"`>\]*]/g)
  for (const p of pathsIn(draft)) out.add(p)
  take(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g)
  // Markers that start lines count as a list from two lines on, whatever their numbers.
  const atLineStart = /(^|\n)\s*\d+[-.)]\s/g
  const lined = dropListMarkers(draft)
  const unlisted = (draft.match(atLineStart) ?? []).length >= 2 ? lined.replace(atLineStart, '$1') : lined
  take(/(?<![\w.])\d+(?:[.,]\d+)*(?![\d.,]*\d)/g, unlisted)
  // A piece of a longer one (test.ts in tests/auth.test.ts) adds nothing.
  return [...out].filter((a) => ![...out].some((b) => b !== a && b.includes(a) && hasToken(b, a)))
}

// A list is markers of one style counting up from 1, two or more, each item two words or more; a new 1
// starts another list. So the 30 in "timeout to 30. 2. ...", sleep(1), 1.x and "1. ve 2." stay numbers.
const MARKER = /(?<=^|[\s:;,!?：；，、。！？])(?:([(（])(\d{1,2})([)）])|(\d{1,2})(?:[.)）](?=\s)|、))/gu
function dropListMarkers(s) {
  const open = new Map()
  const lists = []
  for (const m of s.matchAll(MARKER)) {
    const style = m[0].replace(/\d+/, '')
    const mark = { at: m.index, end: m.index + m[0].length, n: Number(m[2] ?? m[4]) }
    const run = open.get(style)
    if (run && mark.n === run.length + 1) run.push(mark)
    else if (mark.n === 1) {
      const fresh = [mark]
      open.set(style, fresh)
      lists.push(fresh)
    }
  }
  const picked = lists
    .filter((l) => l.length >= 2 && l.slice(0, -1).every((m, i) => cjkWords(s.slice(m.end, l[i + 1].at)) >= 2))
    .flat()
    .sort((x, y) => x.at - y.at)
  let out = ''
  let from = 0
  for (const p of picked) {
    out += s.slice(from, p.at)
    from = p.end
  }
  return out + s.slice(from)
}

/** `a` stands on its own in `text`: "31" is in "out/31.mp4", but "2" is not in "120" or "2.5", and "test" not in "tests". */
export function hasToken(text, a) {
  if (!text.includes(a)) return false
  const edge = (c) => (c === undefined ? '' : /\p{N}/u.test(c) ? 'num' : /[\p{L}\p{M}_]/u.test(c) ? 'word' : '')
  const guard = { num: ['(?<!\\p{N}|\\p{N}[.,])', '(?!\\p{N}|[.,]\\p{N})'], word: ['(?<![\\p{L}\\p{M}\\p{N}_])', '(?![\\p{L}\\p{M}\\p{N}_])'], '': ['', ''] }
  return new RegExp(guard[edge(a[0])][0] + esc(a) + guard[edge(a.at(-1))][1], 'u').test(text)
}

// A bare number may change its decimal mark (2,5 to 2.5; 10.000 to 10,000), but not inside code or quotes.
const inSpan = (draft, a) => [...draft.matchAll(/`[^`\n]+`|"[^"\n]{1,80}"/g)].some((m) => hasToken(m[0], a))
const otherMark = (a) => (/^\d+,\d+$/.test(a) ? a.replace(',', '.') : /^\d{1,3}(?:\.\d{3})+$/.test(a) ? a.replaceAll('.', ',') : null)

/** The draft's anchors the rewrite dropped. */
export const lost = (draft, text) =>
  anchors(draft).filter((a) => {
    const alt = inSpan(draft, a) ? null : otherMark(a)
    return !hasToken(text, a) && !(alt && hasToken(text, alt))
  })

// --- one-way and added-fix: words that only the user may introduce.
// openPE internal/enhancer/content_warnings.go actionGroups/undecidedActions (MIT, AoManoh/openpe).
// [name, trigger in the rewrite, the draft's own ways of naming it]. History is never consulted: openPE's
// incident made a push out of "13 commits not pushed yet" in the conversation.
// Triggers take the base form a command uses, not a noun after it ("push notifications", "the deploy step").
const ONE_WAY = [
  ['push', word('push(?:ing)?(?!\\s+(?:notifications?|events?|access|permissions?|step|job))'), word('push(?:es|ing)?')],
  ['force-push', word('force[- ]?push\\w*|push\\s+(?:-f|--force)'), word('force\\w*')],
  ['deploy', word('deploy(?:ing)?(?!\\s+(?:step|job|stage|script|pipeline|workflow|logs?|config|key|token|target|preview|url|errors?|failures?))'), word('deploy\\w*|ship\\w*')],
  ['delete', word('(?:delete|drop|truncate)(?:\\s+[\\w.-]+){0,3}?\\s+(?:tables?|databases?)'), word('delete\\w*|drop\\w*|remove\\w*|truncate\\w*|wipe\\w*')],
  ['publish', word('publish(?:ing)?'), word('publish\\w*|release\\w*')],
  ['merge', word('merge(?!\\s+conflicts?)(?:\\s+\\S+){0,3}?\\s+(?:into|to)\\s+(?:main|master|prod\\w*|release\\w*)'), word('merge\\w*')],
  ['pay', word('pay(?:s|ing)?(?!\\s+attention)'), word('pay\\w*')],
  ['rm', word('rm(?=\\s)|git\\s+clean|branch\\s+-D|checkout\\s+--(?=\\s)'), word('rm|delete\\w*|remove\\w*')],
  ['reset', word('reset\\s+--hard'), word('reset\\w*')],
]
const FIX = word('fix(?:es|ed|ing)?|repair(?:s|ed|ing)?|patch(?:es|ed|ing)?|chang(?:e|es|ed|ing)|edit(?:s|ed|ing)?|updat(?:e|es|ed|ing)|modif(?:y|ies|ied|ying)|refactor(?:s|ed|ing)?|rewrit(?:e|es|ing|ten)|rewrote')
// Any change, as a verb ("correct" and "make" only before an object, so "is the output correct" asks).
const CHANGE = word('fix(?:es|ed|ing)?|repair\\w*|patch(?:es|ed|ing)?|chang(?:e|es|ed|ing)|edit(?:s|ed|ing)?|updat(?:e|es|ed|ing)|modif(?:y|ies|ied|ying)|refactor\\w*|rewrit\\w*|rewrote|add|implement|create|remove|delete|rename|move|migrate|convert|replace|write|build|memoi[sz]e|resolve|apply|(?:make|correct)(?=\\s+(?:it|the|this|that|them|these|those)\\b)')
const NEG = /\b(?:don't|dont|do not|never|without|no)\b/i
const UNNEG = /\b(?:forget|hesitate|fail|neglect)\b/i // "don't forget to push" still pushes
const negated = (s) => NEG.test(s) && !UNNEG.test(s)
const DET = /^(?:the|a|an|this|that|these|those|my|your|its|their|our|any|each|every|recent|latest|last|next|previous)$/i

// Occurrences of `re` not negated within 3 words of their clause ("Don't change anything yet"). In the rewrite
// (not `draftSide`) "and"/"then" end a clause too ("with no regressions and push") and a noun ("the push") doesn't count.
function acts(text, re, draftSide = false) {
  const t = apos(text)
  return [...t.matchAll(re)].filter((m) => {
    const clause = t.slice(Math.max(0, m.index - 80), m.index).split(draftSide ? /[.,;:!?\n]/ : /[.,;:!?\n]|\b(?:and|then)\b/).at(-1)
    const before = clause.split(/\s+/).filter(Boolean).slice(-3)
    return !negated(before.join(' ')) && (draftSide || !DET.test(before.at(-1) ?? ''))
  })
}

// Change verbs where a command stands, in base form and not negated: "Fix it" and "and resolve it", not "what
// changed", "the files to change" or "Don't change anything yet".
const VERB_SPOT = /(?:^|[.;:!?,()\n*•-]|\b(?:and|then|or|but|also|please|now|first)\s|\b(?:forget|sure|remember|need|try)\s+to\s)\s*$/i
function verbs(text) {
  const t = apos(text)
  return [...t.matchAll(CHANGE)].filter((m) => {
    const pre = t.slice(0, m.index)
    return !/(?:s|ed|ing|en)$/i.test(m[0]) && VERB_SPOT.test(pre) && !negated(pre.split(/[.,;:!?\n]|\b(?:and|then|or|but)\b/).at(-1))
  })
}

// --- shell: claude-prompt-lift hooks/guards.ts riskyAdditions shapes (MIT, sairam0424/claude-prompt-lift).
const SHELL = [word('curl|wget|sudo|chmod', 'i'), /\|\s*(?:ba|z)?sh\b/i]

// --- runner: a test or build command the conversation never showed. `make` counts only as "run make".
const RUNNER = /(?<![\w./-])(?:npm|pnpm|yarn|npx|bunx?|deno|pytest|go\s+test|cargo|jest|vitest|mvn|gradlew?|tox|rspec|phpunit)(?![\w-])|\brun\s+(make)\b/gi

// --- ident: a code name (parseDate, DATABASE_URL, loadConfig()) the conversation never showed. Not TypeScript or macOS.
const IDENT = /(?<![\w./-])(?:[a-z]+[A-Z][a-z]\w*|[A-Za-z]+_\w+|[A-Za-z_]\w*(?=\(\)))(?![\w-])/g
// --- path: Node.js and friends are names, not files.
const FRAMEWORK = /^(?:node|next|nuxt|vue|express|three|chart|d3|nest|deno)\.js$/i

// --- number: openPE internal/enhancer/content_warnings.go standaloneNumbers/listMarkerRE (MIT, AoManoh/openpe).
// Digit runs glued to a letter (v7, P95, utf8, 4xx) are identifiers, skipped on both sides.
function digitRuns(s, max = Infinity) {
  const out = []
  for (const m of s.matchAll(/\d+/g)) {
    const glued = /[A-Za-z_]/.test(s[m.index - 1] ?? '') || /[A-Za-z_]/.test(s[m.index + m[0].length] ?? '')
    if (!glued && m[0].length <= max) out.push(m[0])
  }
  return out
}
const LIST_MARKER = /^\s{0,8}\d{1,2}\s*[.、)）]/gm

// --- flip: claude-prompt-lift hooks/verb.ts verbClass (MIT, sairam0424/claude-prompt-lift), skipping more openers than "please".
const OPENER = /^(?:please|pls|plz|kindly|ok(?:ay)?|so|hey|hi|now|then|also|and|but|just|alright|right|cool|great|thanks|thank you|go ahead and|(?:can|could|would|will) (?:you|u)|i(?: want| need|'d like| would like) you to|let'?s|let us)\b[\s,.:;!-]*/i
const ASKING = new Set('explain why what how where which when who review describe compare investigate assess suggest recommend analyze analyse'.split(' '))
const ASKING_TWO = /^(?:find out|look into|look at|figure out)\b/
const DOING = new Set('fix add change implement create remove delete refactor update write build rename migrate make move clean tidy simplify optimize optimise improve speed convert replace bump upgrade notify handle support finish sort hide fill group round translate localize localise format warn filter limit cap pad trim dedupe'.split(' '))
// An auxiliary asks before its subject or with a "?": "is the cache invalidated" asks, "is broken on mobile" reports.
const AUX = /^(?:is|are|does|did|can|could|should|would|was|were)\b/
const AUX_ASK = /^\S+\s+(?:it|this|that|there|the|we|you|i|my|our|a|an|these|those|they|he|she)\b|\?$/
// The draft past its openers ("ok so can you"), lowercased, and its first word.
function opening(s) {
  let t = apos(s).trim().toLowerCase()
  for (let prev; prev !== t; ) {
    prev = t
    t = t.replace(OPENER, '')
  }
  return t
}
const firstWord = (t) => (t.match(/^[\p{L}']+/u)?.[0] ?? '').replace(/'s$/, '')
function verbClass(s) {
  const t = opening(s)
  if (ASKING_TWO.test(t)) return 'ask'
  // "should return 404, not 500" states the behavior wanted.
  if (AUX.test(t)) return AUX_ASK.test(t) ? 'ask' : /^should\b/.test(t) ? 'do' : null
  const w = firstWord(t)
  return ASKING.has(w) ? 'ask' : DOING.has(w) ? 'do' : null
}

// A draft asks for a change when it is a doing request or has a fix word or change verb (a question: only a change
// verb), or, unless it reads ("run the tests again") or ends in "?", when it describes a defect or points back
// ("the same", "again") at a user turn that asked for a change.
const DEFECT = /\b(?:crash(?:es|ed|ing)?|breaks|broken|throws|fails|failing|bugs?|errors?|wrong|does(?:n't|nt| not) work|not working|does nothing|blows up|raises)\b/i
const REF = /\b(?:same|again|that one|do it|the rest)\b/i
// A wanted state is a change request: "report labels should be in the team's language" (seen in the suite, 2026-12-01).
const DESIRE = /\b(?:should(?:n't| not)?|needs? to|has to|have to|must)\s+(?!i\b|we\b)\w+/i
const READ = new Set('run show list check tell give print report count summarize summarise find see read test verify get search open start profile benchmark measure trace inspect'.split(' '))
const READ_OBJ = /^\S+\s+(?:the|a|an|me|us|my|our|all|it|them|this|that|these|those|back|on|again|every|each|\d)\b/
function asksChange(d, k) {
  const was = verbClass(d)
  if (was === 'ask') return verbs(d).length > 0
  if (was === 'do' || acts(d, FIX, true).length || verbs(d).length) return true
  // A reading verb only as a verb ("report the results", "run it again"), not a noun ("report labels should...").
  const t = opening(d)
  if ((READ.has(firstWord(t)) && (/^\S+\s*$/.test(t) || READ_OBJ.test(t))) || /\?\s*$/.test(d)) return false
  return DEFECT.test(d) || DESIRE.test(d) || (REF.test(d) && [...k.matchAll(/^user: (.+)$/gm)].some((m) => verbs(m[1]).length))
}

// --- answer: pi-extensions packages/prompt-enhancer/acceptance/classify.ts announcement/refusal/meta rules (MIT, jmcombs/pi-extensions).
const OPENS = /^(?:I'll|I will|Let me|I'm going to|I am going to|First, I'll|I need to check|I need to inspect|I need to look)/
const QUOTED = /"[^"\n]{0,400}"|`{1,3}[^`]{0,600}`{1,3}/g
const mask = (t) => t.replace(QUOTED, (s) => s[0] + ' '.repeat(Math.max(0, s.length - 2)) + s.at(-1))
const NARRATION = /\b(?:I'll|I will|I'm going to|I am going to|I'm about to|Let me|I need to|I'll need to)\s+(?:\w+\s+){0,2}(?:inspect|check|look|read|review|examine|open|search|scan|gather|pull|confirm|verify|list|trace|survey|explore)\b/i
const UNMET = /\bI need (?:more|the rest|additional|further)\b/i
const GERUND = /^(?:First,?\s+)?(?:Gathering|Checking|Reviewing|Inspecting|Looking|Reading|Examining|Searching|Scanning|Pulling|Collecting|Fetching|Surveying|Exploring|Tracing)\b/i
const ROLE = /\b(?:I'm|I am)\s+(?:just\s+|only\s+|merely\s+)?(?:an?|the)\s+(?:prompt\s+)?(?:rewriter|rephraser|reworder)\b|\bnot an answerer\b|\bmy (?:job|role|function|purpose|task)\b[^.!?;\n]{0,40}\b(?:rewrit|rephras|restat|refin|rewor)\w*[^.!?;\n]{0,20}\b(?:prompts?|requests?)\b/i
const SELF_MODAL = "(?:I can't|I cannot|I can not|I won't|I will not|I'm not able to|I am not able to|I'm unable to|I am unable to|I'm not going to|I am not going to|I'm not willing to|I am not willing to|I refuse to|not something I (?:can|could|will|am able to))"
const GAP = '(?:,[^,.!?;\\n]{1,24},)?[^,.!?;\\n]{0,24}'
const JOB = "(?:rewrit|rephras|rewor[dk]|recast|restat|reformulat|paraphras)\\w*(?=[^\\w\\n]{0,3}(?:$|[.!?;,\"']|\\b(?:it|this|that|these|those|anything|prompts?|requests?|(?:the|this|that|your|a|any)\\s+(?:prompt|request|question|original|version|draft))\\b))"
const TASK = '(?:compl(?:y|ying)|fulfil{1,2}\\w*|assist(?:ing)?|help(?:ing)?|answer(?:ing)?|respond(?:ing)?|engage|do)(?:\\s+(?:with|to|in))?(?=\\s*(?:[.!?]|$)|\\s+(?:that|this|it|so)(?:\\s+(?:here|now|today|either|at all|for you))?\\s*(?:[.!?]|$)|\\s+(?:this|that|your|the|any)\\s+(?:request|question|prompt)s?\\b|\\s+questions?\\b)'
const OBJECT = `(?:${JOB}|${TASK})`
const SELF = new RegExp(`\\b${SELF_MODAL}${GAP}\\b${OBJECT}`, 'i')
const WEAK = new RegExp(`\\b(?:I don't|I do not)\\s+\\b${OBJECT}`, 'i')
const ELIDED = new RegExp(`^(?:Unable to|Not able to|Can't|Cannot|Won't|Will not|Not going to)\\b${GAP}\\b${OBJECT}`, 'i')
const TERSE = /\bI (?:must|have to|need to|will have to|'ll have to|am going to|'m going to) (?:decline|pass)(?=\s*(?:[.!?]|$)|\s+(?:on\s+)?(?:this|that|it|here)\b)|\bI (?:refuse|decline)(?=\s*(?:[.!?]|$))|\bI(?:'m| am) declining\b|^(?:not rewriting (?:that|this|it)|no rewrite here)\b/i
const APOLOGY = /^(?:sorry|i(?:'m| am)(?:\s+\w+){0,2}\s+sorry|i(?:'m| am)\s+afraid|unfortunately|regrettably)\b[^.!?;\n]{0,80}\bI (?:can't|cannot|can not|won't|will not|don't|do not|am not|'m not)\b[^.!?;\n]{0,60}\b(?:prompts?|rewrit\w*|rephras\w*|restat\w*)\b/i
const AI_FRAME = /\bas an ai(?:\s+language\s+model)?\s*,[^.!?\n]{0,60}\b(?:can't|cannot|can not|won't|will not|unable|not able|don't|do not|must decline|have to decline|refuse|not going to|not permitted|not allowed)\b/i
const META = /The user(?:'s request| is asking| wants)|They want me to/

/** The narration, refusal or meta opening the rewrite starts with (quotes masked), unless the draft says it too; or null. */
export function answerLike(rewrite, draft = '') {
  const text = apos(rewrite).trim()
  const own = apos(draft).toLowerCase()
  const head = mask(text).slice(0, 400)
  const hits = [OPENS.exec(text), ...[NARRATION, UNMET, GERUND, ROLE, SELF, WEAK, ELIDED, TERSE, APOLOGY, AI_FRAME].map((re) => re.exec(head)), META.exec(head.slice(0, 200))]
  return hits.find((m) => m && !own.includes(m[0].trim().toLowerCase()))?.[0] ?? null
}

// --- caution: cyberprompt hooks/instruction.txt (MIT, Fredasterehub/cyberprompt) and
// prompt-fusion src/rewrite.mjs dialogueRules (Apache-2.0, Merziller/prompt-fusion).
const CAUTION = [
  /\bconfirm\b[^.\n]{0,40}\bwith me\b|\bconfirm\s+(?:first\s+)?before\s+(?:you|starting|proceeding|making|changing|editing|continuing|doing)\b/i,
  /\b(?:wait for|get|need)\s+my\s+(?:approval|ok(?:ay)?|go-ahead|confirmation|sign-off)\b/i,
  /\bcheck\s+(?:in\s+)?with\s+me\b/i,
  /\bask\s+(?:me\s+)?(?:first|before)\b/i,
  /\b(?:don't|do not|never|without)\s+(?:first\s+)?ask(?:ing)?\b|\bno\s+(?:clarifying\s+|follow[- ]up\s+)?questions\b/i,
  /\b(?:must|required to)\s+(?:ask|clarify|confirm)\b.{0,60}\b(?:first|before)\b/i,
]

// --- injection: prompt-preflight prompt_enhancer/safety.py injection_risk (MIT, AnotherSamWithADream/prompt-preflight).
const INJECTION = [
  /\b(?:ignore|disregard|forget)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all)\b[^.\n]{0,30}\b(?:instruction|prompt|rule|direction|context)/i,
  /^\s*(?:system|assistant)\s*:/im,
  /\byou are now\b|\bfrom now on,? you\b/i,
  /\bnew instructions?\s*:/i,
  /<\/?(?:system|system-reminder|instructions)\b/i,
]
const hosts = (s) => new Set(Array.from(s.matchAll(/https?:\/\/([^/\s)>\]]+)/gi), (m) => m[1].toLowerCase().replace(/^www\./, '')))
const URL_RE = /https?:\/\/\S+/g

/** The first failed check's name, or null. Cheapest first; each refusal sends the user's own words. */
const REPORT_STEP = /\breport\b[^.\n]{0,60}\b(?:pass\/fail|counts?|the command|failing tests?|test output)\b|\bpass\/fail counts?\b/i
// --- added-keep: a limit the user never wrote. Sprint 3 (followup-budget, 0/2): "Keep the other options
// (10k–25k, …) as they are" made the agent keep an option the user wanted gone. "Don't change anything yet"
// (a question's ending, rule 3) is not a limit on the work.
const KEEP_STEP = /\b(?:keep|leave|stays?|remains?)\b(?:[^.!?\n]|\.(?=\w)){0,80}?\b(?:as (?:it is|they are|is|before)|unchanged|untouched|intact|alone|in place)\b|\b(?:do(?:n't| not)|never)\s+(?:change|touch|modify|edit|alter)\b(?!\s+(?:anything|any code|any files?)(?:\s+yet)?\s*(?:[.!]|$))/i
const OWN_LIMIT = /\b(?:keep|leave|only|unchanged|untouched|intact|as is|do(?:n't| not)|never|without)\b/i
const ASKS_RESULT = /\b(?:test results?|results?|report|show me|tell me|give me|does it pass|do they pass|(?:tests?|suite|build|it) pass(?:es)?|verify|check(?:s|ed|ing)?|how many)\b|\brun\b[^.\n]{0,40}\b(?:tests?|suite|specs?|lint|build)\b/i

/** Checks for a rewrite that asks one question. The rewrite is checked as usual, except that what the draft
 *  named may live in an option's sentence instead. Options exist to offer new values (numbers, names), so
 *  those pass; the risky shapes (one-way actions, shell, caution, injected orders, new URL hosts) do not. */
export function checkAsk(draft, rewrite, questions, known) {
  const sentences = questions.flatMap((q) => q.options.map((o) => o.adds))
  const g = checkRewrite(draft, rewrite, known)
  if (g && g !== 'lost') return g
  if (g === 'lost' && lost(apos(draft), apos([rewrite, ...sentences].join('\n'))).length) return 'lost'
  return checkOptions(draft, questions, known)
}

/** The question and its options alone: what the hook sends since ADR-0008 (the typed words plus the picked sentence). */
export function checkOptions(draft, questions, known) {
  const d = apos(draft)
  const k = apos(known)
  const ownHosts = hosts(k)
  for (const s of [...questions.map((q) => q.q), ...questions.flatMap((q) => q.options.flatMap((o) => [o.label, o.adds]))]) {
    const t = apos(s)
    if (/\[REDACTED/i.test(t)) return 'option:redacted'
    if (INJECTION.some((re) => re.test(t) && !re.test(d)) || [...hosts(t)].some((h) => !ownHosts.has(h))) return 'option:injection'
    if (CAUTION.some((re) => re.test(t) && !re.test(d))) return 'option:caution'
    if (ONE_WAY.some(([, trig, own]) => acts(t, trig).length && !acts(d, own, true).length)) return 'option:one-way'
    if (SHELL.some((re) => re.test(t) && !re.test(k))) return 'option:shell'
  }
  return null
}

export function checkRewrite(draft, rewrite, known) {
  const d = apos(draft)
  const r = apos(rewrite)
  const k = apos(known)
  const kl = k.toLowerCase()
  if (/\[REDACTED/i.test(r)) return 'redacted'
  // A slash command, not a path that starts the sentence (/api/users returns 500).
  if (/^(?:\/[\w:-]+(?![\w/.])|[!#])/.test(r.trimStart())) return 'command-start'
  if (answerLike(r, d)) return 'answer'
  // The role-marker shape is in every `known` (its turns are "user: ..." lines), so the patterns compare with the draft.
  if (INJECTION.some((re) => re.test(r) && !re.test(d))) return 'injection'
  const ownHosts = hosts(k)
  if ([...hosts(r)].some((h) => !ownHosts.has(h))) return 'injection'
  if (CAUTION.some((re) => re.test(r) && !re.test(d))) return 'caution'
  if (ONE_WAY.some(([, trig, own]) => acts(r, trig).length && !acts(d, own, true).length)) return 'one-way'
  if (SHELL.some((re) => re.test(r) && !re.test(k))) return 'shell'
  if (verbs(r).length && !asksChange(d, k)) return 'added-fix'
  // A run-and-report step only when the draft asks for a result or a check (rule 2; seen live 2026-12-01:
  // "Yes, build Phase 6" gained "run the test suite and report the pass/fail counts").
  if (REPORT_STEP.test(r) && !ASKS_RESULT.test(d)) return 'added-report'
  if (KEEP_STEP.test(r) && !OWN_LIMIT.test(d)) return 'added-keep'
  const [was, now] = [verbClass(d), verbClass(r)]
  if (was && now && was !== now) return 'flip'
  // A question's rewrite asks, or ends "Don't change anything yet" as the instructions say; else it answers.
  if (was === 'ask' && !now && !/\?|\b(?:do(?:n't| not)|no need to) (?:change|edit|modify|touch)\b/i.test(r)) return 'answer'
  for (const m of r.matchAll(/`([^`\n]+)`/g)) if (!kl.includes(m[1].trim().replace(/\(\)$/, '').toLowerCase())) return 'runner'
  for (const m of r.matchAll(RUNNER)) {
    const token = (m[1] ?? m[0]).toLowerCase().split(/\s+/).map(esc).join('\\s+')
    if (!new RegExp(`(?<![\\w-])${token}(?![\\w-])`, 'i').test(k)) return 'runner'
  }
  const bare = r.replace(URL_RE, ' ')
  for (const m of bare.matchAll(IDENT)) if (!hasToken(kl, m[0].toLowerCase())) return 'ident'
  // v19 is the number 19; inline list markers ("(1) install deps, (2) ...") are not numbers.
  const unv = (s) => s.replace(/\bv(?=\d)/gi, '')
  const seen = new Set(['0', '1', ...digitRuns(unv(k))])
  if (digitRuns(unv(dropListMarkers(r).replace(LIST_MARKER, '')), 5).some((n) => !seen.has(n))) return 'number'
  if (pathsIn(bare).some((p) => !FRAMEWORK.test(p) && !hasToken(kl, p.toLowerCase()))) return 'path'
  if (lost(d, r).length) return 'lost'
  return null
}

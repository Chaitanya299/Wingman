// Step 1: pull the prompts the developer typed out of past Claude Code transcripts.
//   bun run evals/extract.ts [--out evals/set/candidates.jsonl] [--projects ~/.claude/projects]
// Writes one row per typed prompt, secrets scrubbed, to a git-ignored path (the repo is public).
// Control messages and short replies are dropped with the plugin's own gate() and rewriteSkip().
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
// Plain JS from the plugin, reused as is (plan/09, What Stage B reuses)
import { gate, typedText } from '../prompt-enhancer/hooks/lib.js'
import { hasSecret, rewriteSkip } from '../prompt-enhancer/hooks/rewrite.js'

export type Candidate = {
  id: string; text: string; source_session: string; repo: string; project_folder: string
  timestamp: string; words: number; scrubbed: boolean
}

// Ported from prompt-enhancer/hooks/rewrite.js SECRET_RES (not exported there), plus generic key=value forms.
const SECRET_RES = [
  /\bsk-ant-[A-Za-z0-9_-]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/g,
  /(?<![A-Za-z0-9])(password|passwd|pwd|passcode|token|secret|api[_-]?key|access[_-]?key|auth)(\s*[:=]\s*|\s+is\s+)["']?[^\s"',;]{6,}/gi,   // DB_PASSWORD=, GITHUB_TOKEN= too
  /([?&#](?:sk|key|token|secret|password|auth|sig|signature|access_token))(=)(?!\[REDACTED\])[^&#\s"'<>()[\]]+/gi,   // credentials in a URL's query: ?sk=, &token=
  /\b[A-Fa-f0-9]{32,}\b/g,                 // long hex: keys, hashes
  /\b[A-Za-z0-9+/_-]{40,}={0,2}(?![\w/.-])/g, // long base64-ish blobs; paths and long identifiers are kept below
]
const BLOB = /^[A-Za-z0-9+/_=-]{40,}$/

/** The text with anything that looks like a key, token or password replaced by [REDACTED]. */
export function scrub(text: string): string {
  let out = text
  for (const re of SECRET_RES) {
    out = out.replace(re, (m: string, ...a: any[]) => {
      const [k, sep] = a
      if (typeof k === 'string' && typeof sep === 'string') return `${k}${sep}[REDACTED]`   // keep "password=" readable
      const before = String(a.at(-1)).charAt(Number(a.at(-2)) - 1)                           // the char before the match
      if (/^[\w/.-]+$/.test(m) && m.split('/').length > 2 && (/[/~.]/.test(before) || /^[/~.]/.test(m))) return m   // a path from /, ~ or .
      if (BLOB.test(m) && !/^[A-Fa-f0-9]+$/.test(m) && !(/[A-Z]/.test(m) && /[a-z]/.test(m) && /\d/.test(m))) return m   // snake_case name, not a key
      return '[REDACTED]'
    })
  }
  return out
}

/** Looks like a secret after scrubbing? hasSecret() is the plugin's own test; the rest re-run our patterns. */
export function stillSecret(text: string): boolean {
  return hasSecret(text) || scrub(text) !== text
}

function contentText(c: unknown): { text: string; image: boolean } | null {
  if (typeof c === 'string') return { text: c, image: false }
  if (!Array.isArray(c)) return null
  if (c.some((x) => x?.type === 'tool_result')) return null
  const parts = c.filter((x) => x?.type === 'text').map((x) => String(x.text))
  return parts.length ? { text: parts.join('\n'), image: c.some((x) => x?.type === 'image') } : null
}

function assistantText(c: unknown): string {
  if (typeof c === 'string') return c
  return Array.isArray(c) ? c.filter((x) => x?.type === 'text').map((x) => x.text).join('\n') : ''
}

/** Typed prompts from one transcript file. */
export function promptsFrom(lines: string[], folder: string, file: string): Candidate[] {
  const out: Candidate[] = []
  let lastAssistant = ''
  for (const line of lines) {
    let r: any
    try { r = JSON.parse(line) } catch { continue }
    if (r.type === 'assistant' && !r.isSidechain) { const t = assistantText(r.message?.content); if (t) lastAssistant = t; continue }
    if (r.type !== 'user' || r.isSidechain || r.isMeta || r.toolUseResult) continue
    if (r.entrypoint === 'sdk-cli') continue                          // a headless run's prompt, not typed
    const kind = r.origin?.kind
    if (kind && kind !== 'human') continue
    if (r.promptSource === 'system') continue
    const ct = contentText(r.message?.content)
    if (!ct) continue
    const text = typedText(ct.text).trim()
    if (gate({ text, origin: { kind: 'composer' } })) continue       // commands, ! commands, tags, acks, option picks
    if (text.startsWith('This session is being continued from a previous conversation')) continue   // compaction summary
    if (text.startsWith('Background (from the session that started this one)')) continue        // a start_session brief Claude wrote
    if (text.startsWith('[Request interrupted by user')) continue                                // Claude Code's marker for an interrupt
    const messages = [{ role: 'assistant', text: lastAssistant }]   // lastAssistantText() reads .text
    if (rewriteSkip({ text, origin: { kind: 'composer' } }, messages, { forced: true }) === 'reply') continue
    const words = text.split(/\s+/).filter(Boolean).length
    if (words < 4) continue
    const clean = scrub(text)
    out.push({
      id: createHash('sha256').update(clean).digest('hex').slice(0, 10), text: clean,
      source_session: r.sessionId ?? file.replace(/\.jsonl$/, ''), repo: r.cwd ?? '', project_folder: folder,
      timestamp: r.timestamp ?? '', words, scrubbed: clean !== text,
    })
  }
  return out
}

if (import.meta.main) {
  const arg = (k: string, d: string) => { const i = Bun.argv.indexOf(k); return i > 0 ? Bun.argv[i + 1]! : d }
  const root = arg('--projects', join(homedir(), '.claude', 'projects'))
  const outPath = arg('--out', join(import.meta.dir, 'set', 'candidates.jsonl'))
  const seen = new Set<string>()
  const rows: Candidate[] = []
  for (const folder of readdirSync(root)) {
    const dir = join(root, folder)
    if (!statSync(dir).isDirectory() || folder.startsWith('-private-')) continue   // /private/tmp and /private/var: eval sandboxes
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {   // top level only: subfolders are subagents
      for (const c of promptsFrom(readFileSync(join(dir, f), 'utf8').split('\n'), folder, f)) {
        if (seen.has(c.text)) continue
        seen.add(c.text)
        rows.push(c)
      }
    }
  }
  const leaks = rows.filter((r) => stillSecret(r.text))
  if (leaks.length) throw new Error(`${leaks.length} rows still look like secrets after scrubbing: ${leaks.map((r) => r.id).join(', ')}`)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const by: Record<string, number> = {}
  for (const r of rows) by[r.project_folder] = (by[r.project_folder] ?? 0) + 1
  console.log(`${rows.length} typed prompts (${rows.filter((r) => r.scrubbed).length} scrubbed) -> ${outPath}`)
  for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${v}\t${k}`)
}

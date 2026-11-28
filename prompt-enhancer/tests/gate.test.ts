import { expect, test } from 'claude-code/testing'
import { gate } from '../hooks/lib.js'

const typed = { kind: 'composer' }
const LOG = 'fix this:\n' + 'Error: ECONNREFUSED 127.0.0.1:5432 at TCPConnectWrap.afterConnect\n'.repeat(200)
const SPEC = `Add rate limiting to POST /api/login in src/routes/auth.ts:
- max 5 attempts per IP per 15 minutes, using the existing redis client in src/lib/redis.ts
- return 429 with a Retry-After header
- add a test in tests/auth.test.ts; done when pnpm test passes`

// [input, expected gate decision]; null = goes to the model
const CASES: [Record<string, unknown>, string | null][] = [
  [{ text: 'yes' }, 'ack'],
  [{ text: 'ok' }, 'ack'],
  [{ text: 'go' }, 'ack'],
  [{ text: 'continue' }, 'ack'],
  [{ text: 'thanks!' }, 'ack'],
  [{ text: 'lgtm' }, 'ack'],
  [{ text: 'do it' }, 'ack'],
  [{ text: 'ok go ahead' }, 'ack'],
  [{ text: 'no' }, 'ack'],
  [{ text: 'b' }, 'ack'],
  [{ text: '2' }, 'ack'],
  [{ text: 'option 3' }, 'ack'],
  [{ text: '/review' }, 'command'],
  [{ text: '/review the auth diff please' }, 'command'],
  [{ text: 'hello', command: { name: 'my-skill', args: 'hello' } }, 'command'],
  [{ text: '/Users/me/app is broken' }, null],
  [{ text: '!ls -la' }, 'bash'],
  [{ text: '<\\~task-notification>job 3 finished</\\~task-notification>' }, 'tag'],
  [{ text: '<task-notification><task-id>b1</task-id></task-notification>' }, 'tag'],
  [{ text: '<system-reminder>todo list changed</system-reminder>' }, 'tag'],
  [{ text: '<system-reminder>a</system-reminder>\n<system-reminder>b</system-reminder>\n' }, 'tag'],
  // the desktop app prepends host notes to typed prompts (probe correction 1): gate what the person typed
  [{ text: '<system-reminder>\nLinked sessions now …\n</system-reminder>\n\ndesktop done' }, null],
  [{ text: '<system-reminder id="d8696f1137349307">\nA message arrived while you worked\n</system-reminder>\n\nadd csv export to reports' }, null],
  [{ text: '<system-reminder id="x1">only a note</system-reminder>' }, 'tag'],
  [{ text: '<system-reminderish>not a host note</system-reminderish> fix it' }, 'tag'],
  [{ text: '<system-reminder>a</system-reminder>\n<system-reminder>b</system-reminder>\nfix the login bug' }, null],
  [{ text: '<system-reminder>a</system-reminder>\nlgtm' }, 'ack'],
  [{ text: '<system-reminder>a</system-reminder>\n*do it raw' }, 'bypass'],
  [{ text: '<system-reminder>a</system-reminder>\n/review' }, 'command'],
  [{ text: 'fix this <system-reminder>pasted</system-reminder>' }, null],
  [{ text: '<UserCard> shows the wrong avatar' }, null],
  [{ text: '*do it raw' }, 'bypass'],
  [{ text: '[Image #1] fix this' }, 'image'],
  [{ text: 'fix the layout', attachments: [{ type: 'image' }] }, 'image'],
  [{ text: 'fix it' }, null],
  [{ text: 'make it faster' }, null],
  [{ text: 'same for reports' }, null],
  [{ text: 'yes but use postgres instead' }, null],
  [{ text: 'ok, now add tests for it' }, null],
  [{ text: SPEC }, null],
  [{ text: 'arregla el botón de login en safari' }, null],
  [{ text: 'ログインボタンを直して' }, null],
  [{ text: LOG }, null],
  [{ text: 'use sk-ant-api03-FAKEKEYFAKEKEYFAKEKEYFAKEKEY1234567890abcdef for the test client' }, null],
  [{ text: '' }, 'empty'],
  [{ text: '   ' }, 'empty'],
  [{ text: 'the scheduled report', origin: { kind: 'scheduled-trigger' } }, 'origin:scheduled-trigger'],
  [{ text: 'subagent finished', origin: { kind: 'task-notification' } }, 'origin:task-notification'],
  [{ text: 'from another plugin', origin: { kind: 'plugin', name: 'x' } }, 'origin:plugin'],
  [{ text: 'dictated by voice plugin', origin: { kind: 'plugin', name: 'voice', asUser: true } }, null],
  [{ text: 'idle notice', isMeta: true }, 'meta'],
  [{ text: 'run it headless', origin: { kind: 'sdk' } }, null],
  // review fixes: the "*" bypass is only for the owner's own prompts, and "**bold**" is not the bypass
  [{ text: '* item one\n* item two', origin: { kind: 'peer' } }, 'origin:peer'],
  [{ text: '**CI failed** on main', origin: { kind: 'plugin', name: 'ci' } }, 'origin:plugin'],
  [{ text: '*hidden', isMeta: true }, 'meta'],
  [{ text: '**Bug:** login fails on safari' }, null],
  [{ text: 'deploy is red, please look', origin: { kind: 'channel' } }, 'origin:channel'],
]

for (const [input, want] of CASES) {
  test(`gate ${JSON.stringify(String(input.text).slice(0, 40))} -> ${want}`, async () => {
    expect(gate({ origin: typed, ...input })).toBe(want)
  })
}

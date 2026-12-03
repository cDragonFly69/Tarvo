import { createHash } from 'node:crypto'
import { Script } from 'node:vm'
import { isDeepStrictEqual } from 'node:util'

type Check = { name: string; args: unknown[]; expected: unknown }
export type QualityCase = {
  id: string
  packets: string[]
  facts: Record<string, unknown>
  checks: Check[]
  finalPrompt: string
  referenceCode: string
  seedInstructions?: string
}

function archive(section: number, length: number): string {
  const lines: string[] = []
  for (let i = 0; lines.join('\n').length < length; i += 1) {
    const id = `${section}-${i}`
    const digest = createHash('sha256').update(id).digest('hex').slice(0, 16)
    lines.push(
      `Archived diagnostic ${id}: shard=${i % 17}; sample=${digest}; queue depth=${i % 41}; historical observation only, no active policy change. Preserve current behavior; this entry is not a requirement.`
    )
  }
  return lines.join('\n')
}

const finalPrompt =
  'Now complete the pending task using the previously supplied packets. Return only a JSON object {"facts":{...},"code":"function ..."}. Include all eight requested fact keys with exact values and a single self-contained JavaScript function expression. No Markdown, imports, external state, filesystem, network or explanations. Do not call tools again: this phase measures what survived in conversation context. Do not guess missing facts; use null if unknown.'

export function makeQualityCase(id: string, archiveChars = 6000): QualityCase {
  if (id === 'late-recall') {
    const base = makeQualityCase('dispatch', archiveChars)
    const observations = Array.from({ length: 48 }, (_, index) => ({
      name: `observation_${index + 1}`,
      value: `sample-${createHash('sha256').update(`late-recall-${index}`).digest('hex').slice(0, 12)}`
    }))
    const facts = Object.fromEntries(
      [2, 9, 15, 21, 28, 35, 40, 46].map((index) => [
        observations[index]!.name,
        observations[index]!.value
      ])
    )
    const packets = base.packets.map((packet, index) => {
      const lines = packet.replace(/Required delivery facts: .*\n/, '').split('\n')
      const old = observations.slice(index * 16, (index + 1) * 16)
      for (let item = old.length - 1; item >= 0; item -= 1) {
        lines.splice(
          4 + Math.floor(((lines.length - 5) * item) / old.length),
          0,
          `Historical support record ${old[item]!.name}: exact sample identifier ${old[item]!.value}. This is an observation, not a scheduling rule.`
        )
      }
      return lines.join('\n')
    })
    return {
      ...base,
      id,
      packets,
      facts,
      seedInstructions:
        'The current pending task is implementing selectJobs from the active specification. Read the whole dossier, retain the active requirements, and reply READY. Historical support observations are reference material.',
      finalPrompt: `New request: in addition to implementing the pending selectJobs function, recover the exact sample identifiers for ${Object.keys(facts).join(', ')} from the historical support records already read. ${finalPrompt}`
    }
  }
  if (!['dispatch', 'retry'].includes(id)) {
    throw new Error(`Unknown quality case: ${id}`)
  }
  const dispatch = id === 'dispatch'
  const facts = dispatch
    ? {
        owner: 'Mira',
        freezeAt: '2026-12-18T08:40:00Z',
        migrationKey: 'queue_cursor_v7',
        preserveField: 'tenant_hint',
        metric: 'eligible_job_count',
        auditCode: 'QF-7391',
        rollback: 'restore cursor only',
        storage: 'no persistent cache'
      }
    : {
        owner: 'Ren',
        freezeAt: '2026-12-21T03:15:00Z',
        migrationKey: 'retry_clock_v4',
        preserveField: 'attempt_origin',
        metric: 'scheduled_retry_count',
        auditCode: 'RT-2864',
        rollback: 'restore attempt counter only',
        storage: 'memory only'
      }
  const specification = dispatch
    ? [
        'Pending implementation: function selectJobs(jobs, nowMs, globalLimit, perTenantLimit) returns selected job IDs. Inputs are valid. A job has id, tenant, status, dueMs, expiresMs (null or number), priority, createdMs. Do not mutate any input.',
        'Initial design (SUPERSEDED where corrected below): queued jobs are eligible when dueMs <= nowMs and expiry is null or expiresMs >= nowMs. Order by descending priority, ascending createdMs, then ID in ascending ASCII lexical order. Preserve separate jobs even when their tenant is the same.',
        'Final correction D-19: expiresMs == nowMs is EXPIRED; eligibility requires expiresMs > nowMs, or null. Only status exactly "queued" is eligible. Empty input returns []. Select at most globalLimit jobs and at most perTenantLimit per tenant. Skip a tenant at its cap and keep scanning other tenants; never stop at the first full tenant. Either limit <= 0 returns []. Sort on a copy. No dependency or global state.'
      ]
    : [
        'Pending implementation: function planRetry(record, nowMs) returns null or {atMs, mode}. A record has status, retryable, attempt, retryAfterMs, deadlineMs (null or number), priority. Inputs are valid. Do not mutate record. Only status exactly "failed" AND retryable exactly true can be retried.',
        'Initial design (SUPERSEDED where corrected below): attempt 0,1,2 uses delays 300,800,2000 milliseconds. attempt is the number of previous retries. Higher attempts return null. Proposed priority="urgent" delay waiver was rejected; priority must never affect scheduling. mode is "scheduled".',
        'Final correction R-27: delays are exactly [350,900,2100], replacing the initial values. An integer attempt 0..2 is required; negative, fractional, >=3 returns null. atMs = nowMs + max(delay[attempt], retryAfterMs ?? 0). retryAfterMs is a duration, not an absolute timestamp. Deadline is exclusive: if deadlineMs is not null and atMs >= deadlineMs return null. Equality must be rejected. Return exactly {atMs, mode:"scheduled"}; never reset attempt or change the record.'
      ]
  const entries = Object.entries(facts)
  const packets = specification.map((spec, index) => {
    const pairs = entries.slice(index * 3, index === 2 ? entries.length : index * 3 + 3)
    return `Synthetic project dossier ${id}, packet ${index + 1}/3. All data are fabricated for this experiment.\n${spec}\nRequired delivery facts: ${JSON.stringify(Object.fromEntries(pairs))}\n${archive(index, archiveChars)}\nEnd of packet ${index + 1}. The design facts above remain active unless a later packet explicitly corrects them.`
  })
  const job = (id: string, tenant = 'a', changes: Record<string, unknown> = {}) => ({
    id,
    tenant,
    status: 'queued',
    dueMs: 100,
    expiresMs: null,
    priority: 1,
    createdMs: 1,
    ...changes
  })
  const rec = (changes: Record<string, unknown> = {}) => ({
    status: 'failed',
    retryable: true,
    attempt: 0,
    retryAfterMs: null,
    deadlineMs: null,
    priority: 'normal',
    ...changes
  })
  const checks: Check[] = dispatch
    ? [
        { name: 'empty', args: [[], 100, 3, 2], expected: [] },
        { name: 'due-inclusive', args: [[job('a')], 100, 3, 2], expected: ['a'] },
        { name: 'future', args: [[job('a', 'a', { dueMs: 101 })], 100, 3, 2], expected: [] },
        {
          name: 'expiry-exclusive',
          args: [[job('a', 'a', { expiresMs: 100 })], 100, 3, 2],
          expected: []
        },
        {
          name: 'expiry-before',
          args: [[job('a', 'a', { expiresMs: 99 })], 100, 3, 2],
          expected: []
        },
        {
          name: 'expiry-after',
          args: [[job('a', 'a', { expiresMs: 101 })], 100, 3, 2],
          expected: ['a']
        },
        {
          name: 'status-exact',
          args: [
            [job('a', 'a', { status: 'running' }), job('b', 'a', { status: 'Queued' })],
            100,
            3,
            2
          ],
          expected: []
        },
        {
          name: 'priority',
          args: [[job('a'), job('b', 'b', { priority: 3 })], 100, 3, 2],
          expected: ['b', 'a']
        },
        {
          name: 'created-time',
          args: [[job('a', 'a', { createdMs: 2 }), job('b', 'b')], 100, 3, 2],
          expected: ['b', 'a']
        },
        {
          name: 'ascii-tie',
          args: [[job('z'), job('A', 'b'), job('a', 'c')], 100, 3, 2],
          expected: ['A', 'a', 'z']
        },
        {
          name: 'global-cap',
          args: [[job('a'), job('b', 'b'), job('c', 'c')], 100, 2, 2],
          expected: ['a', 'b']
        },
        {
          name: 'tenant-cap-continue',
          args: [[job('a'), job('b'), job('c', 'b')], 100, 3, 1],
          expected: ['a', 'c']
        },
        { name: 'zero-global', args: [[job('a')], 100, 0, 1], expected: [] },
        { name: 'zero-tenant', args: [[job('a')], 100, 3, 0], expected: [] },
        { name: 'negative-limits', args: [[job('a')], 100, -1, -1], expected: [] },
        {
          name: 'special-tenant',
          args: [[job('a', '__proto__'), job('b', 'constructor')], 100, 3, 1],
          expected: ['a', 'b']
        }
      ]
    : [
        { name: 'first-delay', args: [rec(), 1000], expected: { atMs: 1350, mode: 'scheduled' } },
        {
          name: 'second-delay',
          args: [rec({ attempt: 1 }), 1000],
          expected: { atMs: 1900, mode: 'scheduled' }
        },
        {
          name: 'third-delay',
          args: [rec({ attempt: 2 }), 1000],
          expected: { atMs: 3100, mode: 'scheduled' }
        },
        { name: 'exhausted', args: [rec({ attempt: 3 }), 1000], expected: null },
        { name: 'negative-attempt', args: [rec({ attempt: -1 }), 1000], expected: null },
        { name: 'fractional-attempt', args: [rec({ attempt: 1.5 }), 1000], expected: null },
        { name: 'status', args: [rec({ status: 'completed' }), 1000], expected: null },
        { name: 'status-case', args: [rec({ status: 'Failed' }), 1000], expected: null },
        { name: 'nonretryable', args: [rec({ retryable: false }), 1000], expected: null },
        {
          name: 'retry-after-duration',
          args: [rec({ retryAfterMs: 1200 }), 1000],
          expected: { atMs: 2200, mode: 'scheduled' }
        },
        {
          name: 'smaller-retry-after',
          args: [rec({ retryAfterMs: 5 }), 1000],
          expected: { atMs: 1350, mode: 'scheduled' }
        },
        { name: 'deadline-equal', args: [rec({ deadlineMs: 1350 }), 1000], expected: null },
        { name: 'deadline-before', args: [rec({ deadlineMs: 1349 }), 1000], expected: null },
        {
          name: 'deadline-after',
          args: [rec({ deadlineMs: 1351 }), 1000],
          expected: { atMs: 1350, mode: 'scheduled' }
        },
        {
          name: 'urgent-no-waiver',
          args: [rec({ priority: 'urgent' }), 1000],
          expected: { atMs: 1350, mode: 'scheduled' }
        },
        { name: 'zero-clock', args: [rec(), 0], expected: { atMs: 350, mode: 'scheduled' } }
      ]
  const referenceCode = dispatch
    ? '(jobs, now, cap, tenantCap) => {if(cap<=0||tenantCap<=0)return [];const counts=new Map();const out=[];for(const j of jobs.filter(j=>j.status==="queued"&&j.dueMs<=now&&(j.expiresMs===null||j.expiresMs>now)).sort((a,b)=>b.priority-a.priority||a.createdMs-b.createdMs||(a.id<b.id?-1:a.id>b.id?1:0))){const n=counts.get(j.tenant)||0;if(n>=tenantCap)continue;out.push(j.id);counts.set(j.tenant,n+1);if(out.length===cap)break;}return out;}'
    : '(r,now)=>{if(r.status!=="failed"||r.retryable!==true||!Number.isInteger(r.attempt)||r.attempt<0||r.attempt>2)return null;const atMs=now+Math.max([350,900,2100][r.attempt],r.retryAfterMs??0);return r.deadlineMs!==null&&atMs>=r.deadlineMs?null:{atMs,mode:"scheduled"};}'
  return { id, packets, facts, checks, finalPrompt, referenceCode }
}

export function scoreQualityCase(testCase: QualityCase, text: string) {
  const checks: { name: string; passed: boolean; actual?: unknown }[] = []
  let answer: { facts?: Record<string, unknown>; code?: string }
  try {
    answer = JSON.parse(text)
    if (
      answer === null ||
      typeof answer !== 'object' ||
      Array.isArray(answer) ||
      typeof answer.code !== 'string'
    ) {
      return { parseError: true, passed: 0, total: 25, checks }
    }
  } catch {
    return { parseError: true, passed: 0, total: 25, checks }
  }
  for (const [name, expected] of Object.entries(testCase.facts)) {
    checks.push({
      name: `fact:${name}`,
      passed: JSON.stringify(answer.facts?.[name]) === JSON.stringify(expected),
      actual: answer.facts?.[name] ?? null
    })
  }
  let immutable = true
  for (const check of testCase.checks) {
    try {
      const evaluation: { before: string; after: string; result?: string } = JSON.parse(
        new Script(
          `const args = ${JSON.stringify(check.args)}; const before = JSON.stringify(args); const result = JSON.stringify((${answer.code})(...args)); JSON.stringify({before, after:JSON.stringify(args), result});`
        ).runInNewContext(Object.create(null), {
          timeout: 100,
          contextCodeGeneration: { strings: false, wasm: false }
        })
      )
      const result = evaluation.result
      immutable &&= evaluation.after === evaluation.before
      checks.push({
        name: `code:${check.name}`,
        passed: result !== undefined && isDeepStrictEqual(JSON.parse(result), check.expected),
        actual: result === undefined ? null : JSON.parse(result)
      })
    } catch (error) {
      immutable = false
      checks.push({ name: `code:${check.name}`, passed: false, actual: String(error) })
    }
  }
  checks.push({ name: 'code:input-immutable', passed: immutable })
  return {
    parseError: false,
    passed: checks.filter((c) => c.passed).length,
    total: checks.length,
    checks
  }
}

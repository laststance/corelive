#!/usr/bin/env node
/**
 * Asks GitHub for the state of everything on its way to `main`, and names each problem.
 *
 * It exists because reports of helpers are not the state: on 2027-01-01 pull requests waited for a Mac for hours,
 * and `main` asked for one check only, until the owner saw both.
 *
 *     node scripts/ci-watch.mjs          all problems now, exit code 1 when there is one
 *     node scripts/ci-watch.mjs --loop   each new problem once, every 2 minutes
 *     node scripts/ci-watch.mjs --hook   Stop hook of Claude Code: no end of a turn with a problem that nobody has read
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MINUTE = 60_000
const OWNER = 'laststance'
const NAME = 'corelive'

/** What the rule of `main` has to ask for. Whoever changes the rule changes this list too. */
export const REQUIRED = [
  'build',
  'lint',
  'test',
  'typecheck',
  'Unit coverage 📊',
  'E2E of the website',
  'Fallow (architecture)',
  'Fallow (dead-code)',
  'Fallow (dupes)',
  'Fallow (health)',
  'Socket Security: Project Report',
  'Socket Security: Pull Request Alerts',
]

/** Keeps the newest run of each check. A check that is started again has two. */
function newest(checks) {
  const byName = new Map()
  for (const check of checks) {
    const old = byName.get(check.name)
    if (!old || (check.startedAt ?? '~') > (old.startedAt ?? '~'))
      byName.set(check.name, check)
  }
  return [...byName.values()]
}

const isFailed = ({ result }) =>
  [
    'FAILURE',
    'TIMED_OUT',
    'STARTUP_FAILURE',
    'ACTION_REQUIRED',
    'ERROR',
  ].includes(result)
const isPassed = ({ result }) =>
  ['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(result)
/** The slowest check takes 10 minutes. One of 2027-01-01 hung for 25, and nobody saw it. */
const isStuck = ({ status, startedAt }, now) =>
  status === 'IN_PROGRESS' && now - Date.parse(startedAt) > 20 * MINUTE
const STUCK =
  'has checks that run for more than 20 minutes, look whether they hang'
const names = (checks) => checks.map(({ name }) => name).join(', ')

/** Finds what is wrong with one open pull request. */
function findPullProblems(pull, required, now) {
  const problems = []
  const add = (kind, text) =>
    problems.push({
      id: `#${pull.number} ${kind} ${pull.head}`,
      text: `#${pull.number} (${pull.branch}) ${text}`,
    })
  // Vercel builds only main. What it says about another branch is no gate.
  const checks = newest(pull.checks).filter(({ name }) => name !== 'Vercel')
  // A commit can be much older than its push, and its checks begin with the push. That moves `updatedAt`.
  const since = Math.max(
    Date.parse(pull.committedAt),
    Date.parse(pull.updatedAt),
  )
  const needed = required.map(
    (name) => checks.find((check) => check.name === name) ?? { name },
  )
  const failed = checks.filter(isFailed)
  if (failed.length > 0) add('failed', `has failed: ${names(failed)}`)
  const cancelled = needed.filter(({ result }) => result === 'CANCELLED')
  if (cancelled.length > 0)
    add(
      'cancelled',
      `needs these again, they were cancelled: ${names(cancelled)}`,
    )
  const missing = needed.filter(({ status }) => !status)
  if (missing.length > 0 && now - since > 10 * MINUTE)
    add('missing', `waits for checks that never came: ${names(missing)}`)
  const stuck = needed.filter((check) => isStuck(check, now))
  if (stuck.length > 0) add('stuck', `${STUCK}: ${names(stuck)}`)
  if (pull.mergeable === 'CONFLICTING')
    add('conflict', 'has a conflict with main')
  const last = Math.max(
    ...checks.map(({ completedAt }) => Date.parse(completedAt ?? '') || 0),
  )
  if (
    !pull.isDraft &&
    pull.mergeable === 'MERGEABLE' &&
    needed.every(isPassed) &&
    now - last > 20 * MINUTE
  )
    add('idle', 'has been green for 20 minutes, and nobody merges it')
  return problems
}

/** Finds what is wrong on `main`. Its runs can be cancelled by the next merge, so an older commit may be the last proven one. */
function findMainProblems(commits, now) {
  for (const commit of commits) {
    // Codecov calls 0.01% less coverage a failure. On a pull request it is worth a look, main is not broken by it.
    const checks = newest(commit.checks).filter(
      ({ name }) => !name.startsWith('codecov/'),
    )
    const failed = checks.filter(isFailed)
    if (failed.length > 0)
      return [
        {
          id: `main failed ${commit.oid}`,
          text: `main is RED at ${commit.oid.slice(0, 8)} (${commit.title}): ${names(failed)}`,
        },
      ]
    const needed = checks.filter(({ name }) => REQUIRED.includes(name))
    const stuck = needed.filter((check) => isStuck(check, now))
    if (stuck.length > 0)
      return [
        {
          id: `main stuck ${commit.oid}`,
          text: `main at ${commit.oid.slice(0, 8)} ${STUCK}: ${names(stuck)}`,
        },
      ]
    if (needed.some(({ name }) => name === 'build') && needed.every(isPassed)) {
      const waiting = commits.indexOf(commit)
      const since = Date.parse(commits[Math.max(waiting - 1, 0)].committedAt)
      return waiting > 0 && now - since > 45 * MINUTE
        ? [
            {
              id: `main unproven ${commit.oid}`,
              text: `main has ${waiting} commits without a finished run, the last proven one is ${commit.oid.slice(0, 8)}`,
            },
          ]
        : []
    }
  }
  return [
    {
      id: `main unproven ${commits[0]?.oid}`,
      text: `none of the last ${commits.length} commits of main has a finished run`,
    },
  ]
}

/**
 * Names every problem on the way to `main`.
 * @param state - What {@link readState} got from GitHub.
 * @param now - Time in milliseconds.
 * @returns One entry for each problem. `id` stays the same as long as the problem does.
 * @example findProblems(state, Date.now()) // => [{ id: '#7 failed abc', text: '#7 (fix/x) has failed: lint' }]
 */
export function findProblems(state, now) {
  const problems = []
  const lost = REQUIRED.filter((name) => !state.required.includes(name))
  if (lost.length > 0)
    problems.push({
      id: `rule ${lost.join()}`,
      text: `The rule of main does not ask for: ${lost.join(', ')}`,
    })
  problems.push(...findMainProblems(state.main, now))
  for (const pull of state.pulls)
    problems.push(...findPullProblems(pull, state.required, now))
  const waiting = state.runs
    .filter(({ status, hasStarted }) => status === 'queued' && !hasStarted)
    .map((run) => ({
      ...run,
      minutes: Math.floor((now - Date.parse(run.updatedAt)) / MINUTE),
    }))
    .filter(({ minutes }) => minutes >= 5)
  if (waiting.length > 0)
    problems.push({
      id: 'queue',
      text: `${waiting.length} runs wait for a runner, the oldest for ${Math.max(...waiting.map(({ minutes }) => minutes))} minutes: ${[...new Set(waiting.map(({ branch }) => branch))].join(', ')}. All repositories of ${OWNER} share 60 jobs and 5 Macs`,
    })
  const releases = state.runs.filter(
    (run) =>
      run.event === 'push' && run.branch.startsWith('v') && run.isRelease,
  )
  for (const run of releases) {
    // A tag that was made anew starts a run of its own, and only the newest one counts.
    const isOld = releases.some(
      ({ id, branch }) => branch === run.branch && id > run.id,
    )
    if (
      !isOld &&
      ['failure', 'cancelled', 'timed_out'].includes(run.conclusion)
    )
      problems.push({
        id: `release ${run.id}`,
        text: `The release of ${run.branch} ended with ${run.conclusion}`,
      })
  }
  return problems
}

const CONTEXTS = `statusCheckRollup { contexts(first: 100) { nodes {
  ... on CheckRun { name status conclusion startedAt completedAt }
  ... on StatusContext { context state createdAt } } } }`
const QUERY = `{ repository(owner: "${OWNER}", name: "${NAME}") {
  ref(qualifiedName: "main") { target { ... on Commit { history(first: 15) { nodes {
    oid committedDate messageHeadline ${CONTEXTS} } } } } }
  pullRequests(states: OPEN, first: 50) { nodes { number headRefName isDraft mergeable updatedAt
    commits(last: 1) { nodes { commit { oid committedDate ${CONTEXTS} } } } } } } }`

const say = (text) => process.stdout.write(`${text}\n`)

function askGitHub(...args) {
  return JSON.parse(
    execFileSync('gh', ['api', ...args], {
      encoding: 'utf8',
      maxBuffer: 50_000_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  )
}

/** Gives check runs and older commit statuses one form. */
function readChecks(commit) {
  return (commit.statusCheckRollup?.contexts.nodes ?? []).map((node) =>
    node.context
      ? {
          name: node.context,
          status: node.state === 'PENDING' ? 'QUEUED' : 'COMPLETED',
          result: node.state,
          startedAt: node.createdAt,
          completedAt: node.createdAt,
        }
      : { ...node, result: node.conclusion },
  )
}

/** Reads the rule, `main`, the open pull requests and the runs from GitHub. Throws when one of them cannot be read. */
function readState() {
  const { repository } = askGitHub('graphql', '-f', `query=${QUERY}`).data
  const rules = askGitHub(`repos/${OWNER}/${NAME}/rules/branches/main`)
  const { workflow_runs: runs } = askGitHub(
    `repos/${OWNER}/${NAME}/actions/runs?per_page=100`,
  )
  return {
    required: rules
      .filter(({ type }) => type === 'required_status_checks')
      .flatMap(({ parameters }) =>
        parameters.required_status_checks.map(({ context }) => context),
      ),
    main: repository.ref.target.history.nodes.map((commit) => ({
      oid: commit.oid,
      title: commit.messageHeadline,
      committedAt: commit.committedDate,
      checks: readChecks(commit),
    })),
    pulls: repository.pullRequests.nodes.map((pull) => {
      const { commit } = pull.commits.nodes[0]
      return {
        number: pull.number,
        branch: pull.headRefName,
        isDraft: pull.isDraft,
        mergeable: pull.mergeable,
        head: commit.oid,
        committedAt: commit.committedDate,
        updatedAt: pull.updatedAt,
        checks: readChecks(commit),
      }
    }),
    runs: runs.map((run) => ({
      id: run.id,
      isRelease: run.path.endsWith('build-and-release.yml'),
      branch: run.head_branch,
      event: run.event,
      status: run.status,
      conclusion: run.conclusion,
      updatedAt: run.updated_at,
      // GitHub calls a run queued as long as one of its jobs waits.
      hasStarted:
        run.status === 'queued' &&
        askGitHub(
          `repos/${OWNER}/${NAME}/actions/runs/${run.id}/jobs?per_page=100`,
        ).jobs.some(({ status }) => status !== 'queued'),
    })),
  }
}

const SEEN = join(
  dirname(fileURLToPath(import.meta.url)),
  '../node_modules/.ci-watch-seen.json',
)

/** Keeps the problems that nobody has read in the last 30 minutes, and remembers them. */
function takeUnread(problems, now) {
  let seen = {}
  try {
    seen = JSON.parse(readFileSync(SEEN, 'utf8'))
  } catch {
    // The first run has no file.
  }
  const unread = problems.filter(
    ({ id }) => !(now - (seen[id] ?? 0) < 30 * MINUTE),
  )
  const next = Object.fromEntries(
    problems.map(({ id }) => [id, seen[id] ?? now]),
  )
  for (const { id } of unread) next[id] = now
  mkdirSync(dirname(SEEN), { recursive: true })
  writeFileSync(SEEN, JSON.stringify(next))
  return unread
}

/** Answers the Stop hook of Claude Code: a problem that nobody has read, or a missing `--loop`, keeps the turn open. */
function answerHook() {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  // The second try may end the turn, or a problem that only time solves would hold it for ever.
  if (input.stop_hook_active) return
  const reasons = []
  try {
    const now = Date.now()
    reasons.push(
      ...takeUnread(findProblems(readState(), now), now).map(
        ({ text }) => text,
      ),
    )
  } catch (error) {
    reasons.push(
      `GitHub did not answer, so the state is unknown: ${error.message.split('\n')[0]}`,
    )
  }
  const isWatched = (input.background_tasks ?? []).some(
    ({ command, status }) =>
      status === 'running' && /ci-watch\.mjs --loop/.test(command ?? ''),
  )
  if (!isWatched)
    reasons.push(
      'Nothing watches the way to main. Start a Monitor with `node scripts/ci-watch.mjs --loop` and timeout_ms 1800000.',
    )
  if (reasons.length > 0)
    say(
      JSON.stringify({
        decision: 'block',
        reason: `State of the way to main, read from GitHub now. Look at each one yourself and act, then end your turn:\n- ${reasons.join('\n- ')}`,
      }),
    )
}

async function loop() {
  for (;;) {
    try {
      const now = Date.now()
      for (const { text } of takeUnread(findProblems(readState(), now), now))
        say(text)
    } catch (error) {
      say(`GitHub did not answer: ${error.message.split('\n')[0]}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 2 * MINUTE))
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--hook')) answerHook()
  else if (process.argv.includes('--loop')) await loop()
  else {
    const problems = findProblems(readState(), Date.now())
    for (const { text } of problems) say(text)
    process.exitCode = problems.length > 0 ? 1 : 0
  }
}

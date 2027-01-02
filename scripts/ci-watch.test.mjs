import { expect, test } from 'vitest'

import { findProblems, REQUIRED } from './ci-watch.mjs'

const NOW = Date.parse('2027-01-01T10:30:00Z')
const at = (minutesAgo) => new Date(NOW - minutesAgo * 60_000).toISOString()

/** All checks that main asks for, green. `changes` gives single ones another state. */
const checks = (changes = {}) =>
  REQUIRED.map((name) => ({
    name,
    status: 'COMPLETED',
    result: 'SUCCESS',
    startedAt: at(12),
    completedAt: at(8),
    ...changes[name],
  }))
const pull = (changes) => ({
  number: 7,
  branch: 'fix/x',
  isDraft: false,
  mergeable: 'MERGEABLE',
  head: 'abc',
  committedAt: at(15),
  updatedAt: at(15),
  checks: checks(),
  ...changes,
})
const commit = (changes) => ({
  oid: '0123456789',
  title: 'fix: x',
  committedAt: at(30),
  checks: checks(),
  ...changes,
})
const find = (changes) =>
  findProblems(
    { required: REQUIRED, main: [commit()], pulls: [], runs: [], ...changes },
    NOW,
  ).map(({ text }) => text)

test('a green main and a green pull request bring no problem', () => {
  expect(find({ pulls: [pull()] })).toEqual([])
})

test('a rule of main that asks only for "test" is a problem', () => {
  expect(find({ required: ['test'] })).toEqual([
    `The rule of main does not ask for: ${REQUIRED.filter((name) => name !== 'test').join(', ')}`,
  ])
})

test('runs that wait for a runner for 5 minutes or more are a problem', () => {
  // Arrange
  const waiting = { event: 'pull_request', status: 'queued', branch: 'fix/x' }

  // Act / Assert
  expect(find({ runs: [{ ...waiting, updatedAt: at(4) }] })).toEqual([])
  expect(
    find({
      runs: [
        { ...waiting, updatedAt: at(11) },
        { ...waiting, branch: 'v1.0.0', updatedAt: at(6) },
      ],
    }),
  ).toEqual([
    '2 runs wait for a runner, the oldest for 11 minutes: fix/x, v1.0.0. All repositories of laststance share 60 jobs and 5 Macs',
  ])
})

test('a run with a job that works already does not wait for a runner', () => {
  expect(
    find({
      runs: [
        {
          event: 'workflow_dispatch',
          status: 'queued',
          hasStarted: true,
          branch: 'fix/x',
          updatedAt: at(9),
        },
      ],
    }),
  ).toEqual([])
})

test('Vercel counts on main and not on a pull request, because it builds only main', () => {
  // Arrange
  const vercel = {
    name: 'Vercel',
    status: 'COMPLETED',
    result: 'FAILURE',
    startedAt: at(9),
    completedAt: at(9),
  }

  // Act / Assert
  expect(find({ pulls: [pull({ checks: [...checks(), vercel] })] })).toEqual([])
  expect(find({ main: [commit({ checks: [...checks(), vercel] })] })).toEqual([
    'main is RED at 01234567 (fix: x): Vercel',
  ])
})

test.each([
  [
    'a check has failed',
    { checks: checks({ build: { result: 'FAILURE' } }) },
    '#7 (fix/x) has failed: build',
  ],
  [
    'a check that main asks for was cancelled',
    { checks: checks({ lint: { result: 'CANCELLED' } }) },
    '#7 (fix/x) needs these again, they were cancelled: lint',
  ],
  [
    'a check that main asks for never came',
    { checks: checks().filter(({ name }) => name !== 'build') },
    '#7 (fix/x) waits for checks that never came: build',
  ],
  [
    'a check hangs',
    {
      checks: checks({
        'E2E of the website': {
          status: 'IN_PROGRESS',
          result: null,
          startedAt: at(21),
          completedAt: null,
        },
      }),
    },
    '#7 (fix/x) has checks that run for more than 20 minutes, look whether they hang: E2E of the website',
  ],
  [
    'it has a conflict',
    { mergeable: 'CONFLICTING' },
    '#7 (fix/x) has a conflict with main',
  ],
  [
    'it is green and nobody merges it',
    { checks: checks().map((check) => ({ ...check, completedAt: at(21) })) },
    '#7 (fix/x) has been green for 20 minutes, and nobody merges it',
  ],
])('a pull request is a problem when %s', (_, changes, text) => {
  expect(find({ pulls: [pull(changes)] })).toEqual([text])
})

test('checks have 10 minutes to come from the push on, also when the commit is older', () => {
  // Arrange: the commit was made 28 minutes ago, and GitHub knows of no check yet
  const pushed = { committedAt: at(28), checks: [] }

  // Act / Assert
  expect(find({ pulls: [pull({ ...pushed, updatedAt: at(0) })] })).toEqual([])
  expect(find({ pulls: [pull({ ...pushed, updatedAt: at(11) })] })).toEqual([
    `#7 (fix/x) waits for checks that never came: ${REQUIRED.join(', ')}`,
  ])
})

test('a check that hangs on main is a problem, also when the commit before it is green', () => {
  // Arrange
  const hangs = {
    status: 'IN_PROGRESS',
    result: null,
    startedAt: at(21),
    completedAt: null,
  }

  // Act / Assert
  expect(
    find({
      main: [
        commit({ committedAt: at(22), checks: checks({ build: hangs }) }),
        commit({ oid: 'fedcba9876' }),
      ],
    }),
  ).toEqual([
    'main at 01234567 has checks that run for more than 20 minutes, look whether they hang: build',
  ])
})

test('a check that runs for 19 minutes is no problem yet', () => {
  // Arrange
  const running = {
    status: 'IN_PROGRESS',
    result: null,
    startedAt: at(19),
    completedAt: null,
  }

  // Act / Assert
  expect(
    find({
      pulls: [pull({ checks: checks({ 'E2E of the website': running }) })],
    }),
  ).toEqual([])
})

test('a check that was started again counts with its last result', () => {
  // Arrange
  const again = { ...checks()[0], result: 'FAILURE', startedAt: at(40) }

  // Act / Assert
  expect(find({ pulls: [pull({ checks: [again, ...checks()] })] })).toEqual([])
})

test('a red main is a problem, also when a newer commit still runs', () => {
  // Arrange
  const running = commit({
    oid: 'fedcba98765',
    checks: checks({ build: { status: 'IN_PROGRESS', result: null } }),
  })
  const red = commit({ checks: checks({ build: { result: 'FAILURE' } }) })

  // Act / Assert
  expect(find({ main: [running, red] })).toEqual([
    'main is RED at 01234567 (fix: x): build',
  ])
})

test('less coverage is a problem of a pull request, and does not make main red', () => {
  // Arrange
  const less = [
    ...checks(),
    { ...checks()[0], name: 'codecov/project', result: 'FAILURE' },
  ]

  // Act / Assert
  expect(find({ main: [commit({ checks: less })] })).toEqual([])
  expect(find({ pulls: [pull({ checks: less })] })).toEqual([
    '#7 (fix/x) has failed: codecov/project',
  ])
})

test('main is a problem when merges have cancelled its runs for 45 minutes', () => {
  // Arrange
  const cancelled = checks().map((check) => ({ ...check, result: 'CANCELLED' }))
  const proven = commit({ committedAt: at(90) })

  // Act / Assert
  expect(
    find({
      main: [commit({ checks: cancelled, committedAt: at(46) }), proven],
    }),
  ).toEqual([
    'main has 1 commits without a finished run, the last proven one is 01234567',
  ])
  expect(
    find({
      main: [commit({ checks: cancelled, committedAt: at(44) }), proven],
    }),
  ).toEqual([])
})

test('a release that failed is a problem', () => {
  expect(
    find({
      runs: [
        {
          id: 1,
          isRelease: true,
          event: 'push',
          branch: 'v1.0.0',
          status: 'completed',
          conclusion: 'failure',
          updatedAt: at(3),
        },
      ],
    }),
  ).toEqual(['The release of v1.0.0 ended with failure'])
})

test('a release that failed before its tag was made anew is no problem any more', () => {
  const release = {
    isRelease: true,
    event: 'push',
    branch: 'v1.0.0',
    status: 'completed',
    updatedAt: at(3),
  }
  const failed = { ...release, id: 1, conclusion: 'failure' }
  expect(
    find({ runs: [{ ...release, id: 2, conclusion: 'success' }, failed] }),
  ).toEqual([])
  expect(
    find({ runs: [{ ...release, id: 2, branch: 'v1.0.1' }, failed] }),
  ).toEqual(['The release of v1.0.0 ended with failure'])
})

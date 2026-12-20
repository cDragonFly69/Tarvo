export function knowledgeJsonTagCases(markdown) {
  const memory = (name, yaml, expected) => [
    `json-tag-${name}`,
    markdown.replace('\n---\n', `\npersonalMemory: ${yaml}\n---\n`),
    { accepted: true, personalMemory: expected }
  ]
  const buffer = (data) => ({ type: 'Buffer', data })
  const hello = buffer([72, 101, 108, 108, 111])
  return [
    memory('timestamp', '{ts: !!timestamp 2026-12-08T00:00:00Z}', {
      ts: '2026-12-08T00:00:00.000Z'
    }),
    memory('binary', '{bin: !!binary SGVsbG8=}', { bin: hello }),
    memory(
      'nested',
      '{nested: [{ts: !!timestamp 2001-2-3 04:05:06.12399 +5:30}, [!!binary AAH/]], plain: 2026-12-08}',
      { nested: [{ ts: '2001-02-02T22:35:06.123Z' }, [buffer([0, 1, 255])]], plain: '2026-12-08' }
    ),
    ...[
      ['date', '2026-12-08', '2026-12-08T00:00:00.000Z'],
      ['utc-default', '2001-2-3 4:5:6.1', '2001-02-03T04:05:06.100Z'],
      ['negative-zone', '2001-2-3t4:5:6.01 -03:30', '2001-02-03T07:35:06.010Z'],
      ['hour-zone', '2001-2-3T4:5:6 +5', '2001-02-02T23:05:06.000Z'],
      ['small-zone-legacy-rule', '2001-2-3T4:5:6 +00:01', '2001-02-03T03:05:06.000Z'],
      ['year-zero-overflow', '0000-0-0T99:99:99.9999Z', '1899-12-04T04:40:39.999Z'],
      ['leap-overflow', '2023-02-29', '2023-03-01T00:00:00.000Z'],
      ['expanded-year', '9999-99-99T99:99:99Z', '+010007-06-11T04:40:39.000Z']
    ].map(([name, text, expected]) =>
      memory(name, `{ts: !!timestamp '${text}'}`, { ts: expected })
    ),
    memory('timestamp-uri', '{ts: !<tag:yaml.org,2002:timestamp> "2026-12-08"}', {
      ts: '2026-12-08T00:00:00.000Z'
    }),
    memory('binary-uri', '{bin: !<tag:yaml.org,2002:binary> SGVsbG8=}', { bin: hello }),
    memory('timestamp-block', '\n  ts: !!timestamp |-\n    2026-12-08', {
      ts: '2026-12-08T00:00:00.000Z'
    }),
    memory('binary-block', '\n  bin: !!binary |\n    SGVs\n    bG8=\n  next: 中文 😀', {
      bin: hello,
      next: '中文 😀'
    }),
    memory('anchors', '{ts: &date !!timestamp 2026-12-08, bin: !!binary &bytes SGVsbG8=}', {
      ts: '2026-12-08T00:00:00.000Z',
      bin: hello
    }),
    memory('binary-plain-multiline', '\n  bin: !!binary SGVs\n    bG8= # comment\n  next: 1', {
      bin: hello,
      next: 1
    }),
    memory('binary-folded', '\n  bin: !!binary >-\n    SGVs\n    bG8=\n  next: 1', {
      bin: hello,
      next: 1
    }),
    memory('binary-implicit-empty', '\n  bin: !!binary\n  next: 1', {
      bin: buffer([]),
      next: 1
    }),
    memory('binary-implicit-empty-anchor', '\n  bin: !!binary &empty\n  next: 1', {
      bin: buffer([]),
      next: 1
    }),
    memory('timestamp-second-rounding', '{ts: !!timestamp 2001-2-3T4:5:59.999999999999999999Z}', {
      ts: '2001-02-03T04:06:00.999Z'
    }),
    memory(
      'marker-name-collision',
      '{ts: !!timestamp 2026-12-08, other: !tavro-json-value-0-0 raw}',
      {
        ts: '2026-12-08T00:00:00.000Z',
        other: 'raw'
      }
    ),
    memory(
      'marker-encoded-collision',
      '{ts: !!timestamp 2026-12-08, other: !tavro-json-%76alue-0-0 raw}',
      {
        ts: '2026-12-08T00:00:00.000Z',
        other: 'raw'
      }
    ),
    memory(
      'marker-json-collision',
      '{ts: !!timestamp 2026-12-08, other: {"!tavro-json-value-0-0": "raw"}}',
      {
        ts: '2026-12-08T00:00:00.000Z',
        other: { '!tavro-json-value-0-0': 'raw' }
      }
    ),
    ...[
      ['empty', '', []],
      ['incomplete', 'a', []],
      ['unpadded', 'SGVsbG8', [72, 101, 108, 108, 111]],
      ['url-alphabet', '--__', [251, 239, 255]],
      ['ignored-chars', 'aGVs!bG8?', [104, 101, 108, 108, 111]],
      ['early-padding', 'SGV=sbG8', [72, 101]],
      ['padding-tail', 'SGVsbG8=garbage', [72, 101, 108, 108, 111]],
      ['utf16-low-byte', 'ŁŁ', [0]],
      ['utf16-padding', '😀SGVsbG8=', []]
    ].map(([name, text, expected]) =>
      memory(`binary-${String(name)}`, `{bin: !!binary ${JSON.stringify(text)}}`, {
        bin: buffer(expected)
      })
    ),
    memory('binary-numeric', '{bin: !!binary 123}', { bin: buffer([215, 109]) }),
    memory('binary-huge-numeric', `{bin: !!binary ${'0'.repeat(64)}}`, {
      bin: buffer(Array.from({ length: 16 }, () => [211, 77, 52]).flat())
    }),
    memory('collection-tag', '!!timestamp {ts: !!binary [plain, {value: 1}]}', {
      ts: ['plain', { value: 1 }]
    }),
    ...[
      ['invalid-date', 'personalMemory: {ts: !!timestamp bad}'],
      ['empty-date', 'personalMemory: {ts: !!timestamp ""}'],
      ['date-newline', 'personalMemory: {ts: !!timestamp "2026-12-08\\n"}'],
      ['memory-date-root', 'personalMemory: !!timestamp 2026-12-08'],
      ['memory-binary-root', 'personalMemory: !!binary SGVsbG8='],
      ['duplicate', 'personalMemory: {ts: !!timestamp 2026-12-08, ts: value}'],
      ['alias', 'personalMemory: {ts: &date !!timestamp 2026-12-08, copy: *date}']
    ].map(([name, yaml]) => [
      `json-tag-${name}`,
      markdown.replace('\n---\n', `\n${yaml}\n---\n`),
      { accepted: false }
    ]),
    ...['title', 'createdAt', 'updatedAt'].map((field) => [
      `json-tag-date-${field}-schema-rejection`,
      markdown.replace(new RegExp(`${field}: .*\\n`), `${field}: !!timestamp 2026-12-08\n`),
      { accepted: false }
    ]),
    [
      'json-tag-extra',
      markdown.replace(
        '\n---\n',
        '\nvendor: {ts: !!timestamp 2026-12-08, bin: !!binary SGVsbG8=}\n---\n'
      ),
      { accepted: true }
    ]
  ]
}

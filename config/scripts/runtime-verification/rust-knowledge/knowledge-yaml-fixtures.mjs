import { knowledgeJsonTagCases } from './knowledge-json-tag-fixtures.mjs'

export function knowledgeYamlCases(markdown) {
  return [
    ['ordinary', markdown],
    ...knowledgeJsonTagCases(markdown),
    ['BOM-CRLF', `\uFEFF${markdown.replaceAll('\n', '\r\n')}`],
    ['block-title', markdown.replace(/title: .*\n/, 'title: |-\n  中文 😀\n  second line\n')],
    ['explicit-string', markdown.replace(/title: .*\n/, 'title: !!str 123\n')],
    ['local-tag-string', markdown.replace(/title: .*\n/, 'title: !custom hello\n')],
    ['local-tag-number', markdown.replace(/title: .*\n/, 'title: !custom 123\n')],
    ['local-tag-sequence', markdown.replace('tags: []', 'tags: !custom [one, two]')],
    ['local-tag-root', markdown.replace('---\n', '---\n!custom\n')],
    ['uri-tag', markdown.replace(/title: .*\n/, 'title: !<tag:example.test,2026:title> hello\n')],
    ['nonspecific-tag', markdown.replace(/title: .*\n/, 'title: ! 123\n')],
    ['tagged-extension', markdown.replace('\n---\n', '\nvendor: !custom {value: 12}\n---\n')],
    ['decimal-leading-zero', markdown.replace('revision: 1', 'revision: 01')],
    ['exponent-revision', markdown.replace('revision: 1', 'revision: 1e0')],
    ['octal-revision', markdown.replace('revision: 1', 'revision: 0o1')],
    ['hex-revision', markdown.replace('revision: 1', 'revision: 0x1')],
    ['unicode-combining', markdown.replace(/title: .*\n/, 'title: "é Ελληνικά 中文 😀"\n')],
    ['unicode-title-500', markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(500)}"\n`)],
    ['unicode-title-501', markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(501)}"\n`)],
    ['unicode-title-limit', markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(1000)}"\n`)],
    [
      'unicode-title-over-limit',
      markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(1001)}"\n`)
    ],
    ['unicode-before-tag', markdown.replace('tags: []', 'tags: !custom ["中文", "😀"]')],
    [
      'nested-tags',
      markdown.replace('\n---\n', '\nvendor: !custom {value: !inner 012, text: ! 123}\n---\n')
    ],
    ['signed-leading-zero', markdown.replace('revision: 1', 'revision: +001')],
    ['tagged-leading-zero', markdown.replace('revision: 1', 'revision: !!int 001')],
    ['quoted-leading-zero', markdown.replace('revision: 1', "revision: !!int '001'")],
    ['escaped-leading-zero', markdown.replace('revision: 1', 'revision: !!int "\\x30\\x30\\x31"')],
    ['string-leading-zero', markdown.replace(/title: .*\n/, 'title: !!str 001\n')],
    ...['+0x1', '0b1', '0_1', '1.0', '01e0', '1_000', '!!float 1', '!!int 1.0'].map((value) => [
      `revision-${value}`,
      markdown.replace('revision: 1', `revision: ${value}`)
    ]),
    ...['.6', '+.6', '00.6', '6e-1', '.inf', '-.Inf', '!!str 0.6'].map((value) => [
      `importance-${value}`,
      markdown.replace('importance: 0.6', `importance: ${value}`)
    ]),
    ...['YES', 'on', 'true', '2026-12-08', '!!str true'].map((value) => [
      `title-${value}`,
      markdown.replace(/title: .*\n/, `title: ${value}\n`)
    ]),
    [
      'memory-nested-numbers',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {count: 001, exponent: 1e21, nested: [true, null, "中文"]}\n---\n'
      )
    ],
    ['duplicate-tagged-key', markdown.replace('type: note', 'type: note\n!custom type: project')],
    ['unicode-escape', markdown.replace(/title: .*\n/, 'title: "\\u4E2D\\U0001F600"\n')],
    ['unknown-field', markdown.replace('\n---\n', '\nvendor:\n  nested: [one, two]\n---\n')],
    ['duplicate-key', markdown.replace('type: note', 'type: note\ntype: project')],
    [
      'alias',
      markdown.replace('sources: []', 'sources: &source []').replace('links: []', 'links: *source')
    ],
    ['null-title', markdown.replace(/title: .*\n/, 'title: null\n')],
    ['nonfinite-importance', markdown.replace('importance: 0.6', 'importance: .nan')],
    // Expanded 3.2 YAML tags, anchors, merge keys, multi-doc, and block/folded scalars
    ['tag-str-uri', markdown.replace(/title: .*\n/, 'title: !<tag:yaml.org,2002:str> 123\n')],
    ['tag-int-uri', markdown.replace('revision: 1', 'revision: !<tag:yaml.org,2002:int> 001')],
    [
      'tag-float-uri',
      markdown.replace('importance: 0.6', 'importance: !<tag:yaml.org,2002:float> 0.6')
    ],
    [
      'tag-bool-in-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {ok: !!bool true, q: !!bool "true", no: !!bool FALSE, bad: !!bool yes}\n---\n'
      )
    ],
    [
      'tag-null-in-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {a: !!null ~, b: !!null "", c: !!null null, d: !!null bad}\n---\n'
      )
    ],
    ['tag-seq-explicit', markdown.replace('tags: []', 'tags: !!seq [a, b]')],
    ['tag-map-explicit', markdown.replace('\n---\n', '\npersonalMemory: !!map {k: 1}\n---\n')],
    [
      'tag-timestamp-createdAt',
      markdown.replace(/createdAt: .*\n/, 'createdAt: !!timestamp 2026-12-08T00:00:00Z\n')
    ],
    [
      'tag-timestamp-title',
      markdown.replace(/title: .*\n/, 'title: !!timestamp 2026-12-08T00:00:00Z\n')
    ],
    ['tag-binary-title', markdown.replace(/title: .*\n/, 'title: !!binary SGVsbG8=\n')],
    ['tag-set-memory', markdown.replace('\n---\n', '\npersonalMemory: !!set {a: null}\n---\n')],
    ['tag-omap-memory', markdown.replace('\n---\n', '\npersonalMemory: !!omap [{a: 1}]\n---\n')],
    ['tag-str-on-seq', markdown.replace('tags: []', 'tags: !!str [a, b]')],
    ['tag-map-on-scalar', markdown.replace(/title: .*\n/, 'title: !!map 123\n')],
    ['tag-seq-on-scalar', markdown.replace(/title: .*\n/, 'title: !!seq 123\n')],
    [
      'tag-directive-custom',
      markdown
        .replace('---\n', '---\n%TAG !e! tag:example.com,2026:\n---\n')
        .replace(/title: .*\n/, 'title: !e!foo 123\n')
    ],
    ['tag-unknown-double-bang', markdown.replace(/title: .*\n/, 'title: !!unknown 123\n')],
    ['anchor-no-alias-scalar', markdown.replace(/title: .*\n/, 'title: &t "anchored"\n')],
    ['anchor-with-tag-before', markdown.replace(/title: .*\n/, 'title: !custom &t 123\n')],
    ['anchor-with-tag-after', markdown.replace(/title: .*\n/, 'title: &t !custom 123\n')],
    ['anchor-with-int-tag', markdown.replace('revision: 1', 'revision: !!int &r 001')],
    ['merge-key-literal', markdown.replace('\n---\n', '\n<<: {title: "merged"}\n---\n')],
    [
      'merge-key-in-memory',
      markdown.replace('\n---\n', '\npersonalMemory: {a: 1, <<: {b: 2}}\n---\n')
    ],
    ['doc-end-marker', markdown.replace('\n---\n', '\n...\n---\n')],
    ['multi-doc-in-header', markdown.replace('\n---\n', '\n...\nid: second\n---\n')],
    ['block-literal-keep', markdown.replace(/title: .*\n/, 'title: |+\n  line1\n\n')],
    [
      'block-folded-indent',
      markdown.replace(/title: .*\n/, 'title: >2-\n    indented\n  normal\n')
    ],
    ['block-literal-int-tag', markdown.replace('revision: 1', 'revision: !!int |-\n  001')],
    ['block-folded-int-tag', markdown.replace('revision: 1', 'revision: !!int >-\n  001')],
    [
      'block-literal-float-tag',
      markdown.replace('importance: 0.6', 'importance: !!float |-\n  0.6')
    ],
    // Expanded 3.2 special numbers
    ['num-neg-zero-importance', markdown.replace('importance: 0.6', 'importance: -0')],
    ['num-neg-zero-float-importance', markdown.replace('importance: 0.6', 'importance: -0.0')],
    ['num-neg-zero-revision', markdown.replace('revision: 1', 'revision: -0')],
    [
      'num-neg-zero-memory',
      markdown.replace('\n---\n', '\npersonalMemory: {z: -0, zf: -0.0, ze: -0e0}\n---\n')
    ],
    ['num-max-safe-rev', markdown.replace('revision: 1', 'revision: 9007199254740991')],
    ['num-unsafe-rev', markdown.replace('revision: 1', 'revision: 9007199254740992')],
    ['num-huge-rev-u64', markdown.replace('revision: 1', 'revision: 18446744073709551616')],
    [
      'num-huge-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {big: 9007199254740993, huge: 999999999999999999999999999999}\n---\n'
      )
    ],
    ['num-overflow-memory', markdown.replace('\n---\n', '\npersonalMemory: {over: 1e309}\n---\n')],
    [
      'num-nan-memory',
      markdown.replace('\n---\n', '\npersonalMemory: {n: .nan, p: .inf, m: -.inf}\n---\n')
    ],
    [
      'num-octal-hex-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {o: 0o77, h: 0x1a, badO: -0o7, badH: -0x1, upperH: 0X10, lz: 007, zero: 00}\n---\n'
      )
    ],
    ...radixRoundingCases(markdown),
    ['num-sci-importance-small', markdown.replace('importance: 0.6', 'importance: 1e-7')],
    ['num-sci-importance-mid', markdown.replace('importance: 0.6', 'importance: 1e-6')],
    ['num-sci-importance-zero', markdown.replace('importance: 0.6', 'importance: 0e0')],
    [
      'num-quoted-vs-plain',
      markdown
        .replace(/title: .*\n/, 'title: "001"\n')
        .replace('tags: []', 'tags: [".nan", ".inf", "-0", "0x10", "true", "null"]')
    ],
    ['num-quoted-revision', markdown.replace('revision: 1', 'revision: "1"')],
    ['num-quoted-importance', markdown.replace('importance: 0.6', 'importance: "0.5"')],
    // Expanded 3.2 Unicode boundaries
    ['unicode-double-bom', `\uFEFF\uFEFF${markdown}`],
    ['unicode-bare-cr-body', markdown.replace(/\n$/, '\rline2\n')],
    ['unicode-nfc-nfd-title', markdown.replace(/title: .*\n/, 'title: "café vs cafe\u0301"\n')],
    ['unicode-non-ascii-key', markdown.replace('\n---\n', '\n中文扩展: 123\ncafé: "值"\n---\n')]
  ]
}

function radixRoundingCases(markdown) {
  const values = [
    '0x100000000000007ff',
    '0x10000000000000800',
    '0x10000000000000801',
    '0x100000000000017ff',
    '0x10000000000001800',
    '0o2000000000000000004001',
    '0x00010000000000000801',
    '0x100000000000008000000000000000001',
    `0x${'f'.repeat(13)}8${'0'.repeat(242)}`,
    `0x${'f'.repeat(13)}c${'0'.repeat(242)}`,
    `0x1${'0'.repeat(256)}`,
    `0o1${'0'.repeat(342)}`
  ]
  return values.flatMap((value, index) =>
    [value, `!!int '${value}'`].map((scalar, form) => [
      `num-radix-rounding-${index}-${form}`,
      markdown.replace('\n---\n', `\npersonalMemory: {value: ${scalar}}\n---\n`)
    ])
  )
}

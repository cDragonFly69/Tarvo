"""Export synthetic experiment evidence and aggregate per-response usage, never user history."""
import argparse
import hashlib
import json
import statistics
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--output', required=True, type=Path)
parser.add_argument('--require-complete', action='store_true')
parser.add_argument('--cases', default='dispatch,retry')
parser.add_argument('results', nargs='+', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
rows = []
responses = {}
seen = set()
groups = {}
warnings = []
configurations = set()
seed_visibility = {}
def read_lineage(rollout, session_root, visited=None):
    visited = set() if visited is None else visited
    if rollout in visited:
        raise ValueError('Cyclic native fork lineage')
    visited.add(rollout)
    records = [json.loads(line) for line in rollout.read_text().splitlines()]
    parent = next((row['payload'].get('forked_from_id') for row in records if row['type'] == 'session_meta'), None)
    if parent:
        candidates = list(session_root.rglob(f'*{parent}.jsonl'))
        if len(candidates) != 1:
            raise ValueError('Cannot locate exact native fork parent')
        return read_lineage(candidates[0], session_root, visited) + records
    return records

for path in args.results:
    result = json.loads(path.read_text())
    configurations.add((result['provider'], result['model'], result['catalog']['sha256'], result['archiveChars'], result['autoLimit']))
    warnings.extend({'source': path.name, 'message': error} for error in result['errors'])
    for seed in result['seeds']:
        if seed['case'] == 'late-recall':
            seed_rows = [json.loads(line) for line in Path(seed['stage']['rollout']).read_text().splitlines()]
            tool_outputs = '\n'.join(json.dumps(row['payload'].get('output', '')) for row in seed_rows if row['type'] == 'response_item')
            targets = ['sample-' + hashlib.sha256(f'late-recall-{i}'.encode()).hexdigest()[:12] for i in [2,9,15,21,28,35,40,46]]
            if not all(target in tool_outputs for target in targets):
                raise ValueError('A late-recall target was already absent from seed tool output')
            seed_visibility[(result['client'],seed['effort'],seed['case'])] = {'targetValuesVisible':8, 'otherToolOutputTruncated':'tokens truncated' in tool_outputs or 'truncated output' in tool_outputs}
        for response in seed['stage']['requests']:
            responses[response['responseId']] = response['usage']
    for run in result['runs']:
        stage = run['stage']
        identity = (result['client'], run['effort'], run['case'], run['mode'])
        if identity in seen:
            raise ValueError(f'Duplicate scored condition: {identity}')
        seen.add(identity)
        native_rows = read_lineage(Path(stage['rollout']), Path(result['root']) / 'runtime' / 'sessions')
        context = next(row['payload'] for row in reversed(native_rows) if row['type'] == 'turn_context')
        if context['model'] != 'gpt-6-astra' or context['effort'] != run['effort']:
            raise ValueError('Runtime model or effort does not match the experiment')
        own_compacts = list({row['payload'].get('compaction_response_id'):row for row in native_rows if row['type'] == 'compacted' and stage['startedAt'] <= row['timestamp'] <= stage['finishedAt']}.values())
        compact_ids = {row['payload'].get('compaction_response_id') for row in own_compacts}
        if run['case'] == 'late-recall' and run['mode'] == 'auto':
            questions = [row for row in native_rows if row['type'] == 'response_item' and row['payload'].get('role') == 'user' and 'New request: in addition to implementing' in json.dumps(row['payload'])]
            if not questions or not own_compacts or min(row['timestamp'] for row in questions) <= max(row['timestamp'] for row in own_compacts):
                raise ValueError('Future question was already visible before compaction')
        own_requests = stage['requests']
        if not own_requests or not run['valid']:
            raise ValueError('Invalid condition or no attributable token usage')
        compact_requests = [r for r in own_requests if r['responseId'] in compact_ids]
        answer_requests = [r for r in own_requests if r['responseId'] not in compact_ids]
        if run['mode'] == 'auto' and len(compact_requests) != len(own_compacts):
            raise ValueError('Compaction cost cannot be attributed to response IDs')
        for response in own_requests:
            responses[response['responseId']] = response['usage']
        def total(requests, field):
            return sum(r['usage'].get(field, 0) for r in requests)
        row = {
            'client': result['client'], 'runtimeVersion': stage['runtime']['version'],
            'effort': run['effort'], 'case': run['case'], 'mode': run['mode'],
            'passed': run['score']['passed'], 'totalChecks': run['score']['total'],
            'input': total(own_requests, 'input_tokens'), 'cachedInput': total(own_requests, 'cached_input_tokens'),
            'uncachedInput': total(own_requests, 'input_tokens') - total(own_requests, 'cached_input_tokens'),
            'output': total(own_requests, 'output_tokens'), 'reasoningOutput': total(own_requests, 'reasoning_output_tokens'),
            'answerInput': total(answer_requests, 'input_tokens'), 'compactInput': total(compact_requests, 'input_tokens'),
            'compactOutput': total(compact_requests, 'output_tokens'),
            'requestCount': len(own_requests), 'compactions': len(own_compacts),
            'elapsedSeconds': round(stage['elapsedMs'] / 1000, 3), 'retriesOrErrors': stage['errors'],
        }
        rows.append(row)
        group = groups.setdefault((row['client'], row['effort'], row['mode']), [])
        group.append(row)
        name = '-'.join(identity)
        evidence = {
            'condition': row, 'packetSha256': next(s['packetSha256'] for s in result['seeds'] if s['case'] == run['case'] and s['effort'] == run['effort']),
            'runtime': {**stage['runtime'], 'model': context['model'], 'effort': context['effort']},
            'answer': stage['answer'], 'score': run['score'], 'requests': own_requests,
            'seedVisibility':seed_visibility.get((result['client'],run['effort'],run['case'])),
            'compactionSummaries': [r['payload']['message'] for r in own_compacts],
            'compactionEvents': [{'timestamp': r['timestamp'], 'responseId': r['payload'].get('compaction_response_id'), 'replacementItems': len(r['payload'].get('replacement_history', []))} for r in own_compacts],
            'startedAt': stage['startedAt'], 'finishedAt': stage['finishedAt'],
            'sourceResultSha256': hashlib.sha256(path.read_bytes()).hexdigest(),
        }
        (args.output / f'{name}.json').write_text(json.dumps(evidence, indent=2, ensure_ascii=False) + '\n')

aggregate = []
for (client, effort, mode), conditions in sorted(groups.items()):
    aggregate.append({
        'client': client, 'effort': effort, 'mode': mode, 'cases': len(conditions),
        'passed': sum(r['passed'] for r in conditions), 'totalChecks': sum(r['totalChecks'] for r in conditions),
        **{f'mean{field[0].upper()}{field[1:]}': round(statistics.mean(r[field] for r in conditions), 3) for field in ['input', 'cachedInput', 'uncachedInput', 'output', 'answerInput', 'compactInput', 'elapsedSeconds']},
    })
pairs = []
for row in rows:
    if row['mode'] != 'auto':
        continue
    baseline = next(r for r in rows if (r['client'], r['effort'], r['case'], r['mode']) == (row['client'], row['effort'], row['case'], 'intact'))
    saved = baseline['answerInput'] - row['answerInput']
    pairs.append({'client': row['client'], 'effort': row['effort'], 'case': row['case'],
                  'answerInputReduction': 1 - row['answerInput'] / baseline['answerInput'],
                  'includingCompactionInputChange': row['input'] / baseline['input'] - 1,
                  'estimatedStableTurnsToRecoverRawInput': row['compactInput'] / saved if saved > 0 else None})
expected = {(client, effort, case, mode) for client in ['desktop-runtime','tavro-runtime'] for effort in ['xhigh','max','ultra'] for case in args.cases.split(',') for mode in ['intact','auto']}
complete = seen == expected and len(configurations) == 1
if args.require_complete and not complete:
    raise ValueError('The matched two-runtime, three-effort, two-case matrix is incomplete')
summary = {'matrixComplete': complete, 'conditions': rows, 'aggregates': aggregate, 'pairedComparisons': pairs,
           'uniqueResponsesIncludingSeeds': len(responses),
           'experimentUsage': {field: sum(r.get(field, 0) for r in responses.values()) for field in ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens']},
           'warnings': warnings, 'billingMeasured': False,
           'limitations': ['Synthetic tasks; one sample per condition; 25k approximate input, not 280k–350k production histories.', 'Both binaries use official CLI exec; the Tavro app-server probe was rejected by the provider.', 'Late-recall conditions include a READY turn after compaction so the future question cannot affect the summary; account for this extra turn when comparing cost.', 'Token counts are usage, not subscription quota debits. Pricing and cache retention are not controlled.']}
(args.output / 'summary.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False) + '\n')
print(json.dumps({'conditions': len(rows), 'checks': sum(r['totalChecks'] for r in rows), 'passed': sum(r['passed'] for r in rows), 'responses': len(responses), 'usage': summary['experimentUsage']}, indent=2))

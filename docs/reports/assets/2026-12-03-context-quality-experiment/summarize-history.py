"""Aggregate native usage records without copying conversation text or credentials."""
import argparse
import json
from datetime import datetime
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--start', required=True)
parser.add_argument('--end', required=True)
parser.add_argument('--output', required=True, type=Path)
parser.add_argument('rollouts', nargs='+', type=Path)
args = parser.parse_args()
start_time = datetime.fromisoformat(args.start)
end_time = datetime.fromisoformat(args.end)
result = {'startUtc': args.start, 'endUtc': args.end, 'deduplication': 'response_id; only records owned by the first session_meta id', 'threads': []}
for index, path in enumerate(args.rollouts):
    thread_id = None
    requests = {}
    contexts = set()
    for line in path.open():
        row = json.loads(line)
        payload = row.get('payload', {})
        if thread_id is None and row['type'] == 'session_meta':
            thread_id = payload.get('id') or payload.get('session_id')
        if not start_time <= datetime.fromisoformat(row['timestamp']) <= end_time:
            continue
        if row['type'] == 'event_msg' and payload.get('type') == 'token_count':
            window = (payload.get('info') or {}).get('model_context_window')
            if window is not None:
                contexts.add(window)
        if row['type'] == 'token_usage_record' and payload.get('thread_id') == thread_id:
            requests[payload['response_id']] = payload['usage']
    fields = ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens']
    result['threads'].append({'label': 'main' if index == 0 else f'child-{index}', 'uniqueRequests': len(requests), 'contextWindows': sorted(contexts), **{field: sum(r.get(field, 0) for r in requests.values()) for field in fields}})
result['totals'] = {field: sum(r[field] for r in result['threads']) for field in ['uniqueRequests', *fields]}
result['inputCacheHitFraction'] = result['totals']['cached_input_tokens'] / result['totals']['input_tokens']
args.output.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))

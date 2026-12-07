"""Audit existing Codex rollouts without model calls or exporting conversation content."""

import argparse
import hashlib
import json
from datetime import datetime
from pathlib import Path


USAGE_FIELDS = (
    "input_tokens", "cached_input_tokens", "output_tokens",
    "reasoning_output_tokens", "total_tokens",
)


def instant(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Timestamps must include a timezone")
    return parsed


def audit(path, start, end, parent_id=None):
    raw = path.read_bytes()
    owner = None
    contexts, records, model_counts = {}, {}, {}
    quota, spawns = [], []
    for number, line in enumerate(raw.splitlines(), 1):
        row = json.loads(line)
        payload = row["payload"]
        if row["type"] == "session_meta" and owner is None:
            owner = payload
        if row["type"] == "turn_context":
            contexts[payload["turn_id"]] = {
                "model": payload["model"], "effort": payload["effort"],
            }
        if not start <= instant(row["timestamp"]) < end:
            continue
        if row["type"] == "token_usage_record" and payload["thread_id"] == owner["id"]:
            response_id = payload["response_id"]
            usage = {field: payload["usage"][field] for field in USAGE_FIELDS}
            if response_id in records:
                if records[response_id]["usage"] != usage:
                    raise ValueError("Conflicting usage for one response")
                continue
            context = contexts[payload["turn_id"]]
            record = {"at": row["timestamp"], "line": number, "usage": usage, **context}
            records[response_id] = record
            key = (context["model"], context["effort"])
            model_counts[key] = model_counts.get(key, 0) + 1
        if parent_id is None and row["type"] == "event_msg" and payload.get("type") == "token_count":
            limits = payload.get("rate_limits")
            if limits and limits.get("limit_id") == "codex" and limits.get("primary") and limits.get("secondary"):
                quota.append({"at": row["timestamp"], "line": number,
                              "primary": limits["primary"], "secondary": limits["secondary"]})
        if parent_id is None and row["type"] == "response_item" and payload.get("type") == "function_call" and payload.get("name") == "spawn_agent":
            arguments = json.loads(payload["arguments"])
            spawns.append({
                "at": row["timestamp"], "line": number,
                "task": arguments.get("task_name"),
                "argumentNames": sorted(arguments),
                "explicitSettings": {key: arguments.get(key) for key in ["model", "reasoning_effort", "fork_turns"]},
                "taskMessageCharacters": len(arguments.get("message", "")),
            })
    if not owner or not records:
        raise ValueError("Expected owned usage records in the requested interval")
    if parent_id is not None and owner.get("forked_from_id") != parent_id:
        raise ValueError("Child does not fork from the supplied parent")
    usages = list(records.values())
    totals = {field: sum(record["usage"][field] for record in usages) for field in USAGE_FIELDS}
    totals["uncached_input_tokens"] = totals["input_tokens"] - totals["cached_input_tokens"]
    return owner["id"], records, {
        "sourceSha256": hashlib.sha256(raw).hexdigest(),
        "provider": owner.get("model_provider"),
        "originator": owner.get("originator"),
        "forkedFromSuppliedParent": parent_id is not None,
        "uniqueRequests": len(records),
        "models": [{"model": model, "effort": effort, "responses": count}
                   for (model, effort), count in sorted(model_counts.items())],
        "usage": totals,
        "firstRequest": usages[0], "lastRequest": usages[-1],
        "meanInputPerResponse": totals["input_tokens"] / len(records),
        "cacheHitFraction": totals["cached_input_tokens"] / totals["input_tokens"],
        "parentSpawnCalls": spawns,
        "accountQuota": {"first": quota[0], "last": quota[-1]} if quota else None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent", type=Path, required=True)
    parser.add_argument("--child", type=Path, action="append", required=True)
    parser.add_argument("--start", required=True)
    parser.add_argument("--end", required=True)
    parser.add_argument("--expected", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    start, end = instant(args.start), instant(args.end)
    if start >= end:
        raise ValueError("Expected a nonempty time interval")
    parent_id, requests, parent = audit(args.parent, start, end)
    parent["label"] = "main"
    threads = [parent]
    for index, path in enumerate(args.child, 1):
        _, child_requests, child = audit(path, start, end, parent_id)
        if requests.keys() & child_requests.keys():
            raise ValueError("A response was counted in multiple threads")
        requests.update(child_requests)
        child["label"] = f"child-{index}"
        threads.append(child)
    totals = {field: sum(thread["usage"][field] for thread in threads)
              for field in [*USAGE_FIELDS, "uncached_input_tokens"]}
    if args.expected:
        previous = json.loads(args.expected.read_text())
        if previous["totals"]["uniqueRequests"] != len(requests):
            raise ValueError("Previous unique response count does not match")
        for field in USAGE_FIELDS:
            if previous["totals"][field] != totals[field]:
                raise ValueError(f"Previous aggregate differs: {field}")
        for thread in threads:
            old = next(row for row in previous["threads"] if row["label"] == thread["label"])
            if old["uniqueRequests"] != thread["uniqueRequests"] or any(old[field] != thread["usage"][field] for field in USAGE_FIELDS):
                raise ValueError(f"Previous thread differs: {thread['label']}")
    child_input = totals["input_tokens"] - parent["usage"]["input_tokens"]
    child_output = totals["output_tokens"] - parent["usage"]["output_tokens"]
    result = {
        "startUtc": args.start, "endUtcExclusive": args.end,
        "deduplication": "Owned thread_id plus response_id; model/effort joined by the owned request turn_id; inherited max contexts excluded.",
        "threads": threads, "totals": {"uniqueRequests": len(requests), **totals},
        "childInputShare": child_input / totals["input_tokens"],
        "childOutputShare": child_output / totals["output_tokens"],
        "previousAggregateMatches": bool(args.expected), "newModelRequests": 0,
        "quotaAttribution": "Account-wide integer readings, not per-thread billing. Other account activity is not excluded.",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x") as destination:
        destination.write(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"responses": len(requests), "childInputShare": result["childInputShare"],
                      "previousAggregateMatches": result["previousAggregateMatches"], "newModelRequests": 0}))


if __name__ == "__main__":
    main()

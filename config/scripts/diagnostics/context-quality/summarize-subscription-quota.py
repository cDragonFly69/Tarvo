"""Export synthetic results and quota readings without credentials or runtime files."""

import argparse
import hashlib
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--result", type=Path, required=True)
    parser.add_argument("--delayed", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--allow-incomplete", action="store_true")
    args = parser.parse_args()
    source = json.loads(args.result.read_text())
    delayed = json.loads(args.delayed.read_text())
    records = {}
    observations = []
    for observation in source["observations"]:
        stage = observation["stage"]
        if not observation["valid"] or stage["code"] != 0 or stage["timedOut"]:
            raise ValueError("Invalid or unfinished model stage")
        for request in stage["requests"]:
            if request["responseId"] in records:
                raise ValueError("Response counted twice across native forks")
            records[request["responseId"]] = request["usage"]
        compacted = []
        for line in Path(stage["rollout"]).read_text().splitlines():
            row = json.loads(line)
            if row["type"] != "compacted" or row["timestamp"] < stage["startedAt"]:
                continue
            payload = row["payload"]
            encrypted = [
                item["encrypted_content"]
                for item in payload.get("replacement_history", [])
                if item.get("type") == "compaction" and item.get("encrypted_content")
            ]
            compacted.append({
                "at": row["timestamp"],
                "message": payload.get("message", ""),
                "replacementItemTypes": [
                    item.get("type") for item in payload.get("replacement_history", [])
                ],
                "encryptedCompactionHashes": [
                    hashlib.sha256(item.encode()).hexdigest() for item in encrypted
                ],
            })
        observations.append({
            **{key: observation[key] for key in ["label", "before", "immediate", "settled", "valid"]},
            "runtime": stage["runtime"],
            "startedAt": stage["startedAt"],
            "finishedAt": stage["finishedAt"],
            "answer": stage["answer"],
            "score": observation.get("score"),
            "requests": stage["requests"],
            "compactions": compacted,
        })
    complete = not source["errors"] and bool(source["finishedAt"]) and len(observations) == 5
    if not observations or not source["finishedAt"]:
        raise ValueError("Expected at least one completed stage in a finished run")
    if not complete and not args.allow_incomplete:
        raise ValueError("Expected a completed seed and four answer stages")
    usage = {
        key: sum(value.get(key, 0) for value in records.values())
        for key in ["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"]
    }
    usage["uncached_input_tokens"] = usage["input_tokens"] - usage["cached_input_tokens"]
    seed = observations[0]
    result = {
        "schemaVersion": 1,
        "startedAt": source["startedAt"],
        "finishedAt": source["finishedAt"],
        "model": source["model"],
        "effort": source["effort"],
        "scope": source["scope"],
        "completion": {
            "allPlannedStagesCompleted": complete,
            "expectedStages": 5,
            "recordedStages": len(observations),
            "stopReason": source.get("stopReason", ""),
        },
        "responseCount": len(records),
        "usage": usage,
        "experimentalAutoCompactLimit": max(1000, int(seed["requests"][-1]["usage"]["input_tokens"] * 0.8)),
        "observations": observations,
        "delayedQuota": delayed,
        "errors": source["errors"],
    }
    args.destination.mkdir(parents=True, exist_ok=True)
    (args.destination / "results.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"responses": len(records), "usage": usage, "destination": str(args.destination)}))


if __name__ == "__main__":
    main()

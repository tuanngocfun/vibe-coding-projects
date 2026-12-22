"""Turn a locally replayed ledger into a portable offline experiment viewer."""
import json
import sys
from pathlib import Path

from score import grade
from study import unique


def render(record):
    report = grade(record)
    content = dict(results=report, model=record["model"], peak=record["peak_mib"],
                   elapsed=record["seconds"], seeds=record["seeds"],
                   decisions={c["key"]:c["decision"] for b in record["batches"] for c in b["calls"]})
    # Keep the detailed per-lineage metrics available in the exported report JSON.
    for row in report["rows"]:
        del row["lineages"]
    payload = json.dumps(content, ensure_ascii=True, allow_nan=False).replace("<", r"\u003c")
    return Path(__file__).with_name("template.html").read_text().replace("PILOT_PAYLOAD", payload)


if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        record = json.load(f, object_pairs_hook=unique)
    Path(sys.argv[2]).write_text(render(record))

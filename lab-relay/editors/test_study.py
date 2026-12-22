import io
import unittest
from contextlib import redirect_stdout

from triage import cases, evaluate, choose, evidence
from study import parse, experiment, SEEDS
from score import grade, verify


class Dummy:
    def generate(self, prompts, limit):
        raw = '{"editor":"Judge carefully."}' if limit == 112 else '{"thresholds":[4,8,9]}'
        return [dict(raw=raw, input_tokens=100, output_tokens=16) for _ in prompts], .4


class Checks(unittest.TestCase):
    def test_invalid(self):
        for raw in ["", "[]", '{"thresholds":[1,2,true]}', '{"thresholds":[1,2,3],"x":0}',
                    '{"thresholds":[1,2,101]}', '{"thresholds":[1,2,3],"thresholds":[3,2,1]}',
                    '{"thresholds":[1,NaN,3]}', '{"thresholds":[-1,2,3]}']:
            with self.assertRaises(ValueError):
                parse(raw, "thresholds")
        for raw in ['{"editor":"   "}', '{"editor":1}', '{"editor":"' + "字"*900 + '"}']:
            with self.assertRaises(ValueError):
                parse(raw, "editor")

    def test_gates(self):
        self.assertEqual(choose([6,5,4], [6,5,4]), 0)
        self.assertEqual(choose([6,5,4], [6,4,3]), 2)
        self.assertEqual(choose([6,5,4], None), 0)

    def test_repair_oracle(self):
        for split in ("held/1", "transfer/1"):
            rows = cases(55, split, 240)
            self.assertEqual(sum(not r["fault"] for r in rows), 120)
            self.assertEqual(evaluate(rows, None)["false_alarm"], 0)
            self.assertEqual(evaluate(rows, None)["missed"], 1)
            for fault in (1, 2, 3):
                differences = [r["test"][fault]-r["test"][0] for r in rows if r["fault"] == fault]
                self.assertGreater(sum(differences)/len(differences), 3)

    def test_development_trace(self):
        text = evidence(117, "initial")
        self.assertLessEqual(len(text.encode()), 2048)
        self.assertEqual(len(text.splitlines()), 18)
        self.assertNotIn("test", text)
        self.assertNotEqual(text, evidence(117, "select/1"))

    def test_paired_no_effect(self):
        with redirect_stdout(io.StringIO()):
            trace = experiment(Dummy(), SEEDS)
            scores = grade(trace, n=12)
        # Three discoveries, then two forks × six lanes × (two edits + five policies).
        self.assertEqual(scores["calls"], 3 + 2 * 6 * (2 + 5))
        self.assertEqual(len(scores["rows"]), 8)
        self.assertFalse(scores["invalid"])
        for r in scores["rows"]:
            self.assertEqual(r["effects"]["descendant"]["by_seed"], [0,0,0])
            self.assertEqual(r["effects"]["noise"]["mean"], 0)

    def test_incomplete_or_modified_ledger_fails(self):
        with redirect_stdout(io.StringIO()):
            trace = experiment(Dummy(), SEEDS)
            trace["batches"][0]["calls"][0]["decision"] = "Modified"
            with self.assertRaises(ValueError):
                verify(trace)
            trace["batches"][0]["calls"].pop()
            with self.assertRaises(RuntimeError):
                verify(trace)

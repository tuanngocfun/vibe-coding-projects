# semantic_v1

End-to-end semantic video codec prototype for the comma.ai video compression challenge.

Architecture invariants:
- `codec/` is decoder-only and never imports `tools/`.
- `codec/`, `inflate.py`, and `inflate.sh` never read `videos/` or `models/`.
- All learned weights live inside `archive.zip`.
- Map coder probability math uses pure integer C99 arithmetic (bit-exact across CPU/GPU).

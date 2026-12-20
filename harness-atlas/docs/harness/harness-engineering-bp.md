# Harness Engineering Best Practices
### Tổng hợp từ Anthropic, OpenAI & Martin Fowler (2025–2026)

> **Harness Engineering** là gì?
> Xây dựng toàn bộ môi trường xung quanh một AI coding agent — bao gồm guides, constraints, evals, sensors và feedback loops — để agent tạo ra kết quả đáng tin cậy, nhất quán, không bị drift theo thời gian.

---

## PHẦN 1 — ANTHROPIC
### Nguồn: anthropic.com/engineering/harness-design-long-running-apps (2026-03-23)

### 1.1 Ba thành phần cốt lõi của harness

Anthropic đề xuất kiến trúc **3-agent harness** để xử lý long-running tasks:

```
[Orchestrator] → [Subagent Generator] → [Evaluator]
```

| Role | Nhiệm vụ |
|---|---|
| **Orchestrator** | Planning, phân chia task, giữ context toàn cục |
| **Subagent / Generator** | Thực thi từng task nhỏ độc lập |
| **Evaluator** | Chấm điểm output, quyết định retry hay tiếp tục |

**Lý do tách biệt:** Agent rất kém trong việc tự đánh giá output của chính mình. Tách evaluation ra một agent riêng cải thiện chất lượng đáng kể.

---

### 1.2 Harness design cho long-running apps

**Vấn đề core:** Khi task kéo dài hàng giờ, agent bị:
- **Context drift** — quên mục tiêu gốc
- **Compounding errors** — lỗi nhỏ tích lũy thành lỗi lớn
- **Incoherence** — các phần code không còn nhất quán với nhau

**Giải pháp Anthropic:**

#### a) Structured State Files
```markdown
# PROJECT_STATE.md
## Current Goal
## Completed Steps
## Open Issues
## Next Actions
```
Agent đọc/ghi file này sau mỗi iteration thay vì dựa vào memory.

#### b) Checkpoint-based Evaluation
- Chia task thành checkpoints rõ ràng
- Evaluator chạy sau mỗi checkpoint
- Nếu checkpoint fail → rollback, không tiếp tục

#### c) Separate Generation từ Evaluation
```
GENERATE → COMMIT → EVALUATE → (pass? continue : retry)
```
Không bao giờ để cùng một agent vừa generate vừa approve output.

---

### 1.3 Context window là bottleneck — design around it

- Giữ context window của từng agent nhỏ và tập trung
- Dùng **file system như external memory**, không phải conversation history
- Structured files > long prose prompts

---

### 1.4 Harness Complexity vs. Model Capability

Với mỗi model upgrade:
1. Re-evaluate toàn bộ harness
2. Strip scaffolding không còn cần thiết
3. Thêm components mới cho capabilities mới
4. Không giữ complexity "phòng khi cần"

> "The best harness is the simplest one that works with your current model."

---

### 1.5 Anthropic's Practical Checklist

- [ ] Tách planning / execution / evaluation thành agents riêng biệt
- [ ] Dùng structured state files, không dùng conversation memory
- [ ] Định nghĩa checkpoints và rollback conditions rõ ràng
- [ ] Viết evaluation criteria trước khi bắt đầu generate
- [ ] Test harness với intentionally bad inputs
- [ ] Re-evaluate harness complexity sau mỗi model upgrade

---

## PHẦN 2 — OPENAI
### Nguồn: openai.com/index/harness-engineering (2026-02-10)
### "Harness Engineering: Leveraging Codex in an Agent-First World"

### 2.1 Định nghĩa và Triết lý

> "The practice of building constraints, structure, and feedback mechanisms around coding agents to achieve speed without architectural decay."

**Key insight:** Constraints không làm chậm agent — chúng là thứ cho phép agent chạy nhanh *lâu dài* mà không bị decay.

---

### 2.2 Bốn loại Harness Components

#### 1. Guides (Feedforward)
```
- ARCHITECTURE.md — cấu trúc hệ thống tổng thể
- CONVENTIONS.md — coding standards, naming patterns
- DOMAIN_GLOSSARY.md — business terms, definitions
- TASK_BRIEF.md — mục tiêu cụ thể của task hiện tại
```
**Nguyên tắc:** Guides phải ngắn gọn, machine-readable, có cấu trúc. Prose dài không hiệu quả.

#### 2. Constraints (Guardrails)
```
- Linting rules (.eslintrc, ruff.toml)
- Type checking (strict TypeScript, mypy)
- Test suite phải pass trước khi commit
- File structure enforcement
- Forbidden patterns (regex guards)
```
**Nguyên tắc:** Constraints phải *automated* và *machine-enforced*.

#### 3. Sensors (Feedback)
```
- CI/CD pipeline kết quả
- Test coverage thresholds
- Build success/failure
- Lint error counts
- Semantic diff analysis
```
**Nguyên tắc:** Sensors phải cho agent biết *cụ thể* vấn đề là gì.

#### 4. Evals (Quality Gates)
```
- Correctness: "Does it do what was asked?"
- Coherence: "Is it consistent with the rest of codebase?"
- Completeness: "Are edge cases handled?"
- Style: "Does it match existing patterns?"
```

---

### 2.3 OpenAI's OODA Loop cho Agents

```
Observe → Orient → Decide → Act → (loop)
```
- **Observe:** Agent đọc sensors, hiểu current state
- **Orient:** So sánh với goal state, identify gap
- **Decide:** Chọn action nhỏ nhất để đóng gap
- **Act:** Execute, commit, trigger sensors

**Vòng lặp phải ngắn** — không để agent run quá lâu giữa các feedback cycles.

---

### 2.4 Anti-patterns (Những điều KHÔNG làm)

| Anti-pattern | Vấn đề | Giải pháp |
|---|---|---|
| Mega-prompts | Agent overwhelmed, ignore instructions | Chia thành structured files ngắn |
| No rollback | Lỗi tích lũy không recover được | Git checkpoints sau mỗi milestone |
| Self-evaluation | Agent approve output của chính mình | Separate evaluator agent/process |
| God-agent | Một agent làm tất cả | Decompose thành specialized agents |
| Vague success criteria | Agent không biết khi nào "done" | Define explicit acceptance criteria |
| Manual enforcement | Dựa vào agent đọc rules | Automate via linting/testing/CI |

---

### 2.5 Codex-Specific Best Practices

- Cung cấp **full repository context** khi có thể
- Dùng **sandbox execution** — test code trước khi apply vào production
- **Parallel task execution:** Chạy nhiều Codex agents độc lập, merge kết quả tốt nhất
- Dùng **JSONL logs** để track agent traces → chuyển thành evals sau
- Treat agent outputs như **PRs cần review**, không merge tự động

---

## PHẦN 3 — MARTIN FOWLER
### Nguồn: martinfowler.com/articles/harness-engineering.html (2026-04-01)

### 3.1 Feedforward vs. Feedback Framework

```
                    PROACTIVE
                       ↑
           Guides   |  Constraints
                    |
FEEDFORWARD ←───────+───────→ FEEDBACK
                    |
           Sensors  |  Evals
                       ↓
                    REACTIVE
```

| | Feedforward (trước) | Feedback (sau) |
|---|---|---|
| **Proactive** | Guides — cung cấp context | Constraints — ngăn lỗi |
| **Reactive** | Sensors — phát hiện drift | Evals — đo quality |

---

### 3.2 Computational vs. Inferential Tasks

**Computational tasks** (deterministic):
- Có đúng/sai rõ ràng
- Dễ eval bằng unit tests
- Ví dụ: parsing, data transformation, algorithm implementation

**Inferential tasks** (probabilistic):
- Không có đáp án duy nhất đúng
- Cần rubric-based evaluation
- Ví dụ: code review, architectural decisions, UX copy

> Harness design khác nhau tùy loại task. Đừng dùng unit tests để eval inferential tasks.

---

### 3.3 Timing: Keep Quality Left

```
[Requirements] → [Design] → [Generate] → [Review] → [Deploy]
      ↑               ↑           ↑
  Define evals   Write guides  Run constraints
  TRƯỚC khi      TRƯỚC khi     NGAY SAU khi
  generate       generate      generate
```

---

### 3.4 Regulation Categories (5 loại)

1. **Maintainability** — Code phải readable và changeable
2. **Correctness** — Code phải làm đúng yêu cầu
3. **Security** — Không introduce vulnerabilities
4. **Performance** — Không degrade performance
5. **Consistency** — Align với existing codebase patterns

---

## PHẦN 4 — QUICK REFERENCE: 10 NGUYÊN TẮC CỐT LÕI

1. **Separate generation from evaluation** — không để agent tự chấm bài
2. **Constraints are enablers, not blockers** — automated constraints = tốc độ bền vững
3. **Context windows are the constraint** — design around it với external state files
4. **Short feedback loops** — OODA loop ngắn, không để agent chạy quá lâu
5. **Shift quality left** — guides và evals trước khi generate
6. **Structured files > prose prompts** — machine-readable context luôn thắng
7. **Smallest viable action** — agent làm bước nhỏ nhất, commit, evaluate, tiếp tục
8. **Rollback must be trivial** — git checkpoint sau mỗi milestone
9. **Re-evaluate harness with each model upgrade** — complexity hôm qua = bloat hôm nay
10. **Human steering at key junctions** — không để agent run fully autonomous trên long tasks

---

## PHẦN 5 — TOOL STACK CỘNG ĐỒNG 2026

| Mục đích | Tools phổ biến |
|---|---|
| Agent runtime | Claude Code, Codex, Cursor, Aider |
| Constraint enforcement | ESLint, Ruff, mypy, Prettier |
| Evaluation | Braintrust, Langsmith, RAGAS |
| Tracing/Logging | LangSmith, Honeycomb, OpenTelemetry |
| Sandbox execution | E2B, Modal, Docker |
| State management | Git (commits) + structured markdown files |

---

## APPENDIX — Links Gốc

| Nguồn | URL | Ngày |
|---|---|---|
| Anthropic Engineering | anthropic.com/engineering/harness-design-long-running-apps | 2026-03-23 |
| OpenAI Harness Engineering | openai.com/index/harness-engineering/ | 2026-02-10 |
| Martin Fowler | martinfowler.com/articles/harness-engineering.html | 2026-04-01 |
| Awesome Harness Engineering | github.com/walkinglabs/awesome-harness-engineering | 2026-03-28 |
| Software Mansion Agentic Guide | agentic-engineering.swmansion.com | 2026-04-29 |
| InfoQ — Anthropic 3-Agent | infoq.com/news/2026/04/anthropic-three-agent-harness-ai/ | 2026-04-03 |

---
*Tổng hợp: June 2026 | Dựa trên tài liệu gốc từ Anthropic, OpenAI, Martin Fowler*

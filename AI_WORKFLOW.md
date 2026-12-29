# AI Workflow

## Tools

| Tool | What I use it for |
| --- | --- |
| Claude Code (Claude Opus 5.6) | Process setup, architecture, coding, testing, debugging and documentation |
| Context7, used by Claude Code | Looking up the current documentation of libraries |
| diagram-design, a skill for Claude Code | Drawing the architecture diagrams |

## Prompting strategy

- I have the AI read the full assignment brief before any work.
- I keep standing rules in `CLAUDE.md`, so they apply to every session.
- I split the work into phases and approve each one before the next starts.
- I ask the AI to say which of my instructions it disagrees with before it saves them as rules.
- For important decisions I use several agents, each with its own question. They propose independently, then challenge each other. A checker with no proposal then looks for false assumptions they all share.
- I choose tools by how early they expose a mistake in AI-written code and how easily I can read the result, not by what I already know.
- The code is built in five slices. Each has a written goal before any code. A fresh review agent then gets only the goal, the ADRs and the diff, and tries to break the code.

## Where the AI was wrong

**A constraint that hid a design choice.** While listing constraints, the data agent wrote that two concurrent writes may each miss the other's set when records are determined. That is only true if records are determined at write time, which nobody had decided. The product agent accepted it. The operations agent caught it when the agents challenged each other, and a separate checking agent confirmed it. It was left out of docs/02-constraints.md, and how records are determined stayed an open question for phase 3.

**A reason that sounded right.** The AI told me records should not be stored because concurrent writes would make them wrong. I asked whether concurrent writes could be handled another way, and they can: one conditional update is enough. The real reasons are that the brief compares any date range and that calculating on read is already fast enough, and ADR 0002 now says so.

**A template with missing sections.** The AI left out four arc42 sections (constraints, solution strategy, quality requirements and glossary) because it said they had nothing to say. I compared the document with the template and asked for all of it. All four had real content.

**A load test that was too easy.** In the AI's first test data, the measured exercise had only kg and 72 different weights. The slowest request showed 67 ms. A fresh review agent found this and measured 114 to 129 ms with harder data. The data was fixed, and the slowest request now has a p95 of 154 ms.

**Numbers rounded without a warning.** The AI's first version accepted a weight of 100.00000000000000000001 and stored 100. Its own tests did not catch this. A fresh review agent did. The API now refuses such a number, and tests cover it.

**Tests that passed but missed a gap.** No test checked the stored position of each exercise in a workout. A fresh review agent found the gap. A test was added, and the code was then broken on purpose to prove that the test fails.

## What I rejected

**An optional time-of-training field.** An independent review agent suggested adding it now, because that time can never be recovered later. I rejected it: a coach needs the day, and no feature in the brief uses the time. The decision and the objection are in [ADR 0001](docs/adr/0001-date-is-the-training-day.md).

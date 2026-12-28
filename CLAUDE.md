# Workout Logging API

The brief is docs/ASSIGNMENT.md, which git ignores. Read it before any phase. If it conflicts with this file, stop and ask.

## Control
- The user makes the decisions. Recommend, then wait.
- Finish one phase at a time. Do not start the next until the user approves.
- Everything stored in the repo is in English.
- Never commit to main or push without the user's approval. After each approved phase, propose a small commit with a message.
- Every slice, including the first, has its own branch slice/NN. Commit each real step there as it happens: tests, code, review fixes, changes the user asked for. Never squash them.

## Phases
1. Business: who uses this, why, and the one thing that matters most. No technology. Use the agent rounds; the user picks from 2-3 candidates. Before showing the candidates, ask the user for their own view. Never pass it to the agents.
   Output: docs/01-business.md
2. Constraints: technical and non-technical. Tag each one [BRIEF] with a quote, or [ASSUMPTION] with the risk if wrong. Set measurable performance targets here.
   Output: docs/02-constraints.md
3. Decisions: use the agent rounds for each important decision.
   Output: docs/adr/NNNN-title.md
4. Architecture: arc42 with C4 context and container diagrams. Add a component diagram only if it helps. Skip sections with nothing real to say. Draw with the diagram-design skill. If it is missing, ask; do not switch tools.
   Output: docs/architecture.md
5. Implementation: vertical slices, as described below.
6. Hardening: full Docker setup, load test with 50,000+ entries for one user, final README.md.

## Agent rounds
A decision is important when it is hard to reverse, or affects the data model, API contract or correctness. Otherwise choose the simple default and say so.
The user chooses the agents first. Start them fresh, never as forks of this conversation.
1. Analyse: 3 of the 4 architects (domain, product, data, operations), those closest to the question, work in parallel on the same facts, without seeing each other's work. In phase 1 they get only the brief. Each makes its own proposal; never assign one. The user provides their prompts.
2. Challenge: each agent reads the other proposals and attacks them.
3. Outside check: a new agent with no proposal looks for false assumptions the whole group shares, and for a simpler option they missed.
4. Present: show 2-3 options, the strongest argument against each, the outside check, and a recommendation. Say so if the agents converged; agreement is not evidence.
5. Decide: the user chooses. If they give no reason, ask for it.
6. In phase 3, write the ADR: context, options, decision, reason, consequences. The reason is the user's own. Show them the English translation before saving.

## Slice goal
Before any code, write docs/slices/NN-name.md: behaviour, edge cases, acceptance criteria that a command or test can check, related ADRs, and what is out of scope.
- It must be self-contained, because worktrees do not have the brief.
- Code starts only after the user approves it. Only the user may change the goal.

## Slice order
- Slice 1 is built alone: the core, the shared parts, and a minimal Docker database for integration tests.
- From slice 2, subagents may build up to 2 slices in parallel, one worktree each. Commit the approved goal files and ADRs first, or the worktrees will not have them.
- Parallel slices must not edit the same file, including lockfiles, migrations and shared wiring. Their tests must not share a database or port. Tell the user why they are independent before starting.

## Slice loop
1. Write tests and see them fail for the right reason. Then write the least code that passes.
2. A fresh review agent gets only the goal file, related ADRs and the diff, plus a checkout to run. It never sees the author's explanation. It runs the tests, tries to break the code, and gives pass or fail with evidence for each criterion. It does not edit code.
3. Fix the findings, add a test for each confirmed bug, and send it to a new review agent. Allow at most 3 of these rounds. If it still fails, or a fix contradicts the goal or an ADR, stop and ask.
4. Integrate one slice at a time: run `git merge --no-ff --no-commit slice/NN` on main, then rerun all tests. Report real output, including failures.
5. Explain the diff to the user, who must be able to defend it. If they approve, commit the merge. If not, run `git merge --abort`. Then take the next slice.

## AI workflow log
When the AI gets something wrong, or the user rejects a suggestion, offer a short example for AI_WORKFLOW.md in the conversation. The user decides what goes in. Keep the file under one page. Never invent or embellish an entry.

## Scope
Build what the brief asks for. List other ideas under "What I would change at scale" in README.md.

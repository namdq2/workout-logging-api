# AI Workflow

## Tools

| Tool | What I use it for |
| --- | --- |
| Claude Code (Claude Opus 5.6) | Process setup so far |

## Prompting strategy

- I have the AI read the full assignment brief before any work.
- I keep standing rules in `CLAUDE.md`, so they apply to every session.
- I split the work into phases and approve each one before the next starts.
- I ask the AI to say which of my instructions it disagrees with before it saves them as rules.
- For important decisions I use several agents, each with its own question. They propose independently, then challenge each other. A checker with no proposal then looks for false assumptions they all share.

## Where the AI was wrong

## What I rejected

**An optional time-of-training field.** An independent review agent suggested adding it now, because that time can never be recovered later. I rejected it: a coach needs the day, and no feature in the brief uses the time. The decision and the objection are in [ADR 0001](docs/adr/0001-date-is-the-training-day.md).

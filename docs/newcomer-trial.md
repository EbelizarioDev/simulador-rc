# Newcomer trial (M10 acceptance)

The M10 acceptance criterion in `docs/plan.md`: *a person who has never seen the project
flies within 60 seconds of opening the link, without reading anything.* This is the
protocol for checking it with a real person (owner decision, `odd/tasks/polish-delivery.md`
S9) and for recording what failed (plan risk R9).

## Who

One person who has never seen the simulator, its code or its documents, and who has not
watched anyone use it. RC experience does not matter; record it.

## Setup

- A computer with a keyboard and a current browser, in a **fresh profile or private window**
  so no stored progress exists.
- The published link (GitHub Pages), not the dev server.
- A stopwatch, and something to write on. No controller or radio plugged in, unless the
  person brings their own and chooses it.

## Script

1. Say only: *"This is a flight simulator. Open this link and try to fly."* Nothing else:
   no hints, no pointing, no answers. If they ask a question, say *"Do what you would do
   if I were not here."*
2. Start the stopwatch when the page starts loading.
3. Stop it at the **first flight**: the aircraft leaves the ground under the person's own
   control (or, if they start airborne, the first deliberate control input that changes
   the aircraft's attitude).
4. Let them continue for up to 5 minutes, watching silently.
5. Afterwards, ask: *"What was confusing?"* and *"What did you expect to happen that did
   not?"* Write the answers in their words.

## Pass

The first flight happens **within 60 seconds** and the person read nothing beyond the
button labels on screen. Anything longer, or any moment where they had to be helped, is a
fail, and is recorded as such.

## Record

Append one entry per trial to the `## Log` of `odd/tasks/polish-delivery.md`:

```
Ln: Newcomer trial <date>: <RC experience: none | some | pilot>; device chosen: <Teclado | Mando | Radio | none>;
time to first flight: <s> (pass | fail); hesitations: <where and how long>;
what failed: <observed, in order>; their words: "<...>".
```

A fail is a finding, not a verdict: each "what failed" item becomes a candidate fix, and
the trial is repeated with a different person after the fix.

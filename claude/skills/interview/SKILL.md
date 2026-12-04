---
name: interview
description: "Interview the developer about a large feature until the answers make a spec, then write the spec to a file for a fresh session to build from."
argument-hint: "[feature] [spec-path.md]"
disable-model-invocation: true
---
Interview the developer about this feature: $ARGUMENTS

The goal is a spec good enough that a fresh session can build the feature from it alone.

1. First read enough of the codebase to ask informed questions: the files the feature will touch, similar features, and how tests run. Never ask what the code already answers.
2. Ask at most three questions per turn, numbered. Give each two to four likely answers to pick from, and mark the one you would choose. Ask in your reply text and end it with one short question line, such as "Which do you pick?". Then stop: the developer answers in their next message. Runs without a question dialog, such as headless runs, work the same way.
3. Cover: the goal and who it is for; what is in and out of scope; behaviour at the edges (errors, empty input, limits); changes to data or interfaces; how we will know it works; and constraints such as performance, security or files not to touch.
4. Stop asking when the answers add up to a spec, or when the developer says to stop. Anything still open goes into the spec as an open question with your assumption.
5. Write the spec to the `.md` path given in the arguments, or else to `SPEC.md` in the project root. Never overwrite an existing file: if the path exists, ask for another name.

The spec's sections: Goal; Scope (in, out); Requirements (numbered, each one testable); Edge cases; Interfaces and data; Checks (the commands or tests that prove it is done); Open questions and assumptions.

Do not start building. End by giving the spec's path and saying the build should start in a fresh session that reads it.

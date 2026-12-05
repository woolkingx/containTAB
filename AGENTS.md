# containTAB Agent Entry Rules

This is the project-use entry surface for agents working in the `dev` worktree.
Read this file before touching handbook, schema, code, tests, or runtime state.

Canonical local companion:

```text
CLAUDE.md
```

Project architecture truth:

```text
docs/handbook/index.html
docs/handbook/schemas/
```

Durable Arango coordinate:

```text
notes/60225629  Object Microkernel long-form coordinate
notes/60234094  Object boundary law for coding and handbook classification
```

Arango is a durable coordinate/address layer, not the project truth owner.
For project truth, read the handbook, schema, code, tests, and runtime readback.
For cross-session object-boundary decisions, write a small Arango note through
`wx-arango` and link it back to the handbook or plan that owns the project truth.

## Object Boundary Law

This is the core object/method classification gate. Do not drift from it.

```text
Object:
- has stored data
- has schema default data
- has value domain / vocabulary
- has identity / lifecycle / CRUD
- has capability data that can be enabled by config

Object.method:
- is the external API — the only legal address for callers to reach object data
- reads object data
- modifies object data
- produces output data from object data
- performs object lifecycle transitions
- maintains object invariants

Method return:
- is an API output schema
- is not an object unless it is stored, addressable, or has lifecycle

Lib/helper:
- owns no data
- does not know domain objects
- only performs generic transforms

Microkernel:
- only orders, calls, and wires
- owns no data
- does not make domain-logic decisions
```

Hard rule:

```text
data owner -> object
object-owned transition/query/output -> object.method
method = external API address; direct data access across object boundary = violation
method output data -> method return schema, not object
generic transform with no owned data -> lib/helper
call ordering and wiring -> microkernel
```

## Current containTAB Pins

- `Fingerprint` is a full object. Its data includes seed, values, preferences,
  vocabulary/value domain, overrides, and capability toggles.
- `Fingerprint.generate()`, `Fingerprint.deriveValues()`,
  `Fingerprint.regenerate()`, and `Fingerprint.toInjectionPayload()` are
  Fingerprint methods, even if current code projects part of the calculation as
  a pure function.
- Fingerprint is an experimental capability gated by
  `GlobalConfig.experimental.fingerprint.enabled`. Runtime hooks are wired; the
  config data gate decides whether Fingerprint methods execute.
- `AssignmentDecision` navigation decision data is a method return contract,
  not a domain object, unless it becomes stored, addressable, or
  lifecycle-owned.
- Microkernel/orchestrator code may call object methods and commit adapter
  effects, but it must not own domain data or invent domain decisions.

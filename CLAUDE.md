# containTAB Local Agent Rules

This file is the local execution rule surface for the `dev` worktree.
Project architecture truth belongs in `docs/handbook/index.html` and the linked
handbook/schema pages. Do not let this file grow into the handbook.

## Handbook

架構真相：`docs/handbook/index.html` — schema 目錄、data flow、object boundary、lifecycle gates 均在此。

## Development Focus

- Worktree: `/home/claude/projects/containTAB/dev`
- Schema directory: `docs/handbook/schemas/`
- Durable Arango coordinates: `notes/60225629`, `notes/60234094`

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

## Current Classification Pins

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

## Decisions

- 0.2.6 (2026-05-29): Settings writes use await+rollback pattern (savePref returns bool); handleReset triggers applyTheme; Theme select / switches restore prev value on storage failure.
- 0.2.7 (2026-06-05): Object Boundary Law 確立 — method = external API address，唯一合法外部入口；direct data access across boundary = violation；x-methods 統一 { kind, params, returns, effects }；navigation decision data 歸類 method_return。
- 0.2.8 (2026-06-05): containerName (string template) 升級為 containerStrategy (enum)。三個命名模式：one_tab_one_world={domain}-{ms}（default）、by_domain={domain}、by_host={fqdn}。Raw template 不暴露給 UI，UI 顯示 named mode selector。handbook index 加 Container Strategy section。
- 0.2.9 (2026-06-05): Runtime convergence — `AssignmentDecision` is the current method-return schema; `GlobalConfig` and `ContainerExtension` are current runtime owners; `Preference` is legacy migration; Fingerprint is experimental-gated by `GlobalConfig.experimental.fingerprint.enabled`.

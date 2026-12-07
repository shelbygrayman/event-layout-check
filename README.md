# Event Layout Check

Catch Ethereum event upgrades that silently change what an indexer reads. Compare two Solidity JSON ABIs or compiler artifacts before shipping a contract upgrade. Runs offline with Node.js 22+ and has no package dependencies.

```solidity
// Before
event Routed(address indexed sender, address recipient);
// After
event Routed(address sender, address indexed recipient);
```

Both versions emit the same event signature and the same number of topics. An indexer using the old ABI can decode two valid addresses and assign each one to the wrong account.

## Try it

From the project directory, run the included example.

```sh
node cli.mjs before.json after.json
```

```text
1 → 1 events | BREAKING
  layout  Routed(address,address)
    input[0]  topic[1] → data[0]
    input[1]  data[0] → topic[1]
```

The demo exits with status 1. Use your previous and candidate build artifacts to check an upgrade.

```sh
node cli.mjs --json previous/Token.json candidate/Token.json
```

| Exit | Meaning |
| --- | --- |
| 0 | Existing event wire layouts are compatible. Inspect any added events and name changes. |
| 1 | An event disappeared, a field moved, or the anonymous flag changed. |
| 2 | Usage, file, JSON or event declaration error. See stderr. |

For CI, run the same command in a step after compiling both revisions. Stable JSON fields include `breaking`, `beforeEvents`, `afterEvents`, and a sorted `findings` array. JavaScript callers can import `compare(before, after)` from `./layout.mjs`.

## How the comparison works

Events match by canonical name and input types, including nested tuples and array dimensions. The comparison tracks which fields occupy each topic and the order of the remaining data fields. In reports, `data[n]` means the nth non-indexed argument, counted from zero. Dynamic data can span several ABI words. The signature topic occupies slot zero on non-anonymous events.

Adding an overload is compatible for decoders keyed by signature. Changing a parameter type produces a removal and an addition. Changing a field name produces a separate advisory because clients can access fields by name. Missing `indexed` and `anonymous` flags default to false. Exact duplicate declarations collapse. Inconsistent declarations with the same signature produce an input error.

The scope is the event declarations in the supplied artifacts. Contracts can change what they emit without changing those declarations. Functions, storage layout, collisions between anonymous events, and application-specific semantics require separate checks.

## Reproduce the benchmark

```sh
node --test layout.test.mjs
node bench.mjs
```

The synthetic benchmark compares 10,000 two-address event declarations per revision. Every hundredth declaration swaps its indexed field. Each of the 25 timed trials checks the exact set of changed signatures outside the timed interval, following five warmups. The baseline compares signature sets. This is an in-memory comparison and excludes file I/O, JSON parsing and startup.

The recorded run detected all 100 swaps with zero findings on 9,900 unchanged declarations. The signature-only baseline detected zero. See [benchmark.json](benchmark.json) for measured timings and runtime details.

The suite includes the indexed string change from an [OpenZeppelin upgrade discussion](https://forum.openzeppelin.com/t/updating-indexed-attribute-of-event-during-contract-upgrade/17871). Event matching and layout follow the [Solidity ABI specification](https://docs.soliditylang.org/en/latest/abi-spec.html#events).

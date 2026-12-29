# The hold and confirm contract

Any booking site can implement this, so that a caller can book several sites as one: all of them, or none.

A partner is a stateless MCP server at one URL (`POST`, JSON-RPC 2.0). It must accept `tools/call` without a session. `createPartner` in [partner.js](partner.js) is a working implementation.

| Tool | Arguments | Effect |
|---|---|---|
| `list_options` | `date, sandbox` | Reads `{ options: [{ item, detail, price, capacity, free }] }` |
| `hold_slot` | `requestId, sandbox, item, date, price, people, holdSeconds?` | `held`, or `refused` with a reason |
| `confirm_slot` | `requestId, contact` | `held` becomes `booked` |
| `release_slot` | `requestId` | `held` or `booked` becomes `released` |
| `slot_status` | `requestId` | Reads the state |

The last four answer `{ requestId, state, expiresAt?, reference?, reason? }`. The state is `held`, `booked`, `refused`, `released`, `expired` or `none` (never seen).

## Rules

1. **`requestId` is required on every booking call.** The caller makes a UUID for each item in each plan. Without a valid one, answer error `-32602` and change nothing.
2. The same call with the same `requestId` has one effect and one answer, however many times it arrives. Networks and browsers do deliver a request twice.
3. The same `requestId` with another item, date, price, sandbox or number of people is error `-32602`.
4. `refused`, `released` and `expired` are final. A late confirm cannot bring one back.
5. Releasing an ID you have never seen records it as `released`, so a hold that arrives afterwards does nothing.
6. Check the item, price, date and capacity yourself. The caller may be passing on what a model wrote.
7. Keep holds between 10 and 600 seconds. Your clock decides when one expires.
8. Remember every `requestId` for at least 24 hours. One you have only seen in a release may be dropped after an hour.
9. Answer an error only when nothing changed. If you do not know, answer HTTP 500 and the caller will read `slot_status`.

`sandbox` and the `@example.com` contact rule belong to the demo. So do the row limits: past them, a hold is `refused` with a reason, and a release of an unknown `requestId` is answered but not stored. A real site would replace them with its own calendar and its own contact rules.

## What the caller must do

- Get the visitor's approval, showing every site, item, date and price, before the first `hold_slot`.
- Confirm only when every hold is in.
- After a lost reply, read `slot_status`. Do not send the write again.
- Never report a silent site as booked or as free.

## Check a partner

```bash
node kit/check-contract.mjs https://partner.example/mcp --origin https://your-site.example
```

It holds, books and releases sample items on that site, so use it only on a demo or test site.

# Balatro gameplay API

Download [client.mjs](./client.mjs) from the running game. For editor help, save
[the game types](./client.d.mts) and [Stagehand types](./stagehand.d.mts) beside it.
From a Node.js REPL in that folder:

```js
const { connect } = await import('./client.mjs');
const game = await connect();
console.log(game.present(await game.decision()));
```

For a non-default connection, choose **Copy Connection URL** in the Stagehand
panel and pass the full URL as `connect(url)`. Treat a `#token=...` fragment as a secret.

If your runtime has no global `WebSocket`, supply a constructor. With the `ws` package
installed, use `const { WebSocket } = await import('ws')` and `await connect(url, { WebSocket })`.

With the generic Stagehand client, `client.service('Balatro').setAutoskip(false)`
and `setDiscoveryLabels(true)` take booleans. The Lua host advertises those
signatures. Other raw operations accept a parameter table. The game client
adds the decision and completion helpers described here.

Retain `game` between calls. `state()` reads passively. `decision()` waits for a playable position
or native choice. Pass an observed choice to `choose(choice)`.

Gameplay commands run in order and resolve with `status: 'completed'` or `'choice_required'`. Use
`result.state` for the next move and `game.present(result)` for a compact view. Card arguments
accept observed objects or their `ref` strings. Transforming or flipping a card can replace its ref.
Earlier observations keep their old values.

Reuse the returned hand after Strength:

```js
const changed = await game.useConsumable(strength, [nine]);
const hand = changed.state.hand;

const tens = hand.filter((card) => card.rank === '10' && card.suit === 'Hearts');
if (tens.length === 1) await game.playHand(tens);
```

## Run lifecycle

- `runOptions()` lists decks, stakes per deck, challenges and saved-run availability. `startRun()`
  defaults to Red Deck, White Stake. Pass `deck` (observed ID), `stake` (unlocked number) and
  optionally `seed` (1–8 letters/digits, uppercased, `0` becomes `O`), or choose an unlocked
  `challenge` instead of deck/stake/seed. Replacing a save requires `replace: true`.
- `continueRun()` loads the native checkpoint, which can precede the last decision.
- When Cash Out is ready, `cashOutAmount` is the payout on the button, including zero.
  Your `money` balance doesn't include it yet.
- At `WIN`, `continueEndless()` closes the victory overlay. Use/sell cards before `cashOut()` to
  affect the next shop. `returnToMenu()` exits the run screen.
- Terminal `state.result` includes statistics and visible ending text. The `scores` dictionary
  retains Balatro's native keys. `scores.poker_hand` gives `{hand, name, count}` for the
  most-played hand. No plays gives the native None label and count `0`; missing usage data omits
  the statistic. `result.seed` and `run.seed` appear while the ending panel shows the seed.

## Blinds and hands

`blinds()` shows the current ante, skip tags and available controls (`canSkip`, `canReroll`).
On the selection screen, each visible blind includes its numeric `target` score, even before
you can select it. Use
`selectBlind()`, `skipBlind()` or `rerollBoss()`. A paid reroll can produce the same boss.

`selectCards(cards)` highlights cards and returns the native preview: hand type, base chips/mult and
blind rejection. Final scoring happens during `playHand(cards, options?)`. Face-down cards keep the
unknown preview. `discard(cards)` also waits for resolution. A rejection can leave selection or
order changes visible.

`sortHand('rank' | 'suit')` returns native sort order, including face-down cards, and preserves
selection. `reorderHand(cards)`, `reorderJokers(cards)` and `reorderConsumables(cards)` take full
permutations. Pinned positions stay fixed. Scoring follows physical hand order regardless of
selection order.

Play `selected` with Glass last:

```js
const handOrder = hand.filter((card) => card.ref !== glass.ref).concat(glass);
await game.playHand(selected, { handOrder });
```

`playHand(cards, {endOfRoundJokerOrder: allJokers})` applies the order after scoring, before
round-end effects. A stale permutation fails.

## Shopping and packs

`buy(offerOrList)` buys in order and stops at a pack choice or before a purchase that would exceed
capacity. `results` holds each applied purchase's state. `remaining` lists only unsubmitted offers.
An `attemptedPurchase` with `status: 'unconfirmed'` was dispatched and excluded from `remaining`.
Inspect the position before another purchase.

`buyAndUse(offer, targets?)` uses the native Buy & Use control. `useConsumable(ownedCard, targets?)`
and `pickPackCard(packCard, targets?)` use current highlights when targets are omitted. Other shop
and pack actions are `sell(ownedCard)`, `rerollShop()`, `leaveShop()` and `skipPack()`.

Death copies the right selected card onto the left, regardless of target-array order. Place
`destination` left of `source`:

```js
const others = hand.filter((card) => card.ref !== destination.ref && card.ref !== source.ref);
const arranged = await game.reorderHand(others.concat(destination, source));
await game.pickPackCard(death, arranged.state.hand.slice(-2));
```

For an owned Death, use `game.useConsumable(death, arranged.state.hand.slice(-2))`.

## Inspection and presentation

- `inspectCard(card)` gives native hover text, related definitions and visible modifiers. Owned
  cards expose `canSell`. Copy effects expose `canBeCopied` and `copyCompatibility` where
  applicable.
- Playing-card `chipsScope` is `card_bonus_before_edition`. The `chips` value includes enhancement
  and permanent bonuses (Stone omits base rank), and is zero when debuffed. A foil nine shows `9`
  plus its separate `50`-chip edition. Hand and Joker modifiers are outside this value. Edition
  metadata does not imply an active effect when debuffed.
- Consumable `targeting.kind` is `none` or `hand_selection`. For the latter, inspect `min`/`max`
  and, when a hand is available, `selectedCount`/`countSatisfied`. `useStatus` is `available`,
  `selection_required` or `native_unavailable`. `canUseWithCurrentSelection` checks native
  eligibility for the current highlights, beyond the target count.
- `handTypes()` and `state.handTypes` include description lines, levels, chips/mult and play counts.
  `deck()` returns the unordered public deck. `deck({remaining: true})` uses Balatro's unplayed-card
  view, including face-down ambiguity. Deck entries have no actionable refs. Semantic observations
  omit hidden card identities and seeds, draw order, future offers and RNG state.

`present(result)` preserves card order, puts effect text in `definitions` and summarizes purchase
`steps`. A `historical: true` card no longer has an actionable ref in that view. `present(state)`
includes run context and lifetime counters. Use `present(result, {inventory: true})` for vouchers,
full run descriptions and lifetime counters after an action. Raw results retain `selectedCard` and
every full purchase snapshot; `present(result, {diagnostics: true})` returns the original input.

## Settings and recovery

`settings()` reports two connection preferences, both off by default. Set either in
`connect(url, {autoskip: true, discoveryLabels: true})` or change it during play:

- `setAutoskip(true)` advances tutorial Next and earned unlock notices during `decision()` and
  command completion. Gameplay choices stay explicit. Notices appear in `state.notice`, or in
  `result.notifications` when autoskipped.
- `game.setDiscoveryLabels(true)` shows onboarding labels in `game.present()`. Override this for
  one view with `game.present(state, { discoveryLabels: false })`. If you change the setting through
  the raw service, call `await game.settings()` to refresh the game client’s preference.
  Raw items retain native names and applicable `discoveryLabel` even for undiscovered items.

`setHumanDelay(ms)` paces this connection's gameplay activations. Pass 0–5000 whole milliseconds or
omit to reset to zero. Each purchase and automatic acknowledgement is paced individually. Cash-out
dwell starts when its button is first drawn.

`options()` shows playback speed, available speeds and Music volume (0–100).
`await game.setOptions({ musicVolume: 0 })` mutes Music and leaves Master alone.
You can also pass `gameSpeed` with an offered speed or `'fastest'`. These settings persist.

`info()` reports mod
(`mod.version`), game/LÖVE versions, save directory and Steam status. `info().mod.resources` resolves
the client, types and guides to absolute paths and file URLs on the game’s machine.

Service-reported failure or uncertainty rejects with `.outcome`. Timeout or disconnect leaves
accepted work running without replay. Read `state()` and `recover()` before further input.
Recovery reports the current or latest operation across all clients. Check its action ID before
treating it as yours. `resumeQueue()` clears a failed client queue without resubmitting the action.
A settings-driven service restart discards its operation tracking and unissued steps; native changes
already made remain. Reconnect and observe fresh card/choice refs before acting.
A delivered `LoveRuntime.fatal` (Developer Mode) rejects pending and queued calls; submitted work may have applied.
`close()` disconnects. `await game.client.services.loveRuntime.quit()` quits the game.

## Passive observation

Open a separate connection to watch a human or another client play.

```js
const observer = await connect();
const controller = new AbortController();
try {
  for await (const frame of observer.spectate({ signal: controller.signal })) {
    console.log(frame.view);
  }
} finally {
  observer.close();
}
```

The first observation returns the current ready position, even in an idle game.
Watching sends no gameplay input. The connection still has the same permissions as a driver.
Subsequent observations wait for a change. Each frame carries a compact `view`, raw `state` and
a `boundary` of `settled_position` or `choice_required`. Readiness describes the native position,
not the completion of another client’s queue.

At a prompt, use `await observer.spectateOnce({ timeoutMs: 20_000 })` for one
observation. An idle timeout (30 seconds by default) returns `null`. Both forms
continue from the last view on this connection. Keep one wait active at a time.
The iterator has no idle deadline. Use `break` after a frame or call
`controller.abort()` to interrupt a pending wait. Abort, disconnect and
read failures reject the wait. Reconnecting starts a new baseline.

Selection, order, resources and choices can produce frames. Dialogue-only changes
do not. Fast positions can coalesce.

## Native services

`connect()` returns the game. `game.client.services` also exposes optional developer tools.
Use `game.client.service(name)` for generic calls by the service's published name.
**Developer Mode** adds the following bindings:

- `balatroSceneTree` for [native controls](#native-tree-fallback) and `loveScript` for [Lua](#runtime-lua).
- `loveScreen.dimensions()` returns `logicalSize` and `textureSize` as `{x, y}`.
  `loveScreen.capture()` and `game.screenshot()` wait for the next rendered image and return
  metadata plus `image: Buffer`.
- `loveInput.press({key})` / `release({key})` send LÖVE keyboard callbacks, without changing
  `love.keyboard.isDown()`. Held keys release on disconnect.
- `loveRuntime.info()` returns `engine` (name/version) and `saveDirectory`.

### Runtime Lua

`LoveScript` executes arbitrary Lua code with the game's process permissions. See
[security](https://github.com/mieko/balatro-stagehand/blob/main/docs/security.md). Supply synchronous Lua defining `evaluate(bindings)`:

```js
const script = game.client.services.loveScript;
const extra = await script.evaluate({
  source: `function evaluate(bindings)
    return G.jokers.cards[bindings.index].ability.extra
  end`,
  bindings: { index: 1 },
});
```

Bindings and the first return value are JSON data. Each call has a fresh definition scope and live
globals. Evaluation runs on the game thread, outside the gameplay queue; wait for gameplay to
settle. A blocking script freezes the game, and an RPC timeout cannot stop it. Changes persist even
if evaluation or result encoding fails.

### Native tree fallback

Use `BalatroSceneTree` for native controls without a semantic helper. `roots()`, `inspect({node})`,
`children({node})` and `query(filters)` expose visible UI and public card areas.
Compare `transform` with `visualTransform` during animations. Check `underOverlay`
for covered controls and `textTruncated` to see if the response shortened a label.

```js
const tree = game.client.services.balatroSceneTree;
const { nodes } = await tree.query({ button: 'sort_hand_suit' });
if (nodes.length === 1 && nodes[0].enabled) await tree.click({ node: nodes[0].node });
```

Filter by subtree `root`, inherited `class`, exact `id`/`button`, or case-sensitive literal `text`.
`children` and `query` return `{nodes, more}` and accept `offset`/`limit` (default 100, max 256).
Scope large queries to a root. Pages are live; reacquire stale refs after UI changes. `click`
rechecks availability and refuses during a semantic action. `{clicked: true}` confirms dispatch;
inspect the resulting position for completion.

## Limits

Tested on Balatro 1.0.1o and LÖVE 11.5.

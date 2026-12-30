import { connect, connectStagehand, balatroServices, present, type State } from './client.mjs';

const game = await connect(undefined, { autoskip: true });
const state: State = await game.state();
game.present(state).cashOutAmount?.toFixed();
state.blinds?.[0]?.target?.toFixed();
state.result?.scores.cards_discarded?.toFixed();
state.result?.scores.hand?.toFixed();
(await game.setOptions({ musicVolume: 0 })).musicVolume.toFixed();
const { description } = (await game.handTypes())[0];
// @ts-expect-error A native description can contain several lines.
description.toUpperCase();
console.log(Array.isArray(description) ? description.join(' ') : description);
const card = state.hand?.[0];
if (card) {
  const result = await game.playHand([card], { handOrder: state.hand });
  console.log(result.state.handsLeft, game.present(result).hand?.[0]?.selected);
  if (result.status === 'choice_required') console.log(result.state.choices);
  const raw: State = present(state, { diagnostics: true });
  console.log(raw.ui.overlay);
}
const choice = state.choices[0];
if (choice) {
  await game.choose(choice);
  // @ts-expect-error A UI button isn't a card.
  await game.playHand([choice]);
}
// @ts-expect-error Unordered deck entries have no live ref.
await game.inspectCard((await game.deck()).cards[0]);
// @ts-expect-error Developer Mode is optional.
await game.client.services.loveScript.evaluate({ source: '' });
console.log((await game.info()).saveDirectory);
const screen = game.client.services.loveScreen;
if (screen) {
  const { logicalSize, textureSize } = await screen.dimensions();
  console.log(logicalSize.x, textureSize.y, (await screen.capture()).clock.processFrame);
}
const tree = game.client.services.balatroSceneTree;
if (tree) {
  const { nodes } = await tree.query({ button: 'sort_hand_suit' });
  for (const node of nodes)
    console.log(node.visualTransform?.x, node.textTruncated, node.underOverlay);
  if (nodes.length === 1 && nodes[0].enabled) await tree.click({ node: nodes[0].node });
}
for await (const frame of game.spectate()) {
  console.log(frame.boundary, frame.view.kind, frame.state.money);
  break;
}
const op = await game.recover();
if (op?.status === 'completed') console.log(op.state.money);
game.close();
const client = await connectStagehand('http://localhost:27121', { services: balatroServices });
await client.services.balatro?.decision();
client.close();

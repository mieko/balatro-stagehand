import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket, WebSocketServer } from 'ws';
import { connect, connectStagehand, balatroServices } from '../client/balatro.mjs';

async function server(
  t,
  {
    fatal = false,
    pending = false,
    completionTimeoutMs,
    withholdFatalReceipt = false,
    developerMode = true,
    serviceVersion = '2',
    omit,
  } = {},
) {
  const listener = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/rpc' });
  t.after(async () => {
    for (const peer of listener.clients) {
      peer.terminate();
    }

    await new Promise((resolve) => listener.close(resolve));
  });
  await new Promise((resolve) => listener.once('listening', resolve));
  const methods = {
    Balatro: balatroServices.balatro.requires.filter((name) => name !== omit),
    LoveRuntime: ['info', 'quit'],
    LoveScreen: ['dimensions', 'capture'],
    BalatroSceneTree: ['roots', 'inspect', 'children', 'query', 'click'],
  };
  const objects = [
    ['game', 'Balatro'],
    ['runtime', 'LoveRuntime'],
    ['tree', 'BalatroSceneTree'],
    ['screen', 'LoveScreen'],
  ]
    .filter(([, label]) => developerMode || label === 'Balatro')
    .map(([id, label]) => ({
      id,
      label,
      contract: label,
      version: serviceVersion,
      operations: methods[label],
    }));
  const calls = [];
  const hellos = [];

  listener.on('connection', (peer) => {
    const subscriptions = new Map();
    let autoskip = false;
    let discoveryLabels = false;
    const settings = () => ({ autoskip, discoveryLabels });
    const notify = (object, event, value) => {
      for (const [id, sub] of subscriptions) {
        if (sub.id === object && sub.event === event) {
          peer.send(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'events.published',
              params: {
                subscription: id,
                id: object,
                event,
                value,
                clock: {},
              },
            }),
          );
        }
      }
    };
    peer.on('message', (bytes) => {
      const { id, method, params } = JSON.parse(bytes);
      let result;
      if (method === 'session.hello') {
        hellos.push(params);
        result = { protocol: 2, services: objects };
      } else if (method === 'services.list') {
        result = objects;
      } else if (method === 'events.subscribe') {
        subscriptions.set(params.subscription, params);
        result = true;
      } else if (method === 'events.unsubscribe') {
        result = subscriptions.delete(params.subscription);
      } else if (method === 'service.invoke') {
        calls.push(params);
        if (params.id === 'screen') {
          result = { action: 'capture-one', status: 'accepted' };
          for (const capture of ['old-capture', 'capture-one']) {
            notify('screen', 'completed', {
              action: capture,
              status: 'completed',
              width: 320,
              height: 240,
              mime: 'image/png',
              base64: Buffer.from(capture).toString('base64'),
              phase: 'next_rendered_image',
            });
          }
        } else if (params.id === 'tree') {
          result =
            params.operation === 'click'
              ? { clicked: true, node: params.params.node }
              : { nodes: [{ node: 'node', class: 'UIElement' }], more: false };
        } else if (params.operation === 'settings') {
          result = settings();
        } else if (params.operation === 'setAutoskip') {
          autoskip = params.params.enabled;
          result = settings();
        } else if (params.operation === 'setDiscoveryLabels') {
          discoveryLabels = params.params.enabled;
          result = settings();
        } else {
          result = { action: 'accepted', status: 'accepted', completionTimeoutMs };
          // Exercise completion arriving before the request acknowledgment.
          if (fatal) {
            notify('runtime', 'fatal', { message: 'native fault', traceback: 'native trace' });
          } else if (!pending) {
            notify('game', 'completed', {
              action: 'accepted',
              status: 'completed',
              state: { kind: 'SELECTING_HAND', score: 42 },
            });
          }
        }
      }
      if (
        withholdFatalReceipt &&
        ((method === 'service.invoke' && fatal) || method === 'events.unsubscribe')
      )
        return;

      peer.send(JSON.stringify({ jsonrpc: '2.0', id, result }));
    });
  });

  return { url: `http://127.0.0.1:${listener.address().port}`, calls, hellos };
}

test('default connection uses the local endpoint without a token; a copied URL authenticates in the handshake', async (t) => {
  const fixture = await server(t);
  let requestedUrl;

  class LocalSocket extends WebSocket {
    constructor(url) {
      requestedUrl = url;
      super(new URL('/rpc', fixture.url.replace('http:', 'ws:')));
    }
  }

  const local = await connect(undefined, { WebSocket: LocalSocket });
  t.after(() => local.close());

  assert.equal(requestedUrl, 'ws://localhost:27121/rpc');
  assert.deepEqual(fixture.hellos, [{ protocol: 2 }]);

  const configured = await connect(fixture.url + '/#token=configured', { WebSocket });
  t.after(() => configured.close());

  assert.deepEqual(fixture.hellos[1], { token: 'configured', protocol: 2 });
});

test('playHand retains the optional phase order and handles immediate completion', async (t) => {
  const fixture = await server(t);
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());

  const card = { ref: 'card' };
  const order = [{ ref: 'blueprint' }, { ref: 'mime' }];

  const result = await game.playHand([card], { endOfRoundJokerOrder: order });

  assert.equal(result.state.score, 42);
  assert.deepEqual(fixture.calls[0].params, {
    cards: [card],
    endOfRoundJokerOrder: order,
    humanDelayMs: 0,
  });
  assert.equal(game.client.services.balatro, game);
});

test('autoskip is off unless selected and each connection has independent settings', async (t) => {
  const fixture = await server(t);
  const manual = await connect(fixture.url, { WebSocket });
  const automatic = await connect(fixture.url, {
    WebSocket,
    autoskip: true,
  });
  t.after(() => manual.close());
  t.after(() => automatic.close());

  assert.deepEqual(await manual.settings(), { autoskip: false, discoveryLabels: false });
  assert.deepEqual(await automatic.settings(), { autoskip: true, discoveryLabels: false });

  await automatic.setAutoskip(false);

  assert.deepEqual(await automatic.settings(), { autoskip: false, discoveryLabels: false });
});

test('discovery labels are a queryable session preference used by ordinary presentation', async (t) => {
  const fixture = await server(t);
  const normal = await connect(fixture.url, { WebSocket });
  const onboarding = await connect(fixture.url, {
    WebSocket,
    discoveryLabels: true,
  });
  t.after(() => normal.close());
  t.after(() => onboarding.close());

  const state = {
    jokers: [{ ref: 'j', name: 'Joker', discoveryLabel: 'Non découvert', description: '+4 Mult' }],
  };

  assert.equal((await normal.settings()).discoveryLabels, false);
  assert.equal((await onboarding.settings()).discoveryLabels, true);
  assert.equal(normal.present(state).jokers[0].name, 'Joker');
  assert.equal(onboarding.present(state).jokers[0].name, 'Non découvert');

  assert.equal(normal.present(state, { discoveryLabels: true }).jokers[0].name, 'Non découvert');
  assert.equal(onboarding.present(state, { discoveryLabels: false }).jokers[0].name, 'Joker');
  assert.equal(normal.present(state).jokers[0].name, 'Joker');
  assert.equal(onboarding.present(state).jokers[0].name, 'Non découvert');

  await normal.setDiscoveryLabels(true);
  await onboarding.setDiscoveryLabels(false);

  assert.equal(normal.present(state).jokers[0].name, 'Non découvert');
  assert.equal(onboarding.present(state).jokers[0].name, 'Joker');
  assert.equal((await normal.settings()).discoveryLabels, true);
  assert.equal(state.jokers[0].name, 'Joker');

  await normal.setAutoskip(true);

  assert.deepEqual(await normal.settings(), { autoskip: true, discoveryLabels: true });

  const fresh = await connect(fixture.url, { WebSocket });
  t.after(() => fresh.close());

  assert.deepEqual(await fresh.settings(), { autoskip: false, discoveryLabels: false });
});

test('ordinary play does not request any phase-specific Joker decision', async (t) => {
  const fixture = await server(t);
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());

  await game.playHand([{ ref: 'card' }]);

  assert.deepEqual(fixture.calls[0].params, { cards: [{ ref: 'card' }], humanDelayMs: 0 });
});

test('hand sorting submits a native sort mode and waits for its completion', async (t) => {
  const fixture = await server(t);
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());

  const result = await game.sortHand('suit');

  assert.equal(result.status, 'completed');
  assert.equal(fixture.calls[0].operation, 'sortHand');
  assert.deepEqual(fixture.calls[0].params, { by: 'suit', humanDelayMs: 0 });
});

test('BalatroSceneTree uses wrapped-root lookup independently of gameplay', async (t) => {
  const fixture = await server(t);
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());
  const tree = game.client.services.balatroSceneTree;

  const found = await tree.query({ button: 'new_native_action' });
  const clicked = await tree.click({ node: found.nodes[0].node });

  assert.equal(clicked.clicked, true);
  assert.deepEqual(fixture.calls[0].params, { button: 'new_native_action' });
  assert.deepEqual(fixture.calls[1].params, { node: 'node' });
  assert.equal(tree.id, 'tree');
});

test('screen capture waits for its own image and matches the standard decoded JS result', async (t) => {
  const fixture = await server(t);
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());
  const screen = game.client.services.loveScreen;

  const shot = await screen.capture();
  const convenience = await game.screenshot();

  assert.equal(shot.image.toString(), 'capture-one');
  assert.equal(convenience.image.toString(), 'capture-one');
  assert.equal(shot.mime, 'image/png');
  assert.equal(shot.phase, 'next_rendered_image');
  assert.equal(shot.width, 320);
});

test('a native fatal error interrupts the wait with its traceback and stops queued input', async (t) => {
  const fixture = await server(t, { fatal: true });
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());
  const first = game.playHand([{ ref: 'card' }]);
  const queued = game.discard([{ ref: 'other' }]);

  await assert.rejects(first, (error) => error.fatal.traceback === 'native trace');
  await assert.rejects(queued, /Balatro stopped: native fault/);

  assert.equal(fixture.calls.length, 1);

  game.resumeQueue();

  await assert.rejects(game.selectBlind(), /Balatro stopped/);
  await assert.rejects(game.state(), (error) => error.fatal.traceback === 'native trace');

  assert.equal(fixture.calls.length, 1);
});

test('human delay uses the StS2 call shape, defaults to zero and travels with game work', async (t) => {
  const fixture = await server(t);
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());

  await game.cashOut();

  assert.equal(
    fixture.calls.findLast((call) => call.operation === 'cashOut').params.humanDelayMs,
    0,
  );

  game.setHumanDelay(400);
  await game.cashOut();

  assert.equal(
    fixture.calls.findLast((call) => call.operation === 'cashOut').params.humanDelayMs,
    400,
  );

  await game.state();

  assert.deepEqual(fixture.calls.findLast((call) => call.operation === 'state').params, {});
  assert.throws(() => game.setHumanDelay(-1), RangeError);
  assert.throws(() => game.setHumanDelay(Infinity), RangeError);
  assert.throws(() => game.setHumanDelay(0.5), RangeError);

  game.setHumanDelay();
  await game.cashOut();

  assert.equal(
    fixture.calls.findLast((call) => call.operation === 'cashOut').params.humanDelayMs,
    0,
  );
});

test('gameplay waiting uses the accepted service allowance without retrying work', async (t) => {
  const fixture = await server(t, { pending: true, completionTimeoutMs: 15 });
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());

  await assert.rejects(game.cashOut(), /timed out.*do not replay/);

  assert.equal(fixture.calls.filter((call) => call.operation === 'cashOut').length, 1);
});

test(
  'native fatal cause wins over an outstanding receipt and unresponsive unsubscribe',
  { timeout: 1000 },
  async (t) => {
    const fixture = await server(t, { fatal: true, withholdFatalReceipt: true });
    const game = await connect(fixture.url, { WebSocket });
    t.after(() => game.close());
    const first = game.playHand([]);
    const queued = game.cashOut();

    await Promise.all(
      [first, queued].map((result) =>
        assert.rejects(result, (error) => {
          assert.match(error.message, /native fault/);
          assert.equal(error.fatal.traceback, 'native trace');

          return true;
        }),
      ),
    );
    assert.equal(fixture.calls.filter((call) => call.operation === 'playHand').length, 1);
    assert.equal(fixture.calls.filter((call) => call.operation === 'cashOut').length, 0);
  },
);

test('semantic-only games support ordinary calls without developer endpoints', async (t) => {
  const fixture = await server(t, { developerMode: false });
  const game = await connect(fixture.url, { WebSocket });
  t.after(() => game.close());

  const result = await game.playHand([{ ref: 'card' }]);

  assert.equal(result.state.score, 42);
  assert.equal(game.client.services.balatro, game);
});

test('a different service version stays discoverable without promising the v2 game API', async (t) => {
  const { url, calls } = await server(t, { serviceVersion: '3' });
  const generic = await connectStagehand(url, { WebSocket, services: balatroServices });
  t.after(() => generic.close());
  assert.ok(generic.service('Balatro'));
  assert.equal(generic.services.balatro, undefined);
  await assert.rejects(connect(url, { WebSocket, autoskip: true }), /Balatro v2.*found Balatro v3/);
  assert.equal(calls.length, 0);
});

test('incomplete Balatro hosts remain discoverable without a game binding', async (t) => {
  for (const omit of [
    'settings',
    'setAutoskip',
    'setDiscoveryLabels',
    'operation',
    'buy',
    'inspectCard',
  ]) {
    const { url, calls } = await server(t, { omit });
    const generic = await connectStagehand(url, { WebSocket, services: balatroServices });
    t.after(() => generic.close());
    assert.ok(generic.service('Balatro'));
    assert.equal(generic.services.balatro, undefined, omit);
    await assert.rejects(
      connect(url, { WebSocket, autoskip: true }),
      /Balatro.*incompatible.*missing operation/,
    );
    assert.equal(calls.length, 0);
  }
});

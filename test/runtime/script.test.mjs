import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../../client/balatro.mjs';
import { launchFixture } from './fixture.mjs';

test('LoveScript evaluates through the named wrapper and direct RPC without driving gameplay', async (t) => {
  const fixture = await launchFixture(t);
  const port = Number((await fixture.waitFor(/FIXTURE_READY (\d+)/))[1]);
  const game = await connect(`http://127.0.0.1:${port}/#token=fixture-only`);
  t.after(() => game.close());
  const script = game.client.services.loveScript;
  const before = await game.state();
  const source = `
function evaluate(bindings)
    return {version = love.getVersion(), count = bindings.count, flag = bindings.flag,
        list = bindings.list, nested = bindings.nested}
end`;
  const bindings = {
    count: 0,
    flag: false,
    list: [],
    nested: { user_key: null, process_frame: 4 },
  };

  assert.deepEqual(await script.evaluate({ source, bindings }), { version: 11, ...bindings });
  assert.deepEqual(await script.invoke('evaluate', { source, bindings }), {
    version: 11,
    ...bindings,
  });
  assert.equal(await script.evaluate({ source: 'function evaluate(b) end' }), null);
  assert.deepEqual(await game.state(), before);

  await assert.rejects(
    script.evaluate({ source: 'function evaluate(b) error("controlled evaluation fault") end' }),
    (error) =>
      error.code === -32603 && error.submitted && /controlled evaluation fault/.test(error.message),
  );
  await assert.rejects(
    script.evaluate({ source: 'function evaluate(b) coroutine.yield() end' }),
    (error) => error.code === -32602 && error.submitted && /synchronously/.test(error.message),
  );
  await assert.rejects(
    script.evaluate({ source: 'function evaluate(b) return {value = function() end} end' }),
    { code: -32010, submitted: true },
  );
  await assert.rejects(
    script.evaluate({ source: 'not valid syntax' }),
    (e) => e.code === -32602 && e.submitted === undefined,
  );
  assert.equal(await script.evaluate({ source: 'function evaluate(b) return 42 end' }), 42);
});

test('oversized escaped evaluation results fail without losing the connection or repeating writes', async (t) => {
  const fixture = await launchFixture(t);
  const port = Number((await fixture.waitFor(/FIXTURE_READY (\d+)/))[1]);
  const game = await connect(`http://127.0.0.1:${port}/#token=fixture-only`);
  t.after(() => game.close());
  const script = game.client.services.loveScript;

  await assert.rejects(
    script.evaluate({
      source: `function evaluate(b)
    _G.stagehand_fixture_writes = (_G.stagehand_fixture_writes or 0) + 1
    return string.rep('"', 4 * 1024 * 1024)
end`,
    }),
    (error) =>
      error.code === -32010 && error.submitted === true && /message limit/.test(error.message),
  );
  assert.equal(
    await script.evaluate({ source: 'function evaluate(b) return stagehand_fixture_writes end' }),
    1,
  );
  assert.equal((await game.state()).ready, true);
});

test('binary Lua values and keys fail without sending invalid WebSocket text', async (t) => {
  const fixture = await launchFixture(t);
  const port = Number((await fixture.waitFor(/FIXTURE_READY (\d+)/))[1]);
  const game = await connect(`http://127.0.0.1:${port}/#token=fixture-only`);
  t.after(() => game.close());
  const script = game.client.services.loveScript;

  for (const expression of ['string.char(255)', '{[string.char(255)] = "binary key"}']) {
    await assert.rejects(
      script.evaluate({ source: `function evaluate(b) return ${expression} end` }),
      (error) => error.code === -32010 && error.submitted === true && /UTF-8/.test(error.message),
    );
    assert.equal(
      await script.evaluate({ source: 'function evaluate(b) return "still connected" end' }),
      'still connected',
    );
  }
});

import { defineGame, createSpectator, RemoteService } from 'godot-stagehand';
import { present } from './present.mjs';
import { observationKey, observationBoundary, waitForObservation } from './spectator.mjs';
export * from 'godot-stagehand';
export { present } from './present.mjs';

async function completion(remote, operation, params) {
  const controller = new AbortController();
  const fatal = (error) => controller.abort(error);
  remote.client.once('runtimeFatal', fatal);
  try {
    return await remote.perform(operation, params, { signal: controller.signal });
  } finally {
    remote.client.off('runtimeFatal', fatal);
  }
}

export class Balatro extends RemoteService {
  #queue = Promise.resolve();
  #discoveryLabels = false;
  #humanDelayMs = 0;

  constructor(client, id) {
    super(client, id);
    Object.assign(
      this,
      createSpectator(
        (match, options) => waitForObservation(this, match, options),
        (state) =>
          state.ready
            ? {
                key: observationKey(state),
                boundary: observationBoundary(state),
                view: this.present(state),
                state,
              }
            : null,
      ),
    );
  }

  invoke(method, params = {}, options) {
    if (this.client.fatalError) {
      return Promise.reject(this.client.fatalError);
    }

    return super.invoke(method, params, options);
  }

  state() {
    return this.invoke('state');
  }

  inspectCard(card) {
    return this.invoke('inspectCard', { ref: card.ref ?? card });
  }

  blinds() {
    return this.invoke('blinds');
  }

  handTypes() {
    return this.invoke('handTypes');
  }

  deck(params = {}) {
    return this.invoke('deck', params);
  }

  runOptions() {
    return this.invoke('runOptions');
  }

  async settings() {
    const settings = await this.invoke('settings');
    this.#discoveryLabels = settings.discoveryLabels;

    return settings;
  }

  options() {
    return this.invoke('options');
  }

  setOptions(params) {
    return this.invoke('setOptions', params);
  }

  setAutoskip(enabled) {
    return this.invoke('setAutoskip', { enabled });
  }

  async setDiscoveryLabels(enabled) {
    const settings = await this.invoke('setDiscoveryLabels', { enabled });
    this.#discoveryLabels = settings.discoveryLabels;

    return settings;
  }

  info() {
    return this.invoke('info');
  }

  setHumanDelay(milliseconds = 0) {
    if (!Number.isInteger(milliseconds) || milliseconds < 0 || milliseconds > 5000) {
      throw new RangeError('Human delay must be an integer in 0..5000 milliseconds');
    }

    this.#humanDelayMs = milliseconds;
  }

  recover() {
    return this.invoke('operation');
  }

  present(result, options) {
    return present(result, { discoveryLabels: this.#discoveryLabels, ...options });
  }

  close() {
    this.client.close();
  }

  resumeQueue() {
    this.#queue = Promise.resolve();
  }

  #act(method, params = {}) {
    const run = async () => {
      if (this.client.fatalError) {
        throw this.client.fatalError;
      }

      const result = await completion(this, method, {
        ...params,
        humanDelayMs: this.#humanDelayMs,
      });
      if (!['completed', 'choice_required'].includes(result.status)) {
        throw Object.assign(new Error(result.error ?? result.status), { outcome: result });
      }
      return result;
    };
    const result = this.#queue.then(run);
    this.#queue = result;
    result.catch(() => {});
    return result;
  }

  startRun(params = {}) {
    return this.#act('startRun', params);
  }

  decision() {
    return this.#act('decision');
  }

  continueRun() {
    return this.#act('continueRun');
  }

  selectBlind() {
    return this.#act('selectBlind');
  }

  skipBlind() {
    return this.#act('skipBlind');
  }

  rerollBoss() {
    return this.#act('rerollBoss');
  }

  continueEndless() {
    return this.#act('continueEndless');
  }

  returnToMenu() {
    return this.#act('returnToMenu');
  }

  selectCards(cards) {
    return this.#act('selectCards', { cards });
  }

  sortHand(by) {
    return this.#act('sortHand', { by });
  }

  playHand(cards, options = {}) {
    return this.#act('playHand', { cards, ...options });
  }

  discard(cards) {
    return this.#act('discard', { cards });
  }

  cashOut() {
    return this.#act('cashOut');
  }

  leaveShop() {
    return this.#act('leaveShop');
  }

  buy(items) {
    return this.#act('buy', { items: Array.isArray(items) ? items : [items] });
  }

  buyAndUse(card, targets) {
    return this.#act('buyAndUse', { ref: card.ref ?? card, targets });
  }

  sell(card) {
    return this.#act('sell', { ref: card.ref ?? card });
  }

  useConsumable(card, targets) {
    return this.#act('useConsumable', { ref: card.ref ?? card, targets });
  }

  pickPackCard(card, targets) {
    return this.#act('pickPackCard', { ref: card.ref ?? card, targets });
  }

  skipPack() {
    return this.#act('skipPack');
  }

  rerollShop() {
    return this.#act('rerollShop');
  }

  reorderJokers(cards) {
    return this.#act('reorderJokers', { cards });
  }

  reorderHand(cards) {
    return this.#act('reorderHand', { cards });
  }

  reorderConsumables(cards) {
    return this.#act('reorderConsumables', { cards });
  }

  choose(choice) {
    return this.#act('choose', { ref: choice.ref ?? choice });
  }

  async screenshot() {
    const screen = this.client.services.loveScreen;
    if (!screen) throw new Error('Screen capture unavailable');

    return screen.capture();
  }
}

export const balatroServices = {
  balatro: {
    contract: 'Balatro',
    version: '2',
    requires: [
      'state',
      'inspectCard',
      'blinds',
      'handTypes',
      'deck',
      'runOptions',
      'settings',
      'options',
      'setOptions',
      'setAutoskip',
      'setDiscoveryLabels',
      'info',
      'operation',
      'startRun',
      'decision',
      'continueRun',
      'selectBlind',
      'skipBlind',
      'rerollBoss',
      'continueEndless',
      'returnToMenu',
      'selectCards',
      'sortHand',
      'playHand',
      'discard',
      'cashOut',
      'leaveShop',
      'buy',
      'buyAndUse',
      'sell',
      'useConsumable',
      'pickPackCard',
      'skipPack',
      'rerollShop',
      'reorderJokers',
      'reorderHand',
      'reorderConsumables',
      'choose',
    ],
    bind: (remote) => new Balatro(remote.client, remote.id),
  },
  loveRuntime: { contract: 'LoveRuntime', version: '2', requires: ['info', 'quit'] },
  loveScript: { contract: 'LoveScript', version: '2', requires: ['evaluate'] },
  loveInput: { contract: 'LoveInput', version: '2', requires: ['press', 'release'] },
  loveScreen: {
    contract: 'LoveScreen',
    version: '2',
    requires: ['dimensions', 'capture'],
    bind: (remote) => ({
      dimensions: (params) => remote.invoke('dimensions', params),
      async capture(params = {}) {
        const shot = await completion(remote, 'capture', params);
        const { base64, ...metadata } = shot;
        return { ...metadata, image: Buffer.from(base64, 'base64') };
      },
    }),
  },
  balatroSceneTree: {
    contract: 'BalatroSceneTree',
    version: '2',
    requires: ['roots', 'inspect', 'children', 'query', 'click'],
  },
};

export const connect = defineGame({
  address: 'http://localhost:27121',
  services: balatroServices,
  root: 'balatro',
  async setup(game, options) {
    const { client } = game;
    const runtime = client.services.loveRuntime;
    if (runtime) {
      await runtime.subscribe('fatal', ({ value }) => {
        const error = Object.assign(new Error(`Balatro stopped: ${value.message}`), {
          fatal: value,
        });
        client.fatalError = error;
        client.emit('runtimeFatal', error);
      });
    }
    if (options.autoskip !== undefined) {
      await game.setAutoskip(options.autoskip);
    }

    if (options.discoveryLabels !== undefined) {
      await game.setDiscoveryLabels(options.discoveryLabels);
    }
  },
});

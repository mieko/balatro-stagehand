import type {
  Binding,
  ConnectOptions,
  Observer,
  RemoteService,
  ServiceBinding,
  StagehandClient,
} from 'godot-stagehand';
export * from 'godot-stagehand';

/** Connect to the local game or pass the URL copied from Options → Stagehand. */
export function connect(
  address?: string | URL,
  options?: ConnectOptions & Partial<Settings>,
): Promise<Balatro>;

export interface Balatro extends Observer<{
  boundary: 'settled_position' | 'choice_required';
  state: State;
  view: Presentation;
}> {}

export class Balatro extends RemoteService {
  readonly client: StagehandClient<typeof balatroServices> & { readonly services: Services };
  close(): void;
  /** Passive snapshot. A state can be mid-animation. */
  state(): Promise<State>;
  /** Wait for a playable position. Can advance dialogue if autoskip is on. */
  decision(): Promise<Outcome>;
  present: typeof present;
  runOptions(): Promise<RunOptions>;
  startRun(options?: {
    deck?: string;
    stake?: number;
    seed?: string;
    challenge?: string;
    /** Explicit consent to overwrite the current save. */
    replace?: boolean;
  }): Promise<Outcome>;
  continueRun(): Promise<Outcome>;
  continueEndless(): Promise<Outcome>;
  returnToMenu(): Promise<Outcome>;
  choose(choice: Choice | string): Promise<Outcome>;

  blinds(): Promise<Blind[]>;
  selectBlind(): Promise<Outcome>;
  skipBlind(): Promise<Outcome>;
  rerollBoss(): Promise<Outcome>;
  inspectCard(card: CardInput): Promise<Card>;
  handTypes(): Promise<HandType[]>;
  /** Unordered, with no live refs. Remaining cards use the game's unplayed-card view. */
  deck(options?: { remaining?: boolean }): Promise<{
    cards: (CardFacts & Definition & { chipsScope?: 'card_bonus_before_edition' })[];
    count?: number;
    remaining?: boolean;
    scope?: 'native_unplayed_with_facedown_ambiguity' | 'full_deck_unordered';
  }>;
  selectCards(cards: CardInput[]): Promise<Outcome>;
  sortHand(by: 'rank' | 'suit'): Promise<Outcome>;
  /** Scoring follows physical hand order. Both optional orders must be complete permutations. */
  playHand(
    cards: CardInput[],
    options?: { handOrder?: CardInput[]; endOfRoundJokerOrder?: CardInput[] },
  ): Promise<Outcome>;
  discard(cards: CardInput[]): Promise<Outcome>;
  reorderHand(cards: CardInput[]): Promise<Outcome>;
  reorderJokers(cards: CardInput[]): Promise<Outcome>;
  reorderConsumables(cards: CardInput[]): Promise<Outcome>;
  cashOut(): Promise<Outcome>;

  /** May stop for a choice. Inspect results and remaining before continuing. */
  buy(items: CardInput | CardInput[]): Promise<Outcome>;
  buyAndUse(offer: CardInput, targets?: CardInput[]): Promise<Outcome>;
  useConsumable(card: CardInput, targets?: CardInput[]): Promise<Outcome>;
  pickPackCard(card: CardInput, targets?: CardInput[]): Promise<Outcome>;
  skipPack(): Promise<Outcome>;
  sell(card: CardInput): Promise<Outcome>;
  rerollShop(): Promise<Outcome>;
  leaveShop(): Promise<Outcome>;

  settings(): Promise<Settings>;
  setAutoskip(enabled: boolean): Promise<Settings>;
  setDiscoveryLabels(enabled: boolean): Promise<Settings>;
  /** Per-connection dwell in milliseconds (0–5000). Omit to clear it. */
  setHumanDelay(milliseconds?: number): void;
  options(): Promise<Options>;
  /** Save playback speed, Music volume (0–100), or both in the active profile. */
  setOptions(
    options: { gameSpeed: number | 'fastest'; musicVolume?: number } | { musicVolume: number },
  ): Promise<Options>;
  /** Latest shared operation, possibly another player's. Never resubmits a move. */
  recover(): Promise<Operation | null>;
  /** Clear a failed queue after checking what actually happened. */
  resumeQueue(): void;
  info(): Promise<
    RuntimeInfo & {
      game: string;
      steamEnabled: boolean;
      mod: {
        name: string;
        version: string;
        resources: Record<string, { path: string; url: string; available: boolean }>;
      };
    }
  >;
  /** Developer Mode only. Captures the next rendered image. */
  screenshot(): Promise<Capture>;
}

export interface Settings {
  autoskip: boolean;
  discoveryLabels: boolean;
}

interface Options {
  gameSpeed: number;
  gameSpeeds: number[];
  musicVolume: number;
}

interface Named<Id> {
  id: Id;
  name: string;
  description?: string;
}

export interface RunOptions {
  canContinue: boolean;
  decks: (Named<string> & {
    unlocked: boolean;
    stakes: (Named<number> & { key: string; unlocked: boolean })[];
  })[];
  challenges: {
    id?: string;
    name: string;
    unlocked: boolean;
    completed: boolean;
    rules?: string;
  }[];
}

export interface Choice {
  ref: string;
  action: string;
  label: string;
  enabled: boolean;
}

interface Definition {
  description?: string;
  effects?: { name: string; description: string }[];
  traits?: string[];
}

interface CardFacts {
  hidden?: boolean;
  name?: string;
  type?: string;
  rank?: string;
  suit?: string;
  chips?: number;
  enhancement?: string;
  edition?: Record<string, unknown>;
  seal?: string;
  pinned?: boolean;
  eternal?: boolean;
  rental?: boolean;
  perishable?: boolean;
  perishTally?: number;
  rarity?: number;
  rarityName?: string;
  canBeCopied?: boolean;
  copyCompatibility?: string;
}

interface LiveCard extends CardFacts {
  ref: string;
  cost?: number;
  sellValue?: number;
  canSell?: boolean;
  forcedSelection?: boolean;
  debuffed?: boolean;
  canUseWithCurrentSelection?: boolean;
  useStatus?: 'available' | 'selection_required' | 'native_unavailable';
  targeting?:
    | { kind: 'none' }
    | {
        kind: 'hand_selection';
        min: number;
        max: number;
        requiresEditionless?: boolean;
        selectedCount?: number;
        countSatisfied?: boolean;
      };
}

export interface Card extends LiveCard, Definition {
  discoveryLabel?: string;
  highlighted: boolean;
  chipsScope?: 'card_bonus_before_edition';
}

export interface CompactCard extends LiveCard {
  selected?: boolean;
  /** Match with an entry in the view's definitions. */
  definition?: number;
}

type CardInput = { ref: string; action?: never } | string;

interface Blind {
  slot: string;
  name: string;
  description: string;
  display?: string;
  state?: string;
  baseReward?: number;
  /** Required score when the blind is on the selection screen. */
  target?: number;
  selectable: boolean;
  canSkip: boolean;
  canReroll: boolean;
  skipReward?: Definition & { ref: string; name: string };
}

interface HandType {
  name: string;
  level: number;
  played: number;
  description: string | string[];
  chips: number;
  mult: number;
}

type Notice<C> = { kind: 'unlock'; text: string; advance: string; revealing?: boolean; card?: C };

interface Position<C> {
  kind: string;
  ready: boolean;
  ante?: number;
  round?: number;
  money?: number;
  /** Settled reward offered on Cash Out, before adding it to money. */
  cashOutAmount?: number;
  bankruptAt?: number;
  score?: number;
  handsLeft?: number;
  discardsLeft?: number;
  handSize?: number;
  deckCount?: number;
  discardCount?: number;
  hand?: C[];
  jokers?: C[];
  consumables?: C[];
  slots?: { jokers?: number; consumables?: number };
  tags?: (Definition & { name: string; ref: string })[];
  vouchers?: (Definition & Named<string>)[];
  pack?: { choicesLeft: number; cards: C[] };
  blind?: { name: string; target: number; description?: string; disabled: boolean };
  blinds?: Blind[];
  preview?: {
    name: string;
    chips: number | string;
    mult: number | string;
    level: number | string;
    rejectedByBlind: boolean;
  };
  notice?: Notice<C>;
  dialogue?: string;
  tutorial?: { waitingFor: string };
  counters?: Record<string, number>;
  run?: {
    deck?: Named<string>;
    stake?: Named<number>;
    challenge?: string;
    seeded: boolean;
    endless: boolean;
    seed?: string;
  };
  result?: {
    outcome: 'won' | 'lost';
    scores: Record<string, unknown> & {
      hand?: number;
      new_collection?: number;
      cards_played?: number;
      cards_discarded?: number;
      cards_purchased?: number;
      times_rerolled?: number;
      furthest_ante?: number;
      furthest_round?: number;
      poker_hand?: { hand?: string; name: string; count: number };
    };
    text: string;
    seed?: string;
    canContinueEndless: boolean;
    ante: number;
    round: number;
  };
}

type Shop<C> = { cards: C[]; packs: C[]; vouchers: C[]; rerollCost?: number };

export interface State extends Position<Card> {
  choices: Choice[];
  ui: { inputLocked: boolean; overlay: boolean; tutorial: boolean; menu: boolean };
  handTypes?: HandType[];
  shop?: Shop<Card>;
}

interface Progress<C> {
  remaining?: CardInput[];
  attemptedPurchase?: { offer: C; status: 'unconfirmed' };
  blocker?: { kind: string; offer?: C; card?: C };
  notifications?: Notice<C>[];
}

export interface Outcome extends Progress<Card> {
  action: string;
  kind: string;
  status: 'completed' | 'choice_required';
  state: State;
  results?: { status: 'completed'; offer: Card; state: State }[];
  selectedCard?: Card;
  endOfRoundReorderApplied: boolean;
}

export type Operation =
  | { action: string; kind: string; status: 'running' }
  | Outcome
  | (Omit<Outcome, 'state' | 'status'> & {
      status: 'failed' | 'unconfirmed';
      error?: string;
      state?: State;
    });

type HistoryCard = CardFacts & { ref?: string; historical?: boolean; cost?: number };

export interface Presentation extends Position<CompactCard>, Progress<CompactCard> {
  status?: Outcome['status'];
  choices?: Choice[];
  definitions?: (Definition & { id: number })[];
  chipsScope?: 'card_bonus_before_edition';
  inputLocked?: boolean;
  handTypes?: Pick<HandType, 'name' | 'level' | 'played'>[];
  shop?: Partial<Shop<CompactCard>>;
  steps?: { status: string; offer: HistoryCard; money?: number; kind?: string }[];
  cardAction?: { kind: string; card: HistoryCard };
}

export function present<T extends State | Outcome>(result: T, options: { diagnostics: true }): T;

export function present(
  result: State | Outcome,
  options?: { diagnostics?: false; inventory?: boolean; discoveryLabels?: boolean },
): Presentation;

interface RuntimeInfo {
  engine: { name: string; major: number; minor: number; patch: number; codename: string };
  saveDirectory: string;
}

interface Capture {
  action: string;
  status: 'completed';
  image: Uint8Array;
  width: number;
  height: number;
  mime: 'image/png';
  phase: 'next_rendered_image';
  clock: { processFrame: number; monotonicMs: number };
}

interface LoveScreen {
  dimensions(): Promise<{
    logicalSize: { x: number; y: number };
    textureSize: { x: number; y: number };
  }>;
  capture(): Promise<Capture>;
}

type Transform = Partial<Record<'x' | 'y' | 'w' | 'h' | 'r' | 'scale', number>>;

interface SceneNode {
  transform?: Transform;
  visualTransform?: Transform;
  node: string;
  class: string;
  visible: boolean;
  parent?: string;
  hidden?: boolean;
  name?: string;
  id?: string;
  text?: string;
  textTruncated?: boolean;
  button?: string;
  enabled?: boolean;
  validator?: string;
  underOverlay: boolean;
}

type Page = { nodes: SceneNode[]; more: boolean };

type Paging = { offset?: number; limit?: number };

interface Services {
  readonly balatro: Balatro;
  readonly loveScreen?: LoveScreen;
  readonly loveRuntime?: RemoteService & { info(): Promise<RuntimeInfo>; quit(): Promise<boolean> };
  readonly loveInput?: RemoteService & {
    press(params: { key: string }): Promise<boolean>;
    release(params: { key: string }): Promise<boolean>;
  };
  readonly loveScript?: RemoteService & {
    evaluate(params: { source: string; bindings?: Record<string, unknown> }): Promise<unknown>;
  };
  readonly balatroSceneTree?: RemoteService & {
    roots(): Promise<SceneNode[]>;
    inspect(params: { node: string }): Promise<SceneNode>;
    children(params: Paging & { node: string }): Promise<Page>;
    query(
      params?: Paging & {
        root?: string;
        id?: string;
        class?: string;
        button?: string;
        text?: string;
      },
    ): Promise<Page>;
    click(params: { node: string }): Promise<{ clicked: true; node: string }>;
  };
}

export const balatroServices: {
  balatro: Binding<Balatro>;
  loveRuntime: ServiceBinding;
  loveScript: ServiceBinding;
  loveInput: ServiceBinding;
  loveScreen: Binding<LoveScreen>;
  balatroSceneTree: ServiceBinding;
};

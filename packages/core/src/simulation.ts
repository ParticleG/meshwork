import { canonicalHash } from "./hash";
import {
  assertJsonValue,
  canonicalSerialize,
  cloneJson,
  freezeJson,
  type JsonObject,
  type JsonValue
} from "./json";
import {
  createRngCursor,
  validateRngState,
  type RngCursor,
  type RngState
} from "./rng";
import {
  createSchedulerCursor,
  createSchedulerState,
  extractSchedulerDue,
  validateSchedulerState,
  type SchedulerCursor,
  type SchedulerState
} from "./scheduler";

export const CORE_SEMANTICS_VERSION = 2 as const;

export interface CommandEnvelope<C extends JsonValue = JsonValue> {
  readonly kind: "command";
  readonly sequence: number;
  readonly command: C;
}

export interface LogicalTickEnvelope {
  readonly kind: "tick";
  readonly sequence: number;
  readonly tick: number;
}

export type SimulationInput<C extends JsonValue = JsonValue> =
  | CommandEnvelope<C>
  | LogicalTickEnvelope;

export interface DomainEvent<E extends JsonValue = JsonValue> {
  readonly order: number;
  readonly revision: number;
  readonly tick: number;
  readonly event: E;
}

export interface Revision<
  S extends JsonValue = JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly number: number;
  readonly tick: number;
  readonly state: S;
  readonly rng: RngState;
  readonly scheduler: SchedulerState<P>;
  readonly hash: string;
}

export interface AcceptedDecision<S extends JsonValue, E extends JsonValue> {
  readonly accepted: true;
  readonly state: S;
  readonly events: readonly E[];
}

export interface RejectedDecision {
  readonly accepted: false;
  readonly reason: string;
  readonly details: JsonValue | null;
}

export type RuleDecision<S extends JsonValue, E extends JsonValue> =
  | AcceptedDecision<S, E>
  | RejectedDecision;

export interface RuleContext<
  S extends JsonValue,
  C extends JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly state: S;
  readonly input: SimulationInput<C>;
  readonly revision: number;
  readonly tick: number;
  readonly rng: RngCursor;
  readonly scheduler: SchedulerCursor<P>;
}

export interface DeterministicRules<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> {
  transition(context: RuleContext<S, C, P>): RuleDecision<S, E>;
}

export interface AcceptedTransition<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly accepted: true;
  readonly input: SimulationInput<C>;
  readonly previous: Revision<S, P>;
  readonly current: Revision<S, P>;
  readonly events: readonly DomainEvent<E>[];
}

export interface RejectedTransition<
  S extends JsonValue,
  C extends JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly accepted: false;
  readonly input: SimulationInput<C>;
  readonly revision: Revision<S, P>;
  readonly events: readonly [];
  readonly reason: string;
  readonly details: JsonValue | null;
}

export type TransitionResult<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> = AcceptedTransition<S, C, E, P> | RejectedTransition<S, C, P>;

export interface SnapshotBody<
  S extends JsonValue = JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly coreSemanticsVersion: typeof CORE_SEMANTICS_VERSION;
  readonly revision: number;
  readonly logicalTick: number;
  readonly nextSequence: number;
  readonly nextEventOrder: number;
  readonly state: S;
  readonly rng: RngState;
  readonly scheduler: SchedulerState<P>;
}

export interface Snapshot<
  S extends JsonValue = JsonValue,
  P extends JsonValue = JsonValue
> extends SnapshotBody<S, P> {
  readonly hash: string;
}

export interface AcceptedReplayRecord<
  C extends JsonValue = JsonValue,
  E extends JsonValue = JsonValue
> {
  readonly input: SimulationInput<C>;
  readonly accepted: true;
  readonly reason: null;
  readonly details: null;
  readonly revisionHash: string;
  readonly events: readonly DomainEvent<E>[];
}

export interface RejectedReplayRecord<C extends JsonValue = JsonValue> {
  readonly input: SimulationInput<C>;
  readonly accepted: false;
  readonly reason: string;
  readonly details: JsonValue | null;
  readonly revisionHash: string;
  readonly events: readonly [];
}

export type ReplayRecord<
  C extends JsonValue = JsonValue,
  E extends JsonValue = JsonValue
> = AcceptedReplayRecord<C, E> | RejectedReplayRecord<C>;

export interface ReplayTranscript<
  S extends JsonValue = JsonValue,
  C extends JsonValue = JsonValue,
  E extends JsonValue = JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly coreSemanticsVersion: typeof CORE_SEMANTICS_VERSION;
  readonly initialSnapshot: Snapshot<S, P>;
  readonly records: readonly ReplayRecord<C, E>[];
  readonly finalSnapshot: Snapshot<S, P>;
}

function assertSafeCounter(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
}

function cloneJsonStructure<T>(value: T): T {
  assertJsonValue(value);
  return cloneJson(value);
}

function freezeJsonStructure<T>(value: T): T {
  assertJsonValue(value);
  return freezeJson(value);
}

function canonicalHashStructure(value: unknown): string {
  assertJsonValue(value);
  return canonicalHash(value);
}

function canonicalSerializeStructure(value: unknown): string {
  assertJsonValue(value);
  return canonicalSerialize(value);
}
function captureRuleDecision<S extends JsonValue, E extends JsonValue>(
  value: unknown
): RuleDecision<S, E> {
  const captured = cloneJson(value as JsonValue);
  if (
    captured === null ||
    Array.isArray(captured) ||
    typeof captured !== "object"
  ) {
    throw new TypeError("Rule decision must be a plain JSON object");
  }
  const capturedObject = captured as JsonObject;

  const accepted = capturedObject.accepted;
  if (accepted !== true && accepted !== false)
    throw new TypeError("Rule decision accepted must be a literal boolean");

  const required =
    accepted === true
      ? ["accepted", "state", "events"]
      : ["accepted", "reason", "details"];
  const keys = Object.keys(capturedObject);
  if (
    keys.length !== required.length ||
    required.some(key => !keys.includes(key))
  ) {
    throw new TypeError("Rule decision contains unknown or missing fields");
  }

  if (accepted === true) {
    if (!Array.isArray(capturedObject.events))
      throw new TypeError("Accepted decisions require an events array");
    return capturedObject as unknown as AcceptedDecision<S, E>;
  }

  if (
    typeof capturedObject.reason !== "string" ||
    capturedObject.reason.length === 0
  )
    throw new TypeError("Rejected decisions require a non-empty reason");
  return capturedObject as unknown as RejectedDecision;
}

function snapshotBody<S extends JsonValue, P extends JsonValue = JsonValue>(
  revision: number,
  logicalTick: number,
  nextSequence: number,
  nextEventOrder: number,
  state: S,
  rng: RngState,
  scheduler: SchedulerState<P>
): SnapshotBody<S, P> {
  const body: SnapshotBody<S, P> = {
    coreSemanticsVersion: CORE_SEMANTICS_VERSION,
    revision,
    logicalTick,
    nextSequence,
    nextEventOrder,
    state: cloneJson(state),
    rng: { ...rng },
    scheduler: createSchedulerState(scheduler)
  };
  return freezeJsonStructure(body);
}

function completeSnapshot<S extends JsonValue, P extends JsonValue = JsonValue>(
  body: SnapshotBody<S, P>
): Snapshot<S, P> {
  const snapshot: Snapshot<S, P> = {
    ...body,
    hash: canonicalHashStructure(body)
  };
  return freezeJsonStructure(snapshot);
}

export function validateSnapshot<
  S extends JsonValue,
  P extends JsonValue = JsonValue
>(value: Snapshot<S, P>): void {
  assertJsonValue(value);
  const keys = Object.keys(value);
  const required = [
    "coreSemanticsVersion",
    "revision",
    "logicalTick",
    "nextSequence",
    "nextEventOrder",
    "state",
    "rng",
    "scheduler",
    "hash"
  ];
  if (
    keys.length !== required.length ||
    required.some(key => !keys.includes(key))
  ) {
    throw new TypeError("Snapshot contains unknown or missing fields");
  }
  if (value.coreSemanticsVersion !== CORE_SEMANTICS_VERSION)
    throw new RangeError("Unsupported core semantics version");
  assertSafeCounter(value.revision, "snapshot revision");
  assertSafeCounter(value.logicalTick, "snapshot logical tick");
  assertSafeCounter(value.nextSequence, "snapshot next sequence");
  assertSafeCounter(value.nextEventOrder, "snapshot next event order");
  validateRngState(value.rng);
  validateSchedulerState(value.scheduler);
  for (const item of value.scheduler.items) {
    if (item.dueTick <= value.logicalTick) {
      throw new RangeError(
        "Snapshot scheduler items must be strictly future relative to the logical tick"
      );
    }
  }
  const claimedHash = value.hash;
  const body: SnapshotBody<S, P> = {
    coreSemanticsVersion: value.coreSemanticsVersion,
    revision: value.revision,
    logicalTick: value.logicalTick,
    nextSequence: value.nextSequence,
    nextEventOrder: value.nextEventOrder,
    state: value.state,
    rng: value.rng,
    scheduler: value.scheduler
  };
  if (claimedHash !== canonicalHashStructure(body))
    throw new Error("Snapshot canonical hash mismatch");
}

export function command<C extends JsonValue>(
  sequence: number,
  value: C
): CommandEnvelope<C> {
  assertSafeCounter(sequence, "command sequence");
  assertJsonValue(value);
  const envelope: CommandEnvelope<C> = {
    kind: "command",
    sequence,
    command: cloneJson(value)
  };
  return freezeJsonStructure(envelope);
}

export function logicalTick(
  sequence: number,
  tick: number
): LogicalTickEnvelope {
  assertSafeCounter(sequence, "tick sequence");
  if (!Number.isSafeInteger(tick) || tick <= 0)
    throw new RangeError("logical tick must be a positive safe integer");
  const envelope: LogicalTickEnvelope = { kind: "tick", sequence, tick };
  return freezeJsonStructure(envelope);
}

export interface ReferenceSession<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly revision: Revision<S, P>;
  transition(input: SimulationInput<C>): TransitionResult<S, C, E, P>;
  snapshot(): Snapshot<S, P>;
  transcript(): ReplayTranscript<S, C, E, P>;
}

function revisionFromSnapshot<
  S extends JsonValue,
  P extends JsonValue = JsonValue
>(snapshot: Snapshot<S, P>): Revision<S, P> {
  const body = {
    number: snapshot.revision,
    tick: snapshot.logicalTick,
    state: cloneJson(snapshot.state),
    rng: { ...snapshot.rng },
    scheduler: createSchedulerState(snapshot.scheduler)
  };
  const revision: Revision<S, P> = {
    ...body,
    hash: canonicalHashStructure(body)
  };
  return freezeJsonStructure(revision);
}

interface SessionAuthority<
  S extends JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly revision: Revision<S, P>;
  readonly nextSequence: number;
  readonly nextEventOrder: number;
}

function assertInputEnvelope<C extends JsonValue>(
  input: SimulationInput<C>
): void {
  assertJsonValue(input);
  if (input === null || Array.isArray(input) || typeof input !== "object")
    throw new TypeError("Simulation input must be an envelope object");

  if (input.kind !== "command" && input.kind !== "tick")
    throw new TypeError("Unknown simulation input kind");

  const required =
    input.kind === "command"
      ? ["kind", "sequence", "command"]
      : ["kind", "sequence", "tick"];
  const keys = Object.keys(input);
  if (
    keys.length !== required.length ||
    required.some(key => !keys.includes(key))
  ) {
    throw new TypeError("Simulation input contains unknown or missing fields");
  }

  assertSafeCounter(input.sequence, "input sequence");
  if (
    input.kind === "tick" &&
    (!Number.isSafeInteger(input.tick) || input.tick <= 0)
  ) {
    throw new RangeError("logical tick must be a positive safe integer");
  }
}

function freezeAuthority<S extends JsonValue, P extends JsonValue = JsonValue>(
  authority: SessionAuthority<S, P>
): SessionAuthority<S, P> {
  return Object.freeze(authority);
}

class Session<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> implements ReferenceSession<S, C, E, P> {
  #authority: SessionAuthority<S, P>;
  readonly #initialSnapshot: Snapshot<S, P>;
  readonly #records: ReplayRecord<C, E>[] = [];
  readonly #rules: DeterministicRules<S, C, E, P>;
  #transitioning = false;

  constructor(snapshot: Snapshot<S, P>, rules: DeterministicRules<S, C, E, P>) {
    validateSnapshot(snapshot);
    this.#initialSnapshot = freezeJsonStructure(cloneJsonStructure(snapshot));
    this.#authority = freezeAuthority({
      revision: revisionFromSnapshot(snapshot),
      nextSequence: snapshot.nextSequence,
      nextEventOrder: snapshot.nextEventOrder
    });
    this.#rules = rules;
  }

  get revision(): Revision<S, P> {
    return this.#authority.revision;
  }

  transition(input: SimulationInput<C>): TransitionResult<S, C, E, P> {
    if (this.#transitioning)
      throw new Error("Session transition is already in progress");
    this.#transitioning = true;
    try {
      assertInputEnvelope(input);
      const authority = this.#authority;
      if (input.sequence !== authority.nextSequence) {
        throw new RangeError(
          `input sequence ${input.sequence} does not match expected ${authority.nextSequence}`
        );
      }
      if (input.kind === "tick" && input.tick !== authority.revision.tick + 1) {
        throw new RangeError(
          `logical tick ${input.tick} does not follow ${authority.revision.tick}`
        );
      }

      const nextSequence = authority.nextSequence + 1;
      assertSafeCounter(nextSequence, "next sequence");
      const stableInput = freezeJsonStructure(cloneJsonStructure(input));
      const tick =
        stableInput.kind === "tick"
          ? stableInput.tick
          : authority.revision.tick;
      assertSafeCounter(tick, "logical tick");
      const extraction =
        stableInput.kind === "tick"
          ? extractSchedulerDue(authority.revision.scheduler, tick)
          : freezeJsonStructure({
              state: createSchedulerState(authority.revision.scheduler),
              due: []
            });
      const rngCursor = createRngCursor(authority.revision.rng);
      const schedulerCursor = createSchedulerCursor(
        extraction.state,
        tick,
        extraction.due
      );
      const decision = captureRuleDecision<S, E>(
        this.#rules.transition({
          state: authority.revision.state,
          input: stableInput,
          revision: authority.revision.number,
          tick,
          rng: rngCursor,
          scheduler: schedulerCursor
        })
      );

      if (decision.accepted === false) {
        const { reason, details: decisionDetails } = decision;
        const details = freezeJsonStructure(
          cloneJsonStructure(decisionDetails)
        );
        const result = freezeJsonStructure<RejectedTransition<S, C, P>>({
          accepted: false,
          input: stableInput,
          revision: authority.revision,
          events: [],
          reason,
          details
        });
        const record = freezeJsonStructure<ReplayRecord<C, E>>({
          input: stableInput,
          accepted: false,
          reason,
          revisionHash: authority.revision.hash,
          details,
          events: []
        });
        const nextAuthority = freezeAuthority({
          revision: authority.revision,
          nextSequence,
          nextEventOrder: authority.nextEventOrder
        });
        completeSnapshot(
          snapshotBody(
            authority.revision.number,
            authority.revision.tick,
            nextSequence,
            authority.nextEventOrder,
            authority.revision.state,
            authority.revision.rng,
            authority.revision.scheduler
          )
        );
        this.#records.push(record);
        this.#authority = nextAuthority;
        return result;
      }

      const state = freezeJsonStructure(cloneJsonStructure(decision.state));
      const decisionEvents = freezeJsonStructure(
        cloneJsonStructure(decision.events)
      );
      const number = authority.revision.number + 1;
      assertSafeCounter(number, "revision number");
      let nextEventOrder = authority.nextEventOrder;
      const events: DomainEvent<E>[] = decisionEvents.map(event => {
        const order = nextEventOrder;
        nextEventOrder += 1;
        assertSafeCounter(nextEventOrder, "next event order");
        return freezeJsonStructure({
          order,
          revision: number,
          tick,
          event
        });
      });
      const stableEvents = freezeJsonStructure(events);
      validateRngState(rngCursor.state);
      const rng = freezeJsonStructure(cloneJsonStructure(rngCursor.state));
      const scheduler = schedulerCursor.state;
      validateSchedulerState(scheduler);
      const body = freezeJsonStructure({
        number,
        tick,
        state,
        rng,
        scheduler
      });
      const revision = freezeJsonStructure<Revision<S, P>>({
        ...body,
        hash: canonicalHashStructure(body)
      });
      const result = freezeJsonStructure<AcceptedTransition<S, C, E, P>>({
        accepted: true,
        input: stableInput,
        previous: authority.revision,
        current: revision,
        events: stableEvents
      });
      const record = freezeJsonStructure<ReplayRecord<C, E>>({
        input: stableInput,
        accepted: true,
        reason: null,
        details: null,
        revisionHash: revision.hash,
        events: stableEvents
      });
      const nextAuthority = freezeAuthority({
        revision,
        nextSequence,
        nextEventOrder
      });
      completeSnapshot(
        snapshotBody(
          revision.number,
          revision.tick,
          nextSequence,
          nextEventOrder,
          revision.state,
          revision.rng,
          revision.scheduler
        )
      );
      this.#records.push(record);
      this.#authority = nextAuthority;
      return result;
    } finally {
      this.#transitioning = false;
    }
  }

  snapshot(): Snapshot<S, P> {
    return completeSnapshot(
      snapshotBody(
        this.#authority.revision.number,
        this.#authority.revision.tick,
        this.#authority.nextSequence,
        this.#authority.nextEventOrder,
        this.#authority.revision.state,
        this.#authority.revision.rng,
        this.#authority.revision.scheduler
      )
    );
  }

  matchesLastRecord(expected: ReplayRecord<C, E>): boolean {
    const actual = this.#records.at(-1);
    return (
      actual !== undefined &&
      canonicalSerializeStructure(actual) ===
        canonicalSerializeStructure(expected)
    );
  }

  transcript(): ReplayTranscript<S, C, E, P> {
    const transcript: ReplayTranscript<S, C, E, P> = {
      coreSemanticsVersion: CORE_SEMANTICS_VERSION,
      initialSnapshot: cloneJsonStructure(this.#initialSnapshot),
      records: this.#records.map(record => cloneJsonStructure(record)),
      finalSnapshot: this.snapshot()
    };
    return freezeJsonStructure(transcript);
  }
}

export function createSession<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
>(options: {
  readonly initialState: S;
  readonly rng: RngState;
  readonly scheduler?: SchedulerState<P>;
  readonly rules: DeterministicRules<S, C, E, P>;
}): ReferenceSession<S, C, E, P> {
  assertJsonValue(options.initialState);
  validateRngState(options.rng);
  const scheduler = createSchedulerState(
    options.scheduler ?? ({ nextSequence: 0, items: [] } as SchedulerState<P>)
  );
  const initial = completeSnapshot(
    snapshotBody(0, 0, 0, 0, options.initialState, options.rng, scheduler)
  );
  return new Session(initial, options.rules);
}

export function restoreSession<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
>(
  snapshot: Snapshot<S, P>,
  rules: DeterministicRules<S, C, E, P>
): ReferenceSession<S, C, E, P> {
  validateSnapshot(snapshot);
  return new Session(snapshot, rules);
}

export function replay<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
>(
  transcript: ReplayTranscript<S, C, E, P>,
  rules: DeterministicRules<S, C, E, P>
): ReferenceSession<S, C, E, P> {
  if (transcript.coreSemanticsVersion !== CORE_SEMANTICS_VERSION)
    throw new RangeError("Unsupported replay core semantics version");
  const session = new Session(transcript.initialSnapshot, rules);
  for (const expected of transcript.records) {
    session.transition(expected.input);
    if (!session.matchesLastRecord(expected)) {
      throw new Error(
        `Replay diverged at input sequence ${expected.input.sequence}`
      );
    }
  }
  if (
    canonicalSerializeStructure(session.snapshot()) !==
    canonicalSerializeStructure(transcript.finalSnapshot)
  ) {
    throw new Error("Replay final snapshot diverged");
  }
  return session;
}

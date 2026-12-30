function observationError(state) {
  if (state?.kind === 'ERROR' || state?.error) {
    return new Error(state.error ?? 'Native observation failed');
  }
}

function stableJSON(value) {
  return JSON.stringify(value, (_key, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    }
    return value;
  });
}

export function observationKey(state) {
  const { ui, dialogue, choices, notice, ...position } = state;
  position.choices = Array.isArray(choices)
    ? choices
        .map(({ action, label, enabled, selected }) =>
          stableJSON({ action, label, enabled, selected }),
        )
        .sort()
    : choices;
  if (notice != null) {
    const { advance, ...facts } = notice;
    position.notice = facts;
  } else if (notice === null) position.notice = null;

  // UI container identity can churn; its decision context still matters.
  position.ui = ui && { overlay: ui.overlay, tutorial: ui.tutorial, menu: ui.menu };

  return stableJSON(position);
}

export function observationBoundary(state) {
  return state.pack || state.notice || state.ui?.overlay || state.ui?.tutorial
    ? 'choice_required'
    : 'settled_position';
}

export async function waitForObservation(remote, predicate, { timeoutMs, signal } = {}) {
  if (remote.client.fatalError) throw remote.client.fatalError;
  const controller = new AbortController();
  const failed = (error) => controller.abort(error);
  remote.client.on('runtimeFatal', failed);
  remote.client.on('error', failed);
  try {
    return await remote.waitFor(
      (state) => {
        const error = observationError(state);
        if (error) throw error;
        return predicate(state);
      },
      {
        read: () => remote.state(),
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
        timeoutMs,
      },
    );
  } finally {
    remote.client.off('runtimeFatal', failed);
    remote.client.off('error', failed);
  }
}

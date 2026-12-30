(function initializeSrs(globalScope) {
  "use strict";

  const LN2 = Math.log(2);
  const START_K = 0.895928;
  const SRS_L = 360;
  const SRS_B = 118687.789;
  const DAY = 24 * 60 * 60 * 1000;
  const DT_MIN_DAYS = 10 / (24 * 60);
  const Q_MIN = 0.03;

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    pTarget: 0.75,
    lambdaStat: 0.15,
    lrLogK: 0.05,
    batchSize: 20,
    enableKTraining: true,
    qCeil100: 0.875,
  });

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const log2 = (value) => Math.log(value) / LN2;

  function curveBForFirstInterval(minutes, k = START_K) {
    const intervalDays = Math.max(1 / (24 * 60), Number(minutes) / (24 * 60));
    return Math.max(1, (SRS_L / intervalDays - 1) * Math.exp(k));
  }

  function modelParameters(model = {}) {
    return {
      curveB: Number.isFinite(model.curveB) ? Math.max(1, model.curveB) : SRS_B,
      minIntervalDays: Number.isFinite(model.minIntervalMinutes)
        ? Math.max(1 / (24 * 60), model.minIntervalMinutes / (24 * 60))
        : DT_MIN_DAYS,
    };
  }

  function srsStrength(n, logK, pTarget, curveB = SRS_B) {
    const k = Math.exp(logK);
    const denominator = Math.max(1e-12, log2(1 / clamp(pTarget, 1e-4, 1 - 1e-4)));
    const scale = SRS_L / denominator;
    const exponential = Math.exp(-k * n);
    return scale / (1 + curveB * exponential);
  }

  function probabilityFromHalfLife(elapsedDays, halfLifeDays) {
    if (halfLifeDays <= 0) return 0;
    return Math.pow(2, -elapsedDays / halfLifeDays);
  }

  function intervalDaysForRepetition(n, d, logK, pTarget, model = {}) {
    const { curveB, minIntervalDays } = modelParameters(model);
    const safeTarget = clamp(pTarget, 1e-4, 1 - 1e-4);
    const strength = srsStrength(n, logK, safeTarget, curveB);
    return Math.max(
      minIntervalDays,
      (strength / Math.max(1e-6, d)) * log2(1 / safeTarget),
    );
  }

  function smoothLog(oldValue, observedValue, lambda) {
    const safeOld = Math.max(oldValue, 1e-6);
    const safeObserved = Math.max(observedValue, 1e-6);
    return Math.exp(lambda * Math.log(safeOld) + (1 - lambda) * Math.log(safeObserved));
  }

  function defaultState(now) {
    return {
      last: now,
      due: now,
      reps: 0,
      lapses: 0,
      n: 0,
      d: 1,
      A_last: undefined,
      n_last: undefined,
    };
  }

  function normalizeState(state, now) {
    const base = defaultState(now);
    const normalized = { ...base, ...state };
    if (!Number.isFinite(normalized.last)) normalized.last = now;
    if (!Number.isFinite(normalized.due)) normalized.due = normalized.last;
    if (!Number.isFinite(normalized.reps)) normalized.reps = 0;
    if (!Number.isFinite(normalized.lapses)) normalized.lapses = 0;
    if (!Number.isFinite(normalized.n)) normalized.n = 0;
    if (!Number.isFinite(normalized.d)) normalized.d = 1;
    if (normalized.A_last !== undefined && !Number.isFinite(normalized.A_last)) normalized.A_last = undefined;
    if (normalized.n_last !== undefined && !Number.isFinite(normalized.n_last)) normalized.n_last = undefined;
    return normalized;
  }

  function applyAnswer(state, rawQuality, settings, logK, now, model = {}) {
    const st = normalizeState(state, now);
    const { curveB, minIntervalDays } = modelParameters(model);
    const elapsedDays = Math.max(minIntervalDays, (now - st.last) / DAY);
    const pTarget = settings.pTarget;

    if (st.n === 0) {
      const firstQuality = 0.75;
      const n = 1;
      const d = 1;
      const strength = srsStrength(n, logK, firstQuality, curveB);
      const halfLife = strength / d;
      const intervalDays = Math.max(minIntervalDays, halfLife * log2(1 / firstQuality));
      return {
        newState: {
          ...st,
          n,
          d,
          A_last: undefined,
          n_last: undefined,
          last: now,
          due: now + intervalDays * DAY,
          reps: st.reps + 1,
        },
        sample: null,
      };
    }

    if (rawQuality <= 1e-4) {
      const predictedStrength = srsStrength(st.n, logK, pTarget, curveB);
      const predictedHalfLife = predictedStrength / Math.max(1e-6, st.d);
      const predictedProbability = probabilityFromHalfLife(elapsedDays, predictedHalfLife);
      const d = predictedProbability < Q_MIN ? 1 : st.d;
      const n = 1;
      const strength = srsStrength(n, logK, pTarget, curveB);
      const halfLife = strength / Math.max(1e-6, d);
      const intervalDays = Math.max(minIntervalDays, halfLife * log2(1 / clamp(pTarget, 1e-4, 1 - 1e-4)));
      return {
        newState: {
          ...st,
          n,
          d,
          lapses: st.lapses + 1,
          A_last: undefined,
          n_last: undefined,
          last: now,
          due: now + intervalDays * DAY,
          reps: st.reps + 1,
        },
        sample: null,
      };
    }

    const predictedStrength = srsStrength(st.n, logK, pTarget, curveB);
    const predictedHalfLife = predictedStrength / Math.max(1e-6, st.d);
    const predictedProbability = probabilityFromHalfLife(elapsedDays, predictedHalfLife);

    if (predictedProbability >= pTarget) {
      const strength = srsStrength(st.n, logK, pTarget, curveB);
      const halfLife = strength / Math.max(1e-6, st.d);
      const intervalDays = Math.max(minIntervalDays, halfLife * log2(1 / clamp(pTarget, 1e-4, 1 - 1e-4)));
      return {
        newState: {
          ...st,
          last: now,
          due: now + intervalDays * DAY,
          reps: st.reps + 1,
        },
        sample: null,
      };
    }

    const qualityCeiling = clamp(settings.qCeil100, 0.5, 0.99);
    const quality = rawQuality >= 0.9999 ? qualityCeiling : clamp(rawQuality, 1e-4, qualityCeiling);
    const k = Math.exp(logK);
    const denominator = Math.max(1e-12, log2(1 / clamp(pTarget, 1e-4, 1 - 1e-4)));
    const scale = SRS_L / denominator;
    const exponential = Math.exp(-k * st.n);
    const strengthDerivativeK = scale * (curveB * st.n * exponential) / Math.pow(1 + curveB * exponential, 2);
    const halfLifeDerivativeK = strengthDerivativeK / Math.max(1e-6, st.d);
    const probabilityDerivativeHalfLife = predictedProbability * (elapsedDays * LN2)
      / Math.max(1e-12, predictedHalfLife * predictedHalfLife);
    const probabilityDerivativeLogK = k * probabilityDerivativeHalfLife * halfLifeDerivativeK;
    const sample = { grad: (predictedProbability - quality) * probabilityDerivativeLogK };

    const observedForgetting = log2(1 / quality) / elapsedDays;
    const observedDifficulty = predictedStrength * observedForgetting;
    const d = smoothLog(st.d, observedDifficulty, clamp(settings.lambdaStat, 0, 0.999));
    const n = st.n + 1;
    const strength = srsStrength(n, logK, pTarget, curveB);
    const halfLife = strength / Math.max(1e-6, d);
    const intervalDays = Math.max(minIntervalDays, halfLife * log2(1 / clamp(pTarget, 1e-4, 1 - 1e-4)));

    return {
      newState: {
        ...st,
        d,
        n,
        A_last: observedForgetting,
        n_last: st.n,
        last: now,
        due: now + intervalDays * DAY,
        reps: st.reps + 1,
      },
      sample,
    };
  }

  function recalibrateAll(states, logK, settings, model = {}) {
    const lambda = clamp(settings.lambdaStat, 0, 0.999);
    const { curveB, minIntervalDays } = modelParameters(model);
    for (const key of Object.keys(states)) {
      const state = states[key];
      if (!state) continue;
      if (state.A_last !== undefined && state.n_last !== undefined) {
        const previousStrength = srsStrength(state.n_last, logK, settings.pTarget, curveB);
        state.d = smoothLog(state.d, previousStrength * state.A_last, lambda);
      }
      const strength = srsStrength(state.n, logK, settings.pTarget, curveB);
      const halfLife = strength / Math.max(1e-6, state.d);
      const intervalDays = Math.max(
        minIntervalDays,
        halfLife * log2(1 / clamp(settings.pTarget, 1e-4, 1 - 1e-4)),
      );
      state.due = state.last + intervalDays * DAY;
    }
  }

  function maybeTrainK(globalState, states, settings) {
    if (!settings.enableKTraining || globalState.count < settings.batchSize) return false;
    const step = settings.lrLogK * (globalState.gradSum / Math.max(1, globalState.count));
    globalState.logK -= step;
    globalState.gradSum = 0;
    globalState.count = 0;
    recalibrateAll(states, globalState.logK, settings, globalState);
    return true;
  }

  globalScope.SRS = Object.freeze({
    DEFAULT_SETTINGS,
    DEFAULT_B: SRS_B,
    START_K,
    applyAnswer,
    curveBForFirstInterval,
    defaultState,
    intervalDaysForRepetition,
    maybeTrainK,
    normalizeState,
    probabilityFromHalfLife,
    recalibrateAll,
    srsStrength,
  });
})(window);



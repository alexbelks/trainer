(function initializeSrs(globalScope) {
  "use strict";

  const LN2 = Math.log(2);
  const START_K = 0.895928;
  const SRS_L = 360;
  const DEFAULT_C = -Math.log(118687.789) / 0.895928;
  const DAY = 24 * 60 * 60 * 1000;
  const DT_MIN_DAYS = 10 / (24 * 60);
  const Q_MIN = 0.03;

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    pTarget: 0.75,
    lambdaStat: 0.15,
    lrLogK: 0.05,
    lrShiftC: 0.05,
    batchSize: 20,
    enableKTraining: true,
    qCeil100: 0.875,
  });

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const log2 = (value) => Math.log(value) / LN2;

  function modelParameters(model = {}) {
    return {
      shiftC: Number.isFinite(model.shiftC) ? model.shiftC : DEFAULT_C,
      minIntervalDays: Number.isFinite(model.minIntervalMinutes)
        ? Math.max(1 / (24 * 60), model.minIntervalMinutes / (24 * 60))
        : DT_MIN_DAYS,
    };
  }

  function srsStrength(n, logK, pTarget, shiftC = DEFAULT_C) {
    const k = Math.exp(logK);
    const denominator = Math.max(1e-12, log2(1 / clamp(pTarget, 1e-4, 1 - 1e-4)));
    const scale = SRS_L / denominator;
    const logistic = 1 / (1 + Math.exp(-k * (n + shiftC)));
    return scale * logistic;
  }

  function probabilityFromHalfLife(elapsedDays, halfLifeDays) {
    if (halfLifeDays <= 0) return 0;
    return Math.pow(2, -elapsedDays / halfLifeDays);
  }

  function intervalDaysForRepetition(n, d, logK, pTarget, model = {}) {
    const { shiftC, minIntervalDays } = modelParameters(model);
    const safeTarget = clamp(pTarget, 1e-4, 1 - 1e-4);
    const strength = srsStrength(n, logK, safeTarget, shiftC);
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
    const { shiftC, minIntervalDays } = modelParameters(model);
    const elapsedDays = Math.max(minIntervalDays, (now - st.last) / DAY);
    const pTarget = settings.pTarget;

    if (st.n === 0) {
      const firstQuality = 0.75;
      const n = 1;
      const d = 1;
      const strength = srsStrength(n, logK, firstQuality, shiftC);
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
      const predictedStrength = srsStrength(st.n, logK, pTarget, shiftC);
      const predictedHalfLife = predictedStrength / Math.max(1e-6, st.d);
      const predictedProbability = probabilityFromHalfLife(elapsedDays, predictedHalfLife);
      const d = predictedProbability < Q_MIN ? 1 : st.d;
      const n = 1;
      const strength = srsStrength(n, logK, pTarget, shiftC);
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

    const predictedStrength = srsStrength(st.n, logK, pTarget, shiftC);
    const predictedHalfLife = predictedStrength / Math.max(1e-6, st.d);
    const predictedProbability = probabilityFromHalfLife(elapsedDays, predictedHalfLife);

    if (predictedProbability >= pTarget) {
      const strength = srsStrength(st.n, logK, pTarget, shiftC);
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
    const logistic = 1 / (1 + Math.exp(-k * (st.n + shiftC)));
    const logisticDerivative = logistic * (1 - logistic);
    const strengthDerivativeLogK = scale * logisticDerivative * (st.n + shiftC) * k;
    const strengthDerivativeShiftC = scale * logisticDerivative * k;
    const halfLifeDerivativeLogK = strengthDerivativeLogK / Math.max(1e-6, st.d);
    const halfLifeDerivativeShiftC = strengthDerivativeShiftC / Math.max(1e-6, st.d);
    const probabilityDerivativeHalfLife = predictedProbability * (elapsedDays * LN2)
      / Math.max(1e-12, predictedHalfLife * predictedHalfLife);
    const probabilityDerivativeLogK = probabilityDerivativeHalfLife * halfLifeDerivativeLogK;
    const probabilityDerivativeShiftC = probabilityDerivativeHalfLife * halfLifeDerivativeShiftC;
    const error = predictedProbability - quality;
    const sample = {
      gradLogK: error * probabilityDerivativeLogK,
      gradShiftC: error * probabilityDerivativeShiftC,
    };

    const observedForgetting = log2(1 / quality) / elapsedDays;
    const observedDifficulty = predictedStrength * observedForgetting;
    const d = smoothLog(st.d, observedDifficulty, clamp(settings.lambdaStat, 0, 0.999));
    const n = st.n + 1;
    const strength = srsStrength(n, logK, pTarget, shiftC);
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
    const { shiftC, minIntervalDays } = modelParameters(model);
    for (const key of Object.keys(states)) {
      const state = states[key];
      if (!state) continue;
      if (state.A_last !== undefined && state.n_last !== undefined) {
        const previousStrength = srsStrength(state.n_last, logK, settings.pTarget, shiftC);
        state.d = smoothLog(state.d, previousStrength * state.A_last, lambda);
      }
      const strength = srsStrength(state.n, logK, settings.pTarget, shiftC);
      const halfLife = strength / Math.max(1e-6, state.d);
      const intervalDays = Math.max(
        minIntervalDays,
        halfLife * log2(1 / clamp(settings.pTarget, 1e-4, 1 - 1e-4)),
      );
      state.due = state.last + intervalDays * DAY;
    }
  }

  function maybeTrainK(globalState, states, settings) {
    const sampleCount = Number(globalState.count) || 0;
    if (!settings.enableKTraining || sampleCount < settings.batchSize) return false;
    if (!Number.isFinite(globalState.logK)) globalState.logK = Math.log(START_K);
    if (!Number.isFinite(globalState.shiftC)) globalState.shiftC = DEFAULT_C;
    const count = Math.max(1, sampleCount);
    const stepLogK = settings.lrLogK * ((globalState.gradSumLogK || 0) / count);
    const stepShiftC = (settings.lrShiftC ?? settings.lrLogK) * ((globalState.gradSumShiftC || 0) / count);
    globalState.logK -= stepLogK;
    globalState.shiftC -= stepShiftC;
    globalState.gradSumLogK = 0;
    globalState.gradSumShiftC = 0;
    globalState.count = 0;
    recalibrateAll(states, globalState.logK, settings, globalState);
    return true;
  }

  function addGradientSample(globalState, sample) {
    if (!globalState || !sample) return;
    globalState.gradSumLogK = (globalState.gradSumLogK || 0) + (sample.gradLogK || 0);
    globalState.gradSumShiftC = (globalState.gradSumShiftC || 0) + (sample.gradShiftC || 0);
    globalState.count = (globalState.count || 0) + 1;
  }

  globalScope.SRS = Object.freeze({
    DEFAULT_SETTINGS,
    DEFAULT_C,
    START_K,
    applyAnswer,
    addGradientSample,
    defaultState,
    intervalDaysForRepetition,
    maybeTrainK,
    normalizeState,
    probabilityFromHalfLife,
    recalibrateAll,
    srsStrength,
  });
})(window);



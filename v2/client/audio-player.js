(function initializeTrainerAudio(globalScope) {
  "use strict";

  const AudioContext = globalScope.AudioContext || globalScope.webkitAudioContext;
  let context = null;
  let active = null;
  let generation = 0;
  let unlockPromise = null;

  function unlock() {
    if (!AudioContext) return;
    try {
      if (context?.state === "running") return;
      if (!context) context = new AudioContext();
      if (context.state !== "running") {
        // Call resume directly from the user gesture, before any network request.
        unlockPromise = context.resume().catch(() => {});
      }
      // Older iOS versions also require starting a source inside the gesture.
      const source = context.createBufferSource();
      source.buffer = context.createBuffer(1, 1, context.sampleRate);
      source.connect(context.destination);
      source.start(0);
      source.onended = () => source.disconnect();
    } catch {
      // A later gesture may be permitted even when this one was not.
    }
  }

  for (const type of ["pointerdown", "touchend", "click", "keydown"]) {
    globalScope.document.addEventListener(type, unlock, { capture: true, passive: true });
  }

  function stop() {
    generation += 1;
    if (!active) return;
    const previous = active;
    active = null;
    if (previous.kind === "context") {
      try { previous.source.stop(); } catch {}
      previous.source.disconnect();
    } else {
      previous.audio.pause();
    }
  }

  async function play(url) {
    stop();
    const request = generation;
    if (!AudioContext) {
      const audio = new Audio(url);
      active = { kind: "element", audio };
      audio.addEventListener("ended", () => { if (active?.audio === audio) active = null; }, { once: true });
      try { await audio.play(); } catch (error) {
        if (active?.audio === audio) active = null;
        throw error;
      }
      return;
    }
    if (!context) throw new Error("Коснитесь экрана и повторите воспроизведение");
    if (context.state !== "running" && unlockPromise) {
      await Promise.race([unlockPromise, new Promise((resolve) => setTimeout(resolve, 1000))]);
    }
    if (request !== generation) return;
    if (context.state !== "running") throw new Error("Коснитесь экрана и повторите воспроизведение");
    const response = await fetch(url);
    if (!response.ok) throw new Error("Не удалось загрузить озвучку");
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    if (request !== generation) return;
    if (context.state !== "running") throw new Error("Коснитесь экрана и повторите воспроизведение");
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    active = { kind: "context", source };
    source.onended = () => {
      if (active?.source === source) active = null;
      source.disconnect();
    };
    try { source.start(0); } catch (error) {
      if (active?.source === source) active = null;
      source.disconnect();
      throw error;
    }
  }

  globalScope.TrainerAudio = Object.freeze({ play, stop });
})(window);

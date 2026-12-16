"use strict";

/*
 * A small, self-contained Christmas music box. Jingle Bells is in the public
 * domain; every note is synthesized with Web Audio, so the project ships no
 * audio files and needs no extra dependencies.
 */
(() => {
  const DEFAULT_STORAGE_KEY = "christmas-spin-music-v1";
  const BPM = 112;
  const BEAT_SECONDS = 60 / BPM;
  const LOOP_BEATS = 32;
  const LOOP_SECONDS = LOOP_BEATS * BEAT_SECONDS;
  const MUSIC_VOLUME = 0.62;

  function configureAudioSession() {
    // iOS Safari can honour the silent switch for Web Audio. Asking for a
    // playback session keeps the music audible, and is harmlessly ignored
    // everywhere else.
    try {
      const session = navigator.audioSession;
      if (session && session.type !== "playback") session.type = "playback";
    } catch (error) {
      // Older browsers do not expose the audio session API.
    }
  }

  // [beat, MIDI note, length in beats]
  const MELODY = [
    [0, 64, 1], [1, 64, 1], [2, 64, 2],
    [4, 64, 1], [5, 64, 1], [6, 64, 2],
    [8, 64, 1], [9, 67, 1], [10, 60, 1], [11, 62, 1], [12, 64, 4],
    [16, 65, 1], [17, 65, 1], [18, 65, 1], [19, 65, 1],
    [20, 65, 1], [21, 64, 1], [22, 64, 1], [23, 64, 1],
    [24, 64, 1], [25, 62, 1], [26, 62, 1], [27, 64, 1],
    [28, 62, 2], [30, 67, 2],
  ];

  // [beat, MIDI chord tones, length in beats]
  const CHORDS = [
    [0, [48, 55, 64], 4],
    [8, [48, 55, 64], 4],
    [16, [53, 60, 65], 4],
    [20, [48, 55, 64], 4],
    [24, [55, 62, 67], 4],
    [28, [48, 55, 64], 4],
  ];

  function midiToFrequency(midi) {
    return 440 * 2 ** ((midi - 69) / 12);
  }

  function readPreference(key) {
    try {
      return window.localStorage.getItem(key) === "1";
    } catch (error) {
      return false;
    }
  }

  function writePreference(key, value) {
    try {
      window.localStorage.setItem(key, value ? "1" : "0");
    } catch (error) {
      // Storage can be blocked; the toggle still works for this visit.
    }
  }

  function attach(button) {
    if (!button || button.dataset.musicReady === "1") return null;
    button.dataset.musicReady = "1";

    const storageKey = button.dataset.storageKey || DEFAULT_STORAGE_KEY;
    const state = {
      enabled: readPreference(storageKey),
      running: false,
      starting: false,
      ctx: null,
      bus: null,
      compressor: null,
      noiseBuffer: null,
      timer: 0,
      generation: 0,
    };

    function ensureContext() {
      if (state.ctx) return true;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return false;
      try {
        const ctx = new AudioContextClass();
        const length = Math.floor(ctx.sampleRate * 0.09);
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let index = 0; index < length; index += 1) {
          const decay = Math.exp(-index / (ctx.sampleRate * 0.018));
          data[index] = (Math.random() * 2 - 1) * decay;
        }
        state.ctx = ctx;
        state.noiseBuffer = buffer;
        ctx.addEventListener("statechange", () => {
          if (ctx.state === "closed") {
            state.running = false;
            state.bus = null;
            state.compressor = null;
            state.ctx = null;
            updateUI();
            return;
          }
          if (ctx.state === "running") {
            configureAudioSession();
            return;
          }
          // A phone call or another app can suspend the context. Try to bring
          // it back; if the browser insists on a gesture, the next tap will.
          if (state.running && !document.hidden) {
            ctx.resume().catch(() => {});
          }
        });
        return true;
      } catch (error) {
        state.ctx = null;
        return false;
      }
    }

    function scheduleBell(bus, when, midi, duration) {
      const ctx = state.ctx;
      const frequency = midiToFrequency(midi);
      const length = Math.min(1.55, Math.max(0.45, duration * 1.35));
      const voices = [
        ["sine", 1, 0.16],
        ["triangle", 2, 0.034],
      ];

      for (const [type, multiple, peak] of voices) {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = type;
        oscillator.frequency.value = frequency * multiple;
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.exponentialRampToValueAtTime(peak, when + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
        oscillator.connect(gain);
        gain.connect(bus);
        oscillator.start(when);
        oscillator.stop(when + length + 0.05);
      }
    }

    function schedulePad(bus, when, notes, duration) {
      const ctx = state.ctx;
      const length = duration * 1.02;

      for (const midi of notes) {
        const oscillator = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        oscillator.type = "triangle";
        oscillator.frequency.value = midiToFrequency(midi);
        filter.type = "lowpass";
        filter.frequency.value = 720;
        filter.Q.value = 0.4;
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.022, when + 0.35);
        gain.gain.setValueAtTime(0.022, when + Math.max(0.4, length - 0.5));
        gain.gain.linearRampToValueAtTime(0.0001, when + length);
        oscillator.connect(filter);
        filter.connect(gain);
        gain.connect(bus);
        oscillator.start(when);
        oscillator.stop(when + length + 0.05);
      }
    }

    function scheduleSleigh(bus, when) {
      if (!state.noiseBuffer) return;
      const ctx = state.ctx;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.buffer = state.noiseBuffer;
      filter.type = "bandpass";
      filter.frequency.value = 4200;
      filter.Q.value = 0.8;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(0.02, when + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.09);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      source.start(when);
      source.stop(when + 0.1);
    }

    function scheduleLoop(startAt, bus) {
      for (const [beat, midi, length] of MELODY) {
        scheduleBell(bus, startAt + beat * BEAT_SECONDS, midi, length * BEAT_SECONDS);
      }
      for (const [beat, notes, length] of CHORDS) {
        schedulePad(bus, startAt + beat * BEAT_SECONDS, notes, length * BEAT_SECONDS);
      }
      for (let beat = 1; beat < LOOP_BEATS; beat += 2) {
        scheduleSleigh(bus, startAt + beat * BEAT_SECONDS);
      }
    }

    function queueNext(loopStart, bus, generation) {
      const nextStart = loopStart + LOOP_SECONDS;
      const delay = Math.max(0, (nextStart - state.ctx.currentTime - 0.65) * 1000);
      state.timer = window.setTimeout(() => {
        if (!state.running || generation !== state.generation || state.bus !== bus) return;
        if (state.ctx.state !== "running") {
          // The phone interrupted audio (a call, the lock screen, another app).
          // Wait for the context to come back instead of queueing loops into
          // the frozen timeline.
          queueNext(loopStart, bus, generation);
          return;
        }
        const safeStart = Math.max(nextStart, state.ctx.currentTime + 0.1);
        scheduleLoop(safeStart, bus);
        queueNext(safeStart, bus, generation);
      }, state.ctx.state === "running" ? delay : 900);
    }

    async function start() {
      if (state.running || state.starting) return;
      if (!ensureContext()) {
        state.enabled = false;
        writePreference(storageKey, false);
        updateUI();
        return;
      }

      const ctx = state.ctx;
      state.starting = true;
      configureAudioSession();

      try {
        // iOS only unlocks audio when resume() is called from a real gesture.
        if (ctx.state !== "running") {
          try {
            await ctx.resume();
          } catch (error) {
            // A later pointer/key gesture will try again.
          }
        }

        if (state.ctx !== ctx || ctx.state === "closed") return;
        if (ctx.state !== "running") {
          updateUI();
          return;
        }
        if (state.running) return;

        const bus = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 20;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.25;

        const now = ctx.currentTime;
        bus.gain.setValueAtTime(0.0001, now);
        bus.gain.linearRampToValueAtTime(MUSIC_VOLUME, now + 1.4);
        bus.connect(compressor);
        compressor.connect(ctx.destination);

        state.bus = bus;
        state.compressor = compressor;
        state.running = true;
        state.generation += 1;
        const startAt = now + 0.2;
        scheduleLoop(startAt, bus);
        queueNext(startAt, bus, state.generation);
        updateUI();
      } finally {
        state.starting = false;
        updateUI();
      }
    }

    function stop() {
      if (!state.running) {
        updateUI();
        return;
      }
      state.running = false;
      state.generation += 1;
      window.clearTimeout(state.timer);
      state.timer = 0;

      const bus = state.bus;
      const compressor = state.compressor;
      state.bus = null;
      state.compressor = null;
      if (bus && state.ctx) {
        const now = state.ctx.currentTime;
        if (typeof bus.gain.cancelAndHoldAtTime === "function") {
          bus.gain.cancelAndHoldAtTime(now);
        } else {
          bus.gain.cancelScheduledValues(now);
        }
        bus.gain.setTargetAtTime(0.0001, now, 0.12);
        window.setTimeout(() => {
          try {
            bus.disconnect();
            if (compressor) compressor.disconnect();
          } catch (error) {
            // The bus is already gone.
          }
        }, 900);
      }
      updateUI();
    }

    function updateUI() {
      const playing = state.running;
      button.classList.toggle("is-on", playing);
      button.setAttribute("aria-pressed", playing ? "true" : "false");
      button.setAttribute("aria-label", playing ? "Pause background music" : "Play background music");
      button.title = playing ? "Pause background music" : "Play background music";
      button.dataset.playing = playing ? "true" : "false";
      const onIcon = button.querySelector(".icon--music");
      const offIcon = button.querySelector(".icon--music-off");
      if (onIcon) onIcon.hidden = !playing;
      if (offIcon) offIcon.hidden = playing;
    }

    button.addEventListener("click", () => {
      configureAudioSession();
      if (!state.enabled) {
        state.enabled = true;
        writePreference(storageKey, true);
        start();
      } else if (!state.running && !state.starting) {
        start();
      } else if (state.running) {
        state.enabled = false;
        writePreference(storageKey, false);
        stop();
      }
      updateUI();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.enabled && !state.running && !state.starting) {
        start();
      }
    });

    // Keep listening for a gesture for the whole visit. Mobile browsers can
    // suspend audio at any time (a call, the lock screen, switching apps), and
    // they only allow resume() from inside a fresh user gesture.
    function nudgeAudio(event) {
      configureAudioSession();
      const target = event.target;
      if (target instanceof Element && target.closest("[data-music-toggle]")) return;
      if (state.enabled && !state.running && !state.starting) {
        start();
      } else if (state.running && state.ctx && state.ctx.state === "suspended") {
        state.ctx.resume().catch(() => {});
      }
    }

    document.addEventListener("pointerdown", nudgeAudio, true);
    document.addEventListener("keydown", nudgeAudio, true);

    updateUI();
    return state;
  }

  function boot() {
    for (const button of document.querySelectorAll("[data-music-toggle]")) {
      attach(button);
    }
  }

  window.ChristmasMusic = { attach };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
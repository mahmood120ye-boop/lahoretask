import { getRequiredFieldError } from './i18n';

export const REQUIRED_FIELD_ERROR = 'This field is required';
export { getRequiredFieldError };

const ADMIN_SOUND_PREF_KEY = 'lahoretask_admin_sound_enabled';

let sharedAudioContext: AudioContext | null = null;
let orderAlarmAudioEl: HTMLAudioElement | null = null;
let orderTestAudioEl: HTMLAudioElement | null = null;
let workerAlertAudioEl: HTMLAudioElement | null = null;
let orderAlarmLoopUrl: string | null = null;
let orderTestUrl: string | null = null;
let workerAlertUrl: string | null = null;

let alarmActive = false;
let alarmFallbackTimer: number | null = null;
let audioUnlocked = false;
let adminAudioAuthorized = false;
const alarmListeners = new Set<(playing: boolean) => void>();

export function setAdminAudioAuthorized(authorized: boolean): void {
  adminAudioAuthorized = Boolean(authorized);
  if (!adminAudioAuthorized) {
    stopNewOrderAlarm();
  }
}

function notifyAlarmListeners(): void {
  alarmListeners.forEach((listener) => {
    try {
      listener(alarmActive);
    } catch {
      // Ignore listener errors
    }
  });
}

export function subscribeOrderAlarmState(listener: (playing: boolean) => void): () => void {
  alarmListeners.add(listener);
  listener(alarmActive);
  return () => {
    alarmListeners.delete(listener);
  };
}

export function isOrderAlarmPlaying(): boolean {
  return alarmActive;
}

export function isAdminSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(ADMIN_SOUND_PREF_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setAdminSoundEnabled(enabled: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ADMIN_SOUND_PREF_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage failures
    }
  }
  if (!enabled) {
    stopNewOrderAlarm();
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume().catch(() => undefined);
  }
  return sharedAudioContext;
}

/**
 * Generates a mono 16-bit PCM WAV Blob URL from a sample generator function.
 * Using HTMLAudioElement with a real WAV Blob ensures loud, reliable playback
 * on Mobile Chrome and keeps looping cleanly even when a tab is backgrounded.
 */
function buildWavBlobUrl(
  durationSeconds: number,
  renderSample: (t: number) => number,
  sampleRate = 44100
): string {
  const numSamples = Math.max(1, Math.floor(durationSeconds * sampleRate));
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const raw = renderSample(t);
    const clamped = Math.max(-0.98, Math.min(0.98, raw));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

function renderBellStrike(dt: number, baseFreq: number): number {
  if (dt < 0 || dt > 0.95) return 0;
  const attack = Math.min(1, dt / 0.004);
  const envMain = Math.exp(-dt * 5.2);
  const envHarm = Math.exp(-dt * 11.5);
  const fundamental = Math.sin(2 * Math.PI * baseFreq * dt) * envMain * 0.62;
  const octave = Math.sin(2 * Math.PI * (baseFreq * 2) * dt) * envHarm * 0.28;
  const shimmer = Math.sin(2 * Math.PI * (baseFreq * 3.01) * dt) * Math.exp(-dt * 16) * 0.14;
  return attack * (fundamental + octave + shimmer);
}

function renderDoubleTingSample(t: number): number {
  // Crisp, loud double bell: "TING!" (E6) then "TING!" (A6)
  const ting1 = renderBellStrike(t - 0.03, 1318.51);
  const ting2 = renderBellStrike(t - 0.34, 1760.0);
  return (ting1 + ting2) * 0.95;
}

function renderWorkerFanfareSample(t: number): number {
  // Distinct 3-note ascending alert chime for new worker applications (C5 -> E5 -> C6)
  const note1 =
    t >= 0.02 && t < 0.32
      ? Math.min(1, (t - 0.02) / 0.008) *
        Math.exp(-(t - 0.02) * 7.5) *
        (0.65 * Math.sin(2 * Math.PI * 523.25 * (t - 0.02)) +
          0.25 * Math.sin(2 * Math.PI * 1046.5 * (t - 0.02)))
      : 0;
  const note2 =
    t >= 0.22 && t < 0.6
      ? Math.min(1, (t - 0.22) / 0.008) *
        Math.exp(-(t - 0.22) * 7.0) *
        (0.65 * Math.sin(2 * Math.PI * 659.25 * (t - 0.22)) +
          0.25 * Math.sin(2 * Math.PI * 1318.5 * (t - 0.22)))
      : 0;
  const note3 =
    t >= 0.44 && t <= 1.25
      ? Math.min(1, (t - 0.44) / 0.008) *
        Math.exp(-(t - 0.44) * 4.5) *
        (0.7 * Math.sin(2 * Math.PI * 1046.5 * (t - 0.44)) +
          0.28 * Math.sin(2 * Math.PI * 1567.98 * (t - 0.44)))
      : 0;
  return (note1 + note2 + note3) * 0.92;
}

function ensureAudioElements(): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;

  if (!orderAlarmLoopUrl) {
    orderAlarmLoopUrl = buildWavBlobUrl(1.9, renderDoubleTingSample);
  }
  if (!orderTestUrl) {
    orderTestUrl = buildWavBlobUrl(1.15, renderDoubleTingSample);
  }
  if (!workerAlertUrl) {
    workerAlertUrl = buildWavBlobUrl(1.3, renderWorkerFanfareSample);
  }

  if (!orderAlarmAudioEl) {
    orderAlarmAudioEl = new Audio(orderAlarmLoopUrl);
    orderAlarmAudioEl.preload = 'auto';
    orderAlarmAudioEl.loop = true;
    orderAlarmAudioEl.volume = 1.0;
  }
  if (!orderTestAudioEl) {
    orderTestAudioEl = new Audio(orderTestUrl);
    orderTestAudioEl.preload = 'auto';
    orderTestAudioEl.loop = false;
    orderTestAudioEl.volume = 1.0;
  }
  if (!workerAlertAudioEl) {
    workerAlertAudioEl = new Audio(workerAlertUrl);
    workerAlertAudioEl.preload = 'auto';
    workerAlertAudioEl.loop = false;
    workerAlertAudioEl.volume = 1.0;
  }
}

function primeAudioElement(el: HTMLAudioElement | null): void {
  if (!el) return;
  try {
    const wasLoop = el.loop;
    const prevVolume = el.volume;
    el.loop = false;
    el.muted = true;
    el.volume = 0;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      void playPromise
        .then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
          el.volume = prevVolume;
          el.loop = wasLoop;
        })
        .catch(() => {
          el.muted = false;
          el.volume = prevVolume;
          el.loop = wasLoop;
        });
    } else {
      el.pause();
      el.currentTime = 0;
      el.muted = false;
      el.volume = prevVolume;
      el.loop = wasLoop;
    }
  } catch {
    // Ignore priming failures before user gesture
  }
}

/**
 * Call inside any click/touchstart/pointerdown handler in AdminDashboard
 * so Mobile Chrome keeps audio unlocked for incoming background orders.
 */
export function unlockAdminAudio(): boolean {
  if (typeof window === 'undefined' || !adminAudioAuthorized) return false;
  getAudioContext();
  ensureAudioElements();
  if (!audioUnlocked) {
    // Do not interrupt an actively ringing alarm
    if (!alarmActive) {
      primeAudioElement(orderAlarmAudioEl);
    }
    primeAudioElement(orderTestAudioEl);
    primeAudioElement(workerAlertAudioEl);
    audioUnlocked = true;
  }
  return audioUnlocked;
}

function playWebAudioDoubleTing(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const strike = (startOffset: number, freq: number) => {
    const start = ctx.currentTime + startOffset;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, start);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, start);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.65, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.65);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(start);
    osc2.start(start);
    osc1.stop(start + 0.68);
    osc2.stop(start + 0.68);
  };

  strike(0.02, 1318.51);
  strike(0.33, 1760.0);
}

function playWebAudioWorkerFanfare(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const notes = [
    { offset: 0.02, freq: 523.25 },
    { offset: 0.22, freq: 659.25 },
    { offset: 0.44, freq: 1046.5 },
  ];

  notes.forEach(({ offset, freq }) => {
    const start = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.5, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + 0.44);
  });
}

function triggerHapticPattern(pattern: number | number[]): void {
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      (!('userActivation' in navigator) || navigator.userActivation?.hasBeenActive)
    ) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration errors
  }
}

/**
 * Starts the loud repeating "Ting Ting" alarm for a new customer order.
 * Continues looping until stopNewOrderAlarm() is called (Order Opened / Seen).
 */
export function startNewOrderAlarm(orderSummary?: string): void {
  if (!adminAudioAuthorized || !isAdminSoundEnabled()) return;

  alarmActive = true;
  notifyAlarmListeners();
  triggerHapticPattern([320, 120, 320, 150, 420]);

  ensureAudioElements();

  try {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: orderSummary ? `NEW ORDER · ${orderSummary}` : 'NEW ORDER RECEIVED',
        artist: 'LahoreTask Admin',
        album: 'Urgent Booking Alert',
        artwork: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      });
      navigator.mediaSession.playbackState = 'playing';
    }
  } catch {
    // Ignore MediaSession errors on unsupported browsers
  }

  if (orderAlarmAudioEl) {
    try {
      orderAlarmAudioEl.muted = false;
      orderAlarmAudioEl.volume = 1.0;
      orderAlarmAudioEl.loop = true;
      orderAlarmAudioEl.currentTime = 0;
      const playPromise = orderAlarmAudioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Fallback to Web Audio if HTMLAudioElement playback is blocked
          playWebAudioDoubleTing();
        });
      }
    } catch {
      playWebAudioDoubleTing();
    }
  } else {
    playWebAudioDoubleTing();
  }

  // Keep a lightweight vibration/fallback watchdog while foregrounded in case HTMLAudioElement failed
  if (alarmFallbackTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(alarmFallbackTimer);
  }
  if (typeof window !== 'undefined') {
    alarmFallbackTimer = window.setInterval(() => {
      if (!alarmActive) return;
      triggerHapticPattern([240, 110, 240]);
      if (orderAlarmAudioEl && orderAlarmAudioEl.paused) {
        orderAlarmAudioEl.play().catch(() => {
          playWebAudioDoubleTing();
        });
      }
    }, 2200);
  }
}

export function stopNewOrderAlarm(): void {
  alarmActive = false;
  if (alarmFallbackTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(alarmFallbackTimer);
    alarmFallbackTimer = null;
  }
  if (orderAlarmAudioEl) {
    try {
      orderAlarmAudioEl.pause();
      orderAlarmAudioEl.currentTime = 0;
    } catch {
      // Ignore pause errors
    }
  }
  try {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
  } catch {
    // Ignore MediaSession errors
  }
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      (!('userActivation' in navigator) || navigator.userActivation?.hasBeenActive)
    ) {
      navigator.vibrate(0);
    }
  } catch {
    // Ignore
  }
  notifyAlarmListeners();
}

/**
 * Plays one loud "Ting Ting" order test sound and unlocks Mobile Chrome audio.
 */
export async function playTestOrderDing(): Promise<boolean> {
  if (!adminAudioAuthorized) return false;
  unlockAdminAudio();
  ensureAudioElements();
  triggerHapticPattern([200, 90, 220]);

  if (orderTestAudioEl) {
    try {
      orderTestAudioEl.muted = false;
      orderTestAudioEl.volume = 1.0;
      orderTestAudioEl.currentTime = 0;
      await orderTestAudioEl.play();
      return true;
    } catch {
      playWebAudioDoubleTing();
      return false;
    }
  }

  playWebAudioDoubleTing();
  return true;
}

/**
 * Plays a distinct loud 3-note fanfare when a new worker joins or applies.
 */
export async function playNewWorkerSound(): Promise<boolean> {
  if (!adminAudioAuthorized || !isAdminSoundEnabled()) return false;
  ensureAudioElements();
  triggerHapticPattern([140, 80, 140, 80, 260]);

  if (workerAlertAudioEl) {
    try {
      workerAlertAudioEl.muted = false;
      workerAlertAudioEl.volume = 1.0;
      workerAlertAudioEl.currentTime = 0;
      await workerAlertAudioEl.play();
      return true;
    } catch {
      playWebAudioWorkerFanfare();
      return false;
    }
  }

  playWebAudioWorkerFanfare();
  return true;
}

/**
 * Plays the new worker sound unconditionally for Admin Settings "Test Worker Sound".
 */
export async function playTestWorkerSound(): Promise<boolean> {
  if (!adminAudioAuthorized) return false;
  unlockAdminAudio();
  ensureAudioElements();
  triggerHapticPattern([140, 80, 140, 80, 260]);

  if (workerAlertAudioEl) {
    try {
      workerAlertAudioEl.muted = false;
      workerAlertAudioEl.volume = 1.0;
      workerAlertAudioEl.currentTime = 0;
      await workerAlertAudioEl.play();
      return true;
    } catch {
      playWebAudioWorkerFanfare();
      return false;
    }
  }

  playWebAudioWorkerFanfare();
  return true;
}

export function playErrorBeep(): void {
  triggerHapticPattern(120);

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // Ignore if audio playback is unavailable
  }
}

export function playPendingPaymentBeep(): void {
  if (!isAdminSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.linearRampToValueAtTime(0.22, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };
    playTone(880, 0, 0.12);
    playTone(1174.66, 0.14, 0.18);
  } catch {
    // Ignore if audio playback is blocked before user gesture
  }
}


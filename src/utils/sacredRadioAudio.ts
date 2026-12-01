import { RadioStation } from '../data/radioStations';

export type NatureAmbienceMode = 'off' | 'rain' | 'river';

export interface SpeechToggleResult {
  started: boolean;
  error?: string;
}

class SacredRadioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private synthGain: GainNode | null = null;
  private warmthFilter: BiquadFilterNode | null = null;
  private reverbSend: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeTimers: number[] = [];
  private natureNodes: AudioNode[] = [];
  private natureGain: GainNode | null = null;
  private externalAudio: HTMLAudioElement | null = null;
  private externalTimeoutTimer: number | null = null;

  private currentStation: RadioStation | null = null;
  private volume = 0.65;
  private muted = false;
  private duckedForSpeech = false;
  private playing = false;
  private usingExternalStream = false;
  private playSeq = 0;
  private ambienceMode: NatureAmbienceMode = 'off';
  private speechActive = false;
  private onStreamStatusChange?: (status: string | null) => void;

  public setStreamStatusListener(cb: (status: string | null) => void) {
    this.onStreamStatusChange = cb;
  }

  private getEffectiveGainValue(): number {
    if (this.muted) return 0;
    return this.duckedForSpeech ? this.volume * 0.36 : this.volume;
  }

  private syncLiveVolume() {
    const target = this.getEffectiveGainValue();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
    }
    if (this.externalAudio) {
      this.externalAudio.volume = target;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.getEffectiveGainValue();

      this.warmthFilter = this.ctx.createBiquadFilter();
      this.warmthFilter.type = 'lowpass';
      this.warmthFilter.frequency.value = 2350;
      this.warmthFilter.Q.value = 0.65;

      this.synthGain = this.ctx.createGain();
      this.synthGain.gain.value = 0;

      // Subtle stereo temple reverb / delay bus
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.26;

      const delayL = this.ctx.createDelay(1.0);
      delayL.delayTime.value = 0.31;
      const delayR = this.ctx.createDelay(1.0);
      delayR.delayTime.value = 0.47;

      const dampingL = this.ctx.createBiquadFilter();
      dampingL.type = 'lowpass';
      dampingL.frequency.value = 1400;

      const dampingR = this.ctx.createBiquadFilter();
      dampingR.type = 'lowpass';
      dampingR.frequency.value = 1250;

      const feedbackL = this.ctx.createGain();
      feedbackL.gain.value = 0.28;
      const feedbackR = this.ctx.createGain();
      feedbackR.gain.value = 0.26;

      this.reverbSend.connect(delayL);
      this.reverbSend.connect(delayR);

      delayL.connect(dampingL);
      dampingL.connect(feedbackL);
      feedbackL.connect(delayR);
      dampingL.connect(this.masterGain);

      delayR.connect(dampingR);
      dampingR.connect(feedbackR);
      feedbackR.connect(delayL);
      dampingR.connect(this.masterGain);

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.84;

      this.synthGain.connect(this.warmthFilter);
      this.warmthFilter.connect(this.masterGain);
      this.warmthFilter.connect(this.reverbSend);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private clearSynth() {
    for (const timer of this.activeTimers) {
      window.clearInterval(timer);
      window.clearTimeout(timer);
    }
    this.activeTimers = [];

    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
      } catch {
        // already stopped
      }
      try {
        node.disconnect();
      } catch {
        // ignore disconnect errors
      }
    }
    this.activeNodes = [];
  }

  private clearExternalAudio() {
    this.usingExternalStream = false;
    if (this.externalTimeoutTimer !== null) {
      window.clearTimeout(this.externalTimeoutTimer);
      this.externalTimeoutTimer = null;
    }
    if (this.externalAudio) {
      try {
        this.externalAudio.onplaying = null;
        this.externalAudio.onerror = null;
        this.externalAudio.onended = null;
        this.externalAudio.pause();
        this.externalAudio.removeAttribute('src');
        this.externalAudio.load();
      } catch {
        // ignore cleanup
      }
      this.externalAudio = null;
    }
  }

  private clearNatureLayer() {
    for (const node of this.natureNodes) {
      try {
        if ('stop' in node && typeof (node as AudioBufferSourceNode).stop === 'function') {
          (node as AudioBufferSourceNode).stop();
        }
      } catch {
        // already stopped
      }
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.natureNodes = [];
    if (this.natureGain) {
      try {
        this.natureGain.disconnect();
      } catch {
        // ignore
      }
      this.natureGain = null;
    }
  }

  private startNatureLayer() {
    this.clearNatureLayer();
    if (!this.playing || this.ambienceMode === 'off') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.036;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = this.ambienceMode === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = this.ambienceMode === 'rain' ? 1180 : 610;
    filter.Q.value = this.ambienceMode === 'rain' ? 0.55 : 0.85;

    const natureGain = ctx.createGain();
    natureGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    natureGain.gain.linearRampToValueAtTime(
      this.ambienceMode === 'rain' ? 0.3 : 0.25,
      ctx.currentTime + 1.1
    );

    noise.connect(filter);
    filter.connect(natureGain);
    natureGain.connect(this.masterGain);
    noise.start();

    this.natureGain = natureGain;
    this.natureNodes.push(noise, filter);
  }

  private playTuningBell(ctx: AudioContext, dest: AudioNode, baseHz: number) {
    const clampedBase = Math.max(85, Math.min(240, baseHz));
    this.scheduleNote(ctx, dest, clampedBase * 4, {
      duration: 2.1,
      peakGain: 0.075,
      attack: 0.02,
      type: 'sine',
      pan: -0.18,
    });
    this.scheduleNote(ctx, dest, clampedBase * 6, {
      duration: 1.5,
      peakGain: 0.032,
      attack: 0.015,
      type: 'sine',
      pan: 0.22,
    });
  }

  private scheduleNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    options: {
      duration: number;
      peakGain: number;
      attack?: number;
      type?: OscillatorType;
      pan?: number;
    }
  ) {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type || 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const attack = options.attack ?? 0.35;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(options.peakGain, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

    if (typeof ctx.createStereoPanner === 'function' && typeof options.pan === 'number') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, options.pan));
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(dest);
    } else {
      osc.connect(gain);
      gain.connect(dest);
    }

    osc.start(now);
    osc.stop(now + options.duration + 0.08);
  }

  private scheduleWarmDrum(ctx: AudioContext, dest: AudioNode, baseFreq = 92, gainLevel = 0.22) {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * 1.48, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.64, now + 0.24);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainLevel, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  private startSynthSoundscape(station: RadioStation) {
    this.usingExternalStream = false;
    this.clearSynth();
    const ctx = this.ensureContext();
    if (!ctx || !this.synthGain) return;

    const now = ctx.currentTime;
    this.synthGain.gain.cancelScheduledValues(now);
    this.synthGain.gain.setValueAtTime(0.001, now);
    this.synthGain.gain.linearRampToValueAtTime(0.46, now + 1.2);

    this.playTuningBell(ctx, this.synthGain, station.baseHz);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.12;
    lfoGain.gain.value = 0.042;
    lfo.connect(lfoGain);
    lfo.start(now);
    this.activeNodes.push(lfo, lfoGain);

    const droneVoices: { osc: OscillatorNode; ratio: number; isBinauralRight?: boolean }[] = [];

    station.chordRatios.slice(0, 3).forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      osc.type = station.soundProfile === 'organ' && idx === 1 ? 'triangle' : 'sine';
      const freq = station.baseHz * ratio;
      osc.frequency.setValueAtTime(freq, now);

      if (station.binauralBeatHz && idx === 0 && typeof ctx.createStereoPanner === 'function') {
        const oscRight = ctx.createOscillator();
        const rightGain = ctx.createGain();
        const panL = ctx.createStereoPanner();
        const panR = ctx.createStereoPanner();
        panL.pan.value = -0.65;
        panR.pan.value = 0.65;

        oscRight.type = 'sine';
        oscRight.frequency.setValueAtTime(freq + station.binauralBeatHz, now);

        voiceGain.gain.value = 0.15;
        rightGain.gain.value = 0.15;
        lfoGain.connect(voiceGain.gain);

        osc.connect(voiceGain);
        voiceGain.connect(panL);
        panL.connect(this.synthGain!);

        oscRight.connect(rightGain);
        rightGain.connect(panR);
        panR.connect(this.synthGain!);

        osc.start(now);
        oscRight.start(now);
        droneVoices.push({ osc, ratio });
        droneVoices.push({ osc: oscRight, ratio, isBinauralRight: true });
        this.activeNodes.push(osc, voiceGain, panL, oscRight, rightGain, panR);
        return;
      }

      voiceGain.gain.value = idx === 0 ? 0.17 : 0.085 / (idx + 0.5);
      lfoGain.connect(voiceGain.gain);
      osc.connect(voiceGain);
      voiceGain.connect(this.synthGain!);
      osc.start(now);
      droneVoices.push({ osc, ratio });
      this.activeNodes.push(osc, voiceGain);
    });

    // Gentle chord progression cycling so pads evolve musically
    const progressionShifts =
      station.soundProfile === 'solfeggio'
        ? [1, 1, 1.5, 1]
        : station.soundProfile === 'sufi' || station.soundProfile === 'niggun'
          ? [1, 1.125, 1.333, 1]
          : [1, 1.125, 0.889, 1];
    let chordStep = 0;
    const chordTimer = window.setInterval(() => {
      if (!this.ctx || !this.playing) return;
      chordStep = (chordStep + 1) % progressionShifts.length;
      const shift = progressionShifts[chordStep];
      const t = this.ctx.currentTime;
      droneVoices.forEach((voice) => {
        const nextFreq =
          station.baseHz * voice.ratio * shift +
          (voice.isBinauralRight && station.binauralBeatHz ? station.binauralBeatHz : 0);
        voice.osc.frequency.setTargetAtTime(nextFreq, t, 1.6);
      });
    }, 9500);
    this.activeTimers.push(chordTimer);

    let step = 0;
    const pentatonicMultipliers = [2, 2.5, 3, 3.75, 4, 3, 2.5];
    const niggunMultipliers = [2, 2.4, 2.667, 3, 2.4, 2];
    const sufiMultipliers = [2, 2.25, 2.667, 3, 2.667, 2.25];

    const triggerPulse = () => {
      if (!this.ctx || !this.synthGain || !this.playing) return;
      const c = this.ctx;
      const dest = this.synthGain;
      const harmonicShift = progressionShifts[chordStep];

      switch (station.soundProfile) {
        case 'mantra': {
          const mult = pentatonicMultipliers[step % pentatonicMultipliers.length];
          const root = station.baseHz * harmonicShift * mult;
          this.scheduleNote(c, dest, root, {
            duration: 3.9,
            peakGain: 0.115,
            attack: 0.08,
            type: 'sine',
            pan: step % 2 === 0 ? -0.28 : 0.28,
          });
          this.scheduleNote(c, dest, root * 2.756, {
            duration: 2.3,
            peakGain: 0.026,
            attack: 0.05,
            type: 'sine',
          });
          break;
        }
        case 'organ': {
          const ratios = [2, 2.5, 3];
          ratios.forEach((r, i) => {
            this.scheduleNote(c, dest, station.baseHz * harmonicShift * r, {
              duration: 4.3,
              peakGain: 0.048,
              attack: 0.95,
              type: i === 0 ? 'triangle' : 'sine',
              pan: (i - 1) * 0.34,
            });
          });
          break;
        }
        case 'atabaque': {
          // Authentic lively atabaque + agogô bell groove (Rum, Rumpi, Lê) when fallback synth runs
          const hits: [number, number, number][] = [
            [0, 82, 0.28],
            [240, 128, 0.19],
            [480, 96, 0.22],
            [720, 134, 0.17],
            [960, 86, 0.26],
            [1200, 118, 0.18],
          ];
          hits.forEach(([delayMs, drumHz, vol]) => {
            if (delayMs === 0) {
              this.scheduleWarmDrum(c, dest, drumHz, vol);
            } else {
              const timer = window.setTimeout(() => {
                if (this.playing && this.ctx && this.synthGain) {
                  this.scheduleWarmDrum(this.ctx, this.synthGain, drumHz, vol);
                }
              }, delayMs);
              this.activeTimers.push(timer);
            }
          });
          // Crisp metallic Agogô bell double-chime accent
          this.scheduleNote(c, dest, 698.46, {
            duration: 0.42,
            peakGain: 0.055,
            attack: 0.008,
            type: 'triangle',
            pan: 0.3,
          });
          const agogoTimer = window.setTimeout(() => {
            if (this.playing && this.ctx && this.synthGain) {
              this.scheduleNote(this.ctx, this.synthGain, 880, {
                duration: 0.36,
                peakGain: 0.048,
                attack: 0.008,
                type: 'triangle',
                pan: -0.25,
              });
            }
          }, 480);
          this.activeTimers.push(agogoTimer);
          break;
        }
        case 'piano': {
          const mult = pentatonicMultipliers[step % pentatonicMultipliers.length];
          this.scheduleNote(c, dest, station.baseHz * harmonicShift * mult, {
            duration: 3.2,
            peakGain: 0.095,
            attack: 0.035,
            type: 'sine',
            pan: ((step % 5) - 2) * 0.16,
          });
          this.scheduleNote(c, dest, station.baseHz * harmonicShift * mult * 1.5, {
            duration: 2.5,
            peakGain: 0.042,
            attack: 0.18,
            type: 'sine',
          });
          break;
        }
        case 'sufi': {
          const mult = sufiMultipliers[step % sufiMultipliers.length];
          this.scheduleNote(c, dest, station.baseHz * harmonicShift * mult, {
            duration: 3.0,
            peakGain: 0.085,
            attack: 0.46,
            type: 'triangle',
            pan: step % 2 === 0 ? -0.18 : 0.18,
          });
          this.scheduleWarmDrum(c, dest, 96, 0.13);
          break;
        }
        case 'niggun': {
          const mult = niggunMultipliers[step % niggunMultipliers.length];
          this.scheduleNote(c, dest, station.baseHz * harmonicShift * mult, {
            duration: 2.9,
            peakGain: 0.09,
            attack: 0.25,
            type: 'sine',
          });
          break;
        }
        case 'flute': {
          const mult = pentatonicMultipliers[step % pentatonicMultipliers.length];
          this.scheduleNote(c, dest, station.baseHz * harmonicShift * mult * 1.5, {
            duration: 2.7,
            peakGain: 0.075,
            attack: 0.42,
            type: 'triangle',
            pan: step % 2 === 0 ? -0.22 : 0.22,
          });
          this.scheduleWarmDrum(c, dest, 76, 0.21);
          break;
        }
        case 'solfeggio':
        default: {
          const mult = step % 2 === 0 ? 4 : 2;
          this.scheduleNote(c, dest, station.baseHz * mult, {
            duration: 4.1,
            peakGain: 0.08,
            attack: 0.12,
            type: 'sine',
            pan: step % 2 === 0 ? -0.35 : 0.35,
          });
          break;
        }
      }
      step += 1;
    };

    triggerPulse();
    const interval = window.setInterval(triggerPulse, station.pulseIntervalMs);
    this.activeTimers.push(interval);
  }

  public async playStation(station: RadioStation) {
    const seq = ++this.playSeq;
    this.currentStation = station;
    this.playing = true;
    this.stopSpeech();
    this.clearExternalAudio();
    this.clearSynth();

    this.ensureContext();
    this.startNatureLayer();

    const candidateStreams = [station.streamUrl, station.fallbackStreamUrl].filter(
      (u): u is string => Boolean(u && u.startsWith('https://'))
    );

    if (candidateStreams.length > 0) {
      let attemptIndex = 0;

      const tryStreamAt = async (index: number) => {
        if (seq !== this.playSeq || !this.playing || this.currentStation?.id !== station.id) {
          return;
        }

        const targetUrl = candidateStreams[index];
        this.clearExternalAudio();
        this.onStreamStatusChange?.(
          index === 0
            ? 'Conectando rádio ao vivo...'
            : 'Conectando transmissão alternativa ao vivo...'
        );

        const audio = new Audio(targetUrl);
        audio.volume = this.getEffectiveGainValue();
        audio.preload = 'auto';
        this.externalAudio = audio;

        let settled = false;
        let hasPlayed = false;
        const advanceOrFallback = (reason: string, allowAfterStart = false) => {
          if (
            (!allowAfterStart && settled) ||
            seq !== this.playSeq ||
            !this.playing ||
            this.currentStation?.id !== station.id
          ) {
            return;
          }
          settled = true;
          this.clearExternalAudio();
          if (attemptIndex + 1 < candidateStreams.length) {
            attemptIndex += 1;
            void tryStreamAt(attemptIndex);
            return;
          }
          this.onStreamStatusChange?.(reason);
          this.startSynthSoundscape(station);
        };

        this.externalTimeoutTimer = window.setTimeout(() => {
          advanceOrFallback('Rádio externa sem resposta — modo contínuo ativado');
        }, 12000);

        audio.onplaying = () => {
          if (seq === this.playSeq && this.playing && this.currentStation?.id === station.id) {
            settled = true;
            hasPlayed = true;
            if (this.externalTimeoutTimer !== null) {
              window.clearTimeout(this.externalTimeoutTimer);
              this.externalTimeoutTimer = null;
            }
            this.usingExternalStream = true;
            this.onStreamStatusChange?.('Rádio ao vivo conectada');
          }
        };

        audio.onerror = () => {
          advanceOrFallback(
            hasPlayed
              ? 'Transmissão ao vivo oscilou — modo contínuo ativado'
              : 'Rádio externa indisponível — modo contínuo ativado',
            hasPlayed
          );
        };

        audio.onended = () => {
          if (hasPlayed) {
            advanceOrFallback('Transmissão ao vivo encerrada — modo contínuo ativado', true);
          }
        };

        try {
          await audio.play();
          if (seq !== this.playSeq || !this.playing) {
            audio.pause();
          }
        } catch {
          advanceOrFallback('Modo contínuo do santuário ativado');
        }
      };

      void tryStreamAt(0);
      return;
    }

    this.onStreamStatusChange?.('Som contínuo do Santuário');
    this.startSynthSoundscape(station);
  }

  public pause() {
    this.playSeq += 1;
    this.playing = false;
    this.stopSpeech();
    this.clearExternalAudio();
    this.clearSynth();
    this.clearNatureLayer();
    this.onStreamStatusChange?.(null);
  }

  public setVolume(nextVol: number) {
    this.volume = Math.max(0, Math.min(1, nextVol));
    this.syncLiveVolume();
  }

  public setMuted(nextMuted: boolean) {
    this.muted = nextMuted;
    this.syncLiveVolume();
  }

  public setNatureAmbience(mode: NatureAmbienceMode) {
    this.ambienceMode = mode;
    if (this.playing) {
      this.startNatureLayer();
    } else {
      this.clearNatureLayer();
    }
  }

  public getSpectrumBars(barCount = 18): number[] {
    if (!this.playing) {
      return Array.from({ length: barCount }, () => 0.14);
    }
    if (this.usingExternalStream && this.externalAudio && !this.externalAudio.paused) {
      const now = Date.now() / 240;
      return Array.from({ length: barCount }, (_, i) => {
        const wave = 0.45 + 0.35 * Math.sin(now + i * 0.65) + 0.18 * Math.cos(now * 1.4 - i);
        return Math.max(0.18, Math.min(0.95, wave));
      });
    }
    if (!this.analyser) {
      return Array.from({ length: barCount }, () => 0.28);
    }
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    const bars: number[] = [];
    for (let i = 0; i < barCount; i++) {
      const idx = Math.min(data.length - 1, Math.floor((i / barCount) * Math.min(data.length, 24)));
      const normalized = data[idx] / 255;
      bars.push(Math.max(0.16, Math.min(1, normalized * 1.45)));
    }
    return bars;
  }

  public toggleSpeechRecitation(text: string, onEnd: () => void): SpeechToggleResult {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd();
      return {
        started: false,
        error: 'Seu navegador não possui leitor de voz integrado para narrar esta oração.',
      };
    }
    if (this.speechActive) {
      this.stopSpeech();
      onEnd();
      return { started: false };
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'pt-BR';
      const voices = window.speechSynthesis.getVoices?.() || [];
      const ptVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('pt-br')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
      if (ptVoice) {
        utterance.voice = ptVoice;
      }
      utterance.rate = 0.88;
      utterance.pitch = 0.98;
      utterance.volume = Math.max(0.35, Math.min(1, this.volume));
      utterance.onend = () => {
        this.speechActive = false;
        this.duckedForSpeech = false;
        this.syncLiveVolume();
        onEnd();
      };
      utterance.onerror = () => {
        this.speechActive = false;
        this.duckedForSpeech = false;
        this.syncLiveVolume();
        onEnd();
      };
      this.speechActive = true;
      this.duckedForSpeech = true;
      this.syncLiveVolume();
      window.speechSynthesis.speak(utterance);
      return { started: true };
    } catch {
      this.speechActive = false;
      this.duckedForSpeech = false;
      this.syncLiveVolume();
      onEnd();
      return {
        started: false,
        error: 'Não foi possível iniciar a leitura em voz alta neste navegador.',
      };
    }
  }

  public stopSpeech() {
    this.speechActive = false;
    if (this.duckedForSpeech) {
      this.duckedForSpeech = false;
      this.syncLiveVolume();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }
}

export const sacredRadioAudio = new SacredRadioAudioEngine();

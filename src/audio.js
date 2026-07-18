// Звук стадиона на Web Audio: постоянный шум трибун, зависящий от
// «накала» матча, рёв на голах, свисток судьи и удары по мячу.
// Всё синтезируется на лету — внешних файлов нет.

export class StadiumAudio {
  constructor() {
    this.ctx = null;
  }

  // Вызывать по первому пользовательскому жесту (правила автоплея)
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    if (this.ctx.state === 'suspended') this.ctx.resume();

    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);

    // общий буфер белого шума на 2 секунды
    const sr = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, sr * 2, sr);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // низкий гул трибун
    this.crowd = this._loopNoise('lowpass', 600, 0.5, 0.14);
    // «голоса» — верхний слой, растёт с накалом
    this.voices = this._loopNoise('bandpass', 1800, 0.6, 0.02);
  }

  _loopNoise(type, freq, q, gain) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start();
    return { src, filter, g };
  }

  // excitement: 0..1 — вызывается каждый кадр
  update(excitement) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.crowd.g.gain.setTargetAtTime(0.10 + excitement * 0.22, t, 0.4);
    this.voices.g.gain.setTargetAtTime(0.01 + excitement * 0.14, t, 0.4);
    this.voices.filter.frequency.setTargetAtTime(1200 + excitement * 1400, t, 0.5);
  }

  // Рёв трибун на гол: волна шума + низкий «горн»
  goalRoar() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(700, t);
    filter.frequency.linearRampToValueAtTime(1500, t + 0.5);
    filter.frequency.linearRampToValueAtTime(900, t + 3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t);
    src.stop(t + 3.4);

    for (const det of [0, -6]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 233;
      osc.detune.value = det;
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.0001, t + 0.4);
      og.gain.exponentialRampToValueAtTime(0.06, t + 0.6);
      og.gain.setValueAtTime(0.06, t + 1.6);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      osc.connect(og); og.connect(this.master);
      osc.start(t + 0.4);
      osc.stop(t + 2.3);
    }
  }

  // Короткая волна одобрения (сейв, штанга)
  cheer() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1000;
    filter.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t);
    src.stop(t + 1.3);
  }

  // Свисток судьи; times=3 — финальный
  whistle(times = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < times; i++) {
      const t0 = t + i * 0.55;
      const dur = i === times - 1 && times > 1 ? 0.9 : 0.35;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(2350, t0);
      osc.frequency.linearRampToValueAtTime(2250, t0 + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.02);
      g.gain.setValueAtTime(0.09, t0 + dur - 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      // тремоло — «горошина» свистка
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 38;
      const lg = this.ctx.createGain();
      lg.gain.value = 0.05;
      lfo.connect(lg);
      lg.connect(g.gain);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
      lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    }
  }

  // Глухой удар по мячу
  thump() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(85, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.12);
  }
}

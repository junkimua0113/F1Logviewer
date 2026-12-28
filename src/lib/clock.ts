/** 再生時計。描画側は now() を毎フレーム読むだけでよく、Reactの再描画に依存しない。 */
export class PlaybackClock {
  min = 0;
  max = 0;
  playing = false;
  speed = 1;
  /** データ待ちで一時的に止めている */
  held = false;
  /** ライブ追従中は「現在時刻 - 遅延」を返す */
  live = false;
  private base = 0;
  private anchor = 0;

  setRange(min: number, max: number) {
    this.min = min;
    this.max = max;
  }

  now(): number {
    if (this.live) return Date.now() - LIVE_DELAY_MS;
    if (!this.playing || this.held) return this.base;
    return Math.min(this.max, this.base + (performance.now() - this.anchor) * this.speed);
  }

  private rebase(t = this.now()) {
    this.base = t;
    this.anchor = performance.now();
  }

  seek(t: number) {
    this.live = false;
    this.rebase(Math.max(this.min, Math.min(this.max, t)));
  }

  /** ライブの最新位置に追従する */
  goLive() {
    this.held = false;
    this.live = true;
  }

  play() {
    if (this.now() >= this.max) this.seek(this.min);
    this.rebase();
    this.playing = true;
  }

  pause() {
    this.rebase();
    this.live = false;
    this.playing = false;
  }

  setSpeed(speed: number) {
    this.rebase();
    this.speed = speed;
  }

  hold(held: boolean) {
    if (held === this.held) return;
    this.rebase();
    this.held = held;
  }
}

export const LIVE_DELAY_MS = 8000;

/**
 * The film strip in the landing page's hero: one clip cut into upright panels,
 * one per person. It opens with everyone paused somewhere else in the film, and
 * pressing play brings them all to your moment.
 *
 * This runs outside React. One <video> is the clock; each panel is a canvas
 * showing its slice of the frame. Someone who is behind or ahead is drawn from
 * a sheet of small frames instead, since the video can only be in one place. If
 * the video cannot be played at all, the sheet keeps the time as well.
 */

export interface StripViewer {
  id: string;
  name: string;
  avatar: string;
  /** Where in the clip they are paused before anyone presses play, in seconds */
  at: number;
}

export interface StripLayout {
  viewers: StripViewer[];
  /** Index of the person holding the remote. The others follow them. */
  host: number;
  /** The part of the film's width the strip shows, as fractions of it */
  left: number;
  width: number;
  /** How far a panel sits out of line for each second it is out of step, px */
  travel: number;
}

/** Frames on the sheet are evenly spaced over the clip, left to right, top down. */
export const SHEET = { columns: 8, rows: 8, seconds: 12.68 } as const;

const FRAMES = SHEET.columns * SHEET.rows;
const LAST_MOMENT = SHEET.seconds - 0.05;
const MAX_SHIFT_PX = 40;

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/** How far down (behind) or up (ahead) a panel sits, in px. */
export const shiftFor = (offset: number, travel: number): number =>
  Math.round(clamp(-offset * travel, -MAX_SHIFT_PX, MAX_SHIFT_PX) * 10) / 10;

/** "3 sec behind", or nothing once they are as good as in step. */
export const describeOffset = (offset: number): string => {
  const seconds = Math.round(Math.abs(offset));
  if (seconds === 0) return "";
  return `${seconds} sec ${offset < 0 ? "behind" : "ahead"}`;
};

/** Moves a spring that pulls an offset back to zero on by `dt` seconds. */
export function settle(
  offset: number,
  velocity: number,
  dt: number,
): [offset: number, velocity: number] {
  const STIFFNESS = 36;
  const DAMPING = 8.6;
  // Small fixed steps, so a dropped frame cannot make it overshoot
  const steps = Math.max(1, Math.ceil(dt * 120));
  const h = dt / steps;
  let x = offset;
  let v = velocity;
  for (let i = 0; i < steps; i++) {
    v += (-STIFFNESS * x - DAMPING * v) * h;
    x += v * h;
  }
  return Math.abs(x) < 0.02 && Math.abs(v) < 0.05 ? [0, 0] : [x, v];
}

/** Column and row of the sheet frame nearest a time in the clip. */
export function sheetCell(time: number): { column: number; row: number } {
  const frame = clamp(
    Math.floor((time / SHEET.seconds) * FRAMES),
    0,
    FRAMES - 1,
  );
  return {
    column: frame % SHEET.columns,
    row: Math.floor(frame / SHEET.columns),
  };
}

/**
 * The slice of the frame one panel looks through, as fractions of its width.
 * The picture carries on behind the gaps, as it would behind a window's bars,
 * so it lines up across all of them.
 */
export function sliceFor(
  index: number,
  count: number,
  stripWidth: number,
  gap: number,
  layout: Pick<StripLayout, "left" | "width">,
): { left: number; width: number } {
  const panel = (stripWidth - gap * (count - 1)) / count;
  const perPx = layout.width / stripWidth;
  return {
    left: layout.left + index * (panel + gap) * perPx,
    width: panel * perPx,
  };
}

interface Panel {
  figure: HTMLElement;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
  /** Says how far out of step they are. The host has none. */
  note: HTMLElement | null;
  /** Their face above the timeline; the host is the playhead itself */
  marker: HTMLElement | null;
  /** Seconds from the host's moment: negative is behind */
  offset: number;
  velocity: number;
  /** Seconds until word of the last press reaches them */
  delay: number;
  /** 0 while drawing from the sheet, 1 once fully on the video */
  live: number;
  text: string;
}

interface StripEngineOptions {
  /** Holds the canvases and the elements marked data-part and data-marker */
  root: HTMLElement;
  layout: StripLayout;
  sheetUrl: string;
  reducedMotion: boolean;
  onPlayingChange: (playing: boolean) => void;
  /** Pressed, but the film has not come through yet */
  onWaitingChange: (waiting: boolean) => void;
  /** Whether everyone is at the host's moment */
  onInStepChange: (inStep: boolean) => void;
}

const part = <T extends HTMLElement>(root: HTMLElement, name: string) =>
  root.querySelector<T>(`[data-part="${name}"]`)!;

/** Width of the range input's own (invisible) thumb; the CSS matches it. */
const THUMB_PX = 16;
/** Room each face takes above the timeline once they have gathered */
const MARKER_PX = 22;
/** The clip loops with a short dip to black at the join */
const CUT_SECONDS = 0.3;
/** How long a panel takes to fade from the sheet to the video */
const GO_LIVE_SECONDS = 0.16;
/** A seek empties the video for a moment; longer than this is worth a spinner */
const PATIENCE_SECONDS = 0.5;

export class StripEngine {
  private readonly options: StripEngineOptions;
  private readonly panels: Panel[];
  private readonly video: HTMLVideoElement;
  private readonly range: HTMLInputElement;
  private readonly cover: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly sheet = new Image();
  private readonly observers: { disconnect(): void }[] = [];
  private readonly abort = new AbortController();

  /** The host's moment */
  private time: number;
  private started = false;
  private wantsToPlay = false;
  private onScreen = true;
  private waiting = false;
  /** How long the video has had nothing to play, in seconds */
  private starvedFor = 0;
  private inStep = false;
  /** Where the video still has to go once it finishes its current seek */
  private pendingSeek: number | null = null;

  private frame = 0;
  private lastTick = 0;
  private second = -1;
  /** The video has a picture the canvases have not drawn yet */
  private freshFrame = true;
  private stripWidth = 0;
  private gap = 0;
  private trackWidth = 1;

  constructor(options: StripEngineOptions) {
    this.options = options;
    const { root, layout } = options;
    const host = layout.viewers[layout.host];
    this.time = host.at;
    this.video = part<HTMLVideoElement>(root, "video");
    this.range = part<HTMLInputElement>(root, "range");
    this.cover = part(root, "cover");
    this.knob = part(root, "knob");

    const canvases = root.querySelectorAll("canvas");
    this.panels = layout.viewers.map((viewer, i) => {
      const figure = canvases[i].closest("figure")!;
      return {
        figure,
        canvas: canvases[i],
        context: canvases[i].getContext("2d", { alpha: false }),
        note: figure.querySelector<HTMLElement>("[data-part=note]"),
        marker: root.querySelector<HTMLElement>(`[data-marker=${viewer.id}]`),
        offset: viewer.at - host.at,
        velocity: 0,
        delay: 0,
        live: 0,
        text: "",
      };
    });

    const { signal } = this.abort;
    this.video.addEventListener("seeked", () => this.onSeeked(), { signal });
    this.video.addEventListener("canplay", () => this.wake(), { signal });

    const resize = new ResizeObserver(() => this.measure());
    resize.observe(this.panels[0].canvas);
    const visible = new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
      this.syncVideo();
    });
    visible.observe(root);
    this.observers.push(resize, visible);
    this.watchFrames();
    this.measure();
  }

  /** Fetches the clip and the sheet, so the first press of play is immediate. */
  load(): void {
    if (this.sheet.src) return;
    this.sheet.fetchPriority = "low";
    this.sheet.src = this.options.sheetUrl;
    // A sheet that will not load is no loss: the panels wait for the video
    const wake = () => this.wake();
    this.sheet.decode().then(wake, wake);
    this.video.preload = "auto";
    this.video.load();
  }

  toggle(): void {
    if (this.wantsToPlay) this.pause();
    else this.play();
  }

  play(): void {
    this.load();
    this.wantsToPlay = true;
    if (!this.started) {
      this.started = true;
      this.seekVideo(this.time);
    }
    this.summon();
    this.options.onPlayingChange(true);
    this.syncVideo();
  }

  pause(): void {
    this.wantsToPlay = false;
    this.options.onPlayingChange(false);
    this.syncVideo();
  }

  /** Moves the host. The others stay where they were for a moment, then follow. */
  seek(time: number): void {
    this.load();
    this.started = true;
    const to = clamp(time, 0, LAST_MOMENT);
    for (const [i, panel] of this.panels.entries()) {
      if (i !== this.options.layout.host) panel.offset += this.time - to;
      panel.live = 0;
    }
    this.time = to;
    this.summon();
    this.seekVideo(to);
    this.wake();
  }

  /** Moves the host by a few seconds, for the arrow keys. */
  nudge(seconds: number): void {
    this.seek(this.time + seconds);
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.abort.abort();
    for (const observer of this.observers) observer.disconnect();
    this.video.pause();
  }

  // ── Playback ────────────────────────────────────────────────────────────

  /** Word travels outwards from the host, reaching the nearest people first. */
  private summon(): void {
    const { layout, reducedMotion } = this.options;
    for (const [i, panel] of this.panels.entries()) {
      if (reducedMotion) {
        panel.offset = 0;
      } else if (panel.offset !== 0 && panel.velocity === 0) {
        panel.delay = 0.05 + 0.07 * Math.abs(i - layout.host);
      }
    }
    this.wake();
  }

  private seekVideo(time: number): void {
    if (this.video.seeking) this.pendingSeek = time;
    else this.video.currentTime = time;
  }

  private onSeeked(): void {
    if (this.pendingSeek !== null) {
      this.video.currentTime = this.pendingSeek;
      this.pendingSeek = null;
    }
    this.freshFrame = true;
    this.wake();
  }

  /** Plays only while wanted and on screen; scrolled away, it just waits. */
  private syncVideo(): void {
    if (this.wantsToPlay && this.onScreen) {
      this.video.play().catch((err: unknown) => {
        // Cut short by our own pause(), which is not a refusal to play
        if (err instanceof DOMException && err.name === "AbortError") return;
        // The sheet takes over from a clip that will not play
        if (this.clipFailed()) this.wake();
        else this.pause();
      });
    } else {
      this.video.pause();
    }
    this.wake();
  }

  /** Redraws follow the film's 24 frames a second, not the screen's 60 or 120. */
  private watchFrames(): void {
    if (!("requestVideoFrameCallback" in this.video)) return;
    this.video.requestVideoFrameCallback(() => {
      if (this.abort.signal.aborted) return;
      this.freshFrame = true;
      this.watchFrames();
    });
  }

  private sheetReady(): boolean {
    return this.sheet.complete && this.sheet.naturalWidth > 0;
  }

  /** The browser plays neither encoding, or lost the connection on the way. */
  private clipFailed(): boolean {
    return (
      this.video.error !== null ||
      this.video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE
    );
  }

  /** Whether the video is showing the host's moment. */
  private videoReady(): boolean {
    return (
      this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      !this.video.seeking &&
      this.pendingSeek === null &&
      Math.abs(this.video.currentTime - this.time) < 0.12
    );
  }

  // ── Every frame ─────────────────────────────────────────────────────────

  private wake(): void {
    if (this.frame) return;
    this.lastTick = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const dt = clamp((now - this.lastTick) / 1000, 0, 0.05);
    this.lastTick = now;

    const { video, started } = this;
    const running = this.wantsToPlay && this.onScreen;
    const clipFailed = this.clipFailed();
    if (running && clipFailed && this.sheet.complete && !this.sheetReady()) {
      // Neither came through, so there is nothing to play
      this.pause();
      return;
    }
    const onSheetAlone = running && clipFailed && this.sheetReady();
    if (onSheetAlone) {
      this.time = (this.time + dt) % LAST_MOMENT;
    } else if (
      !video.paused &&
      !video.seeking &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      this.pendingSeek === null
    ) {
      this.time = video.currentTime;
    }

    // Nothing to draw them moving with until one of the two has loaded
    const videoReady = this.videoReady();
    const canMove = started && (videoReady || this.sheetReady());
    const starved =
      running &&
      !clipFailed &&
      video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
    this.starvedFor = starved ? this.starvedFor + dt : 0;
    this.setWaiting(running && this.starvedFor > PATIENCE_SECONDS);

    let moving = false;
    for (const [i, panel] of this.panels.entries()) {
      if (canMove && panel.offset !== 0) {
        if (panel.delay > 0) panel.delay -= dt;
        else {
          [panel.offset, panel.velocity] = settle(
            panel.offset,
            panel.velocity,
            dt,
          );
        }
        moving = true;
      }
      const goesLive = videoReady && Math.abs(panel.offset) < 0.08;
      if (!goesLive) panel.live = 0;
      else if (panel.live < 1) {
        panel.live = Math.min(1, panel.live + dt / GO_LIVE_SECONDS);
        moving = true;
      }
      this.place(panel);
      if (canMove) this.draw(panel, i);
    }
    if (canMove) this.freshFrame = false;
    this.placeHost();
    this.setInStep(canMove && this.panels.every((p) => p.offset === 0));

    if (moving || onSheetAlone || !video.paused) {
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  private setWaiting(waiting: boolean): void {
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    this.options.onWaitingChange(waiting);
  }

  private setInStep(inStep: boolean): void {
    if (inStep === this.inStep) return;
    this.inStep = inStep;
    this.options.onInStepChange(inStep);
  }

  private place(panel: Panel): void {
    const { travel } = this.options.layout;
    panel.figure.style.transform = `translate3d(0, ${shiftFor(panel.offset, travel)}px, 0)`;

    const text = describeOffset(panel.offset);
    if (panel.note && text !== panel.text) {
      panel.text = text;
      // The last words stay in place while they fade out
      if (text) panel.note.textContent = text;
      panel.note.toggleAttribute("data-quiet", !text);
    }

    if (panel.marker) {
      // Gathered, they sit side by side around the playhead, not in one heap
      const others = this.panels.filter((p) => p.marker);
      const seat = others.indexOf(panel) - (others.length - 1) / 2;
      const together = 1 - Math.min(1, Math.abs(panel.offset) / 0.8);
      const x =
        this.trackX(this.time + panel.offset) + seat * MARKER_PX * together;
      const edge = MARKER_PX / 2;
      panel.marker.style.transform = `translate3d(${clamp(x, edge, this.trackWidth - edge).toFixed(1)}px, 0, 0)`;
    }
  }

  private placeHost(): void {
    const x = this.trackX(this.time).toFixed(1);
    this.knob.style.transform = `translate3d(${x}px, 0, 0)`;
    this.cover.style.transform = `translate3d(${x}px, 0, 0)`;
    // The input itself is invisible. It is what screen readers follow, and once
    // a second is as often as they should have to.
    const second = Math.floor(this.time);
    if (second === this.second) return;
    this.second = second;
    this.range.value = this.time.toFixed(2);
    this.range.setAttribute(
      "aria-valuetext",
      `${second} of ${Math.floor(SHEET.seconds)} seconds`,
    );
  }

  /** A range's thumb stops inside the ends of its track, so everything does. */
  private trackX(time: number): number {
    const share = clamp(time / SHEET.seconds, 0, 1);
    return THUMB_PX / 2 + share * (this.trackWidth - THUMB_PX);
  }

  private measure(): void {
    const first = this.panels[0].canvas.getBoundingClientRect();
    if (!first.width) return;
    const last = this.panels.at(-1)!.canvas.getBoundingClientRect();
    const count = this.panels.length;
    this.stripWidth = last.right - first.left;
    this.gap = (this.stripWidth - first.width * count) / (count - 1);
    this.trackWidth = this.range.clientWidth || 1;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    for (const { canvas } of this.panels) {
      canvas.width = Math.round(first.width * scale);
      canvas.height = Math.round(first.height * scale);
    }
    this.freshFrame = true;
    this.wake();
  }

  private draw(panel: Panel, index: number): void {
    const { context: ctx, canvas } = panel;
    const { video, sheet } = this;
    if (!ctx || !this.stripWidth) return;
    const settled = panel.live === 1;
    const redrawsWithFilm = "requestVideoFrameCallback" in video;
    if (settled && redrawsWithFilm && !this.freshFrame) return;

    const slice = sliceFor(
      index,
      this.panels.length,
      this.stripWidth,
      this.gap,
      this.options.layout,
    );
    // The picture is fitted to the strip's width and hangs from the top
    const paint = (
      source: CanvasImageSource,
      x: number,
      y: number,
      width: number,
      alpha: number,
    ) => {
      const sw = slice.width * width;
      const sh = (sw * canvas.height) / canvas.width;
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        source,
        x + slice.left * width,
        y,
        sw,
        sh,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    };

    const time = clamp(this.time + panel.offset, 0, LAST_MOMENT);
    const hasSheet = this.sheetReady();
    if (!settled && hasSheet) {
      const cellWidth = sheet.naturalWidth / SHEET.columns;
      const cellHeight = sheet.naturalHeight / SHEET.rows;
      const { column, row } = sheetCell(time);
      paint(sheet, column * cellWidth, row * cellHeight, cellWidth, 1);
    }
    if (panel.live > 0) {
      paint(video, 0, 0, video.videoWidth, hasSheet ? panel.live : 1);
    } else if (!hasSheet) {
      return;
    }

    const cut = Math.min(
      time / CUT_SECONDS,
      (SHEET.seconds - time) / CUT_SECONDS,
    );
    if (cut < 1) {
      ctx.globalAlpha = 1 - Math.max(0, cut);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.globalAlpha = 1;
    canvas.dataset.on = "";
  }
}

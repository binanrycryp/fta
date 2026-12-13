/**
 * Pixel-art aquarium simulation: schooling fish, rising bubbles, swaying
 * seaweed and caustic light bands, drawn into a 2D canvas at integer pixel
 * steps so the sprites stay crisp.
 *
 * Behaviour hooks used by the prompt box:
 *   - setPointer()  → fish scatter away from the cursor
 *   - attractCaret() → fish crowd around the text caret while typing
 *   - dartInto()    → fish swim into the box when a prompt is sent
 */

export interface Palette {
  body: string;
  belly: string;
  fin: string;
  eye: string;
  stripe?: string;
}

const PALETTES: Palette[] = [
  { body: '#ff4ddb', belly: '#ffb8f2', fin: '#cc00a4', eye: '#1a0016', stripe: '#ffe3fa' },
  { body: '#5ff0ff', belly: '#c2fbff', fin: '#20b6c9', eye: '#001a1d', stripe: '#e6feff' },
  { body: '#a06bff', belly: '#dcc9ff', fin: '#7440d4', eye: '#0d0618' },
  { body: '#ffd23f', belly: '#fff0ab', fin: '#d4a400', eye: '#1c1608' },
  { body: '#00f5b0', belly: '#9dffe0', fin: '#00b57f', eye: '#00170f' },
];

// 11 x 6 pixel body. '1' = body, '2' = belly.
const SPRITE = [
  '...11111...',
  '.111111111.',
  '11111111111',
  '11111111111',
  '.111111111.',
  '...11111...',
];

type SpriteRow = string[];

const SPRITE_ROWS: SpriteRow[] = SPRITE.map((row) => row.split(''));

interface Fish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  px: number;
  lane: number;
  phase: number;
  palette: Palette;
  alpha: number;
  depth: number;
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  phase: number;
}

interface Weed {
  x: number;
  h: number;
  phase: number;
  width: number;
  hue: string;
}

interface Grain {
  x: number;
  y: number;
  w: number;
  h: number;
  c: string;
}

const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class Aquarium {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private fish: Fish[] = [];
  private bubbles: Bubble[] = [];
  private weeds: Weed[] = [];
  private grains: Grain[] = [];
  private raf = 0;
  private last = 0;
  private started = false;
  private pointer = { x: 0, y: 0, inside: false };
  private caret = { x: 0, y: 0, until: 0 };
  private dart = { x: 0, y: 0, until: 0, at: 0 };
  private reduced = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('canvas 2d unavailable');
    this.ctx = ctx;
  }

  resize(width: number, height: number, dpr: number) {
    if (width <= 0 || height <= 0) return;
    const first = this.width === 0;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    if (first || this.fish.length === 0) this.populateFish();
    this.populateScenery();
    if (!this.started) this.renderStatic();
  }

  setPointer(x: number, y: number, inside: boolean) {
    this.pointer = { x, y, inside };
  }

  attractCaret(x: number, y: number, ms = 2200) {
    this.caret = { x, y, until: performance.now() + ms };
  }

  dartInto(x: number, y: number, ms = 1150) {
    const now = performance.now();
    this.dart = { x, y, until: now + ms, at: now };
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.reduced) {
      this.renderStatic();
      return;
    }
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      this.tick(now);
      this.draw(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.started = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  destroy() {
    this.stop();
    this.fish = [];
  }

  private populateFish() {
    const rand = rng(20261213);
    const { width, height } = this;
    const bodyHeight = Math.max(60, height - 74);
    const count = clamp(Math.round(width / 34), 13, 30);
    const fish: Fish[] = [];
    for (let i = 0; i < count; i += 1) {
      const depth = i % 3;
      const px = depth === 0 ? 2 : depth === 1 ? 2.5 : 3;
      const lane = 34 + rand() * (bodyHeight - 40);
      fish.push({
        x: rand() * width,
        y: lane,
        vx: (rand() > 0.5 ? 1 : -1) * (0.3 + rand() * 0.35),
        vy: 0,
        px,
        lane,
        phase: rand() * Math.PI * 2,
        palette: PALETTES[Math.floor(rand() * PALETTES.length)],
        alpha: depth === 0 ? 0.55 : depth === 1 ? 0.8 : 1,
        depth,
      });
    }
    this.fish = fish;
  }

  private populateScenery() {
    const rand = rng(20261213);
    const { width, height } = this;

    this.bubbles = Array.from({ length: 16 }, () => ({
      x: 14 + rand() * (width - 28),
      y: rand() * height,
      r: 1 + Math.floor(rand() * 3),
      vy: 0.16 + rand() * 0.24,
      phase: rand() * Math.PI * 2,
    }));

    const seaweed = Math.round(width / 96) + 2;
    this.weeds = Array.from({ length: seaweed }, (_, i) => ({
      x: 16 + (i * width) / seaweed + rand() * 18,
      h: 26 + rand() * 44,
      phase: rand() * Math.PI * 2,
      width: 1 + Math.floor(rand() * 2),
      hue: i % 2 === 0 ? '#1e6b57' : '#18594b',
    }));

    this.grains = [];
    const grainCount = Math.min(260, Math.round(width / 3));
    for (let i = 0; i < grainCount; i += 1) {
      const layer = i % 3;
      this.grains.push({
        x: rand() * width,
        y: height - 6 - rand() * 26,
        w: 2 + layer,
        h: 2,
        c: layer === 0 ? '#20463f' : layer === 1 ? '#2a5548' : '#376a55',
      });
    }
  }

  private tick(now: number) {
    const dt = clamp((now - this.last) / 16.667, 0.4, 2.2);
    this.last = now;
    const { width, height } = this;
    const bodyTop = 26;
    const bodyBottom = height - 46;
    const caretActive = now < this.caret.until;
    const darting = now < this.dart.until;
    const fish = this.fish;

    for (const f of fish) {
      let ax = 0;
      let ay = 0;
      // schooling: cohesion, alignment, separation
      let cx = 0;
      let cy = 0;
      let avx = 0;
      let avy = 0;
      let sx = 0;
      let sy = 0;
      let neighbours = 0;
      for (const o of fish) {
        if (o === f) continue;
        const dx = o.x - f.x;
        const dy = o.y - f.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 110 * 110) continue;
        neighbours += 1;
        cx += o.x;
        cy += o.y;
        avx += o.vx;
        avy += o.vy;
        if (d2 < 24 * 24 && d2 > 0.01) {
          const d = Math.sqrt(d2);
          sx -= (dx / d) * (24 - d) * 0.06;
          sy -= (dy / d) * (24 - d) * 0.06;
        }
      }
      if (neighbours > 0) {
        const inv = 1 / neighbours;
        ax += ((cx * inv) - f.x) * 0.0011;
        ay += ((cy * inv) - f.y) * 0.0011;
        ax += ((avx * inv) - f.vx) * 0.045;
        ay += ((avy * inv) - f.vy) * 0.045;
      }
      ax += sx;
      ay += sy;

      // lane + boundary steering
      ay += (f.lane - f.y) * 0.0018;
      if (f.x < 16) ax += 0.05;
      if (f.x > width - 16) ax -= 0.05;
      if (f.y < bodyTop) ay += 0.09;
      if (f.y > bodyBottom) ay -= 0.11;

      // idle wander
      const wander = f.phase + now * 0.00035;
      ax += Math.cos(wander) * 0.012;
      ay += Math.sin(wander * 1.7) * 0.014;

      // pointer scatters the school
      if (this.pointer.inside && !darting) {
        const dx = f.x - this.pointer.x;
        const dy = f.y - this.pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < 120 && d > 0.01) {
          const push = (1 - d / 120) * 0.85;
          ax += (dx / d) * push;
          ay += (dy / d) * push;
        }
      }

      // crowd round the caret during typing
      if (caretActive) {
        const dx = this.caret.x - f.x;
        const dy = this.caret.y - f.y;
        const d = Math.hypot(dx, dy) || 1;
        const pull = Math.min(1, 160 / d) * 0.17;
        ax += (dx / d) * pull;
        ay += (dy / d) * pull;
      }

      // dart into the prompt box on send
      let maxSpeed = 1.7;
      if (darting) {
        const dx = this.dart.x - f.x;
        const dy = this.dart.y - f.y;
        const d = Math.hypot(dx, dy) || 1;
        ax += (dx / d) * 0.9;
        ay += (dy / d) * 0.9;
        maxSpeed = 4.4;
      }

      f.vx = (f.vx + ax * dt) * 0.972;
      f.vy = (f.vy + ay * dt) * 0.968;
      const speed = Math.hypot(f.vx, f.vy);
      if (speed > maxSpeed) {
        f.vx = (f.vx / speed) * maxSpeed;
        f.vy = (f.vy / speed) * maxSpeed;
      }
      if (speed < 0.14) {
        const a = f.phase + now * 0.001;
        f.vx += Math.cos(a) * 0.02;
        f.vy += Math.sin(a) * 0.02;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.x < -30) f.x = width + 24;
      if (f.x > width + 30) f.x = -24;
      f.y = clamp(f.y, 12, height - 34);
      f.phase += 0.0015;
    }

    for (const b of this.bubbles) {
      b.y -= b.vy * dt;
      b.x += Math.sin(now * 0.0009 + b.phase) * 0.12 * dt;
      if (b.y < 16) {
        b.y = height - 22;
        b.x = 12 + Math.random() * Math.max(1, width - 24);
      }
    }
  }

  renderStatic() {
    this.draw(performance.now());
  }

  private draw(now: number) {
    const { ctx, width, height } = this;
    if (!width || !height) return;

    const water = ctx.createLinearGradient(0, 0, 0, height);
    water.addColorStop(0, '#0a0a0a');
    water.addColorStop(0.42, '#040404');
    water.addColorStop(1, '#000000');
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, width, height);

    // caustic light bands
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i += 1) {
      const drift = Math.sin(now * 0.00022 + i * 1.9) * 26;
      const x = width * (0.14 + i * 0.24) + drift;
      ctx.fillStyle = `rgba(120, 224, 255, ${0.038 + i * 0.006})`;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 46, 0);
      ctx.lineTo(x - 54, height * 0.82);
      ctx.lineTo(x - 108, height * 0.82);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // distant rock silhouettes
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    for (let i = 0; i < 5; i += 1) {
      const bx = (i * width) / 4.2 - 20;
      const bw = width / 5 + 26;
      const bh = 22 + ((i * 37) % 30);
      ctx.fillRect(Math.round(bx), Math.round(height - 34 - bh), Math.round(bw), Math.round(bh));
      ctx.fillRect(Math.round(bx + 8), Math.round(height - 40 - bh), Math.round(bw * 0.55), 8);
    }

    // sand
    const sand = ctx.createLinearGradient(0, height - 40, 0, height);
    sand.addColorStop(0, '#20473d');
    sand.addColorStop(1, '#0b1512');
    ctx.fillStyle = sand;
    ctx.fillRect(0, height - 34, width, 34);
    for (const g of this.grains) {
      ctx.fillStyle = g.c;
      ctx.fillRect(Math.round(g.x), Math.round(g.y), g.w, g.h);
    }

    // seaweed
    for (const w of this.weeds) {
      const sway = Math.sin(now * 0.0014 + w.phase) * 5;
      ctx.fillStyle = w.hue;
      for (let i = 0; i < w.h; i += 3) {
        const off = Math.sin(now * 0.0014 + w.phase + i * 0.12) * (i / w.h) * 7;
        ctx.fillRect(Math.round(w.x + off), Math.round(height - 34 - i), w.width, 3);
      }
      ctx.fillStyle = 'rgba(120, 226, 180, 0.18)';
      ctx.fillRect(Math.round(w.x + sway), Math.round(height - 34 - w.h), w.width, 3);
    }

    // bubbles
    for (const b of this.bubbles) {
      ctx.fillStyle = 'rgba(190, 240, 255, 0.32)';
      ctx.fillRect(Math.round(b.x), Math.round(b.y), b.r, b.r);
      ctx.fillStyle = 'rgba(230, 252, 255, 0.5)';
      ctx.fillRect(Math.round(b.x), Math.round(b.y), b.r, 1);
    }

    // fish, far layer first
    const sorted = [...this.fish].sort((a, b) => a.depth - b.depth);
    for (const f of sorted) this.drawFish(f, now);

    // send ripple
    const age = now - this.dart.at;
    if (age >= 0 && age < 900) {
      const t = age / 900;
      ctx.save();
      ctx.strokeStyle = `rgba(160, 236, 255, ${0.5 * (1 - t)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(this.dart.x, this.dart.y, 26 + t * 130, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // vignette
    const vignette = ctx.createRadialGradient(width / 2, height * 0.45, height * 0.2, width / 2, height * 0.5, Math.max(width, height) * 0.78);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 8, 14, 0.55)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  private drawFish(f: Fish, now: number) {
    const { ctx } = this;
    const px = f.px;
    const dir = f.vx >= 0 ? 1 : -1;
    const bob = Math.sin(now * 0.0022 + f.phase * 3) * 0.8;
    const wag = Math.sin(now * 0.011 + f.phase * 6) * 1.1;

    ctx.save();
    ctx.globalAlpha = f.alpha;
    ctx.translate(Math.round(f.x), Math.round(f.y + bob));
    ctx.scale(dir, 1);

    // tail
    ctx.fillStyle = f.palette.fin;
    ctx.fillRect(-1 * px, Math.round(-1 * px), px, Math.round(2 * px));
    ctx.fillRect(-2 * px, Math.round(-1.5 * px + wag), px, Math.round(3 * px));
    ctx.fillRect(-3 * px, Math.round(-1 * px + wag), px * 0.7, Math.round(2 * px));

    // body pixels
    for (let row = 0; row < SPRITE_ROWS.length; row += 1) {
      for (let col = 0; col < SPRITE_ROWS[row].length; col += 1) {
        const cell = SPRITE_ROWS[row][col];
        if (cell === '.') continue;
        const belly = row >= 4;
        let color = belly ? f.palette.belly : f.palette.body;
        if (f.palette.stripe && (col === 4 || col === 6) && row > 0 && row < 5) color = f.palette.stripe;
        ctx.fillStyle = color;
        ctx.fillRect(
          Math.round((col - 5) * px),
          Math.round((row - 3) * px),
          Math.ceil(px),
          Math.ceil(px),
        );
      }
    }

    // dorsal fin
    ctx.fillStyle = f.palette.fin;
    ctx.fillRect(Math.round(-1 * px), Math.round(-4 * px), px, px);
    ctx.fillRect(0, Math.round(-4 * px), px, px);

    // eye
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.round(2 * px), Math.round(-2 * px), Math.ceil(px), Math.ceil(px));
    ctx.fillStyle = f.palette.eye;
    ctx.fillRect(Math.round(2 * px), Math.round(-2 * px), Math.ceil(px * 0.66), Math.ceil(px * 0.66));

    ctx.restore();
  }
}

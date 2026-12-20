import { memo, useContext, useId, useLayoutEffect, useRef } from "react";
import { WindowAttention } from "./ConversationReply.tsx";

// An upright equilateral triangle. Half a tile across and half a side down takes us to the next vertex.
const SIDE = 24;
const DX = SIDE * Math.sqrt(3) / 2;
const DY = SIDE / 2;
const ARM = 4.35 / SIDE;
const corner = (x: number, y: number) =>
  `M${x} ${y}l${-DX * ARM} ${-DY * ARM}M${x} ${y}l${DX * ARM} ${-DY * ARM}M${x} ${y}v${SIDE * ARM}`;
const cornersTile = corner(DX / 2, DY / 2) + corner(1.5 * DX, 3.5 * DY);
const gridTile = `M${DX / 2} 0v24M${1.5 * DX} 0v24M0 0L${2 * DX} 24M0 12L${DX} 0M${DX} 24L${2 * DX} 12`;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function ease(x: number) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

/** Each edge belongs to exactly one Y (up-left, up-right, down). One row in three starts as corners.
 * First these meet to make hexagons. The next two rows fill the faces, in a wave across the paper. */
function draw(ctx: CanvasRenderingContext2D, width: number, height: number, progress: number) {
  const corners = Array.from({ length: 10 }, () => new Path2D());
  for (let j = -2; j * DY < height + DY; j++) {
    const y = DY * (j + 0.5);
    const stage = (3 - j % 3) % 3;
    for (let x = DX * ((j & 1) - 1.5); x < width + DX; x += 2 * DX) {
      const delay = clamp((x + 0.23 * y) / (width + 0.23 * height));
      const t = clamp(2 * progress - delay);
      const length = stage === 0 ? ARM + (1 - ARM) * ease(t / 0.384)
        : stage === 1 ? ease((t - 0.384) / 0.344) : ease((t - 0.728) / 0.272);
      if (!length) continue;
      // Dim the original corners as the number of lines grows. Group equal opacities into a single stroke.
      const fade = stage === 0 ? 1 - ease(t / 0.55) : 0;
      const path = corners[Math.round(fade * (corners.length - 1))];
      path.moveTo(x - DX * length, y - DY * length);
      path.lineTo(x, y);
      path.lineTo(x + DX * length, y - DY * length);
      path.moveTo(x, y);
      path.lineTo(x, y + SIDE * length);
    }
  }
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = ctx.lineJoin = "round";
  const style = getComputedStyle(ctx.canvas);
  const ink = style.getPropertyValue("--corner-ink");
  for (let i = 0; i < corners.length; i++) {
    const fade = i / (corners.length - 1);
    if (fade < 1) {
      ctx.strokeStyle = style.color;
      ctx.globalAlpha = 1 - fade;
      ctx.stroke(corners[i]);
    }
    if (fade > 0) {
      ctx.strokeStyle = ink;
      ctx.globalAlpha = fade;
      ctx.stroke(corners[i]);
    }
  }
  ctx.globalAlpha = 1;
}

/** The two resting states are tiled SVG. The canvas has a backing store only during the transition. */
export const TalkPaper = memo(function TalkPaper({ busy }: { busy: boolean }) {
  const attending = useContext(WindowAttention);
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const position = useRef(0);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const target = busy ? 1 : 0;
    const from = position.current;
    if (target === from) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!attending || motion.matches) {
      position.current = target;
      return;
    }
    const ctx = el.getContext("2d");
    if (!ctx) {
      position.current = target;
      return;
    }
    const start = performance.now();
    const duration = (busy ? 1750 : 1950) * Math.abs(target - from);
    let frame = 0;
    let last = -Infinity;
    const stop = () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", settle);
      el.hidden = true;
      el.width = el.height = 0;
    };
    const settle = () => {
      position.current = target;
      stop();
    };
    const tick = (now: number) => {
      const t = Math.max(0, now - start) / duration;
      if (t >= 1) return settle();
      if (now - last >= 1000 / 30 - 1) {
        last = now;
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return settle();
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.round(w * scale), height = Math.round(h * scale);
        if (el.width !== width || el.height !== height) {
          el.width = width;
          el.height = height;
          ctx.setTransform(scale, 0, 0, scale, 0, 0);
        }
        position.current = from + (target - from) * t;
        draw(ctx, w, h, position.current);
      }
      frame = requestAnimationFrame(tick);
    };
    motion.addEventListener("change", settle);
    el.hidden = false;
    tick(start);
    // Reversing midway keeps the last drawn position, including for a very short reply.
    return stop;
  }, [busy, attending]);

  return (
    <div className="talk-pattern" aria-hidden="true" data-grid={busy || undefined}>
      <canvas ref={canvas} hidden width={0} height={0} />
      <svg aria-hidden="true">
        <pattern id={id} patternUnits="userSpaceOnUse" width={2 * DX} height={busy ? SIDE : 3 * SIDE}>
          <path d={busy ? gridTile : cornersTile} />
        </pattern>
        <rect width="100%" height="100%" fill={`url(#${id})`} />
      </svg>
    </div>
  );
});

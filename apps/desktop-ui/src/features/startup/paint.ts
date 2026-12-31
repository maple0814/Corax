import { lettering, underline, type Stroke } from "./signature.js";

type Brush = ReturnType<typeof prepareBrush>;
type Context = CanvasRenderingContext2D;

function prepareBrush(stroke: Stroke) {
  const guide = document.createElementNS("http://www.w3.org/2000/svg", "path");
  guide.setAttribute("d", stroke.track);
  const length = guide.getTotalLength();
  const count = Math.ceil(length / 4);
  const points = Array.from({ length: count + 1 }, (_, index) =>
    guide.getPointAtLength((index / count) * length),
  );
  const sparks = Array.from({ length: count * 5 }, (_, index) => {
    const position = Math.floor(index / 5);
    const angle = Math.random() * 2 * Math.PI;
    const drift = 12 + 95 * Math.random() ** 2;
    const offset = Math.random() * stroke.width * 0.33;
    return {
      point: points[position],
      time: stroke.start + (position / count) * (stroke.end - stroke.start),
      life: 90 + Math.random() * 180,
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      drift,
      offset,
      size: 0.9 + 2.4 * Math.random() ** 2,
    };
  });
  return {
    ...stroke,
    shape: new Path2D(stroke.outline),
    path: new Path2D(stroke.track),
    length,
    points,
    sparks,
  };
}

function ink(ctx: Context, brush: Brush, time: number, color: CanvasGradient) {
  const { start, end, shape, path, length, width } = brush;
  if (time <= start) return;
  if (time >= end) {
    ctx.fillStyle = color;
    ctx.fill(shape, "evenodd");
    return;
  }
  ctx.save();
  ctx.clip(shape, "evenodd");
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.setLineDash([length * ((time - start) / (end - start)), length + 1]);
  ctx.stroke(path);
  ctx.restore();
}

function particles(ctx: Context, brush: Brush, time: number, violet: boolean) {
  const { start, end, points, sparks } = brush;
  if (time < start || time > end + 270) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (time < end) {
    const t = (time - start) / (end - start);
    const { x, y } = points[Math.round(t * (points.length - 1))];
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 96);
    glow.addColorStop(0, violet ? "#e6beff" : "#ffffff");
    glow.addColorStop(0.2, violet ? "#7c3fff88" : "#91baff60");
    glow.addColorStop(0.6, violet ? "#6633ed25" : "#91baff1e");
    glow.addColorStop(1, "#524aff00");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 96, y - 96, 192, 192);
  }
  ctx.fillStyle = violet ? "#af85ff" : "#dfebff";
  for (const s of sparks) {
    const age = time - s.time;
    if (age < -36 || age > s.life) continue;
    // Incoming flecks converge quickly. The embers then disperse more slowly.
    const u = age < 0 ? -age / 36 : age / s.life;
    const radius = s.offset + s.drift * (age < 0 ? u * u : u);
    ctx.globalAlpha = (1 - u) ** 1.5;
    ctx.beginPath();
    ctx.arc(
      s.point.x + s.dx * radius,
      s.point.y + s.dy * radius,
      s.size,
      0,
      2 * Math.PI,
    );
    ctx.fill();
  }
  ctx.restore();
}

export function createPainter(ctx: Context) {
  // Keep a margin around the ink for the particle trails.
  const { canvas } = ctx;
  const resolution = Math.min(
    2,
    Math.max(1, (canvas.clientWidth * window.devicePixelRatio) / 1344),
  );
  canvas.width = Math.round(1344 * resolution);
  canvas.height = Math.round(700 * resolution);
  ctx.setTransform(
    resolution,
    0,
    0,
    resolution,
    168 * resolution,
    84 * resolution,
  );
  const word = lettering.map(prepareBrush);
  const arc = prepareBrush(underline);
  const silver = ctx.createLinearGradient(0, 80, 42, 400);
  silver.addColorStop(0, "#f8f9ff");
  silver.addColorStop(0.6, "#e9edff");
  silver.addColorStop(1, "#c5ccec");
  const purple = ctx.createLinearGradient(220, 460, 980, 260);
  purple.addColorStop(0, "#a07aff");
  purple.addColorStop(0.52, "#8355ff");
  purple.addColorStop(1, "#7042e9");
  return (time: number) => {
    ctx.clearRect(-168, -84, 1345, 701);
    // The crossing stroke of the x stays in front of the underline.
    ink(ctx, arc, time, purple);
    for (const brush of word) ink(ctx, brush, time, silver);
    for (const brush of word) particles(ctx, brush, time, false);
    particles(ctx, arc, time, true);
  };
}

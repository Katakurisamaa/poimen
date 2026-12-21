"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import styles from "./CommunityGlobe.module.css";

type GlobeMode = "portal" | "soft" | "ambient" | "off";

type MarkPoint = { x: number; y: number };
type SpherePoint = { x: number; y: number; z: number; u: number; v: number; depth: number };
type Link = { a: SpherePoint; b: SpherePoint };
type Mote = { x: number; y: number; size: number; seed: number };

const TURN = Math.PI * 2;
const GATHER_END = 0.56;
const REVEAL_AT = 0.88;
const INTRO_END = 1.56;

const PORTAL_PATHS = new Set([
  "/",
  "/login",
  "/login/admin",
  "/cellules",
  "/cellules/connexion",
  "/cellules/activer",
  "/setup-church",
]);

function resolveGlobeMode(pathname: string): GlobeMode {
  if (!pathname) return "portal";
  if (pathname === "/visio" || pathname.startsWith("/visio/") || pathname === "/dashboard/visio" || pathname.startsWith("/dashboard/visio/")) {
    return "off";
  }
  if (PORTAL_PATHS.has(pathname)) {
    return "portal";
  }
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    return "ambient";
  }
  return "soft";
}

function smoothStep(value: number) {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
}

function easeOutCubic(value: number) {
  const x = Math.max(0, Math.min(1, value));
  return 1 - (1 - x) * (1 - x) * (1 - x);
}

function cubicPoint(
  p0: MarkPoint,
  p1: MarkPoint,
  p2: MarkPoint,
  p3: MarkPoint,
  t: number
): MarkPoint {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

/**
 * Exact analytical arc-length sampling of POIMEN_P_MARK
 * ("M5 34 V9 C5 4.5 9.5 1.5 15 1.5 C20.5 1.5 24.5 5 24.5 11 C24.5 16.8 20.5 20.5 14 20.5 C10 20.5 8 17.5 9 14").
 * Deterministic across Safari, iOS WebView, Firefox, and Chrome without DOM SVG dependencies.
 */
function samplePoimenMark(targetCount = 192): MarkPoint[] {
  const raw: MarkPoint[] = [];
  const pushSteps = (steps: number, fn: (t: number) => MarkPoint) => {
    for (let i = 0; i <= steps; i++) {
      if (raw.length > 0 && i === 0) continue;
      raw.push(fn(i / steps));
    }
  };

  // Segment 1: vertical shepherd's staff M5 34 -> V9
  pushSteps(64, (t) => ({ x: 5, y: 34 + (9 - 34) * t }));
  // Segment 2: upper left arch C5 4.5 9.5 1.5 15 1.5
  pushSteps(40, (t) => cubicPoint({ x: 5, y: 9 }, { x: 5, y: 4.5 }, { x: 9.5, y: 1.5 }, { x: 15, y: 1.5 }, t));
  // Segment 3: upper right crook C20.5 1.5 24.5 5 24.5 11
  pushSteps(40, (t) => cubicPoint({ x: 15, y: 1.5 }, { x: 20.5, y: 1.5 }, { x: 24.5, y: 5 }, { x: 24.5, y: 11 }, t));
  // Segment 4: lower bowl C24.5 16.8 20.5 20.5 14 20.5
  pushSteps(40, (t) => cubicPoint({ x: 24.5, y: 11 }, { x: 24.5, y: 16.8 }, { x: 20.5, y: 20.5 }, { x: 14, y: 20.5 }, t));
  // Segment 5: inward spiral curl C10 20.5 8 17.5 9 14
  pushSteps(32, (t) => cubicPoint({ x: 14, y: 20.5 }, { x: 10, y: 20.5 }, { x: 8, y: 17.5 }, { x: 9, y: 14 }, t));

  // Reparameterize uniformly by cumulative arc length
  const cumLen: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    cumLen.push(cumLen[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
  }
  const totalLen = cumLen[cumLen.length - 1] || 1;
  const cx = 14.75;
  const cy = 17.75;

  const sampled: MarkPoint[] = [];
  let seg = 1;
  for (let i = 0; i < targetCount; i++) {
    const dist = (totalLen * i) / (targetCount - 1);
    while (seg < cumLen.length - 1 && cumLen[seg] < dist) seg++;
    const prevD = cumLen[seg - 1];
    const span = Math.max(1e-6, cumLen[seg] - prevD);
    const localT = (dist - prevD) / span;
    const a = raw[seg - 1];
    const b = raw[seg];
    sampled.push({
      x: a.x + (b.x - a.x) * localT - cx,
      y: a.y + (b.y - a.y) * localT - cy,
    });
  }
  return sampled;
}

// Fibonacci sphere keeps the poles as evenly distributed as the equator.
function makeSphere(count: number): SpherePoint[] {
  return Array.from({ length: count }, (_, i) => {
    const y = (2 * i + 1) / count - 1;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * Math.PI * (3 - Math.sqrt(5)) + 0.08 * Math.sin(i * 19);
    return { x: ring * Math.cos(angle), y, z: ring * Math.sin(angle), u: 0, v: 0, depth: 0 };
  });
}

// Deterministic pseudo-random generator so resize/theme changes stay calm and predictable.
function seeded(index: number, salt: number) {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type ThemePalette = {
  accent: string;
  core: string;
  isDark: boolean;
};

type SceneState = {
  width: number;
  height: number;
  compact: boolean;
  portrait: boolean;
  radius: number;
  markScale: number;
  nodes: SpherePoint[];
  dust: SpherePoint[];
  points: SpherePoint[];
  links: Link[];
  motes: Mote[];
  portalMask: CanvasGradient;
  ambientMask: CanvasGradient;
  drawMarkPath: (ctx: CanvasRenderingContext2D, scale: number) => void;
};

function createSceneGeometry(ctx: CanvasRenderingContext2D, width: number, height: number): SceneState {
  const compact = width < 760;
  const portrait = height > width * 1.15;
  const radius = portrait
    ? Math.min(width * 0.78, height * 0.4)
    : Math.min(width * 0.52, height * 0.56);
  const markScale = Math.min(5.8, width / 84, height / 92);

  const nodes = makeSphere(compact ? 72 : 148);
  const dust = makeSphere(compact ? 260 : 780);
  const points = nodes.concat(dust);

  const portalMask = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  portalMask.addColorStop(0, "rgba(0,0,0,.92)");
  portalMask.addColorStop(0.58, "rgba(0,0,0,.80)");
  portalMask.addColorStop(0.96, "transparent");

  const ambientMask = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 1.12);
  ambientMask.addColorStop(0, "rgba(0,0,0,.96)");
  ambientMask.addColorStop(0.68, "rgba(0,0,0,.86)");
  ambientMask.addColorStop(1, "transparent");

  const linkThreshold = 4.9 / Math.sqrt(nodes.length);
  const links: Link[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < linkThreshold) {
        links.push({ a, b });
      }
    }
  }

  const moteCount = compact ? 64 : 175;
  const motes: Mote[] = Array.from({ length: moteCount }, (_, i) => ({
    x: (seeded(i, 1) - 0.5) * width,
    y: (seeded(i, 2) - 0.5) * height,
    size: seeded(i, 3) * 1.35 + 0.45,
    seed: seeded(i, 4) * TURN,
  }));

  const drawMarkPath = (c: CanvasRenderingContext2D, scale: number) => {
    const ox = -14.75 * scale;
    const oy = -17.75 * scale;
    c.beginPath();
    c.moveTo(5 * scale + ox, 34 * scale + oy);
    c.lineTo(5 * scale + ox, 9 * scale + oy);
    c.bezierCurveTo(
      5 * scale + ox, 4.5 * scale + oy,
      9.5 * scale + ox, 1.5 * scale + oy,
      15 * scale + ox, 1.5 * scale + oy
    );
    c.bezierCurveTo(
      20.5 * scale + ox, 1.5 * scale + oy,
      24.5 * scale + ox, 5 * scale + oy,
      24.5 * scale + ox, 11 * scale + oy
    );
    c.bezierCurveTo(
      24.5 * scale + ox, 16.8 * scale + oy,
      20.5 * scale + ox, 20.5 * scale + oy,
      14 * scale + ox, 20.5 * scale + oy
    );
    c.bezierCurveTo(
      10 * scale + ox, 20.5 * scale + oy,
      8 * scale + ox, 17.5 * scale + oy,
      9 * scale + ox, 14 * scale + oy
    );
  };

  return {
    width,
    height,
    compact,
    portrait,
    radius,
    markScale,
    nodes,
    dust,
    points,
    links,
    motes,
    portalMask,
    ambientMask,
    drawMarkPath,
  };
}

function readThemePalette(canvas: HTMLCanvasElement): ThemePalette {
  const isDark = document.documentElement.dataset.theme === "dark";
  const computedAccent = getComputedStyle(canvas).color;
  return {
    accent: computedAccent || (isDark ? "#6cd0be" : "#0e6257"),
    core: isDark ? "#eefffb" : "#ffffff",
    isDark,
  };
}

function renderFrame(
  ctx: CanvasRenderingContext2D,
  scene: SceneState,
  mark: MarkPoint[],
  palette: ThemePalette,
  params: {
    introTime: number;
    simTime: number;
    pan: number;
    tilt: number;
    scrollShift: number;
    presence: number;
    ambientBlend: number;
    introEnabled: boolean;
  }
) {
  const { width, height, compact, portrait, radius, markScale, nodes, dust, points, links, motes } = scene;
  const { introTime, simTime, pan, tilt, scrollShift, presence, ambientBlend, introEnabled } = params;

  ctx.clearRect(-width / 2, -height / 2, width, height);
  if (presence <= 0.01) return;

  const expand = introEnabled
    ? smoothStep((introTime - REVEAL_AT) / (INTRO_END - REVEAL_AT))
    : smoothStep(introTime / 0.7);
  const gather = introEnabled ? easeOutCubic(introTime / GATHER_END) : 1;

  // Light mode uses slightly softer ink alpha so text stays razor-crisp; dark mode glows cleanly.
  const themeGain = palette.isDark ? 1 : 0.88;
  const masterAlpha = presence * themeGain;

  const dot = (x: number, y: number, size: number, alpha: number) => {
    if (alpha <= 0.004) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TURN);
    ctx.fill();
  };

  const beacon = (x: number, y: number, size: number, alpha: number) => {
    if (alpha <= 0.004) return;
    dot(x, y, size * 2.5, alpha * (palette.isDark ? 0.17 : 0.12));
    dot(x, y, size, alpha);
    ctx.fillStyle = palette.core;
    dot(x, y, size * 0.45, alpha * (palette.isDark ? 0.95 : 0.8));
    ctx.fillStyle = palette.accent;
  };

  const orbit = (angle: number, sizeRatio: number, phase: number, opacity: number) => {
    if (opacity <= 0.004) return;
    const a = radius * sizeRatio;
    const b = radius * 0.35;
    ctx.save();
    ctx.translate(0, scrollShift * 0.55);
    ctx.rotate(angle);
    ctx.lineWidth = 0.85;
    ctx.globalAlpha = opacity * 0.44;
    ctx.beginPath();
    ctx.ellipse(0, 0, a, b, 0, 0, Math.PI);
    ctx.stroke();
    ctx.globalAlpha = opacity * 0.21;
    ctx.beginPath();
    ctx.ellipse(0, 0, a, b, 0, Math.PI, TURN);
    ctx.stroke();
    const x = a * Math.cos(phase);
    const y = b * Math.sin(phase);
    beacon(x, y, compact ? 2.8 : 4.2, opacity * (0.85 + 0.15 * Math.sin(phase)));
    ctx.restore();
  };

  ctx.fillStyle = ctx.strokeStyle = palette.accent;

  // Ambient floating dust motes across the viewport
  const moteAlphaBase = masterAlpha * (introEnabled && introTime < INTRO_END ? 0.22 + 0.14 * expand : 0.36);
  for (let i = 0; i < motes.length; i++) {
    const m = motes[i];
    const mx = m.x + Math.sin(simTime * 0.28 + m.seed) * 6;
    const my = m.y + Math.cos(simTime * 0.35 + m.seed * 1.3) * 7 + scrollShift * 0.35;
    dot(mx, my, m.size, moteAlphaBase * (0.55 + 0.45 * Math.sin(simTime * 0.9 + m.seed)));
  }

  // 3D rotation of the Fibonacci sphere
  const yaw = simTime * 0.115 + pan;
  const pitch = 0.32 + tilt;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Subtle horizontal offset in ambient desktop dashboard mode so the sphere frames the sidebar nicely
  const centerX = !compact ? ambientBlend * -width * 0.04 : 0;
  const centerY = scrollShift;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const z = p.z * cy - p.x * sy;
    p.u = centerX + radius * (p.x * cy + p.z * sy);
    p.v = centerY + radius * (p.y * cp - z * sp);
    p.depth = (z * cp + p.y * sp + 1) / 2;
  }

  // Portal refresh intro: crystallize into Poimén's shepherd's crook P, hold a beat, then blossom into 3D globe
  if (introEnabled && introTime < INTRO_END) {
    const spreadFactor = (1 - gather) * 0.62;
    const swirl = 1.35 * (1 - gather);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const sample = mark[(i * 73) % mark.length];
      const angle = swirl + i * 2.39996;
      const spread = spreadFactor * Math.sqrt((i + 1) / points.length);
      const jitter = (1 - expand) * 0.42;
      const mx = (sample.x + jitter * Math.sin(i * 83)) * markScale + spread * width * Math.cos(angle);
      const my = (sample.y + jitter * Math.cos(i * 37)) * markScale + spread * height * Math.sin(angle);
      p.u = mx + (p.u - mx) * expand;
      p.v = my + (p.v - my) * expand;
    }

    // Crisp luminous shepherd's crook silhouette peaking right as particles gather
    const emblemAlpha = smoothStep((gather - 0.55) / 0.45) * (1 - smoothStep(expand * 1.35));
    if (emblemAlpha > 0.01) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      // Subtle atmospheric aura
      ctx.lineWidth = markScale * 3.8;
      ctx.globalAlpha = emblemAlpha * (palette.isDark ? 0.11 : 0.055);
      scene.drawMarkPath(ctx, markScale);
      ctx.stroke();
      // Refined inner spine connecting the constellation points
      ctx.lineWidth = markScale * 1.95;
      ctx.globalAlpha = emblemAlpha * (palette.isDark ? 0.34 : 0.24);
      scene.drawMarkPath(ctx, markScale);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Fine geodesic dust points
  for (let i = 0; i < dust.length; i++) {
    const p = dust[i];
    const sz = 0.95 + (1 - expand) * 0.85;
    const a = masterAlpha * (p.depth * 0.44 + (1 - expand) * 0.48);
    dot(p.u, p.v, sz, a);
  }

  // Nearest-neighbor mesh links
  if (expand > 0.01) {
    ctx.lineWidth = 0.82;
    for (let i = 0; i < links.length; i++) {
      const { a, b } = links[i];
      const pulse = Math.sin(simTime * 1.25 + a.x * 4 + b.y * 3);
      const alpha = masterAlpha * expand * (0.048 + a.depth * b.depth * (0.44 + pulse * 0.2));
      if (alpha <= 0.004) continue;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(a.u, a.v);
      ctx.lineTo(b.u, b.v);
      ctx.stroke();
    }
  }

  // Two counter-tilted gyroscope orbits with orbiting beacons
  const axis = portrait ? Math.PI / 2 : 0;
  const orbitAlpha = masterAlpha * expand;
  orbit(axis - 0.34 + tilt * 0.28, Math.max(1.82, (width * 0.53) / radius), simTime * 0.26 + 0.45, orbitAlpha);
  orbit(axis + 0.48 + pan * 0.18, 1.54, 3.5 - simTime * 0.2, orbitAlpha * 0.92);

  // Geodesic nodes & highlighted beacon hubs
  for (let i = 0; i < nodes.length; i++) {
    const { u, v, depth } = nodes[i];
    const size = (compact ? 0.72 : 1) * (0.95 + depth * 1.35);
    const alpha = masterAlpha * (0.14 + depth * 0.76) * (0.35 + 0.65 * expand);
    if (i % 5 === 0) {
      beacon(u, v, size * 1.55, alpha);
    } else {
      dot(u, v, size, alpha);
    }
  }

  // Quiet center radial clearance mask so hero text & workspace content stay crystal-clear
  if (expand > 0.02) {
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = expand * (0.92 + 0.06 * ambientBlend);
    ctx.fillStyle = ambientBlend > 0.5 ? scene.ambientMask : scene.portalMask;
    const maskR = ambientBlend > 0.5 ? radius * 1.12 : radius;
    ctx.fillRect(-maskR, -maskR, 2 * maskR, 2 * maskR);
    ctx.restore();
  }
}

export default function CommunityGlobe() {
  const pathname = usePathname() || "/";
  const mode = resolveGlobeMode(pathname);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<GlobeMode>(mode);
  const pathnameRef = useRef<string>(pathname);
  const syncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    modeRef.current = mode;
    pathnameRef.current = pathname;
    if (mode !== "portal") {
      document.documentElement.dataset.poimenIntro = "done";
    }
    syncRef.current?.();
  }, [mode, pathname]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const mark = samplePoimenMark(192);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

    // Run the iconic P-mark crystallize intro ONLY on fresh page load/refresh of a portal page.
    const initialMode = modeRef.current;
    let introEnabled = initialMode === "portal" && !reduced.matches;
    if (introEnabled) {
      document.documentElement.dataset.poimenIntro = "active";
    } else {
      document.documentElement.dataset.poimenIntro = "done";
    }

    let scene: SceneState | null = null;
    let palette = readThemePalette(canvas);
    let frame = 0;
    let last = 0;
    let introTime = introEnabled ? 0 : INTRO_END;
    let simTime = 0;
    let pan = 0;
    let tilt = 0;
    let targetPan = 0;
    let targetTilt = 0;
    let scrollShift = 0;
    let targetScrollShift = 0;

    // Smoothly interpolated mode factors so navigating Portal <-> Dashboard never jumps!
    const targetPresenceFor = (m: GlobeMode) =>
      m === "off" ? 0 : m === "portal" ? 1 : m === "soft" ? 0.68 : 0.48;
    const targetSpeedFor = (m: GlobeMode) =>
      m === "off" ? 0 : m === "portal" ? 1 : m === "soft" ? 0.78 : 0.52;
    const targetAmbientFor = (m: GlobeMode) => (m === "ambient" ? 1 : 0);

    let presence = targetPresenceFor(initialMode);
    let speed = targetSpeedFor(initialMode);
    let ambientBlend = targetAmbientFor(initialMode);

    const hasFullscreenOverlay = () =>
      Boolean(document.querySelector('[data-presentation-theme][role="dialog"]'));

    const revealContent = () => {
      if (document.documentElement.dataset.poimenIntro !== "done") {
        document.documentElement.dataset.poimenIntro = "done";
      }
    };

    const targetFps = () => {
      const m = modeRef.current;
      const isCompact = scene?.compact ?? window.innerWidth < 760;
      if (m === "ambient") return isCompact ? 30 : 45;
      return isCompact ? 40 : 60;
    };

    const drawCurrent = () => {
      if (!scene) return;
      renderFrame(ctx, scene, mark, palette, {
        introTime,
        simTime,
        pan,
        tilt,
        scrollShift,
        presence,
        ambientBlend,
        introEnabled,
      });
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const minInterval = 1000 / targetFps() - 1;
      if (now - last < minInterval) return;

      const rawDt = (now - last) / 1000;
      const dt = Math.min(rawDt, introEnabled && introTime < INTRO_END ? 0.14 : 0.06);
      last = now;

      if (hasFullscreenOverlay()) {
        return;
      }

      const activeMode = modeRef.current;
      const tp = targetPresenceFor(activeMode);
      const ts = targetSpeedFor(activeMode);
      const ta = targetAmbientFor(activeMode);
      const morph = 1 - Math.exp(-dt / 0.28);
      presence += (tp - presence) * morph;
      speed += (ts - speed) * morph;
      ambientBlend += (ta - ambientBlend) * morph;

      if (introEnabled && introTime < INTRO_END) {
        if (introTime < REVEAL_AT && introTime + dt >= REVEAL_AT) {
          revealContent();
        }
        introTime += dt;
        if (introTime >= INTRO_END) {
          revealContent();
        }
      } else if (!introEnabled && introTime < 0.75) {
        introTime += dt;
      }

      simTime += dt * speed;

      const follow = 1 - Math.exp(-dt / 0.16);
      pan += (targetPan - pan) * follow;
      tilt += (targetTilt - tilt) * follow;
      scrollShift += (targetScrollShift - scrollShift) * (1 - Math.exp(-dt / 0.22));

      drawCurrent();
    };

    const sync = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (document.hidden || !scene) return;

      if (reduced.matches) {
        introEnabled = false;
        introTime = INTRO_END;
        presence = targetPresenceFor(modeRef.current);
        ambientBlend = targetAmbientFor(modeRef.current);
        revealContent();
        drawCurrent();
        return;
      }

      if (modeRef.current === "off" && presence <= 0.02) {
        presence = 0;
        drawCurrent();
        return;
      }

      last = performance.now();
      drawCurrent();
      frame = requestAnimationFrame(tick);
    };

    syncRef.current = sync;

    const skipIntro = () => {
      if (!introEnabled || introTime >= INTRO_END) return;
      introTime = INTRO_END;
      revealContent();
      sync();
    };

    const setup = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const dprCap = width < 760 ? 1.5 : 2;
      const scale = Math.min(window.devicePixelRatio || 1, dprCap, Math.sqrt(2_400_000 / (width * height)));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
      palette = readThemePalette(canvas);
      scene = createSceneGeometry(ctx, width, height);
      sync();
    };

    // Theme changes NEVER recreate geometry or teleport stars — only update palette smoothly!
    const refreshTheme = () => {
      palette = readThemePalette(canvas);
      drawCurrent();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!finePointer.matches || reduced.matches) return;
      const damping = modeRef.current === "ambient" ? 0.35 : 1;
      targetPan = (event.clientX / window.innerWidth - 0.5) * 0.5 * damping;
      targetTilt = (event.clientY / window.innerHeight - 0.5) * 0.36 * damping;
    };

    const onPointerLeave = () => {
      targetPan = 0;
      targetTilt = 0;
    };

    const onScroll = () => {
      if (reduced.matches) return;
      const y = window.scrollY || 0;
      const limit = modeRef.current === "ambient" ? 26 : 44;
      targetScrollShift = -Math.min(limit, y * 0.032);
    };

    const resizeObserver = new ResizeObserver(setup);
    const themeObserver = new MutationObserver(refreshTheme);
    resizeObserver.observe(canvas);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    window.addEventListener("pointerdown", skipIntro, { passive: true });
    window.addEventListener("keydown", skipIntro, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);

    // Failsafe guarantee: never leave content hidden longer than 1.6s
    const safetyTimer = window.setTimeout(revealContent, 1600);

    return () => {
      window.clearTimeout(safetyTimer);
      cancelAnimationFrame(frame);
      syncRef.current = null;
      resizeObserver.disconnect();
      themeObserver.disconnect();
      window.removeEventListener("pointerdown", skipIntro);
      window.removeEventListener("keydown", skipIntro);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return (
    <div
      className={styles.globe}
      data-mode={mode}
      data-route={pathname}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}

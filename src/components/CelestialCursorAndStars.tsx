import React, { useEffect, useRef } from 'react';
import universeBackdropUrl from '../assets/images/universe_backdrop_1795899844006.jpg';

interface CelestialCursorAndStarsProps {
  isDarkMode: boolean;
}

interface StarParticle {
  nx: number;
  ny: number;
  tier: 'pinpoint' | 'medium' | 'radiant';
  size: number;
  phase: number;
  speed: number;
  baseAlpha: number;
  colorIndex: number;
  rotation: number;
  driftX: number;
  driftY: number;
}

interface TrailSparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  colorIndex: number;
  rotation: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  life: number;
  maxLife: number;
}

const COSMIC_STAR_COLORS = ['#FFF6D6', '#FFFFFF', '#D5BFFF', '#FFE299'] as const;

// Restrained star count: feels like a calm, spacious universe — not overcrowded
const STAR_COUNT = 38;
const MAX_TRAIL_SPARKLES = 32;

function createStars(): StarParticle[] {
  const stars: StarParticle[] = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    const roll = Math.random();
    let tier: StarParticle['tier'] = 'pinpoint';
    let size = 1.0 + Math.random() * 1.1;
    let baseAlpha = 0.34 + Math.random() * 0.42;

    if (roll > 0.86) {
      tier = 'radiant';
      size = 4.6 + Math.random() * 3.4;
      baseAlpha = 0.5 + Math.random() * 0.38;
    } else if (roll > 0.56) {
      tier = 'medium';
      size = 2.6 + Math.random() * 2.0;
      baseAlpha = 0.4 + Math.random() * 0.38;
    }

    stars.push({
      nx: Math.random(),
      ny: Math.random(),
      tier,
      size,
      phase: Math.random() * Math.PI * 2,
      speed: 0.55 + Math.random() * 1.25,
      baseAlpha,
      colorIndex: Math.floor(Math.random() * COSMIC_STAR_COLORS.length),
      rotation: (Math.random() - 0.5) * 0.3,
      driftX: (Math.random() - 0.5) * 0.000004,
      driftY: (Math.random() - 0.5) * 0.000003,
    });
  }
  return stars;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  innerRatio: number,
  rotation: number,
  color: string,
  alpha: number,
  withHalo: boolean
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;

  if (withHalo) {
    const haloRadius = radius * 2.2;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, haloRadius);
    grad.addColorStop(0, color);
    grad.addColorStop(0.32, `${color}44`);
    grad.addColorStop(1, `${color}00`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  const points = 4;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? radius : radius * innerRatio;
    const angle = (i * Math.PI) / points;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = Math.min(1, alpha * 1.15);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.75, radius * 0.15), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export const CelestialCursorAndStars: React.FC<CelestialCursorAndStarsProps> = ({
  isDarkMode,
}) => {
  const skyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const skyCanvas = skyCanvasRef.current;
    const trailCanvas = trailCanvasRef.current;
    if (!skyCanvas || !trailCanvas) return;
    const skyCtx = skyCanvas.getContext('2d');
    const trailCtx = trailCanvas.getContext('2d');
    if (!skyCtx || !trailCtx) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointerQuery = window.matchMedia('(pointer: fine)');

    let prefersReducedMotion = reducedMotionQuery.matches;
    let isFinePointer = finePointerQuery.matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const stars = createStars();
    const trailSparkles: TrailSparkle[] = [];
    let shootingStar: ShootingStar | null = null;
    let nextShootingStarAt = performance.now() + 4500 + Math.random() * 4500;

    // Smooth cursor tracking state (compositor-only, zero React re-renders)
    let cursorVisible = false;
    let targetX = -120;
    let targetY = -120;
    let currentX = -120;
    let currentY = -120;
    let currentScale = 1;
    let targetScale = 1;
    let lastSparkleX = -999;
    let lastSparkleY = -999;

    const CURSOR_OFFSET_X = 12;
    const CURSOR_OFFSET_Y = 12;

    const sizeCanvas = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeCanvas(skyCanvas, skyCtx);
      sizeCanvas(trailCanvas, trailCtx);
    };

    const updateCursorVisibility = (visible: boolean) => {
      const el = cursorRef.current;
      if (!el) return;
      cursorVisible = visible;
      el.style.opacity = visible ? '1' : '0';
    };

    const spawnTrailSparkle = (x: number, y: number, burst = false) => {
      if (prefersReducedMotion || !isFinePointer) return;
      if (trailSparkles.length >= MAX_TRAIL_SPARKLES) {
        trailSparkles.shift();
      }
      const angle = Math.random() * Math.PI * 2;
      const speed = burst ? 0.75 + Math.random() * 1.6 : 0.14 + Math.random() * 0.4;
      trailSparkles.push({
        x: x + (Math.random() - 0.5) * (burst ? 6 : 10),
        y: y + (Math.random() - 0.5) * (burst ? 6 : 10),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + (burst ? 0.2 : 0.3),
        size: burst ? 2.8 + Math.random() * 2.8 : 2.0 + Math.random() * 2.2,
        life: 0,
        maxLife: burst ? 440 + Math.random() * 200 : 380 + Math.random() * 200,
        colorIndex: Math.floor(Math.random() * COSMIC_STAR_COLORS.length),
        rotation: Math.random() * Math.PI,
      });
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isFinePointer) return;
      targetX = e.clientX + CURSOR_OFFSET_X;
      targetY = e.clientY + CURSOR_OFFSET_Y;

      if (!cursorVisible) {
        currentX = targetX;
        currentY = targetY;
        updateCursorVisibility(true);
      }

      if (prefersReducedMotion && cursorRef.current) {
        cursorRef.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
      }

      const dx = e.clientX - lastSparkleX;
      const dy = e.clientY - lastSparkleY;
      if (dx * dx + dy * dy >= 144) {
        lastSparkleX = e.clientX;
        lastSparkleY = e.clientY;
        spawnTrailSparkle(e.clientX + 6, e.clientY + 6, false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!isFinePointer || e.pointerType !== 'mouse') return;
      targetScale = 1.2;
      window.setTimeout(() => {
        targetScale = 1;
      }, 130);

      for (let i = 0; i < 6; i++) {
        spawnTrailSparkle(e.clientX, e.clientY, true);
      }
    };

    const handleMouseLeave = () => {
      updateCursorVisibility(false);
    };

    const renderFrame = (now: number, dt: number, isStatic = false) => {
      skyCtx.clearRect(0, 0, width, height);
      const seconds = now * 0.001;

      // 1. Sparse, calm twinkling stars in the universe backdrop (z-[1], behind cards)
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (!isStatic) {
          s.nx += s.driftX * dt;
          s.ny += s.driftY * dt;
          if (s.nx < -0.02) s.nx = 1.02;
          if (s.nx > 1.02) s.nx = -0.02;
          if (s.ny < -0.02) s.ny = 1.02;
          if (s.ny > 1.02) s.ny = -0.02;
        }

        const x = s.nx * width;
        const y = s.ny * height;
        const wave = isStatic
          ? 0.82
          : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(seconds * s.speed + s.phase));
        const alpha = Math.min(0.92, s.baseAlpha * wave);
        const color = COSMIC_STAR_COLORS[s.colorIndex];

        if (s.tier === 'pinpoint') {
          skyCtx.save();
          skyCtx.globalAlpha = alpha;
          skyCtx.fillStyle = color;
          skyCtx.beginPath();
          skyCtx.arc(x, y, s.size, 0, Math.PI * 2);
          skyCtx.fill();

          skyCtx.globalAlpha = alpha * 0.28;
          skyCtx.beginPath();
          skyCtx.arc(x, y, s.size * 2.2, 0, Math.PI * 2);
          skyCtx.fill();
          skyCtx.restore();
        } else if (s.tier === 'medium') {
          const pulseSize = s.size * (0.85 + 0.24 * wave);
          drawFourPointStar(skyCtx, x, y, pulseSize, 0.22, s.rotation, color, alpha, true);
        } else {
          const pulseSize = s.size * (0.86 + 0.25 * wave);
          drawFourPointStar(
            skyCtx,
            x,
            y,
            pulseSize,
            0.18,
            s.rotation + (isStatic ? 0 : Math.sin(seconds * 0.35 + s.phase) * 0.1),
            color,
            alpha,
            true
          );
        }
      }

      // 2. Occasional serene shooting star across the cosmic backdrop
      if (!isStatic) {
        if (!shootingStar && now >= nextShootingStarAt) {
          const startX = width * (0.14 + Math.random() * 0.72);
          const startY = height * (0.05 + Math.random() * 0.3);
          const goingRight = startX < width * 0.55;
          const angle = goingRight
            ? Math.PI * (0.15 + Math.random() * 0.12)
            : Math.PI * (0.73 + Math.random() * 0.12);
          const speed = 0.5 + Math.random() * 0.3;
          shootingStar = {
            x: startX,
            y: startY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            length: 75 + Math.random() * 55,
            life: 0,
            maxLife: 820 + Math.random() * 340,
          };
          nextShootingStarAt = now + 7500 + Math.random() * 5500;
        }

        if (shootingStar) {
          shootingStar.life += dt;
          shootingStar.x += shootingStar.vx * dt;
          shootingStar.y += shootingStar.vy * dt;

          const progress = shootingStar.life / shootingStar.maxLife;
          if (progress >= 1) {
            shootingStar = null;
          } else {
            const fade = Math.sin(progress * Math.PI);
            const speedMag = Math.hypot(shootingStar.vx, shootingStar.vy) || 1;
            const tailX = shootingStar.x - (shootingStar.vx / speedMag) * shootingStar.length;
            const tailY = shootingStar.y - (shootingStar.vy / speedMag) * shootingStar.length;

            skyCtx.save();
            const grad = skyCtx.createLinearGradient(shootingStar.x, shootingStar.y, tailX, tailY);
            grad.addColorStop(0, '#FFF4C2');
            grad.addColorStop(1, '#FFF4C200');
            skyCtx.globalAlpha = fade * 0.78;
            skyCtx.strokeStyle = grad;
            skyCtx.lineWidth = 1.6;
            skyCtx.lineCap = 'round';
            skyCtx.beginPath();
            skyCtx.moveTo(shootingStar.x, shootingStar.y);
            skyCtx.lineTo(tailX, tailY);
            skyCtx.stroke();

            drawFourPointStar(
              skyCtx,
              shootingStar.x,
              shootingStar.y,
              3.8,
              0.22,
              0,
              '#FFF6D6',
              fade * 0.9,
              true
            );
            skyCtx.restore();
          }
        }
      }

      // 3. Mouse stardust sparkle trail on top overlay canvas (z-[55])
      trailCtx.clearRect(0, 0, width, height);
      if (!isStatic && trailSparkles.length > 0) {
        for (let i = trailSparkles.length - 1; i >= 0; i--) {
          const p = trailSparkles[i];
          p.life += dt;
          if (p.life >= p.maxLife) {
            trailSparkles.splice(i, 1);
            continue;
          }
          p.x += p.vx * (dt / 16);
          p.y += p.vy * (dt / 16);
          p.rotation += 0.03 * (dt / 16);

          const remaining = 1 - p.life / p.maxLife;
          const alpha = remaining * 0.86;
          const color = COSMIC_STAR_COLORS[p.colorIndex];
          drawFourPointStar(
            trailCtx,
            p.x,
            p.y,
            p.size * (0.55 + 0.45 * remaining),
            0.22,
            p.rotation,
            color,
            alpha,
            true
          );
        }
      }

      // 4. Smooth animated GIF cursor positioning
      if (!isStatic && isFinePointer && cursorVisible && cursorRef.current) {
        const lerp = Math.min(1, 0.24 * (dt / 16));
        currentX += (targetX - currentX) * lerp;
        currentY += (targetY - currentY) * lerp;
        currentScale += (targetScale - currentScale) * Math.min(1, 0.28 * (dt / 16));
        cursorRef.current.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0) scale(${currentScale.toFixed(3)})`;
      }
    };

    resize();

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(8, now - lastTime));
      lastTime = now;
      renderFrame(now, dt, false);
      rafId = window.requestAnimationFrame(tick);
    };

    const startOrStatic = () => {
      window.cancelAnimationFrame(rafId);
      if (prefersReducedMotion) {
        renderFrame(performance.now(), 16, true);
      } else {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      startOrStatic();
    };

    const handlePointerChange = (e: MediaQueryListEvent) => {
      isFinePointer = e.matches;
      if (!isFinePointer) updateCursorVisibility(false);
    };

    const handleResize = () => {
      resize();
      if (prefersReducedMotion) {
        renderFrame(performance.now(), 16, true);
      }
    };

    startOrStatic();

    window.addEventListener('resize', handleResize);
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('blur', handleMouseLeave);
    reducedMotionQuery.addEventListener('change', handleMotionChange);
    finePointerQuery.addEventListener('change', handlePointerChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('blur', handleMouseLeave);
      reducedMotionQuery.removeEventListener('change', handleMotionChange);
      finePointerQuery.removeEventListener('change', handlePointerChange);
    };
  }, []);

  return (
    <>
      {/* Layer 0: Fixed Deep Cosmic Universe & Nebula Backdrop */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden bg-[#05030D]"
      >
        <img
          src={universeBackdropUrl}
          alt=""
          aria-hidden="true"
          className={`w-full h-full object-cover object-center select-none transition-opacity duration-500 ${
            isDarkMode ? 'opacity-90' : 'opacity-95'
          }`}
        />
        <div
          className={`absolute inset-0 transition-colors duration-500 ${
            isDarkMode
              ? 'bg-gradient-to-b from-[#04020B]/45 via-[#090518]/35 to-[#04020B]/60'
              : 'bg-gradient-to-b from-[#080417]/28 via-[#110828]/22 to-[#070312]/42'
          }`}
        />
      </div>

      {/* Layer 1: Restrained Twinkling Universe Stars (behind page content & cards) */}
      <canvas
        ref={skyCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-[1]"
      />

      {/* Layer 2: Delicate Mouse Stardust Trail (above content, below cursor GIF) */}
      <canvas
        ref={trailCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-[55]"
      />

      {/* Layer 3: Animated Mystic GIF Cursor Follower */}
      <div
        ref={cursorRef}
        aria-hidden="true"
        className="fixed top-0 left-0 pointer-events-none z-[60] opacity-0 transition-opacity duration-200 will-change-transform"
      >
        <img
          src="/mystic-cursor.gif"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-11 h-11 select-none drop-shadow-[0_0_8px_rgba(217,164,65,0.55)]"
        />
      </div>
    </>
  );
};

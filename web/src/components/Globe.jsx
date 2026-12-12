// Evidence atlas: an orthographic globe drawn on canvas. Drag to rotate; hover or focus the list beside
// it for details. Every value shown here is also in the places list, so the canvas never gates data.
import React, { useEffect, useRef, useState } from 'react';
import { geoOrthographic, geoPath, geoGraticule10, geoInterpolate, geoDistance } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import world from 'world-atlas/countries-110m.json';
import { ROLE } from '../meta.jsx';

const LAND = feature(world, world.objects.land);
const BORDERS = mesh(world, world.objects.countries, (a, b) => a !== b);
const GRATICULE = geoGraticule10();
const SPHERE = { type: 'Sphere' };
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function Globe({ nodes = [], hqId = null, activeId = null, onActive, onSelect, spin = true, className = '', label = 'Globe' }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const S = useRef({ rot: [20, -18], target: null, drag: null, hover: null, w: 0, h: 0, born: new Map(), last: 0 });
  const propsRef = useRef({});
  propsRef.current = { nodes, hqId, activeId, onActive, onSelect, spin };
  const [tip, setTip] = useState(null);

  // Ease toward the headquarters (or the centroid) whenever the node set changes.
  useEffect(() => {
    const s = S.current;
    const now = performance.now();
    for (const n of nodes) if (!s.born.has(n.id)) s.born.set(n.id, now + s.born.size * 0 + Math.random() * 500);
    const focus = nodes.find((n) => n.id === hqId) || nodes[0];
    if (focus) s.target = [-focus.lon - 18, Math.max(-50, Math.min(50, -focus.lat * 0.55))];
  }, [nodes, hqId]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv.getContext('2d');
    const s = S.current;
    const proj = geoOrthographic().clipAngle(90).precision(0.4);
    const path = geoPath(proj, ctx);
    let raf;
    const still = reducedMotion();

    const resize = () => {
      const r = wrap.current.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      s.w = r.width; s.h = r.height;
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current);
    resize();

    const visible = (lon, lat) => geoDistance([lon, lat], [-s.rot[0], -s.rot[1]]) < Math.PI / 2 - 0.02;
    const mark = (x, y, r, shape) => {
      ctx.beginPath();
      if (shape === 'diamond') { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r * 1.25, y); ctx.lineTo(x, y + r * 1.25); ctx.lineTo(x - r * 1.25, y); ctx.closePath(); }
      else if (shape === 'square') ctx.rect(x - r, y - r, r * 2, r * 2);
      else if (shape === 'triangle') { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r * 1.15, y + r * 0.9); ctx.lineTo(x - r * 1.15, y + r * 0.9); ctx.closePath(); }
      else ctx.arc(x, y, r, 0, Math.PI * 2);
    };

    const frame = (t) => {
      const { nodes: N, hqId: HQ, activeId: A, spin: SPIN } = propsRef.current;
      const dt = Math.min(64, t - (s.last || t)); s.last = t;
      if (!s.drag) {
        if (s.target) {
          const dl = ((s.target[0] - s.rot[0] + 540) % 360) - 180;
          const dp = s.target[1] - s.rot[1];
          s.rot = [s.rot[0] + dl * 0.045, s.rot[1] + dp * 0.045];
          if (Math.abs(dl) < 0.3 && Math.abs(dp) < 0.3) s.target = null;
        } else if (SPIN && !still && !s.hover) s.rot = [s.rot[0] + dt * 0.0035, s.rot[1]];
      }
      const { w, h } = s;
      const R = Math.max(40, Math.min(w, h) / 2 - 26);
      const cx = w / 2, cy = h / 2;
      proj.translate([cx, cy]).scale(R).rotate([s.rot[0], s.rot[1]]);
      ctx.clearRect(0, 0, w, h);

      // atmosphere
      let g = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.22);
      g.addColorStop(0, 'rgba(86,146,255,0.28)'); g.addColorStop(0.35, 'rgba(86,146,255,0.09)'); g.addColorStop(1, 'rgba(86,146,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, Math.PI * 2); ctx.fill();
      // ocean
      g = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.45, R * 0.05, cx, cy, R);
      g.addColorStop(0, '#182a47'); g.addColorStop(0.55, '#0d1728'); g.addColorStop(1, '#070b13');
      ctx.fillStyle = g; ctx.beginPath(); path(SPHERE); ctx.fill();
      ctx.strokeStyle = 'rgba(150,180,235,0.065)'; ctx.lineWidth = 0.6; ctx.beginPath(); path(GRATICULE); ctx.stroke();
      ctx.fillStyle = '#1c2942'; ctx.beginPath(); path(LAND); ctx.fill();
      ctx.strokeStyle = 'rgba(160,188,240,0.30)'; ctx.lineWidth = 0.7; ctx.beginPath(); path(LAND); ctx.stroke();
      ctx.strokeStyle = 'rgba(160,188,240,0.09)'; ctx.lineWidth = 0.5; ctx.beginPath(); path(BORDERS); ctx.stroke();
      // limb shading
      g = ctx.createRadialGradient(cx, cy, R * 0.62, cx, cy, R);
      g.addColorStop(0, 'rgba(4,6,10,0)'); g.addColorStop(1, 'rgba(4,6,10,0.55)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(170,200,255,0.22)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

      const hq = N.find((n) => n.id === HQ);
      const age = (n) => Math.max(0, Math.min(1, (t - (s.born.get(n.id) ?? 0)) / 900));

      // arcs: evidence flows from each place toward the vendor
      if (hq) {
        for (const n of N) {
          if (n.id === HQ) continue;
          const a = age(n); if (a <= 0) continue;
          const col = n.color || ROLE[n.role]?.color || '#fff';
          const hot = A === n.id || s.hover === n.id;
          ctx.save();
          ctx.globalAlpha = (hot ? 0.95 : A ? 0.18 : 0.5) * a;
          ctx.strokeStyle = col; ctx.lineWidth = hot ? 1.8 : 1.1;
          ctx.setLineDash([3, 5]); ctx.lineDashOffset = still ? 0 : -t * 0.018;
          ctx.beginPath(); path({ type: 'LineString', coordinates: [[n.lon, n.lat], [hq.lon, hq.lat]] }); ctx.stroke();
          ctx.restore();
          if (!still) {
            const k = ((t * 0.00022 + (n.lat + n.lon) * 0.013) % 1 + 1) % 1;
            const pt = geoInterpolate([n.lon, n.lat], [hq.lon, hq.lat])(k);
            if (visible(pt[0], pt[1])) {
              const [px, py] = proj(pt);
              ctx.save(); ctx.globalAlpha = (A && !hot ? 0.25 : 1) * a; ctx.shadowColor = col; ctx.shadowBlur = 10; ctx.fillStyle = '#fff';
              ctx.beginPath(); ctx.arc(px, py, 1.7, 0, Math.PI * 2); ctx.fill(); ctx.restore();
            }
          }
        }
      }
      // nodes
      s.screen = [];
      const order = [...N].sort((a, b) => (a.id === HQ) - (b.id === HQ));
      for (const n of order) {
        if (!visible(n.lon, n.lat)) continue;
        const a = age(n); if (a <= 0) continue;
        const [x, y] = proj([n.lon, n.lat]);
        const role = ROLE[n.role] || ROLE.data;
        const col = n.color || role.color;
        const hot = A === n.id || s.hover === n.id;
        const isHq = n.id === HQ || n.role === 'vendor';
        const r = (isHq ? 5.5 : 3.6 + Math.min(3, (n.mentions?.length || 1) * 0.5)) * (0.4 + 0.6 * a);
        s.screen.push({ id: n.id, x, y, n });
        ctx.save();
        ctx.globalAlpha = A && !hot && !isHq ? 0.35 : 1;
        if (!still || hot) {
          const ph = still ? 0.5 : ((t * 0.0009 + (n.lon + 180) / 360) % 1);
          ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.globalAlpha *= (1 - ph) * 0.7;
          ctx.beginPath(); ctx.arc(x, y, r + 3 + ph * (isHq ? 20 : 12), 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = A && !hot && !isHq ? 0.35 : 1;
        }
        ctx.shadowColor = col; ctx.shadowBlur = hot ? 18 : 10;
        ctx.fillStyle = col; mark(x, y, r, role.shape); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = '#070b13'; ctx.lineWidth = 2; mark(x, y, r, role.shape); ctx.stroke(); // 2px surface ring
        ctx.fillStyle = col; mark(x, y, r - 1, role.shape); ctx.fill();
        if (isHq || hot) {
          const text = n.label || n.place;
          ctx.font = '500 11.5px "Hanken Grotesk Variable", system-ui, sans-serif';
          const tw = ctx.measureText(text).width;
          const lx = x + r + 8, ly = y - 9;
          ctx.fillStyle = 'rgba(7,10,16,0.82)'; ctx.beginPath(); ctx.roundRect(lx - 5, ly - 2, tw + 10, 19, 5); ctx.fill();
          ctx.fillStyle = '#ece7db'; ctx.textBaseline = 'middle'; ctx.fillText(text, lx, ly + 8);
        }
        ctx.restore();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const nearest = (e) => {
      const r = cv.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      let best = null, bd = 22; // generous hit area, larger than the mark
      for (const p of s.screen || []) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
      return { best, x, y };
    };
    const down = (e) => { s.drag = { x: e.clientX, y: e.clientY, rot: [...s.rot], moved: false }; s.target = null; cv.setPointerCapture(e.pointerId); };
    const move = (e) => {
      if (s.drag) {
        const dx = e.clientX - s.drag.x, dy = e.clientY - s.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) s.drag.moved = true;
        const k = 0.28;
        s.rot = [s.drag.rot[0] + dx * k, Math.max(-80, Math.min(80, s.drag.rot[1] - dy * k))];
        setTip(null);
        return;
      }
      const { best, x, y } = nearest(e);
      const id = best?.id || null;
      if (id !== s.hover) { s.hover = id; propsRef.current.onActive?.(id); }
      cv.style.cursor = best ? 'pointer' : 'grab';
      setTip(best ? { x, y, n: best.n } : null);
    };
    const up = (e) => {
      const wasDrag = s.drag?.moved; s.drag = null;
      if (!wasDrag) { const { best } = nearest(e); if (best) propsRef.current.onSelect?.(best.n); }
    };
    const leave = () => { if (s.hover) { s.hover = null; propsRef.current.onActive?.(null); } setTip(null); };
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointerleave', leave); };
  }, []);

  return (
    <div ref={wrap} className={`globe ${className}`}>
      <canvas ref={canvas} role="img" aria-label={`${label}. ${nodes.length} places plotted; the same places are listed next to the globe.`} />
      {tip && (
        <div className="tooltip globe-tip" style={{ left: Math.min(tip.x + 14, (S.current.w || 0) - 250), top: tip.y + 14 }}>
          <div className="tip-value">{tip.n.label || tip.n.place}</div>
          <div className="tip-row"><span className="key-dot" style={{ background: tip.n.color || ROLE[tip.n.role]?.color }} />{tip.n.sub || ROLE[tip.n.role]?.label}{tip.n.label ? ` · ${tip.n.place}` : ''}</div>
          {tip.n.mentions?.slice(0, 2).map((m, i) => <div key={i} className="tip-quote">“{m.snippet}”</div>)}
          {tip.n.mentions?.length > 2 && <div className="tip-more">+{tip.n.mentions.length - 2} more mentions</div>}
        </div>
      )}
    </div>
  );
}

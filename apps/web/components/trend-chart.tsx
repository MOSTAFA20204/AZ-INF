'use client';

import { useState } from 'react';
import { money } from '@/lib/format';

interface Point { month: string; actual: string; estimated: string }

const H = 220;
const PAD = { top: 12, right: 8, bottom: 28, left: 60 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? v;
}

/** Monthly cost, actual (solid) stacked under estimated (hatched), so estimates are never read as billed money. */
export function TrendChart({ points, currency }: { points: Point[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 520;
  const max = niceMax(Math.max(...points.map((p) => Number(p.actual) + Number(p.estimated)), 0));
  const innerW = width - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / Math.max(points.length, 1);
  const barW = Math.min(36, slot * 0.6);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const hp = hover !== null ? points[hover] : null;

  return (
    <div style={{ position: 'relative' }}>
      <div className="legend">
        <span><i style={{ background: 'var(--series-actual)' }} />Actual (billed)</span>
        <span><i style={{ background: 'repeating-linear-gradient(45deg, var(--series-estimated) 0 2px, transparent 2px 4px)', border: '1px solid var(--series-estimated)' }} />Estimated (price book)</span>
      </div>
      <svg viewBox={`0 0 ${width} ${H}`} width="100%" role="img" aria-label="Monthly infrastructure cost, actual versus estimated">
        <defs>
          <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="var(--series-estimated)" opacity="0.35" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="var(--series-estimated)" strokeWidth="2.5" />
          </pattern>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={t === 0 ? 1 : 0.5} />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize="13" fill="var(--text-muted)">{money(String(t), currency).replace(/\.00$/, '')}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const a = Number(p.actual);
          const e = Number(p.estimated);
          const x = PAD.left + slot * i + (slot - barW) / 2;
          const aTop = y(a);
          const eTop = y(a + e);
          const gap = a > 0 && e > 0 ? 2 : 0;
          return (
            <g key={p.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={innerH} fill="transparent" />
              {a > 0 && <rect x={x} y={aTop} width={barW} height={y(0) - aTop} rx={e > 0 ? 0 : 4} fill="var(--series-actual)" />}
              {e > 0 && <rect x={x} y={eTop} width={barW} height={Math.max(aTop - eTop - gap, 1)} rx={4} fill="url(#hatch)" />}
              <text x={PAD.left + slot * i + slot / 2} y={H - 6} textAnchor="middle" fontSize="13" fill={hover === i ? 'var(--text-primary)' : 'var(--text-muted)'}>{new Date(`${p.month}-01T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' })}</text>
            </g>
          );
        })}
      </svg>
      {hp && hover !== null && (
        <div className="tooltip" style={{ left: `${((PAD.left + slot * hover + slot / 2) / width) * 100}%`, top: 24, transform: 'translateX(-50%)' }}>
          <strong>{hp.month}</strong>
          <div>Actual: {money(hp.actual, currency)}</div>
          <div>Estimated: {money(hp.estimated, currency)}</div>
        </div>
      )}
      <details>
        <summary>Table view</summary>
        <table>
          <thead><tr><th>Month</th><th className="num">Actual</th><th className="num">Estimated</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.month}><td>{p.month}</td><td className="num">{money(p.actual, currency)}</td><td className="num">{money(p.estimated, currency)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

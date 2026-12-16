'use client';

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './icons';

export interface FlowNode { id: string; title: string; meta?: string; figure?: ReactNode; badge?: string }
export interface FlowLane { title: string; icon?: string; nodes: FlowNode[] }
export interface FlowLink { from: string; to: string; label?: string }

interface Wire { d: string; lx: number; ly: number; label?: string }

/**
 * Lineage-style diagram: lanes of node cards, joined by elbow connectors whose dark pills carry the
 * amount or share. Positions are measured from the rendered cards, so the layout stays pure CSS.
 */
export function Flow({ lanes, links, ariaLabel }: { lanes: FlowLane[]; links: FlowLink[]; ariaLabel: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const rect = (id: string) => el.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.getBoundingClientRect();
      const out: Wire[] = [];
      for (const l of links) {
        const a = rect(l.from);
        const b = rect(l.to);
        if (!a || !b) continue;
        const x1 = a.right - box.left;
        const y1 = a.top + a.height / 2 - box.top;
        const x2 = b.left - box.left;
        const y2 = b.top + b.height / 2 - box.top;
        const mx = (x1 + x2) / 2;
        const r = Math.min(8, Math.abs(y2 - y1) / 2);
        const dir = y2 > y1 ? 1 : -1;
        const d = Math.abs(y2 - y1) < 1
          ? `M${x1},${y1} H${x2}`
          : `M${x1},${y1} H${mx - r} Q${mx},${y1} ${mx},${y1 + dir * r} V${y2 - dir * r} Q${mx},${y2} ${mx + r},${y2} H${x2}`;
        out.push({ d, lx: mx, ly: y2, label: l.label });
      }
      setWires(out);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [lanes, links]);

  return (
    <div ref={root} className="flow" style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))` }} role="img" aria-label={ariaLabel}>
      <svg className="wires" aria-hidden="true">
        {wires.map((w, i) => <path key={i} d={w.d} fill="none" stroke="#1f2937" strokeWidth="1.25" />)}
      </svg>
      {wires.map((w, i) => (w.label ? <span key={i} className="link-pill" style={{ left: w.lx, top: w.ly }}>{w.label}</span> : null))}
      {lanes.map((lane) => (
        <div key={lane.title} className="lane">
          <div className="lane-title">{lane.icon ? <Icon name={lane.icon} /> : null}{lane.title}</div>
          <div className="lane-body">
          {lane.nodes.map((n) => (
            <div key={n.id} className="node" data-node={n.id}>
              {n.badge ? <span className="badge-top">{n.badge}</span> : null}
              <div className="title" title={n.title}>{n.title}</div>
              {n.meta ? <div className="meta">{n.meta}</div> : null}
              {n.figure ? <div className="figure">{n.figure}</div> : null}
            </div>
          ))}
          </div>
        </div>
      ))}
    </div>
  );
}

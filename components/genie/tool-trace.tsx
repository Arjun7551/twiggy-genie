"use client";

import { useState } from "react";
import type { ToolTraceItem } from "./types";

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Restaurant Search",
  get_menu: "Menu Lookup",
  view_cart: "Cart Check",
  add_to_cart: "Add to Cart",
  preview_order: "Order Preview",
  track_order: "Order Tracker",
  cancel_order: "Order Cancellation",
  place_order: "Order Placement",
};

export function ToolTraceList({ traces }: { traces: ToolTraceItem[] }) {
  const [expanded, setExpanded] = useState(false);

  if (!traces.length) return null;

  return (
    <div className="mb-3 rounded-xl border border-forest/15 bg-ivory/80 px-3 py-2 text-xs">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-2 text-left font-medium text-forest focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
      >
        <span className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-saffron" aria-hidden="true" />
          <span>
            {traces.some((t) => t.status === "running")
              ? "Working on your request..."
              : `Used ${traces.length} tool${traces.length === 1 ? "" : "s"}`}
          </span>
        </span>
        <span className="font-mono text-[11px] text-forest/70">
          {expanded ? "Hide" : "Details"}
        </span>
      </button>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {traces.map((trace) => {
          const badgeStyle =
            trace.status === "running"
              ? "border-saffron bg-saffron/20 text-forest animate-pulse"
              : trace.status === "ok"
                ? "border-forest/20 bg-sage text-forest"
                : "border-terracotta/50 bg-terracotta/15 text-forest";

          return (
            <span
              key={trace.callId}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${badgeStyle}`}
            >
              <span>{TOOL_LABELS[trace.tool] ?? trace.tool}</span>
              <span aria-hidden="true">·</span>
              <span>
                {trace.status === "running"
                  ? "running"
                  : trace.status === "ok"
                    ? "done"
                    : trace.status}
              </span>
            </span>
          );
        })}
      </div>

      {expanded && (
        <ul className="mt-2 space-y-1.5 border-t border-forest/10 pt-2">
          {traces.map((trace) => (
            <li key={`${trace.callId}-detail`} className="text-forest/85">
              <span className="font-mono font-semibold text-forest">
                {trace.tool}:
              </span>{" "}
              <span>{trace.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

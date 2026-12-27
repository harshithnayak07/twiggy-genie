import React, { useId, useState } from "react";
import {
  AlertCircle, Bike, CheckCircle2, ChevronDown, LoaderCircle, Package, Receipt, Search,
  ShoppingBag, Sparkle, UtensilsCrossed, XCircle,
} from "lucide-react";
import { toolLabel, toolSummary } from "./format.js";

const toolIcons = {
  search_restaurants: Search,
  get_menu: UtensilsCrossed,
  add_to_cart: ShoppingBag,
  view_cart: ShoppingBag,
  preview_order: Receipt,
  place_order: Package,
  track_order: Bike,
  cancel_order: XCircle,
};

function ToolIcon({ name, size = 15 }) {
  const Icon = toolIcons[name] || Sparkle;
  return <Icon size={size} aria-hidden="true" />;
}

export function ToolTrace({ tools, streaming }) {
  const [manual, setManual] = useState(null);
  const panelId = useId();
  const expanded = manual ?? streaming;
  const failed = tools.some((tool) => !tool.ok);
  const labels = [...new Set(tools.map((tool) => toolLabel(tool.name).label))];
  const countLabel = `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`;
  const summary = streaming
    ? `Using tools · ${countLabel}`
    : `${countLabel} · ${labels.join(", ")}`;

  return (
    <div className={`tool-trace${streaming ? " is-active" : ""}`}>
      <button
        type="button"
        className="tool-toggle"
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        onClick={() => setManual(!expanded)}
      >
        <span className={`tool-toggle-icon${streaming ? " is-working" : failed ? " is-failed" : ""}`}>
          {streaming ? <LoaderCircle size={16} aria-hidden="true" /> : failed ? <AlertCircle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
        </span>
        <span className="tool-toggle-label">{summary}</span>
        <ChevronDown className="tool-chevron" size={16} aria-hidden="true" />
      </button>
      {expanded && (
        <div className="tool-panel" id={panelId}>
          <ol className="tool-steps">
            {tools.map((tool, index) => {
              const label = toolLabel(tool.name).label;
              return (
                <li key={`${tool.name}-${index}`} className={`tool-step${tool.ok ? "" : " is-failed"}`}>
                  <span className="tool-step-icon"><ToolIcon name={tool.name} /></span>
                  <span className="tool-step-copy">
                    <strong>{label}</strong>
                    <small>{toolSummary(tool.name, tool.ok, tool.result)}</small>
                  </span>
                  <span className="tool-step-state" aria-label={tool.ok ? "Completed" : "Failed"}>
                    {tool.ok ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                  </span>
                </li>
              );
            })}
            {streaming && (
              <li className="tool-step tool-working">
                <span className="tool-step-icon is-working"><LoaderCircle size={15} aria-hidden="true" /></span>
                <span className="working-dots" aria-label="Working">
                  <span /><span /><span />
                </span>
              </li>
            )}
          </ol>
        </div>
      )}
    </div>
  );
}

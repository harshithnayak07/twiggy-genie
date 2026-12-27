import React from "react";
import { Sparkle } from "lucide-react";

export function Brand({ href = "#top" }) {
  return (
    <a className="brand" href={href} aria-label="Twiggy Genie home">
      <span className="brand-mark"><Sparkle size={22} strokeWidth={1.8} fill="currentColor" aria-hidden="true" /></span>
      <span>twiggy<span className="brand-accent">genie</span></span>
    </a>
  );
}

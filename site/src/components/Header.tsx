"use client";
// Header look ported from tesseracqlabs.com (components/site/shell/header.tsx): fixed bar, the TL mark and wordmark,
// ghost nav buttons, one primary parallelogram CTA, a ground scrim over the scene, hides on scroll down and returns on
// scroll up. State is written to data attributes (no re-render per scroll frame).
import { useEffect, useRef } from "react";
import { LogoMark } from "./LogoMark";

const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#eval", label: "Eval" },
  { href: "#credits", label: "Credits" },
];
const HIDE_AFTER = 48;
const SHOW_AFTER = 12;
const SOLID_AFTER = 80;

export default function Header() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const h = ref.current;
    if (!h) return;
    let last = scrollY, acc = 0, raf = 0;
    const set = (k: string, v: string) => { if (h.getAttribute(k) !== v) h.setAttribute(k, v); };
    const update = () => {
      raf = 0;
      const y = Math.max(0, scrollY), d = y - last;
      last = y;
      set("data-solid", String(y > SOLID_AFTER));
      acc = Math.sign(d) === Math.sign(acc) ? acc + d : d;
      const focusInside = h.contains(document.activeElement) && document.activeElement !== document.body;
      if (acc > HIDE_AFTER && y > SOLID_AFTER && !focusInside) set("data-hidden", "true");
      else if (acc < -SHOW_AFTER || y <= SOLID_AFTER) set("data-hidden", "false");
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    addEventListener("scroll", onScroll, { passive: true });
    return () => { removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  return (
    <header ref={ref} className="tq-header" data-solid="false" data-hidden="false" data-reveal onFocus={() => ref.current?.setAttribute("data-hidden", "false")}>
      <div className="tq-bar">
        <a href="https://tesseracqlabs.com" className="tq-brand" aria-label="Tesseracq Labs, home">
          <LogoMark className="tq-brand-mark" />
          <span className="tq-brand-word">Tesseracq Labs</span>
          <span className="tq-brand-product t-meta" aria-hidden="true">Tesseracq3d Search</span>
        </a>
        <div className="tq-tools">
          <nav aria-label="Sections" className="tq-nav">
            <ul>
              {NAV.map((n) => (
                <li key={n.href}>
                  <a href={n.href} className="tq-btn" data-variant="ghost">
                    <span className="tq-btn__shape" aria-hidden="true"><span className="tq-btn__slab" /></span>
                    <span>{n.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <a href="https://tesseracqlabs.com/contact" className="tq-btn tq-cta" data-variant="primary">
            <span className="tq-btn__shape" aria-hidden="true"><span className="tq-btn__slab" /></span>
            <span className="max-[520px]:hidden">Start a project</span>
            <span className="min-[521px]:hidden">Contact</span>
          </a>
        </div>
      </div>
    </header>
  );
}

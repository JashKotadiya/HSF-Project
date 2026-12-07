"use client";

import type { PointerEvent, ReactNode } from "react";

type Tag = "div" | "section" | "article";

/** Raised card. Feature cards carry a low-opacity pointer spotlight. */
export default function CardSurface({
  as = "div",
  feature = false,
  still = false,
  className = "",
  children,
}: {
  as?: Tag;
  feature?: boolean;
  still?: boolean;
  className?: string;
  children: ReactNode;
}) {
  function track(event: PointerEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - bounds.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - bounds.top}px`);
  }

  const classes = ["hsf-card", feature ? "hsf-card-feature" : "", still ? "hsf-card-still" : "", className]
    .filter(Boolean)
    .join(" ");

  if (as === "section") {
    return (
      <section className={classes} onPointerMove={feature ? track : undefined}>
        {children}
      </section>
    );
  }
  if (as === "article") {
    return (
      <article className={classes} onPointerMove={feature ? track : undefined}>
        {children}
      </article>
    );
  }
  return (
    <div className={classes} onPointerMove={feature ? track : undefined}>
      {children}
    </div>
  );
}

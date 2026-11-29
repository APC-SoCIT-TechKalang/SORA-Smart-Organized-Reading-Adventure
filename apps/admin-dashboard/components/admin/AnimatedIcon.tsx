"use client";

import { useEffect, useState, type ComponentType } from "react";
import UseAnimations from "react-useanimations";
import bookOpen from "react-useanimations/lib/bookOpen";
import gift from "react-useanimations/lib/gift";
import users from "react-useanimations/lib/users";
import barChart from "react-useanimations/lib/barChart";
import checkCircle from "react-useanimations/lib/checkCircle";
import type { Animation, Interaction } from "react-useanimations";
import type { LucideProps } from "lucide-react";

const icons = { bookOpen, gift, users, barChart, checkCircle } satisfies Record<string, Animation>;
export type AdminAnimatedIconName = keyof typeof icons;

/** Staff icons play only on interaction; repeated data rows keep their static Lucide icons. */
export function AnimatedIcon({ name, size = 18, active = false, trigger = "hover", autoplay = false, fallback: Fallback, tone = "standard" }: {
  name: AdminAnimatedIconName;
  size?: number;
  active?: boolean;
  trigger?: "hover" | "click" | "state";
  autoplay?: boolean;
  fallback?: ComponentType<LucideProps>;
  tone?: "standard" | "success";
}) {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  const interaction: Interaction = trigger === "click" ? "click-replay" : trigger === "state" ? "click-toggle" : "hover";
  const strokeColor = tone === "success" ? "currentColor" : "var(--ui-icon-gold)";
  return <span className={`admin-animated-icon inline-flex shrink-0 items-center justify-center leading-none motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-focus-visible:-translate-y-0.5 ${tone === "success" ? "is-semantic" : ""}`} aria-hidden="true">
    {reducedMotion && Fallback ? <Fallback size={size} color={strokeColor} /> : <UseAnimations animation={icons[name]} interaction={interaction} size={size} strokeColor={strokeColor} active={active} autoplay={autoplay && !reducedMotion} loop={false} speed={1.1} />}
  </span>;
}

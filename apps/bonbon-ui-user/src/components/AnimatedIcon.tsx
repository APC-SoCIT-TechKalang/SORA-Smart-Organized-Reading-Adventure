import { useEffect, useState, type CSSProperties, type ComponentType } from 'react';
import UseAnimations from 'react-useanimations';
import bookOpen from 'react-useanimations/lib/bookOpen';
import bookmark from 'react-useanimations/lib/bookmark';
import clock from 'react-useanimations/lib/clock';
import explore from 'react-useanimations/lib/explore';
import filter from 'react-useanimations/lib/filter';
import gift from 'react-useanimations/lib/gift';
import menu from 'react-useanimations/lib/menu';
import searchToX from 'react-useanimations/lib/searchToX';
import type { Animation, Interaction } from 'react-useanimations';
import type { LucideProps } from 'lucide-react';
import './animated-icon.css';

const icons = { bookOpen, bookmark, clock, explore, filter, gift, menu, search: searchToX } satisfies Record<string, Animation>;
export type AnimatedIconName = keyof typeof icons;

type Props = {
  name: AnimatedIconName;
  size?: number;
  color?: string;
  trigger?: 'hover' | 'click' | 'state';
  speed?: number;
  active?: boolean;
  disabled?: boolean;
  loading?: boolean;
  label?: string;
  fallback?: ComponentType<LucideProps>;
  variant?: 'reader' | 'admin';
  className?: string;
};

/** Visual only: keep click handlers and accessible names on the owning button. */
export function AnimatedIcon({ name, size = 20, color = 'var(--ui-icon-gold)', trigger = 'hover', speed = 1, active = false, disabled = false, loading = false, label, fallback: Fallback, variant = 'reader', className = '' }: Props) {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  const animation = icons[name];
  const interaction: Interaction = trigger === 'click' ? 'click-replay' : trigger === 'state' ? 'click-toggle' : 'hover';
  const style = { '--app-icon-color': color } as CSSProperties;
  return <span className={`app-animated-icon app-animated-icon--${variant} ${loading ? 'is-loading' : ''} ${className}`} style={style} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    {(disabled || reducedMotion) && Fallback ? <Fallback size={size} color={color} aria-hidden="true" /> : <UseAnimations animation={animation} size={size} strokeColor={color} interaction={interaction} active={active} autoplay={false} loop={false} speed={speed} />}
  </span>;
}

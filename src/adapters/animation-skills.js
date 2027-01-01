/** Motion-design and animation-skill recipes, kept data-driven for GitHub use. */
import { Timeline, EASING, spring } from '../core/timeline.js';

export const ANIMATION_RECIPES = Object.freeze({
  'cinematic-entrance': { easing: 'easeOutExpo', duration: 1.1, stagger: 0.08 },
  'spring-card': { mass: 0.8, damping: 11, stiffness: 120 },
  'kinetic-type': { easing: 'easeOutBack', duration: 0.65, stagger: 0.06 },
  'camera-push': { easing: 'easeInOutCubic', duration: 4, from: 1.15, to: 1 },
});

export function buildRecipe(name, timeline, target, options = {}) {
  const recipe = ANIMATION_RECIPES[name] || ANIMATION_RECIPES['cinematic-entrance'];
  const start = options.start || 0;
  timeline.addClip({ id: `${name}-${target}`, start, duration: recipe.duration || 1, onUpdate: p => {
    const e = (EASING[recipe.easing] || EASING.smooth)(p);
    if (target && typeof target === 'object') {
      if (target.opacity !== undefined) target.opacity = e;
      if (target.y !== undefined) target.y = (1-e) * 30;
    }
  }});
  return timeline;
}

export function springValue(frame, fps, options = {}) {
  return spring({ frame, fps, ...options });
}

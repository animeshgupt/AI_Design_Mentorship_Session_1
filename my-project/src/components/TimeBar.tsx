import { partColor, type SessionPart } from '@/lib/sessionParts';

/** The bar over a card on Today, as wide as the card and in the colour of its part of the session
 *  (warm-up, technique, new material, fun). On a phone it stands to the left of the card, as tall as it. A blurred copy underneath makes a very faint glow. */
export default function TimeBar({ part }: { part: SessionPart }) {
  const color = { background: partColor(part) };
  return (
    <div className="relative h-2 max-sm:h-auto max-sm:w-2 max-sm:shrink-0" aria-hidden>
      <div className="pointer-events-none absolute inset-0 rounded-full opacity-25 blur-md dark:opacity-35" style={color} />
      <div data-bar className="relative h-full rounded-full" style={color} />
    </div>
  );
}

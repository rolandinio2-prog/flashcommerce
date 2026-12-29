import { NavIcon } from "./ops-strip";
import s from "./ops-orders.module.css";

/** The photo of a sold product; a bag when the store has none. Decorative: the name goes beside it. */
export default function ProductPhoto({ src, size = "s" }: { src: string | null | undefined; size?: "s" | "m" | "l" | "xl" }) {
  return (
    <span className={s.photo} data-size={size} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- served by the API with its own size and cache */}
      {src ? <img src={src} alt="" loading="lazy" /> : <NavIcon name="bag" size={18} />}
    </span>
  );
}

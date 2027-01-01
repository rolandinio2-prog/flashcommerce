"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";

import { formatMoney } from "../../../lib/money";
import { type FeedVideo, getVideosFeed, trackVideo } from "../../../lib/videos-api";
import { isCartActionPending } from "./cart-action-queue";
import { cartLineKey, type Product } from "./cart-model";
import { useCatalog } from "./catalog-context";
import { storeInitials } from "./customer-order-labels";
import type { Catalog } from "./flash-menu-client";
import { Icon } from "./fp-icons";
import type { Picked, SizeWord } from "./garment-picker";
import { cannotIncrease } from "./order-product-card";
import { ProductVideoPlayer } from "./product-video";
import { StoreSauces } from "./store-catalog";
import { ColeccionFacts, Photo, Sheet, goTo, useProduct } from "./store-coleccion";
import { noSubscribe, partOfFastPay } from "./store-header";
import { useBranchInfo } from "./store-info-bar";
import e from "./store-escaparate.module.css";

/**
 * Escaparate (design/modelos/fastpay-modelos.pen: d22xaZ computer, BQwTj phone, XZiYQ and selPl «Ver todo», i7D5Wa the
 * card, hX9Fv and EARs5 without photos or videos): one showcase whose tabs change what is in it. There is no second catalog.
 */

/** Its words come from the server (`showcaseWords`): the store never asks which category it is. */
export type Showcase = {
  size: SizeWord;
  picksTab: string;
  browse: string;
  title: string;
  videosTitle: string;
  picks: string[];
  phrases: string[];
  notice: { text: string; link: string | null; categoryId: string | null } | null;
};
const PLAIN: Showcase = { size: "Tamaño", picksTab: "Destacados", browse: "Ver los productos", title: "Nuestros productos", videosTitle: "Videos", picks: [], phrases: [], notice: null };
const showcaseOf = (catalog: Catalog) => catalog.tenant.showcase ?? PLAIN;

const SHOWCASE_ID = "order-catalog";
const VIDEOS_ID = "escaparate-videos";
/** A row of cards ends with «Ver los N»; the open list grows by this many. */
const PAGE = 12;
/** More videos than these are in the videos page. */
const VIDEOS = 4;

/** The store's videos. Without them, or if they fail to load, the store simply has no videos section. */
export function useStoreVideos(enabled: boolean, tenant: string, branch: string) {
  const [videos, setVideos] = useState<FeedVideo[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getVideosFeed(tenant, branch, controller.signal).then((list) => { if (!controller.signal.aborted) setVideos(list); }, () => undefined);
    return () => controller.abort();
  }, [enabled, tenant, branch]);
  return videos;
}

const scrollBehavior = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

export function EscaparateCover({ atTable, hasVideos, orderTotal, onOpenOrders, onOpenCart }: { atTable: boolean; hasVideos: boolean; orderTotal: string | null; onOpenOrders: () => void; onOpenCart: () => void }) {
  const { catalog, visibleCategories, setCategoryFilter } = useCatalog();
  const t = catalog.tenant;
  const words = showcaseOf(catalog);
  const { notice } = words;
  const showBack = useSyncExternalStore(noSubscribe, partOfFastPay, () => false) && !atTable;
  const info = useBranchInfo(t.code, catalog.branch.code);
  const follow = () => {
    if (notice?.categoryId && visibleCategories.some((g) => g.id === notice.categoryId && !g.saucePromotion)) setCategoryFilter(notice.categoryId);
    goTo(SHOWCASE_ID);
  };
  return (
    <>
      {notice && <p className={e.notice}><span>{notice.text}</span>{notice.link && <button type="button" onClick={follow}>{notice.link}</button>}</p>}
      <div className={e.bar}>
        <div className={e.links}>
          {showBack && <a href="/tiendas" className={e.chip} aria-label="Volver a FastPay"><Icon name="arrowLeft" size={18} /><span>FastPay</span></a>}
          <nav aria-label={t.name} className={e.nav}>
            <button type="button" onClick={() => goTo(SHOWCASE_ID)}>{words.title}</button>
            {hasVideos && <button type="button" onClick={() => goTo(VIDEOS_ID)}>{words.videosTitle}</button>}
          </nav>
        </div>
        <div className={e.brand}>
          {t.logoUrl
            // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
            ? <img src={t.logoUrl} alt="" width={44} height={44} className={e.logo} />
            : <span aria-hidden="true" className={`${e.logo} ${e.initials}`}>{storeInitials(t.name)}</span>}
          <p>{t.name}</p>
        </div>
        <div className={e.tools}>
          <button type="button" className={e.orders} aria-haspopup="dialog" onClick={onOpenOrders}><Icon name="orders" size={20} /><span>Mis pedidos</span></button>
          {orderTotal && <button type="button" className={e.order} aria-haspopup="dialog" onClick={onOpenCart}>Mi pedido, {orderTotal}</button>}
        </div>
      </div>
      {info && !info.open && <p className={e.closed} role="status">No recibe pedidos por ahora</p>}
      <section className={`${e.cover} ${t.coverUrl ? "" : e.plain}`} aria-labelledby="escaparate-title">
        {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
        {t.coverUrl && <img src={t.coverUrl} alt="" fetchPriority="high" />}
        <div className={e.lead}>
          <h1 id="escaparate-title">{t.coverTitle ?? t.name}</h1>
          {t.welcomeMessage && <p>{t.welcomeMessage}</p>}
          <button type="button" className={e.white} onClick={() => goTo(SHOWCASE_ID)}>{words.browse}</button>
        </div>
      </section>
    </>
  );
}

const PICKS = "picks", ALL = "all";

export function EscaparateShowcase({ videos }: { videos: FeedVideo[] }) {
  const { catalog, visibleCategories, categoryFilter, setCategoryFilter } = useCatalog();
  const words = showcaseOf(catalog);
  const groups = visibleCategories.filter((g) => !g.saucePromotion && g.products.length > 0);
  const everything = groups.flatMap((g) => g.products);
  const picks = words.picks.flatMap((id) => everything.find((p) => p.id === id) ?? []);
  const [open, setOpen] = useState(false);
  const [onPicks, setOnPicks] = useState(true);

  const tabbed = groups.length > 1;
  const category = tabbed ? groups.find((g) => g.id === categoryFilter) : undefined;
  const tab = category?.id ?? (tabbed && picks.length > 0 && onPicks ? PICKS : ALL);
  const products = category ? category.products : tab === PICKS ? picks : everything;
  const tabs = [
    ...(picks.length ? [{ id: PICKS, name: words.picksTab }] : []),
    // «Todo» comes with «Ver todo»; without chosen products it is where the showcase starts.
    ...(open || !picks.length || tab === ALL ? [{ id: ALL, name: "Todo" }] : []),
    ...groups.map((g) => ({ id: g.id, name: g.name })),
  ];
  const choose = (id: string) => {
    setOnPicks(id === PICKS);
    setCategoryFilter(id === PICKS || id === ALL ? null : id);
  };
  const toggle = () => {
    if (!open) choose(ALL);
    else if (tab === ALL && picks.length) choose(PICKS);
    setOpen(!open);
  };

  const tabsBox = useRef<HTMLDivElement>(null);
  // The chosen tab stays in view, also when the notice chose it. Only sideways: the page does not move.
  useEffect(() => {
    const box = tabsBox.current, chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chosen) return;
    const a = box.getBoundingClientRect(), b = chosen.getBoundingClientRect();
    if (b.left < a.left + 16 || b.right > a.right - 16) box.scrollTo({ left: box.scrollLeft + b.left - a.left - 16, behavior: scrollBehavior() });
  }, [tab]);

  return (
    <>
      <div className={e.tint}>
        <section id={SHOWCASE_ID} tabIndex={-1} className={e.showcase} aria-labelledby="escaparate-showcase">
          <div className={e.head}>
            <h2 id="escaparate-showcase">{words.title}</h2>
            {(tabbed || everything.length > 4) && <button type="button" className={e.toggle} aria-expanded={open} onClick={toggle}>{open ? "Ver menos" : "Ver todo"}<Icon name="chevron" size={18} /></button>}
            {tabbed && (
              <div ref={tabsBox} role="group" aria-label="Filtrar productos" className={e.tabs} data-many={tabs.length > 6 || undefined}>
                {tabs.map((x) => <button key={x.id} type="button" aria-pressed={x.id === tab} onClick={() => choose(x.id)}>{x.name}</button>)}
              </div>
            )}
          </div>
          {products.length === 0 ? <p className={e.empty} role="status">Los productos estarán disponibles pronto.</p>
            : open ? <Grid key={tab} products={products} /> : <Row key={tab} products={products} onAll={() => setOpen(true)} />}
        </section>
        {words.phrases.length > 0 && <Tape phrases={words.phrases} />}
      </div>
      <div className={e.sauces}><StoreSauces /></div>
      {videos.length > 0 && <Videos videos={videos} title={words.videosTitle} />}
      <div className={e.facts}><ColeccionFacts /></div>
    </>
  );
}

function Grid({ products }: { products: Product[] }) {
  const [count, setCount] = useState(PAGE);
  const list = useRef<HTMLUListElement>(null);
  const more = () => {
    setCount(count + PAGE);
    // The first new product takes the focus: the button moves away, or goes.
    window.setTimeout(() => list.current?.querySelectorAll<HTMLButtonElement>("h3 button")[count]?.focus({ preventScroll: true }), 0);
  };
  return (
    <>
      <ul ref={list} className={e.grid}>{products.slice(0, count).map((p) => <li key={p.id}><Card product={p} /></li>)}</ul>
      {count < products.length && <button type="button" className={e.more} onClick={more}>Ver más productos</button>}
    </>
  );
}

function Row({ products, onAll }: { products: Product[]; onAll: () => void }) {
  const track = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState({ back: false, next: false });
  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const back = el.scrollLeft > 2, next = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setMore((m) => (m.back === back && m.next === next ? m : { back, next }));
  }, []);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  const step = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const end = el.scrollWidth - el.clientWidth;
    const left = Math.max(0, Math.min(end, el.scrollLeft + direction * el.clientWidth * 0.7));
    // At the end this arrow goes away: the focus moves to the product at that end instead of getting lost.
    if (left <= 2 || left >= end - 2) {
      const buttons = el.querySelectorAll<HTMLButtonElement>("h3 button");
      buttons[direction === 1 ? buttons.length - 1 : 0]?.focus({ preventScroll: true });
    }
    el.scrollTo({ left, behavior: scrollBehavior() });
  };
  return (
    <div className={e.row}>
      <ul ref={track} className={e.track} onScroll={measure}>
        {products.slice(0, PAGE).map((p) => <li key={p.id}><Card product={p} /></li>)}
        {products.length > PAGE && <li className={e.last}><button type="button" onClick={onAll}>Ver los {products.length}</button></li>}
      </ul>
      {more.back && <button type="button" className={`${e.arrow} ${e.arrowBack}`} aria-label="Ver productos anteriores" onClick={() => step(-1)}><Icon name="chevron" size={20} /></button>}
      {more.next && <button type="button" className={e.arrow} aria-label="Ver más productos" onClick={() => step(1)}><Icon name="chevron" size={20} /></button>}
    </div>
  );
}

type Option = { name: string; variant?: Product; out: boolean };

/** At most `max` options; the chosen one is always among them. */
function shortList<T extends { name: string }>(all: T[], max: number, chosen: string | null) {
  if (all.length <= max) return all;
  const first = all.slice(0, max - 1), mine = all.find((x) => x.name === chosen);
  return mine && !first.includes(mine) ? [...first.slice(0, -1), mine] : first;
}

function Card({ product }: { product: Product }) {
  const { catalog, cartReady, draftRestoring, cartUncertain, cartLoading, pendingCartActions, addProduct, decreaseProduct, addFailure, retryAdd, findCatalogProduct } = useCatalog();
  const { own, children, rice, garment, quantity, price, soldOut, inOrder } = useProduct(product);
  const [picked, setPicked] = useState<Picked>({ color: null, size: null });
  const [sheet, setSheet] = useState(false);
  const group = useId();
  const action = useRef<HTMLDivElement>(null);
  const nameButton = useRef<HTMLButtonElement>(null);

  const free = (p: Product) => !cannotIncrease(p, 0);
  // Rice is chosen in the sheet; any other option, on the card.
  const inSheet = rice || (!children.length && Boolean(product.hasPresentations));
  const options = inSheet ? [] : children;
  const colors = garment ? [...new Map(options.filter((p) => p.variantColor).map((p) => [p.variantColor!, p.variantColorHex ?? null])).entries()]
    .map(([name, hex]) => ({ name, hex, out: !options.some((p) => p.variantColor === name && free(p)) })) : [];
  const color = picked.color ?? colors.find((k) => !k.out)?.name ?? colors[0]?.name ?? null;
  const sizeName = (p: Product) => (garment ? p.variantSize! : p.presentationLabel ?? p.name);
  const sizes: Option[] = [...new Set(options.map(sizeName))].map((name) => {
    const variant = options.find((p) => (!garment || (p.variantColor ?? null) === color) && sizeName(p) === name);
    return { name, variant, out: !variant || !free(variant) };
  });
  // The first option with stock comes chosen: «+» always adds something.
  const size = sizes.find((s) => s.name === picked.size) ?? sizes.find((s) => !s.out) ?? sizes[0];
  const chosen = inSheet ? undefined : options.length ? size?.variant : own;
  const units = chosen ? quantity(chosen.id) : 0;

  const failure = addFailure && (addFailure.id === product.id || children.some((p) => p.id === addFailure.id)) ? addFailure : null;
  const ready = cartReady && !draftRestoring && !cartUncertain && !cartLoading;
  const adding = chosen ? isCartActionPending(pendingCartActions, cartLineKey(chosen.id), "add") : false;
  const taking = chosen ? isCartActionPending(pendingCartActions, cartLineKey(chosen.id), "decrease") : false;
  const full = Boolean(chosen && units > 0 && cannotIncrease(chosen, units));
  const out = soldOut || Boolean(chosen && !free(chosen));
  const others = inOrder - units;
  const photo = (color && product.photos?.find((p) => p.color === color)?.url) || product.imageUrl;
  const shownColors = shortList(colors, 5, color);
  const shownSizes = shortList(sizes, 4, size?.name ?? null);

  // «+» turns into the quantity and back: the focus stays in the same place.
  const mode = units > 0 ? "units" : "add";
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    const buttons = action.current?.querySelectorAll("button");
    if (document.activeElement === document.body) buttons?.[buttons.length - 1]?.focus();
  }, [mode]);
  const add = () => {
    const original = chosen && findCatalogProduct(chosen.id);
    if (!original || adding || full) return;
    // The choice is kept: if it sells out now, the card says so instead of changing to another one.
    if (options.length) setPicked({ color, size: size?.name ?? null });
    if (failure && !failure.soldOut) { if (!cartLoading) { pressed.current = true; retryAdd(original); } return; }
    if (!ready) return;
    pressed.current = true;
    addProduct(original);
  };
  const take = () => { if (!chosen || !ready || taking) return; pressed.current = units === 1; decreaseProduct(chosen.id); };
  const retrying = Boolean(failure && !failure.soldOut);
  const optionText = [colors.length > 1 ? color : null, sizes.length > 1 ? size?.name : null].filter(Boolean).join(", ");

  const button = () => {
    if (chosen && units > 0) return (
      <div className={e.units} role="group" aria-label={`Cantidad de ${product.name}`}>
        <button type="button" aria-disabled={!ready || taking} aria-busy={taking} aria-label={units === 1 ? `Quitar ${product.name} de tu pedido` : `Quitar una unidad de ${product.name}`} onClick={take}><Icon name={units === 1 ? "trash" : "minus"} size={18} /></button>
        <output aria-live="polite">{units}<span className="sr-only"> en tu pedido</span></output>
        <button type="button" aria-disabled={(!ready && !retrying) || adding || full} aria-busy={adding} aria-label={`Agregar una unidad de ${product.name}`} onClick={add}>{adding ? <span className={e.spinner} aria-hidden="true" /> : <Icon name="plus" size={18} />}</button>
      </div>
    );
    if (out) return <span className={e.out}>Agotado</span>;
    if (inSheet) return <button type="button" className={e.plus} aria-haspopup="dialog" aria-label={`Elegir ${product.name}`} onClick={() => setSheet(true)}><Icon name="plus" size={22} /></button>;
    return (
      <button type="button" className={e.plus} aria-disabled={(!ready && !retrying) || adding || cartLoading} aria-busy={adding || cartLoading}
        aria-label={retrying ? `Reintentar: ${product.name}` : `Agregar al pedido: ${product.name}${optionText ? `, ${optionText}` : ""}`} onClick={add}>
        {adding ? <span className={e.spinner} aria-hidden="true" /> : <Icon name="plus" size={22} />}
      </button>
    );
  };

  return (
    <article className={e.card} data-product-id={product.id} data-out={soldOut || undefined}>
      {/* The photo is a bigger target for the name, which is the control for the keyboard and screen readers. */}
      <div className={e.photo} onClick={() => setSheet(true)}><Photo src={photo} alt={color ? `${product.name}, ${color.toLocaleLowerCase("es")}` : product.name} /></div>
      <div className={e.data}>
        <h3><button ref={nameButton} type="button" aria-haspopup="dialog" onClick={() => setSheet(true)}>{product.name}</button></h3>
        {colors.length > 1 && (
          <fieldset className={e.group} disabled={adding}>
            <legend className="sr-only">Color de {product.name}</legend>
            <div className={e.tones}>
              {shownColors.map((k) => (
                <label key={k.name} title={k.name} data-out={k.out || undefined}>
                  <input type="radio" name={`${group}-color`} value={k.name} checked={k.name === color} disabled={k.out && !options.some((p) => p.variantColor === k.name && quantity(p.id))} aria-label={k.out ? `${k.name}, agotado` : k.name}
                    onChange={() => setPicked({ color: k.name, size: options.some((p) => p.variantColor === k.name && sizeName(p) === size?.name && free(p)) ? size!.name : null })} />
                  <span style={{ background: k.hex ?? "var(--linea)" }} aria-hidden="true" />
                </label>
              ))}
              {shownColors.length < colors.length && <button type="button" aria-haspopup="dialog" aria-label={`Ver ${colors.length - shownColors.length} colores más de ${product.name}`} onClick={() => setSheet(true)}>+{colors.length - shownColors.length}</button>}
            </div>
          </fieldset>
        )}
        {sizes.length > 1 && (
          <fieldset className={e.group} disabled={adding}>
            <legend className="sr-only">{showcaseOf(catalog).size} de {product.name}</legend>
            <div className={e.sizes}>
              {shownSizes.map((s) => (
                <label key={s.name} data-out={s.out || undefined}>
                  <input type="radio" name={`${group}-size`} value={s.name} checked={s.name === size?.name} disabled={s.out && !(s.variant && quantity(s.variant.id))}
                    aria-label={s.out ? `${s.name}, sin unidades` : s.name} onChange={() => setPicked({ color, size: s.name })} />
                  <span aria-hidden="true">{s.name}</span>
                </label>
              ))}
              {shownSizes.length < sizes.length && <button type="button" aria-haspopup="dialog" aria-label={`Ver ${sizes.length - shownSizes.length} opciones más de ${product.name}`} onClick={() => setSheet(true)}>+{sizes.length - shownSizes.length}</button>}
            </div>
          </fieldset>
        )}
        {failure ? <p role="alert" className={e.error}>
          {!failure.soldOut ? "No se agregó. Toca + para reintentar."
            : units > 0 ? `No quedan más. Tienes ${units} en tu pedido.`
            : soldOut ? "Se agotó. Ya no quedan más unidades." : `Se agotó${optionText ? ` ${optionText}` : ""}. Elige otra opción.`}
        </p>
          : full ? <p className={e.note}>{units === 1 ? "Ya tienes el único que queda" : `Ya tienes los ${units} que quedan`}</p>
          : others > 0 && <p className={e.note}>{inSheet ? `Tienes ${others} en tu pedido` : `Tienes ${others} de otra opción`}</p>}
        <div ref={action} className={e.action}>
          <p className={e.price} aria-live="polite">{chosen ? formatMoney(chosen.price, chosen.currency) : price}</p>
          {button()}
        </div>
      </div>
      {sheet && <Sheet product={product} initial={{ color, size: garment && chosen ? size?.name ?? null : null }} onChoose={garment ? setPicked : undefined} returnTo={nameButton} onClose={() => setSheet(false)} />}
    </article>
  );
}

/** The phrases move slowly and can be paused; with `prefers-reduced-motion` they stay still. */
function Tape({ phrases }: { phrases: string[] }) {
  const [paused, setPaused] = useState(false);
  // Each half is wider than a big screen, so the loop has no gap. About 40 px a second.
  const half = Array.from({ length: Math.ceil(12 / phrases.length) }, () => phrases).flat();
  const seconds = Math.round(half.reduce((sum, p) => sum + p.length * 16 + 72, 0) / 40);
  return (
    <div className={e.tape} data-paused={paused || undefined}>
      <ul className="sr-only">{phrases.map((p, i) => <li key={i}>{p}</li>)}</ul>
      <div className={e.phrases} aria-hidden="true" style={{ "--vuelta": `${seconds}s` } as CSSProperties}>
        {[...half, ...half].map((p, i) => <span key={i} data-copy={i >= phrases.length || undefined}>{p}</span>)}
      </div>
      <button type="button" className={e.pause} aria-label={paused ? "Mover las frases" : "Pausar las frases"} onClick={() => setPaused(!paused)}><Icon name={paused ? "play" : "pause"} size={18} /></button>
    </div>
  );
}

function Videos({ videos, title }: { videos: FeedVideo[]; title: string }) {
  const { catalog } = useCatalog();
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <section id={VIDEOS_ID} tabIndex={-1} className={e.videos} aria-labelledby="escaparate-videos-title">
      <h2 id="escaparate-videos-title">{title}</h2>
      <ul>
        {videos.slice(0, VIDEOS).map((v) => (
          <li key={v.id}><VideoCard video={v} playing={playing === v.id} onToggle={() => { if (playing !== v.id) trackVideo(v.id, "view"); setPlaying(playing === v.id ? null : v.id); }} /></li>
        ))}
      </ul>
      {videos.length > VIDEOS && <a className={e.more} href={`/videos/${encodeURIComponent(catalog.tenant.code)}/${encodeURIComponent(catalog.branch.code)}`}>Ver los {videos.length} videos</a>}
    </section>
  );
}

function VideoCard({ video, playing, onToggle }: { video: FeedVideo; playing: boolean; onToggle: () => void }) {
  const { findCatalogProduct } = useCatalog();
  const { name } = video.product;
  const found = findCatalogProduct(video.product.id);
  const product = found?.presentationParentId ? findCatalogProduct(found.presentationParentId) : found;
  return (
    <article className={e.video}>
      <div className={e.frame}>
        {playing ? <ProductVideoPlayer video={video} active label={`Video de ${name}`} /> : <Photo src={video.posterUrl ?? video.product.imageUrl} alt="" />}
        <button type="button" aria-label={playing ? `Detener el video de ${name}` : `Ver el video de ${name}`} onClick={onToggle}>{!playing && <span><Icon name="play" size={24} /></span>}</button>
      </div>
      {product ? <VideoProduct product={product} videoId={video.id} /> : <h3>{name}</h3>}
    </article>
  );
}

function VideoProduct({ product, videoId }: { product: Product; videoId: string }) {
  const { cartReady, draftRestoring, cartUncertain, cartLoading, pendingCartActions, addProduct, addFailure, retryAdd, setOpenedProduct } = useCatalog();
  const { own, children, rice, price, soldOut, inOrder } = useProduct(product);
  const simple = !rice && !children.length && !product.hasPresentations;
  const adding = isCartActionPending(pendingCartActions, cartLineKey(product.id), "add");
  const failure = simple && addFailure?.id === product.id ? addFailure : null;
  const retrying = Boolean(failure && !failure.soldOut);
  const blocked = cartLoading || adding || (!retrying && (!cartReady || draftRestoring || cartUncertain)) || cannotIncrease(own, inOrder);
  const press = () => {
    if (simple && blocked) return;
    trackVideo(videoId, "add");
    if (!simple) setOpenedProduct(product.id);
    else if (retrying) retryAdd(product);
    else addProduct(product);
  };
  return (
    <div className={e.videoProduct}>
      <div>
        <h3>{product.name}</h3>
        <p className={e.videoPrice}>{price}</p>
        {failure ? <p role="alert" className={e.error}>{failure.soldOut ? "Ya no quedan más." : "No se agregó. Toca + para reintentar."}</p>
          : soldOut ? <p className={e.note}>Agotado</p> : inOrder > 0 && <p className={e.inOrder} role="status">{inOrder} en tu pedido</p>}
      </div>
      {!soldOut && <button type="button" className={e.plus} aria-haspopup={simple ? undefined : "dialog"} aria-disabled={simple && blocked} aria-busy={adding}
        aria-label={simple ? `${retrying ? "Reintentar" : "Agregar al pedido"}: ${product.name}` : `Elegir ${product.name}`} onClick={press}>{adding ? <span className={e.spinner} aria-hidden="true" /> : <Icon name="plus" size={22} />}</button>}
    </div>
  );
}

/** Phone: the pinned bar at the bottom, with the order always at hand. */
export function EscaparateNav({ hasVideos, orderTotal, units, onOpenOrders, onOpenCart }: { hasVideos: boolean; orderTotal: string | null; units: number; onOpenOrders: () => void; onOpenCart: () => void }) {
  return (
    <nav className={e.bottom} aria-label="Accesos de la tienda">
      <button type="button" className={e.here} onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })}><Icon name="store" size={22} />Tienda</button>
      {hasVideos && <button type="button" onClick={() => goTo(VIDEOS_ID)}><Icon name="playCircle" size={22} />Videos</button>}
      <button type="button" aria-haspopup="dialog" onClick={onOpenOrders}><Icon name="orders" size={22} />Mis pedidos</button>
      <button type="button" className={orderTotal ? e.total : undefined} aria-haspopup="dialog" aria-label={orderTotal ? `Ver mi pedido, ${units} ${units === 1 ? "producto" : "productos"}, ${orderTotal}` : undefined} onClick={onOpenCart}><Icon name="bag" size={22} />{orderTotal ?? "Mi pedido"}</button>
      <p className="sr-only" role="status">{orderTotal ? `Tu pedido suma ${orderTotal}` : ""}</p>
    </nav>
  );
}

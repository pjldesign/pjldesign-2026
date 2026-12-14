// Client behaviour. Replaces the old jQuery/Foundation/RoyalSlider/wiselinks stack.
// Runs once; per-page setup re-runs on every Astro page swap (astro:page-load).

const html = document.documentElement;
// Defined first on purpose: the loading check below runs while this file is still being evaluated,
// and a `const` can't be used before the line that declares it.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// The logo pulses while a page loads and stops when the last image you can currently see has loaded
// (the same idea as the old site's imagesLoaded). It works for both ways a page can arrive:
//  - direct visit: starts here, checked as soon as the document is ready
//  - clicking through (page transitions): started on before-preparation, re-armed after the swap
//    (Astro clears the <html> attributes when it swaps pages), checked on astro:page-load
// Images further down the page load lazily as you scroll, so they don't count. A failsafe timer
// means a stalled image can never leave the logo pulsing forever.
let loadingFailsafe: number | undefined;
function startLoading(maxMs: number) {
  html.dataset.loading = '';
  clearTimeout(loadingFailsafe);
  loadingFailsafe = window.setTimeout(stopLoading, maxMs);
}
function stopLoading() {
  clearTimeout(loadingFailsafe);
  delete html.dataset.loading;
}

/**
 * Resolves once every image the browser is currently downloading for this page has finished.
 * Lazy images only count once the browser has actually started them (currentSrc is set); each
 * browser picks its own "near the screen" distance, so guessing it ourselves made the logo wait
 * for images that never started. We look again after each batch to catch late starters.
 */
async function visibleImagesLoaded() {
  await sleep(150); // give the browser a moment to start the lazy images that are near the screen
  const vh = window.innerHeight;
  // Rendered and near the screen. Hidden images (spare "Related" cards) have no box; a lazy image
  // far down the page can be "started" only because its URL is already in the browser's memory from
  // the previous page, and never finishes until scrolled to. Neither should hold the logo up.
  const nearScreen = (img: HTMLImageElement) => {
    const r = img.getBoundingClientRect();
    return r.height > 0 && r.bottom > 0 && r.top < vh * 1.5;
  };
  for (let pass = 0; pass < 3; pass++) {
    const pending = [...document.querySelectorAll<HTMLImageElement>('main img')].filter(
      (img) =>
        img.getAttribute('src') && // viewer slides hold data-src until opened
        !img.complete && // still downloading (finished or broken images are complete)
        (img.loading === 'eager' || (img.currentSrc && nearScreen(img))) && // lazy ones: started AND near the screen
        !img.closest('[data-slide]:not([data-current])'), // slideshow images waiting their turn
    );
    if (!pending.length) return;
    await Promise.all(pending.map((img) => imageReady(img, 2500)));
  }
}
async function endLoading() {
  await visibleImagesLoaded();
  stopLoading();
}

startLoading(5000);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', endLoading, { once: true });
else endLoading();
// a page restored from the browser's back/forward cache comes back mid-pulse, with no new load event
window.addEventListener('pageshow', (e) => e.persisted && stopLoading());

/** Resolves when the image has loaded (or failed, or `ms` has passed). */
function imageReady(img: HTMLImageElement, ms = 6000) {
  return new Promise<void>((resolve) => {
    if (img.complete) return resolve(); // loaded, or already failed: either way there is nothing to wait for
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
    setTimeout(resolve, ms);
  });
}

let teardown: Array<() => void> = [];
const onCleanup = (fn: () => void) => teardown.push(fn);

/* ---------- Nav: solid bar once past [data-startchange] ---------- */

function initNavState() {
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const target = document.querySelector<HTMLElement>('[data-startchange]');
  if (!nav) return;
  const isHome = document.body.dataset.page === 'home';
  const DEAD_ZONE = 24; // px of scroll between "turn on" and "turn off", so it can't chatter at the edge
  let threshold = 0;
  // Start from what the page actually shows, not from "false": the header persists between pages, so
  // after a click-through it can still carry the previous page's solid/collapsed look. Starting
  // from the real attribute makes the first update() correct it.
  let active = nav.hasAttribute('data-active');
  let scrolled = html.hasAttribute('data-scrolled');

  // Layout is measured only when the page changes size, never while scrolling.
  const measure = () => {
    const top = target ? target.getBoundingClientRect().top + window.scrollY : 0;
    threshold = isHome ? top - 400 : top;
  };
  // Cheap enough (two comparisons) to run on every scroll event, so no frame-throttling needed.
  const update = () => {
    const y = window.scrollY;
    // (clamped at 0: a page with no trigger element has threshold 0, and without the clamp the dead zone
    // would keep a header that arrived collapsed active at the very top of the page)
    const nextActive = active ? y > Math.max(threshold - DEAD_ZONE, 0) : y > threshold;
    if (nextActive !== active) {
      active = nextActive;
      nav.toggleAttribute('data-active', active);
    }
    // the scroll cue fades as soon as the visitor starts scrolling
    const nextScrolled = scrolled ? y > 20 : y > 40;
    if (nextScrolled !== scrolled) {
      scrolled = nextScrolled;
      html.toggleAttribute('data-scrolled', scrolled);
    }
  };
  const onResize = () => {
    measure();
    update();
  };
  // images loading change the page height, which moves the trigger point
  const observer = new ResizeObserver(onResize);
  observer.observe(document.body);

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  measure();
  update();
  onCleanup(() => {
    observer.disconnect();
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', onResize);
  });
}

/* ---------- Contact panel (header persists across pages, so bind once) ---------- */

/* ---------- Phone menu (hamburger) ---------- */

/* Pinch-zoom is switched off (touch-action in global.css + the viewport tag). iOS Safari ignores both, but it
   still sends its own gesture events for a pinch, which can be cancelled. */
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

let menuClosingTimer: number | undefined;

function setMenu(open: boolean) {
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const btn = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  if (!nav || !btn) return;
  const wasOpen = nav.hasAttribute('data-menu-open');
  nav.toggleAttribute('data-menu-open', open);
  btn.setAttribute('aria-expanded', String(open));
  // While the menu is closing, [data-menu-closing] lets the CSS keep the header's white until the items have
  // finished leaving (see the hamburger menu rules in global.css). It clears itself once the close is done.
  clearTimeout(menuClosingTimer);
  if (open) {
    nav.removeAttribute('data-menu-closing');
  } else if (wasOpen) {
    nav.setAttribute('data-menu-closing', '');
    menuClosingTimer = window.setTimeout(() => nav.removeAttribute('data-menu-closing'), 1100);
  }
}

let contactCloseTimer: number | undefined;

function setContact(open: boolean) {
  clearTimeout(contactCloseTimer); // a manual open/close cancels any pending auto-close
  if (open) setMenu(false);
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const btn = document.querySelector<HTMLButtonElement>('[data-contact-toggle]');
  if (!nav || !btn) return;
  nav.toggleAttribute('data-contact-open', open);
  btn.setAttribute('aria-expanded', String(open));
  document
    .querySelector('[data-menu-toggle]')
    ?.setAttribute('aria-label', open ? 'Close contact' : 'Menu');
  btn.querySelector<HTMLElement>('[data-label-closed]')!.hidden = open;
  btn.querySelector<HTMLElement>('[data-label-open]')!.hidden = !open;
  if (open) nav.querySelector<HTMLInputElement>('#name')?.focus({ preventScroll: true });
}
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('[data-menu-toggle]') && document.querySelector('[data-nav][data-contact-open]')) {
    // phones: with the contact panel open the hamburger reads "Close" and just closes the panel
    setContact(false);
  } else if (t.closest('[data-menu-toggle]')) {
    const open = !document.querySelector('[data-nav]')!.hasAttribute('data-menu-open');
    if (open) setContact(false);
    setMenu(open);
  } else if (t.closest('[data-nav-link]')) {
    setMenu(false);
  }
  if (t.closest('[data-contact-toggle]')) {
    const open = !document.querySelector('[data-nav]')!.hasAttribute('data-contact-open');
    setContact(open);
  }
  // links that open the contact panel (the footer email address): open only, never toggle shut
  if (t.closest('[data-contact-open-link]')) {
    e.preventDefault();
    setContact(true);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.querySelector('[data-nav][data-contact-open]')) setContact(false);
});

/* ---------- Contact form: submit in place, no redirect ---------- */

document.addEventListener('submit', async (e) => {
  const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-contact-form]');
  if (!form) return;
  e.preventDefault();
  const button = form.querySelector<HTMLButtonElement>('[data-contact-submit]')!;
  if (button.disabled) return; // a send is already in flight
  const status = form.querySelector<HTMLElement>('[data-contact-status]')!;
  button.disabled = true;
  status.textContent = 'Sending…';
  try {
    const res = await fetch(form.action, {
      method: 'POST',
      body: new FormData(form),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(String(res.status));
    form.reset();
    status.textContent = '';
    // no confirmation text; the emptied form is the signal. Slide the panel shut after 3s
    contactCloseTimer = window.setTimeout(() => setContact(false), 3000);
  } catch {
    // The footer email opens this form, so a failed send must show the address itself.
    const email = form.dataset.email ?? '';
    const mail = document.createElement('a');
    mail.href = `mailto:${email}`;
    mail.textContent = email;
    mail.className = 'underline';
    status.textContent = 'Sorry, that didn’t send. Please email ';
    status.append(mail, ' instead.');
  } finally {
    button.disabled = false;
  }
});

/* ---------- Page-load indicator: logo pulses while navigating ---------- */

document.addEventListener('astro:before-preparation', () => {
  startLoading(8000);
  setContact(false);
  setMenu(false);
});
// Astro just cleared the <html> attributes (including data-loading) while swapping in the new page.
// Keep pulsing until its images have loaded; astro:page-load below ends it.
document.addEventListener('astro:after-swap', () => startLoading(6000));
document.addEventListener('astro:before-swap', () => {
  teardown.forEach((fn) => fn());
  teardown = [];
  document.body.removeAttribute('data-movie');
});

/* ---------- Home hero: orange intro = preloader, then slideshow ---------- */

let introSeen = false;
// Links marked data-skip-intro (the logo, the 404 "back to the work" link) go straight to the work, with no
// welcome screen, but only once the visitor has already seen the welcome in this session. A cold arrival
// (e.g. landing on the 404 first) still gets it. Set on click, consumed by the next initHero.
let skipIntroOnce = false;
document.addEventListener(
  'click',
  (e) => {
    if ((e.target as HTMLElement).closest?.('[data-skip-intro]')) skipIntroOnce = true;
  },
  true,
);

async function initHero() {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!hero) return;
  const slides = [...hero.querySelectorAll<HTMLElement>('[data-slide]')];
  let current = 0;
  let timer: number | undefined;
  let cancelled = false;
  onCleanup(() => {
    cancelled = true;
    clearTimeout(timer);
    html.removeAttribute('data-preloading'); // never leave the page locked behind us
    html.removeAttribute('data-no-welcome');
  });

  const skipIntro = skipIntroOnce && introSeen;
  skipIntroOnce = false;

  // Scrolling stays locked until the slideshow starts (see "data-preloading" in global.css).
  // The intro always starts from the top, so a reload can't leave the visitor scrolled past it.
  html.setAttribute('data-preloading', '');
  html.toggleAttribute('data-no-welcome', skipIntro); // with the welcome skipped the menu stays put
  window.scrollTo(0, 0);

  const reduce = reduceMotion.matches;
  if (!skipIntro) setTimeout(() => !cancelled && hero.setAttribute('data-intro', ''), reduce ? 0 : 400);

  // Wait for the first slide and the first thumbnails, so the grid is ready when the intro lifts.
  const firstSlide = slides[0]?.querySelector('img');
  const thumbs = [...document.querySelectorAll<HTMLImageElement>('[data-card-img][loading="eager"]')];
  const assets = Promise.all([firstSlide, ...thumbs].filter(Boolean).map((i) => imageReady(i!)));
  const minShown = sleep(reduce || skipIntro ? 0 : introSeen ? 600 : 2500);
  await Promise.race([Promise.all([assets, minShown]), sleep(8000)]);
  if (cancelled) return;
  introSeen = true;

  hero.removeAttribute('data-intro');
  hero.setAttribute('data-running', '');
  html.removeAttribute('data-preloading'); // intro is done: unlock scrolling, show the menu
  html.removeAttribute('data-no-welcome');
  if (reduce || slides.length < 2) return;

  const go = async (next: number) => {
    const cur = slides[current];
    const nxt = slides[next];
    const img = nxt.querySelector('img')!;
    img.loading = 'eager';
    await imageReady(img, 1500);
    if (cancelled) return;
    nxt.style.transition = 'none';
    nxt.style.transform = 'translateX(100%)';
    nxt.setAttribute('data-current', '');
    void nxt.offsetWidth; // commit the start position before animating
    cur.style.transition = nxt.style.transition = 'transform 0.9s cubic-bezier(0.4, 0, 0.2, 1)';
    cur.style.transform = 'translateX(-100%)';
    nxt.style.transform = 'translateX(0)';
    current = next;
    setTimeout(() => {
      cur.removeAttribute('data-current');
      cur.style.transform = cur.style.transition = '';
    }, 950);
  };
  const tick = async () => {
    if (!document.hidden) await go((current + 1) % slides.length);
    if (!cancelled) timer = window.setTimeout(tick, 3000);
  };
  timer = window.setTimeout(tick, 3000);
}

/* ---------- Case study: fullscreen image viewer ---------- */

function initLightbox() {
  const box = document.querySelector<HTMLElement>('[data-lightbox]');
  if (!box) return;
  const track = box.querySelector<HTMLElement>('[data-lb-track]')!;
  const slides = [...box.querySelectorAll<HTMLElement>('[data-lb-slide]')];
  let index = 0;

  const load = (i: number) => {
    const img = slides[i]?.querySelector<HTMLImageElement>('img[data-src]');
    if (img) {
      img.src = img.dataset.src!;
      img.removeAttribute('data-src');
    }
  };
  const show = (i: number, smooth = false) => {
    index = Math.max(0, Math.min(slides.length - 1, i));
    [index - 1, index, index + 1, index + 2].forEach(load);
    track.scrollTo({ left: index * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  };
  const open = (i: number) => {
    box.setAttribute('data-open', '');
    html.style.overflow = 'hidden';
    show(i);
    track.focus({ preventScroll: true });
  };
  const close = () => {
    box.removeAttribute('data-open');
    html.style.overflow = '';
  };
  const isOpen = () => box.hasAttribute('data-open');

  const onThumb = (e: Event) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-thumb]');
    if (t) open(Number(t.dataset.thumb));
  };
  document.querySelector('[data-project]')?.addEventListener('click', onThumb);
  box.querySelector('[data-lb-close]')!.addEventListener('click', close);
  box.querySelector('[data-lb-prev]')!.addEventListener('click', () => show(index - 1, true));
  box.querySelector('[data-lb-next]')!.addEventListener('click', () => show(index + 1, true));
  track.addEventListener('scroll', () => {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i !== index) {
      index = i;
      [i - 1, i, i + 1, i + 2].forEach(load);
    }
  });
  const onKey = (e: KeyboardEvent) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(index + 1, true);
    else if (e.key === 'ArrowLeft') show(index - 1, true);
  };
  document.addEventListener('keydown', onKey);
  onCleanup(() => {
    document.removeEventListener('keydown', onKey);
    html.style.overflow = '';
  });
}

/* ---------- Related projects: a fresh random pick on every visit ---------- */

function initRelated() {
  const list = document.querySelector<HTMLElement>('[data-related]');
  if (!list) return;
  const count = Number(list.dataset.relatedCount) || 3;
  const items = [...list.children] as HTMLElement[];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  items.forEach((li, i) => {
    li.hidden = i >= count;
    list.appendChild(li);
  });
}

/* ---------- Vimeo: dim the page and hide the nav while a video plays ---------- */

/* ---------- Case study: our own video player (direct video files) ---------- */

const clock = (t: number) => {
  if (!Number.isFinite(t)) return '0:00';
  const m = Math.floor(t / 60);
  const sec = Math.floor(t % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
};

/** Wires the custom controls in .embed-container to the <video>. Returns a cleanup function. */
function initPlayer(video: HTMLVideoElement, setMovie: (on: boolean) => void) {
  const box = video.closest<HTMLElement>('.embed-container')!;
  const q = <T extends HTMLElement>(sel: string) => box.querySelector<T>(sel)!;
  const big = q<HTMLButtonElement>('[data-vp-big]');
  const toggleBtn = q<HTMLButtonElement>('[data-vp-toggle]');
  const seek = q<HTMLInputElement>('[data-vp-seek]');
  const time = q<HTMLElement>('[data-vp-time]');
  const muteBtn = q<HTMLButtonElement>('[data-vp-mute]');
  const fullBtn = q<HTMLButtonElement>('[data-vp-full]');

  let idleTimer: number | undefined;
  const wake = () => {
    box.classList.remove('is-idle');
    clearTimeout(idleTimer);
    if (!video.paused) idleTimer = window.setTimeout(() => box.classList.add('is-idle'), 2500);
  };
  const paint = () => {
    const d = video.duration || 0;
    const p = d ? (video.currentTime / d) * 1000 : 0;
    seek.value = String(p);
    seek.style.setProperty('--p', `${p / 10}%`);
    seek.setAttribute('aria-valuetext', `${clock(video.currentTime)} of ${clock(d)}`);
    time.textContent = `${clock(video.currentTime)} / ${clock(d)}`;
  };
  const labels = () => {
    const playing = !video.paused && !video.ended;
    box.classList.toggle('is-playing', playing);
    toggleBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    big.setAttribute('aria-label', 'Play video');
    muteBtn.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
    box.classList.toggle('is-muted', video.muted);
  };
  const toggle = () => {
    if (video.ended) video.currentTime = 0;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  };

  const fsElement = () => document.fullscreenElement ?? (document as any).webkitFullscreenElement;
  const toggleFull = () => {
    const el = box as any;
    if (fsElement()) {
      (document.exitFullscreen ?? (document as any).webkitExitFullscreen)?.call(document);
    } else if (el.requestFullscreen || el.webkitRequestFullscreen) {
      (el.requestFullscreen ?? el.webkitRequestFullscreen).call(el);
    } else {
      (video as any).webkitEnterFullscreen?.(); // iPhone Safari only fullscreens the <video> itself
    }
  };
  const onFull = () => box.classList.toggle('is-full', fsElement() === box);

  const onPlay = () => {
    setMovie(true);
    labels();
    wake();
  };
  const onPause = () => {
    setMovie(false);
    labels();
    wake();
  };
  const onTime = () => paint();
  const onSeek = () => {
    if (video.duration) video.currentTime = (Number(seek.value) / 1000) * video.duration;
    paint();
  };
  const onVol = () => labels();

  video.addEventListener('play', onPlay);
  video.addEventListener('pause', onPause);
  video.addEventListener('ended', onPause);
  video.addEventListener('timeupdate', onTime);
  video.addEventListener('loadedmetadata', onTime);
  video.addEventListener('durationchange', onTime);
  video.addEventListener('volumechange', onVol);
  video.addEventListener('click', toggle);
  big.addEventListener('click', toggle);
  toggleBtn.addEventListener('click', toggle);
  seek.addEventListener('input', onSeek);
  muteBtn.addEventListener('click', () => (video.muted = !video.muted));
  fullBtn.addEventListener('click', toggleFull);
  document.addEventListener('fullscreenchange', onFull);
  document.addEventListener('webkitfullscreenchange', onFull);
  box.addEventListener('pointermove', wake);
  box.addEventListener('focusin', wake);
  box.addEventListener('pointerdown', wake);
  labels();
  paint();

  return () => {
    clearTimeout(idleTimer);
    document.removeEventListener('fullscreenchange', onFull);
    document.removeEventListener('webkitfullscreenchange', onFull);
    if (fsElement() === box) (document.exitFullscreen ?? (document as any).webkitExitFullscreen)?.call(document);
    video.pause();
  };
}

async function initVimeo() {
  const set = (on: boolean) => document.body.toggleAttribute('data-movie', on);
  // our own player (direct video file): same black-out + hidden menu on play
  const file = document.querySelector<HTMLVideoElement>('.embed-container [data-vp-video]');
  if (file) {
    const stopPlayer = initPlayer(file, set);
    onCleanup(() => {
      document.body.removeAttribute('data-movie');
      stopPlayer();
    });
    return;
  }
  const iframe = document.querySelector<HTMLIFrameElement>('.embed-container iframe');
  if (!iframe) return;
  const { default: Player } = await import('@vimeo/player');
  const player = new Player(iframe);
  player.on('play', () => set(true));
  player.on('pause', () => set(false));
  player.on('ended', () => set(false));
  onCleanup(() => {
    // leaving mid-playback must not leave the page black with the nav hidden (the old site did this too)
    document.body.removeAttribute('data-movie');
    player.destroy().catch(() => {});
  });
}

/* ---------- Boot ---------- */

document.addEventListener('astro:page-load', () => {
  // footer year: the build supplies one, this keeps it current without a redeploy
  document.querySelectorAll('[data-year]').forEach((el) => (el.textContent = String(new Date().getFullYear())));
  initNavState();
  initHero();
  skipIntroOnce = false; // a skip request only applies to the page it was clicked for
  initLightbox();
  initRelated();
  initVimeo();
  endLoading();
});

// Keep whole rows together, including when safe areas change or the stage turns.
export function fitSheet(card: HTMLElement, requested = Number(card.dataset.page ?? 0)): void {
  if (!card.offsetWidth) return;
  const nav = card.querySelector<HTMLElement>('.page-turn');
  if (!nav) return;
  const rows = card.querySelectorAll<HTMLElement>(':scope > :not(h2, .close, .page-turn, .sheet-actions:last-child, .summary, .whatsnew, .orders, .settings-tabs), .summary > *, .whatsnew h3, .whatsnew li, .orders > *');
  for (const row of rows) row.classList.remove('off-page');
  nav.hidden = true;
  card.classList.remove('paged');
  if (card.scrollHeight <= card.clientHeight + 1) {
    card.dataset.page = '0';
    return;
  }
  card.classList.add('paged');
  nav.hidden = false;
  const items = [...rows].filter(row => row.offsetHeight);
  const sizes = items.map(row => {
    const css = getComputedStyle(row);
    return row.offsetHeight + parseFloat(css.marginTop) + parseFloat(css.marginBottom);
  });
  const room = sizes.reduce((a, b) => a + b, 0) - (card.scrollHeight - card.clientHeight) - 12;
  let page = 0;
  let used = 0;
  const pages = sizes.map((size, i) => {
    // Keep section titles with the first item beneath them.
    const next = items[i]!.tagName === 'H3' ? sizes[i + 1] ?? 0 : 0;
    if (used && used + size + next > room) {
      page++;
      used = 0;
    }
    used += size;
    return page;
  });
  const current = Math.max(0, Math.min(requested, page));
  card.dataset.page = String(current);
  items.forEach((item, i) => item.classList.toggle('off-page', pages[i] !== current));
  nav.querySelector('b')!.textContent = `${current + 1} / ${page + 1}`;
  nav.querySelector<HTMLButtonElement>('[data-turn="-1"]')!.disabled = current === 0;
  nav.querySelector<HTMLButtonElement>('[data-turn="1"]')!.disabled = current === page;
}

export function prepareSheet(card: HTMLElement): void {
  const title = card.querySelector('h2');
  if (!title) return;
  title.insertAdjacentHTML('afterend', '<nav class="page-turn" hidden><button data-turn="-1" aria-label="Previous page">‹</button><b aria-live="polite"></b><button data-turn="1" aria-label="Next page">›</button></nav>');
  fitSheet(card);
}

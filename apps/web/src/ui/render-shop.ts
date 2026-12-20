import {
  PLAYER_TRADE_FEE_PERCENT,
  PLAYER_TRADE_MIN_AMOUNT,
  quoteResourceMerchant,
  RESOURCE_MERCHANT_FEE_PERCENT,
  RESOURCE_MERCHANT_VALUE,
  type MerchantResource,
  type PlayerView,
} from "@starhold/game";
import { fmt } from "./format";
import { registerLazy } from "./lazy-slots";
import {
  marketBook,
  marketDraft,
  pledgeDraft,
} from "./market-panel";
import { escapeAttr, escapeHtml } from "./render-escape";
import {
  currentMerchantDraft,
  describeMarketPost,
  isMerchantResource,
  merchantFormState,
  type MerchantDraft,
} from "./shop-merchant";
import {
  officersPanelHtml,
  skillsPanelHtml,
} from "./render-officers-skills";
import { SHOP_TABS, shopTabFromUrl, type ShopTab } from "./nav";

function resourceWord(id: MerchantResource): string {
  switch (id) {
    case "metal":
      return "Metal";
    case "crystal":
      return "Crystal";
    case "deuterium":
      return "Deuterium";
    default: {
      const neverId: never = id;
      return neverId;
    }
  }
}

function merchantExample(): string {
  const amount = RESOURCE_MERCHANT_VALUE.metal * 1000;
  const quote = quoteResourceMerchant("metal", "deuterium", amount);
  if (!quote.ok) return "";
  return `${amount} metal returns ${quote.output} deuterium after the ${RESOURCE_MERCHANT_FEE_PERCENT}% fee.`;
}

function merchantOption(value: MerchantResource, selected: MerchantResource): string {
  const picked = value === selected ? " selected" : "";
  return `<option value="${value}"${picked}>${resourceWord(value)}</option>`;
}

export function resourceMerchantSection(
  view: PlayerView,
  draft: MerchantDraft = currentMerchantDraft(),
  busy = false,
): string {
  const have = view.planet.resources;
  const storage = view.economy.storage;
  const state = merchantFormState({ ...draft, have, storage, busy });
  const give = isMerchantResource(draft.give) ? draft.give : "metal";
  const get = isMerchantResource(draft.get) ? draft.get : "deuterium";
  const options = (selected: MerchantResource) =>
    (["metal", "crystal", "deuterium"] as const).map((id) => merchantOption(id, selected)).join("");
  const error = state.error
    ? `<p class="blocked-reason" role="status" id="resource-merchant-error" data-testid="resource-merchant-error" data-merchant-error>${escapeHtml(state.error)}</p>`
    : `<p class="blocked-reason" role="status" id="resource-merchant-error" data-testid="resource-merchant-error" data-merchant-error hidden></p>`;
  return `<section class="shop-resource-merchant" data-testid="resource-merchant" data-planet-id="${escapeAttr(view.planet.id)}" data-busy="${busy ? "true" : "false"}" data-have-metal="${have.metal}" data-have-crystal="${have.crystal}" data-have-deuterium="${have.deuterium}" data-storage-metal="${storage.metal}" data-storage-crystal="${storage.crystal}" data-storage-deuterium="${storage.deuterium}">
    <h3>Resource merchant</h3>
    <p>Swap metal, crystal, and deuterium on ${escapeHtml(view.planet.name)}, the planet you have open. ${RESOURCE_MERCHANT_VALUE.metal} metal = ${RESOURCE_MERCHANT_VALUE.crystal} crystal = ${RESOURCE_MERCHANT_VALUE.deuterium} deuterium. Free — no Starshard cost. ${escapeHtml(merchantExample())}</p>
    <div class="shop-merchant-fields">
      <label>Give
        <select data-merchant-give data-testid="merchant-give" ${busy ? "disabled" : ""}>${options(give)}</select>
      </label>
      <label>Receive
        <select data-merchant-get data-testid="merchant-get" ${busy ? "disabled" : ""}>${options(get)}</select>
      </label>
      <label>Amount
        <input type="number" min="1" step="1" inputmode="numeric" data-merchant-amount data-testid="merchant-amount" value="${escapeAttr(draft.amount)}" ${busy ? "disabled" : ""} />
      </label>
    </div>
    <p data-testid="resource-merchant-preview" data-merchant-preview>${escapeHtml(state.preview)}</p>
    <div class="shop-trade-actions">
      <button type="button" data-merchant-trade data-testid="merchant-trade" ${state.disabled ? "disabled" : ""} ${state.error ? 'aria-describedby="resource-merchant-error"' : ""}>Trade</button>
      ${error}
    </div>
  </section>`;
}

function resourcesPanel(view: PlayerView, busy: boolean): string {
  const balance = view.starshards ?? 0;
  const resources = view.planet.resources;
  const storage = view.economy.storage;
  const bundle = { metal: 3000, crystal: 2000, deuterium: 1000 };
  const canBuy =
    balance >= 1500 &&
    resources.metal + bundle.metal <= storage.metal &&
    resources.crystal + bundle.crystal <= storage.crystal &&
    resources.deuterium + bundle.deuterium <= storage.deuterium;
  const canSell =
    resources.metal >= bundle.metal &&
    resources.crystal >= bundle.crystal &&
    resources.deuterium >= bundle.deuterium;

  return `<section class="shop-resource-trade" data-testid="shop-resources">
    <h3>Resources</h3>
    <p>Trade ${fmt(1500)} Starshards for ${fmt(bundle.metal)} metal, ${fmt(bundle.crystal)} crystal, and ${fmt(bundle.deuterium)} deuterium, or trade that resource bundle back for ${fmt(1500)} Starshards.</p>
    <ul class="shop-resource-balances">
      <li>Metal: ${fmt(resources.metal)} / ${fmt(storage.metal)}</li>
      <li>Crystal: ${fmt(resources.crystal)} / ${fmt(storage.crystal)}</li>
      <li>Deuterium: ${fmt(resources.deuterium)} / ${fmt(storage.deuterium)}</li>
      <li>Starshards: ${fmt(balance)}</li>
    </ul>
    <div class="shop-trade-actions">
      <button type="button" data-trade-resources="buy" data-testid="trade-buy-resources" ${busy || !canBuy ? "disabled" : ""}>Buy resource bundle · ${fmt(1500)} ✦</button>
      <button type="button" data-trade-resources="sell" data-testid="trade-sell-resources" ${busy || !canSell ? "disabled" : ""}>Sell resource bundle · +${fmt(1500)} ✦</button>
    </div>
  </section>
  ${resourceMerchantSection(view, currentMerchantDraft(), busy)}`;
}

const TAB_LABELS: Record<ShopTab, string> = {
  items: "Items",
  resources: "Resources",
  officers: "Officers",
  skills: "Skills",
  market: "Market",
};

function itemsPanel(view: PlayerView, busy: boolean): string {
  const catalog = view.shopCatalog ?? {};
  const balance = view.starshards ?? 0;
  const activeBuffs = view.activeItemBuffs ?? [];
  const items = Object.values(catalog);

  const categories = [
    { title: "Planet Fields", cat: "fields_planet" },
    { title: "Moon Fields", cat: "fields_moon" },
    { title: "Hull", cat: "buff_hull" },
    { title: "Armor", cat: "buff_armor" },
    { title: "Shield", cat: "buff_shield" },
    { title: "Fleet Slots", cat: "fleet_slots" },
  ];

  let html = `<section class="shop-items-panel" data-testid="shop-items">
    <h3>Shop Items</h3>
    <p>Starshards: <strong>${fmt(balance)} ✦</strong></p>`;

  for (const group of categories) {
    const groupItems = items.filter((i) => i.category === group.cat);
    if (groupItems.length === 0) continue;

    const orderedItems = [...groupItems].sort(
      (a, b) => ["S", "M", "L"].indexOf(a.tier) - ["S", "M", "L"].indexOf(b.tier),
    );
    const selectedItem = orderedItems[0]!;
    const activeBuff = activeBuffs.find((b) => b.category === group.cat);
    const isBuffActive = Boolean(activeBuff);
    const targetRequired = group.cat === "fields_planet" || group.cat === "fields_moon";
    const selectedIsMoon = view.planet.kind === "moon";
    const targetValid = group.cat === "fields_planet"
      ? !selectedIsMoon
      : group.cat === "fields_moon"
        ? selectedIsMoon
        : true;
    const targetReason = !targetRequired
      ? ""
      : targetValid
        ? ""
        : group.cat === "fields_moon"
          ? "Select a moon to buy moon field expansions."
          : "Select a planet to buy planet field expansions.";
    const targetSelector = targetRequired
      ? `<select class="shop-item-target" data-item-target="${escapeAttr(selectedItem.id)}" disabled>${targetValid
          ? `<option value="${escapeAttr(view.planet.id)}" selected>${escapeHtml(view.planet.name)} (${view.planet.coords.galaxy}:${view.planet.coords.system}:${view.planet.coords.slot})</option>`
          : `<option value="" selected>${escapeHtml(view.planet.name)} — unavailable</option>`}</select>
        ${targetReason ? `<span class="shop-item-target-reason">${escapeHtml(targetReason)}</span>` : ""}`
      : "";
    const bonusUnit = group.cat.startsWith("buff_")
      ? "%"
      : group.cat === "fleet_slots"
        ? " fleet slots"
        : " fields";
    const options = orderedItems
      .map((item) =>
        `<option value="${escapeAttr(item.id)}" data-price="${item.starshards}" data-name="${escapeAttr(item.name)}" data-description="${escapeAttr(item.description)}" data-bonus="${escapeAttr(`+${item.bonus}${bonusUnit}`)}">${escapeHtml(item.tier)} — ${escapeHtml(item.name)}</option>`,
      )
      .join("");
    const initialDisabled =
      busy ||
      balance < selectedItem.starshards ||
      isBuffActive ||
      !targetValid;
    const activeBadge = activeBuff
      ? `<span class="shop-buff-active">Active (${fmt(Math.ceil(activeBuff.remainingMs / (60 * 1000)))}m left)</span>`
      : "";

    html += `<div class="shop-item-group">
      <h4>${escapeHtml(group.title)}</h4>
      <ul class="shop-item-list">
        <li class="shop-item-card" data-testid="shop-item-${escapeAttr(selectedItem.id)}" data-balance="${balance}" data-busy="${busy}" data-active="${isBuffActive}" data-target-valid="${targetValid}">
          <div class="shop-item-info">
            <strong data-shop-item-name>${escapeHtml(selectedItem.name)}</strong> <span class="shop-item-cost" data-shop-item-price>${fmt(selectedItem.starshards)} ✦</span>
            <p data-shop-item-bonus>Bonus: +${selectedItem.bonus}${bonusUnit}</p>
            <p data-shop-item-description>${escapeHtml(selectedItem.description)}</p>
            ${activeBadge}
          </div>
          <div class="shop-item-buy-controls">
            <select class="shop-item-tier" data-shop-item-tier aria-label="${escapeAttr(group.title)} tier" ${busy ? "disabled" : ""}>${options}</select>
            ${targetSelector}
            <button type="button" data-buy-shop-item="${escapeAttr(selectedItem.id)}" data-testid="buy-item-${escapeAttr(selectedItem.id)}" ${initialDisabled ? "disabled" : ""}>Buy · ${fmt(selectedItem.starshards)} ✦</button>
          </div>
        </li>
      </ul></div>`;
  }

  html += `</section>`;
  return html;
}

function marketSpan(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 72) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

function marketPanel(view: PlayerView, busy: boolean): string {
  const book = marketBook();
  const live = book && book.callerPlayerId === view.player.id ? book : null;
  const draft = marketDraft();
  const pledge = pledgeDraft();
  const post = describeMarketPost(view, live, draft, busy);
  const pledgePost = describeMarketPost(view, live, pledge, busy);
  const postReason = post.reason;
  const pledgeReason = pledgePost.reason;
  const offers = (live?.offers ?? [])
    .map((offer) => {
      const acceptReason = offer.acceptBlock;
      const cancelReason = offer.cancelBlock;
      const age = marketSpan(Math.max(0, view.now - offer.createdAt));
      const left = marketSpan(Math.max(0, offer.expiresAt - view.now));
      const pledgeRow = offer.kind === "pledge";
      const verb = pledgeRow ? "Fill" : "Accept";
      const testId = pledgeRow ? "market-fill" : "market-accept";
      const lead = pledgeRow
        ? `<strong>${escapeHtml(offer.posterName)}</strong> needs ${fmt(offer.requestAmount)} ${escapeHtml(offer.requestResource)}, offering ${fmt(offer.offerAmount)} ${escapeHtml(offer.offerResource)}.`
        : `<strong>${escapeHtml(offer.posterName)}</strong> offers ${fmt(offer.offerAmount)} ${escapeHtml(offer.offerResource)} for ${fmt(offer.requestAmount)} ${escapeHtml(offer.requestResource)}.`;
      return `<article class="market-offer" data-testid="market-offer-${escapeAttr(offer.id)}"${pledgeRow ? ` data-market-kind="pledge"` : ""}>
        <p>${lead}</p>
        <p data-testid="market-offer-when-${escapeAttr(offer.id)}">Posted ${age} ago. Expires in ${left}.</p>
        <p>Fee ${live?.feePercent ?? 10}%. ${pledgeRow ? "Filler" : "Buyer"} receives ${fmt(offer.acceptorReceives)} ${escapeHtml(offer.offerResource)}. ${pledgeRow ? "Poster" : "Seller"} receives ${fmt(offer.posterReceives)} ${escapeHtml(offer.requestResource)}.</p>
        <div class="market-offer-actions">
          <button type="button" data-market-accept="${escapeAttr(offer.id)}" data-testid="${testId}-${escapeAttr(offer.id)}" ${busy || acceptReason ? "disabled" : ""}>${verb}</button>
          ${acceptReason ? `<span class="market-reason">${escapeHtml(acceptReason)}</span>` : ""}
          <button type="button" data-market-cancel="${escapeAttr(offer.id)}" data-testid="market-cancel-${escapeAttr(offer.id)}" ${busy || cancelReason ? "disabled" : ""}>Cancel</button>
          ${cancelReason ? `<span class="market-reason">${escapeHtml(cancelReason)}</span>` : ""}
        </div>
      </article>`;
    })
    .join("");
  const selected = (resource: string, value: string) =>
    resource === value ? " selected" : "";
  return `<section class="market-panel" data-testid="market-panel">
    <h3>Player market</h3>
    <p class="market-fee-preview" data-testid="market-fee-preview">Fee is ${PLAYER_TRADE_FEE_PERCENT}% of each side, floored. This is separate from the Starshard bundle.</p>
    <form class="market-form" data-testid="market-form">
      <label>Offer
        <select data-market-field="offerResource" aria-label="Offer resource">
          <option value="metal"${selected(draft.offerResource, "metal")}>Metal</option>
          <option value="crystal"${selected(draft.offerResource, "crystal")}>Crystal</option>
          <option value="deuterium"${selected(draft.offerResource, "deuterium")}>Deuterium</option>
        </select>
      </label>
      <label>Offer amount
        <input data-market-field="offerAmount" type="number" min="${PLAYER_TRADE_MIN_AMOUNT}" step="1" value="${Number.isFinite(draft.offerAmount) ? draft.offerAmount : ""}" inputmode="numeric" />
      </label>
      <label>Request
        <select data-market-field="requestResource" aria-label="Request resource">
          <option value="metal"${selected(draft.requestResource, "metal")}>Metal</option>
          <option value="crystal"${selected(draft.requestResource, "crystal")}>Crystal</option>
          <option value="deuterium"${selected(draft.requestResource, "deuterium")}>Deuterium</option>
        </select>
      </label>
      <label>Request amount
        <input data-market-field="requestAmount" type="number" min="${PLAYER_TRADE_MIN_AMOUNT}" step="1" value="${Number.isFinite(draft.requestAmount) ? draft.requestAmount : ""}" inputmode="numeric" />
      </label>
      <p>Planet: ${escapeHtml(view.planet.name)}. Stock ${fmt(view.planet.resources.metal)} metal / ${fmt(view.planet.resources.crystal)} crystal / ${fmt(view.planet.resources.deuterium)} deuterium.</p>
      <div class="market-offer-actions">
        <button type="button" data-market-post data-testid="market-post" ${postReason ? "disabled" : ""}>Post offer</button>
        <p class="market-fee-preview" data-testid="market-post-preview">${escapeHtml(post.preview)}</p>
        ${postReason ? `<span class="market-reason" data-testid="market-post-reason">${escapeHtml(postReason)}</span>` : ""}
      </div>
    </form>
    <h3>Supply pledges</h3>
    <p class="hint" data-testid="market-pledge-note">Need a resource, and offer another. The offer is escrowed until someone fills the pledge or you cancel.</p>
    <form class="market-form" data-testid="market-pledge-form">
      <label>Need
        <select data-pledge-field="requestResource" aria-label="Needed resource">
          <option value="metal"${selected(pledge.requestResource, "metal")}>Metal</option>
          <option value="crystal"${selected(pledge.requestResource, "crystal")}>Crystal</option>
          <option value="deuterium"${selected(pledge.requestResource, "deuterium")}>Deuterium</option>
        </select>
      </label>
      <label>Need amount
        <input data-pledge-field="requestAmount" type="number" min="${PLAYER_TRADE_MIN_AMOUNT}" step="1" value="${Number.isFinite(pledge.requestAmount) ? pledge.requestAmount : ""}" inputmode="numeric" />
      </label>
      <label>Offering
        <select data-pledge-field="offerResource" aria-label="Offered resource">
          <option value="metal"${selected(pledge.offerResource, "metal")}>Metal</option>
          <option value="crystal"${selected(pledge.offerResource, "crystal")}>Crystal</option>
          <option value="deuterium"${selected(pledge.offerResource, "deuterium")}>Deuterium</option>
        </select>
      </label>
      <label>Offer amount
        <input data-pledge-field="offerAmount" type="number" min="${PLAYER_TRADE_MIN_AMOUNT}" step="1" value="${Number.isFinite(pledge.offerAmount) ? pledge.offerAmount : ""}" inputmode="numeric" />
      </label>
      <div class="market-offer-actions">
        <button type="button" data-market-pledge data-testid="market-pledge-post" ${pledgeReason ? "disabled" : ""}>Post supply pledge</button>
        <p class="market-fee-preview" data-testid="market-pledge-preview">${escapeHtml(pledgePost.preview.replace("Buyer receives", "Filler receives"))}</p>
        ${pledgeReason ? `<span class="market-reason" data-testid="market-pledge-reason">${escapeHtml(pledgeReason)}</span>` : ""}
      </div>
    </form>
    <div class="market-offers" data-testid="market-offers">
      ${offers || "<p>No open offers.</p>"}
    </div>
  </section>`;
}

export function shopPageHtml(
  view: PlayerView,
  busy: boolean,
  tab: ShopTab =
    typeof window === "undefined"
      ? "items"
      : shopTabFromUrl(window.location.pathname, window.location.search),
): string {
  const contents =
    tab === "items"
      ? itemsPanel(view, busy)
      : tab === "resources"
        ? resourcesPanel(view, busy)
        : tab === "officers"
          ? officersPanelHtml(view, busy)
          : tab === "market"
            ? marketPanel(view, busy)
            : skillsPanelHtml(view, busy);
  const tabs = SHOP_TABS
    .map(
      (id) =>
        `<button type="button" role="tab" aria-selected="${id === tab}" aria-controls="shop-tab-panel" class="shop-tab${id === tab ? " is-active" : ""}" data-shop-tab="${id}" data-testid="shop-tab-${id}">${escapeHtml(TAB_LABELS[id])}</button>`,
    )
    .join("");
  return `<section class="panel shop-panel" data-testid="shop-panel">
    <h2>Shop</h2>
    <div class="shop-tabs" data-testid="shop-tabs" role="tablist" aria-label="Shop">
      ${tabs}
    </div>
    <div id="shop-tab-panel" data-testid="${tab === "resources" ? "page-shop-resources" : `page-${tab}`}" role="tabpanel" aria-label="${escapeAttr(TAB_LABELS[tab])}">
      ${contents}
    </div>
  </section>`;
}

registerLazy("shop", { shopPageHtml });

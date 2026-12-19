import {
  assessResourceMerchant,
  PLAYER_TRADE_FEE_PERCENT,
  PLAYER_TRADE_MIN_AMOUNT,
  type MerchantResource,
  type PlayerTradeList,
  type PlayerView,
  type Resources,
} from "@starhold/game";
import { fmt } from "./format";
import type { MarketDraft } from "./market-panel";

export type MerchantDraft = {
  give: MerchantResource;
  get: MerchantResource;
  amount: string;
};

const DEFAULT_MERCHANT_DRAFT: MerchantDraft = {
  give: "metal",
  get: "deuterium",
  amount: "",
};

let merchantDraft: MerchantDraft = { ...DEFAULT_MERCHANT_DRAFT };

export function isMerchantResource(value: string | undefined): value is MerchantResource {
  return value === "metal" || value === "crystal" || value === "deuterium";
}

export function currentMerchantDraft(): MerchantDraft {
  return merchantDraft;
}

export function merchantFormState(input: {
  give: string;
  get: string;
  amount: string;
  have: Resources;
  storage: Resources;
  busy: boolean;
}): { preview: string; error: string; disabled: boolean } {
  const parsed = parseMerchantAmount(input.amount);
  if (parsed === null) {
    return {
      preview: "Enter an amount to see the exact output.",
      error: input.amount.trim() === "" ? "" : "Enter a whole amount.",
      disabled: true,
    };
  }
  const assessment = assessResourceMerchant({
    give: input.give,
    get: input.get,
    amount: parsed,
    have: input.have,
    storage: input.storage,
  });
  const receive = isMerchantResource(input.get) ? input.get : "resources";
  let preview = "Enter an amount to see the exact output.";
  if (assessment.output != null && assessment.output > 0) {
    preview = `You receive ${assessment.output} ${receive}.`;
  } else if (assessment.output === 0) {
    preview = "This amount returns nothing after the fee.";
  }
  return {
    preview,
    error: assessment.ok ? "" : assessment.error,
    disabled: input.busy || !assessment.ok,
  };
}

function parseMerchantAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return Number.isSafeInteger(amount) ? amount : null;
}

export function captureMerchantDraft(scope: ParentNode): void {
  const give = scope.querySelector<HTMLSelectElement>("[data-merchant-give]")?.value;
  const get = scope.querySelector<HTMLSelectElement>("[data-merchant-get]")?.value;
  const amount = scope.querySelector<HTMLInputElement>("[data-merchant-amount]")?.value;
  if (!isMerchantResource(give) || !isMerchantResource(get) || amount === undefined) return;
  merchantDraft = { give, get, amount };
}

export function syncResourceMerchant(scope: ParentNode): void {
  const section = scope.querySelector<HTMLElement>('[data-testid="resource-merchant"]');
  if (!section) return;
  const giveEl = section.querySelector<HTMLSelectElement>("[data-merchant-give]");
  const getEl = section.querySelector<HTMLSelectElement>("[data-merchant-get]");
  const amountEl = section.querySelector<HTMLInputElement>("[data-merchant-amount]");
  const preview = section.querySelector<HTMLElement>("[data-merchant-preview]");
  const error = section.querySelector<HTMLElement>("[data-merchant-error]");
  const button = section.querySelector<HTMLButtonElement>("[data-merchant-trade]");
  if (!giveEl || !getEl || !amountEl || !preview || !error || !button) return;
  if (isMerchantResource(giveEl.value) && isMerchantResource(getEl.value)) {
    merchantDraft = { give: giveEl.value, get: getEl.value, amount: amountEl.value };
  }
  const state = merchantFormState({
    give: giveEl.value,
    get: getEl.value,
    amount: amountEl.value,
    have: {
      metal: Number(section.dataset.haveMetal ?? 0),
      crystal: Number(section.dataset.haveCrystal ?? 0),
      deuterium: Number(section.dataset.haveDeuterium ?? 0),
    },
    storage: {
      metal: Number(section.dataset.storageMetal ?? 0),
      crystal: Number(section.dataset.storageCrystal ?? 0),
      deuterium: Number(section.dataset.storageDeuterium ?? 0),
    },
    busy: section.dataset.busy === "true",
  });
  preview.textContent = state.preview;
  error.textContent = state.error;
  error.hidden = state.error === "";
  button.disabled = state.disabled;
  if (state.error) button.setAttribute("aria-describedby", error.id);
  else button.removeAttribute("aria-describedby");
}

export function marketNet(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.floor((amount * (100 - PLAYER_TRADE_FEE_PERCENT)) / 100);
}

export function describeMarketPost(
  view: PlayerView,
  book: PlayerTradeList | null,
  draft: MarketDraft,
  busy: boolean,
): { reason: string | null; preview: string } {
  const buyerNet = marketNet(draft.offerAmount);
  const sellerNet = marketNet(draft.requestAmount);
  const preview = `Buyer receives ${fmt(buyerNet)} ${draft.offerResource}. You receive ${fmt(sellerNet)} ${draft.requestResource}.`;
  if (busy) return { reason: "Busy.", preview };
  if (!book || book.callerPlayerId !== view.player.id) {
    return { reason: "Loading the market…", preview };
  }
  if (book.newbie) return { reason: "Newbie protection blocks market trades.", preview };
  if (book.openOwn >= book.maxOpenPerPlayer) {
    return {
      reason: `You already have ${book.maxOpenPerPlayer} open offers.`,
      preview,
    };
  }
  if (
    !Number.isInteger(draft.offerAmount) ||
    !Number.isInteger(draft.requestAmount) ||
    draft.offerAmount < PLAYER_TRADE_MIN_AMOUNT ||
    draft.requestAmount < PLAYER_TRADE_MIN_AMOUNT
  ) {
    return {
      reason: `Amounts must be integers of at least ${fmt(PLAYER_TRADE_MIN_AMOUNT)}.`,
      preview,
    };
  }
  if (draft.offerResource === draft.requestResource) {
    return { reason: "Offer and request must be different resources.", preview };
  }
  if (buyerNet < 1 || sellerNet < 1) {
    return { reason: "That trade would deliver nothing after the fee.", preview };
  }
  const stock = view.planet.resources[draft.offerResource] ?? 0;
  if (stock < draft.offerAmount) {
    return { reason: `Not enough ${draft.offerResource} on this planet.`, preview };
  }
  return { reason: null, preview };
}

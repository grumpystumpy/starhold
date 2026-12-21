export type IconFrameCategory = "building" | "ship" | "defense" | "research";

/** md is the catalog plate. sm is a fleet row. xs is a dense list. */
export type IconFrameSize = "md" | "sm" | "xs";

/** One framed plate so mixed catalog art reads as a single set. */
export function iconFrame(
  category: IconFrameCategory,
  img: string,
  size: IconFrameSize = "md",
): string {
  const sizeClass = size === "md" ? "" : ` icon-frame-${size}`;
  return `<span class="icon-frame icon-frame-${category}${sizeClass}" data-testid="icon-frame-${category}">${img}</span>`;
}

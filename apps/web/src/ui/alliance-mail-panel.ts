import type { AllianceMailMessage } from "../api";

let allianceMailRows: AllianceMailMessage[] = [];

export function setAllianceMail(rows: AllianceMailMessage[]): void {
  allianceMailRows = rows;
}

export function allianceMailRowsForView(): AllianceMailMessage[] {
  return allianceMailRows;
}

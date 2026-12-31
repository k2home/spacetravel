/** Reasons why a standing order waits or has paused. */
export function orderProblem(code: string, t: (text: string) => string): string {
  const texts: Record<string, string> = {
    DEPOSIT_NOT_IN_REACH: t("Am Ziel gibt es diesen Rohstoff nicht."),
    INSUFFICIENT_FUEL: t("Der Treibstoff reicht nicht bis zum Ziel."),
    INSUFFICIENT_FUNDS: t("Das Guthaben reicht nicht für den Kauf."),
    MODULE_REQUIRED: t("Zum Abbau fehlt das passende Modul."),
    NAVIGATION_REQUIRED: t("Dem Schiff fehlt ein Navigationscomputer."),
    OUT_OF_STOCK: t("Die Station hat nicht genug Ware."),
    PRICE_CHANGED: t("Der Preis liegt außerhalb deiner Grenze."),
    SHIP_BUSY: t("Das Schiff ist mit einer anderen Aufgabe beschäftigt."),
    STATION_NOT_FOUND: t("Am Ziel gibt es keine Handelsstation."),
  };
  return texts[code] ?? t("Der nächste Schritt ist gerade nicht möglich.");
}

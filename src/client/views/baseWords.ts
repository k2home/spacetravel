import { useTranslation } from "../preferences/PreferencesProvider.js";
import type { ModuleKind } from "./basesModel.js";

export function useModuleNames(): Record<ModuleKind, string> {
  const t = useTranslation();
  return {
    core: t("Basis"),
    storage: t("Lagermodul"),
    extractor: t("Förderanlage"),
    factory: t("Fabrik"),
    lab: t("Labor"),
    defense: t("Geschützturm"),
    trade: t("Handelsmodul"),
  };
}

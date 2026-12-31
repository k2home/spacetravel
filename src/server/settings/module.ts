import type { Sql } from "postgres";
import type { ModuleContext, ServerModule } from "../modules.js";
import { SettingsService } from "./service.js";

/** Comes before all modules that use values of the game. */
export function createSettingsModule(changed: () => void): ServerModule {
  return {
    name: "settings",
    async register(context: ModuleContext) {
      const settings = new SettingsService(context.resolve<Sql>("persistence.client"), changed);
      await settings.load();
      context.provide("settings.service", settings);
    },
  };
}

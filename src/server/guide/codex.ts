import { baseConfig } from "../bases/rules.js";
import { combatConfig } from "../combat/rules.js";
import { craftingConfig } from "../crafting/recipes.js";
import { developmentConfig } from "../crews/technology.js";
import { explorationConfig } from "../exploration/rules.js";
import type { ReputationLevel } from "../factions/factions.js";
import { tradeConfig } from "../market/trade.js";
import { missionConfig } from "../missions/offers.js";
import { travelConfig } from "../navigation/space.js";
import { mineableResources } from "../resources/deposits.js";
import { upkeepConfig } from "../ships/costs.js";
import { lossConfig } from "../ships/lossRules.js";
import { orderConfig } from "../ships/orders.js";
import { buildShip, classStat, shipClasses, slotsOf } from "../ships/service.js";
import { shipPrices } from "../ships/shipyard.js";
import { socialConfig } from "../social/service.js";
import { traitConfig } from "../world/traits.js";

const dangers = ["secure", "guarded", "dangerous"] as const;

/** The rules as they apply right now, so that the codex never names outdated numbers. */
export function codexFigures() {
  const credits = (minorUnits: number | string) =>
    Number(minorUnits) / 10 ** tradeConfig.currency.fractionDigits;
  return {
    ships: [...shipClasses]
      .sort((a, b) => shipPrices[a] - shipPrices[b])
      .map((shipClass) => {
        const ship = buildShip("codex", [], shipClass, "Codex");
        return {
          class: shipClass,
          price: shipPrices[shipClass],
          hull: ship.maxHull,
          shield: ship.maxShield,
          cargo: ship.cargoCapacity,
          fuel: ship.maxFuel,
          speedPercent: classStat(ship, "speed"),
          economyPercent: classStat(ship, "economy"),
          miningPercent: classStat(ship, "mining"),
          slots: slotsOf(shipClass),
          attack: combatConfig.baseAttack[shipClass],
          hourlyCredits: upkeepConfig.hourlyCredits[shipClass],
        };
      }),
    travel: {
      speed: travelConfig.baseSpeed,
      fuelPer100: travelConfig.fuelPerLightUnit * 100,
      fuelPrice: credits(travelConfig.fuelPriceMinorUnits),
      emergencyCall: travelConfig.emergencyCall.base,
      maxStops: travelConfig.maxStops,
    },
    danger: dangers.map((danger) => ({
      danger,
      attackPercentPer100: Math.round(combatConfig.attackChance[danger] * 100),
      lossPercent: Math.round(lossConfig.chance[danger] * 100),
      enemyHull: combatConfig.pirates[danger].hull,
      enemyAttack: combatConfig.pirates[danger].attack,
    })),
    recoveryCredits: combatConfig.recoveryCredits,
    trade: {
      startingCredits: credits(tradeConfig.startingBalance),
      markupPercent: Math.round((tradeConfig.saleMarkup - 1) * 100),
      spreadPercent: Math.round(tradeConfig.stationPriceSpread * 100),
      feePercent: (Object.entries(tradeConfig.feeBasisPoints) as [ReputationLevel, number][]).map(
        ([level, points]) => ({ level, percent: points / 100 }),
      ),
    },
    workshopFactor: craftingConfig.shipDurationFactor,
    exploration: {
      scanCredits: explorationConfig.dataCredits[1],
      deepScanCredits: explorationConfig.dataCredits[2],
      uninhabitedFactor: explorationConfig.uninhabitedFactor,
      firstDiscovery: explorationConfig.firstDiscoveryCredits,
      traits: {
        pulsar: traitConfig.pulsar.surveyFactor,
        giant: traitConfig.giant.gasFactor,
        "dark-cloud": traitConfig.darkCloud.attackFactor,
        ringed: traitConfig.ringed.capacityFactor,
        volcanic: traitConfig.volcanic.oreFactor,
        crystalline: traitConfig.crystalline.capacityFactor,
        living: traitConfig.living.artifactFactor,
      },
      baseTraits: {
        ringed: traitConfig.ringed.baseStorageFactor,
        volcanic: traitConfig.volcanic.baseYieldFactor,
        crystalline: traitConfig.crystalline.baseFactoryFactor,
        living: traitConfig.living.baseCostFactor,
      },
    },
    missions: {
      maxActive: missionConfig.maxActive,
      windowHours: missionConfig.windowHours,
    },
    bases: {
      claimMinutes: baseConfig.claimSeconds / 60,
      maxModules: baseConfig.maxModules,
      planets: Object.entries(baseConfig.planets).map(([type, planet]) => ({
        type,
        claimCredits: planet.claimCredits,
        unitsPerHour: planet.unitsPerHour,
        resourceName: mineableResources.find((entry) => entry.itemId === planet.resource)!.name,
      })),
    },
    crew: { technologyPercent: Math.round(developmentConfig.technologyBonus * 100) },
    orders: { maxSteps: orderConfig.maxSteps },
    social: {
      globalHours: socialConfig.globalMessageMs / 3_600_000,
      crewHours: socialConfig.crewMessageMs / 3_600_000,
      privateDays: socialConfig.privateMessageMs / 86_400_000,
    },
  };
}

import type { AlertMailer } from "./service.js";

/** The words of the mails about events. */
export function codeMail({ code, minutes, language }: Parameters<AlertMailer["sendCode"]>[0]): {
  subject: string;
  paragraphs: string[];
} {
  return language === "de"
    ? {
        subject: `${code} ist dein Code für SpaceTravel`,
        paragraphs: [
          "Hallo,",
          `mit dem Code ${code} bestätigst du in den Einstellungen von SpaceTravel, dass du Meldungen an diese Adresse möchtest. Er gilt ${minutes} Minuten.`,
          "Hast du das nicht angefordert, ignoriere diese Nachricht. Dann bekommst du keine Meldungen.",
        ],
      }
    : {
        subject: `${code} is your code for SpaceTravel`,
        paragraphs: [
          "Hello,",
          `enter the code ${code} in the settings of SpaceTravel to confirm that you want messages at this address. It is valid for ${minutes} minutes.`,
          "If you did not ask for this, ignore this message. You will not receive any messages then.",
        ],
      };
}

export function alertMail({
  count,
  lines,
  language,
  settingsUrl,
}: Parameters<AlertMailer["sendAlerts"]>[0]): {
  subject: string;
  paragraphs: string[];
  label: string;
  closing: string[];
} {
  const more = count - lines.length;
  const list = (rest: string) =>
    [...lines.map((line) => `• ${line}`), ...(more > 0 ? [`• ${rest}`] : [])].join("\n");
  return language === "de"
    ? {
        subject: count === 1 ? lines[0]! : `${count} neue Ereignisse bei SpaceTravel`,
        paragraphs: [
          "Hallo,",
          "das ist seit deinem letzten Besuch passiert:",
          list(`und ${more} weitere`),
        ],
        label: "SpaceTravel öffnen",
        closing: [`Welche Meldungen du bekommst, stellst du hier ein: ${settingsUrl}`],
      }
    : {
        subject: count === 1 ? lines[0]! : `${count} new events in SpaceTravel`,
        paragraphs: [
          "Hello,",
          "this has happened since your last visit:",
          list(`and ${more} more`),
        ],
        label: "Open SpaceTravel",
        closing: [`Choose which messages you receive here: ${settingsUrl}`],
      };
}

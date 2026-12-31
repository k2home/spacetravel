import { NotificationFeed } from "../components/NotificationFeed.js";
import { CrewHints } from "./CrewHints.js";
import { IncidentsPanel } from "./IncidentsPanel.js";

export function EventsPage() {
  return (
    <>
      <IncidentsPanel />
      <NotificationFeed limit={50} />
      <CrewHints />
    </>
  );
}

import { NotificationFeed } from "../components/NotificationFeed.js";
import { CrewHints } from "./CrewHints.js";
import { IncidentsPanel } from "./IncidentsPanel.js";
import { NewsPanel } from "./NewsPanel.js";

export function EventsPage() {
  return (
    <>
      <IncidentsPanel />
      <NewsPanel />
      <NotificationFeed limit={50} />
      <CrewHints />
    </>
  );
}

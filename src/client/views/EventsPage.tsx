import { NotificationFeed } from "../components/NotificationFeed.js";
import { IncidentsPanel } from "./IncidentsPanel.js";

export function EventsPage() {
  return (
    <>
      <IncidentsPanel />
      <NotificationFeed limit={50} />
    </>
  );
}

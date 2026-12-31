import { useState } from "react";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { useIncidentTitles, type CrisisKind, type IncidentKind } from "../incidentsModel.js";
import {
  LoadState,
  Notice,
  ReasonForm,
  SearchForm,
  useAdminAction,
  useFormats,
  type Send,
} from "./tools.js";

type Sector = { x: number; y: number; z: number };
type Station = {
  id: string;
  name: string;
  status: string;
  operatorType: string;
  systemName: string | null;
  sector: Sector;
};
type Relation = { factions: Array<{ id: string; name: string }>; value: number };
type World = {
  stations: Station[];
  incidents: Array<{
    id: string;
    kind: IncidentKind;
    crisis: CrisisKind | null;
    systemName: string;
    sector: Sector;
    endsAt: string | null;
  }>;
  relations: Relation[];
};
const sectorText = ({ x, y, z }: Sector) => `${x}/${y}/${z}`;

export function AdminWorld() {
  const t = useTranslation();
  const { date } = useFormats();
  const titles = useIncidentTitles();
  const crises: Record<CrisisKind, string> = {
    strike: t("Streik in den Minen"),
    energy: t("Energiekrise"),
    water: t("Wasserkrise"),
    blockade: t("Handelsblockade"),
    epidemic: t("Seuche"),
  };
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApiResource<World>(
    "/api/admin/world?search=" + encodeURIComponent(search),
  );
  const { busy, notice, send } = useAdminAction(reload);
  const [kind, setKind] = useState("raid");
  const [sector, setSector] = useState({ x: "0", y: "0", z: "0" });
  return (
    <>
      <article className="market-station">
        <h2>{t("Laufende Ereignisse")}</h2>
        <LoadState loading={loading && !data} error={error} />
        <Notice value={notice} />
        <ReasonForm
          title={t("Ereignis auslösen")}
          action={t("Auslösen")}
          busy={busy}
          onSubmit={(reason) =>
            void send("/api/admin/world/trigger", {
              kind,
              x: Number(sector.x),
              y: Number(sector.y),
              z: Number(sector.z),
              reason,
            })
          }
        >
          <label>
            {t("Ereignis")}
            <select value={kind} onChange={(event) => setKind(event.target.value)}>
              {(["raid", "war", "anomaly"] as const).map((entry) => (
                <option key={entry} value={entry}>
                  {titles(entry)}
                </option>
              ))}
              {(Object.keys(crises) as CrisisKind[]).map((entry) => (
                <option key={entry} value={entry}>
                  {crises[entry]}
                </option>
              ))}
            </select>
          </label>
          {(["x", "y", "z"] as const).map((axis) => (
            <label key={axis} className="admin-axis">
              {t("Sektor")} {axis.toUpperCase()}
              <input
                type="number"
                step={1}
                required
                value={sector[axis]}
                onChange={(event) => setSector({ ...sector, [axis]: event.target.value })}
              />
            </label>
          ))}
        </ReasonForm>
        {data?.incidents.length === 0 ? <p>{t("Zurzeit läuft kein Ereignis.")}</p> : null}
        <ul>
          {data?.incidents.map((incident) => (
            <li key={incident.id}>
              <div>
                <strong>
                  {titles(incident.kind)}
                  {incident.crisis ? ` (${crises[incident.crisis]})` : ""}
                </strong>
                <small>
                  {incident.systemName}, {t("Sektor")} {sectorText(incident.sector)}
                  {incident.endsAt ? ` · ${t("Endet am")} ${date(incident.endsAt)}` : ""}
                </small>
                <ReasonForm
                  title={t("Vorzeitig beenden")}
                  action={t("Beenden")}
                  busy={busy}
                  onSubmit={(reason) =>
                    void send("/api/admin/world/stop", { id: incident.id, reason })
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      </article>
      <article className="market-station">
        <h2>{t("Stationen")}</h2>
        <p>
          {t(
            "Du kannst Stationen umbenennen und schließen. Systeme und Planeten bleiben unverändert, weil sie aus dem Startwert der Galaxie entstehen.",
          )}
        </p>
        <SearchForm label={t("Station oder System")} onSearch={setSearch} />
        {data?.stations.length === 0 ? <p>{t("Keine Station gefunden.")}</p> : null}
        <ul>
          {data?.stations.map((station) => (
            <StationEntry key={station.id} station={station} busy={busy} send={send} />
          ))}
        </ul>
      </article>
      <article className="market-station">
        <h2>{t("Beziehungen der Fraktionen")}</h2>
        <p>{t("Von −100 (Feindschaft) bis 100 (Bündnis). Der Wert ändert sich danach weiter.")}</p>
        <ul>
          {data?.relations.map((relation) => (
            <RelationEntry
              key={relation.factions.map((faction) => faction.id).join()}
              relation={relation}
              busy={busy}
              send={send}
            />
          ))}
        </ul>
      </article>
    </>
  );
}

function StationEntry({ station, busy, send }: { station: Station; busy: boolean; send: Send }) {
  const t = useTranslation();
  const [name, setName] = useState(station.name);
  const [status, setStatus] = useState(station.status);
  const states: Record<string, string> = {
    operational: t("Geöffnet"),
    disabled: t("Geschlossen"),
    under_construction: t("Im Bau"),
  };
  return (
    <li>
      <div>
        <strong>{station.name}</strong>
        <small>
          {station.systemName ?? "–"}, {t("Sektor")} {sectorText(station.sector)} ·{" "}
          {states[station.status] ?? station.status}
        </small>
        {station.status === "under_construction" ? null : (
          <ReasonForm
            title={t("Bearbeiten")}
            action={t("Speichern")}
            busy={busy || !name.trim()}
            onSubmit={(reason) =>
              void send("/api/admin/world/station", {
                stationId: station.id,
                name: name.trim(),
                status,
                reason,
              })
            }
          >
            <label>
              {t("Name")}
              <input
                value={name}
                maxLength={96}
                required
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              {t("Status")}
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="operational">{states.operational}</option>
                <option value="disabled">{states.disabled}</option>
              </select>
            </label>
          </ReasonForm>
        )}
      </div>
    </li>
  );
}

function RelationEntry({
  relation,
  busy,
  send,
}: {
  relation: Relation;
  busy: boolean;
  send: Send;
}) {
  const t = useTranslation();
  const [value, setValue] = useState(String(relation.value));
  const [first, second] = relation.factions as [
    { id: string; name: string },
    { id: string; name: string },
  ];
  return (
    <li>
      <div>
        <strong>
          {first.name} / {second.name}: {relation.value}
        </strong>
        <ReasonForm
          title={t("Bearbeiten")}
          action={t("Speichern")}
          busy={busy}
          onSubmit={(reason) =>
            void send("/api/admin/world/relation", {
              first: first.id,
              second: second.id,
              value: Number(value),
              reason,
            })
          }
        >
          <label className="admin-axis">
            {t("Wert")}
            <input
              type="number"
              min={-100}
              max={100}
              step={1}
              required
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        </ReasonForm>
      </div>
    </li>
  );
}

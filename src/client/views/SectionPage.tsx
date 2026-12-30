import { useTranslation } from "../preferences/PreferencesProvider.js";
interface SectionPageProps {
  title: string;
  description: string;
}
export function SectionPage({ title, description }: SectionPageProps) {
  const t = useTranslation();
  return (
    <section className="section-placeholder">
      <div className="eyebrow">{t("SPIELBEREICH")}</div>
      <h1>{t(title)}</h1>
      <p>{t(description)}</p>
      <div className="implementation-note">
        {t(
          "Dieser Bereich wird in einem eigenen Arbeitspaket umgesetzt. Es werden hier noch keine simulierten Spielzustände oder Aktionen angeboten.",
        )}
      </div>
    </section>
  );
}

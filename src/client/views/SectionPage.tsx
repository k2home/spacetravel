interface SectionPageProps {
  title: string;
  description: string;
}

export function SectionPage({ title, description }: SectionPageProps) {
  return (
    <section className="section-placeholder">
      <div className="eyebrow">SPIELBEREICH</div>
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="implementation-note">
        Dieser Bereich wird in einem eigenen Arbeitspaket umgesetzt. Es werden hier noch keine
        simulierten Spielzustände oder Aktionen angeboten.
      </div>
    </section>
  );
}

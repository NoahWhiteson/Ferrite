type Props = {
  title: string;
  description: string;
};

export function SettingsPlaceholderPanel({ title, description }: Props) {
  return (
    <section className="settings-section settings-section--placeholder">
      <h3 className="settings-section__label">{title}</h3>
      <p className="settings-panel__text">{description}</p>
    </section>
  );
}
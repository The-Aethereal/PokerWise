/** An on/off switch with its explanation. The whole row can be tapped. */
export function Toggle({ on, onChange, text, help }: { on: boolean; onChange: (on: boolean) => void; text: string; help: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="toggle-text">{text}</span>
        <span className="help">{help}</span>
      </span>
    </label>
  );
}

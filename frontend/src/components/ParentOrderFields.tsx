import { CustomSelect, DisclosurePanel, ParentAccessNotice } from "./common";

type OrderMode = "parent" | "independent";

export function ParentOrderFields({ linked, parentName, mode, onChange, disabled, explain = false }: {
  linked: boolean;
  parentName?: string | null;
  mode: OrderMode;
  onChange: (mode: OrderMode) => void;
  disabled: boolean;
  explain?: boolean;
}) {
  return <div className={explain ? undefined : "parent-order-slot"}>
    {!explain && <div className="parent-order-help" aria-hidden={linked} inert={linked}>
      <strong>Independent modset</strong>
      <p className="muted">You manage all mods, installed versions and export order here.</p>
      <strong>With a parent</strong>
      <p className="muted">The parent controls inherited mods and their versions. You can add local mods and choose the export order.</p>
    </div>}
    <DisclosurePanel expanded={linked}>
      <div className="dialog-form">
        <label>Export order
          <CustomSelect<OrderMode> value={mode} onChange={onChange} disabled={disabled || !linked}
            ariaLabel="Export order mode" options={[
              { value: "parent", label: "Follow parent order" },
              { value: "independent", label: "Independent order" },
            ]} />
        </label>
        {explain && <p className="muted">{mode === "parent"
          ? "Parent mods keep their relative order. Move local mods between them; later parent changes are merged automatically."
          : "All export positions stay local. Later parent order changes do not move your mods."}</p>}
        <ParentAccessNotice parentName={parentName} />
      </div>
    </DisclosurePanel>
  </div>;
}

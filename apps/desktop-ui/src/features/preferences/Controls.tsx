import { Button } from "@base-ui/react/button";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { RangeControl } from "../../components/ui/RangeControl.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { ReactNode } from "react";
import { ranges } from "./model.js";

export function Row({
  title,
  hint,
  children,
  id,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <div className="settings-row" id={id}>
      <div>
        <strong>{title}</strong>
        <p>{hint}</p>
      </div>
      {children}
    </div>
  );
}
export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="pref-choice">
      <Dropdown
        label={label}
        value={value}
        options={options.map(([value, label]) => ({ value, label }))}
        onChange={onChange}
      />
    </div>
  );
}
export function Switch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <BaseSwitch.Root
      nativeButton
      render={<Button />}
      className="pref-switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
    >
      <BaseSwitch.Thumb />
    </BaseSwitch.Root>
  );
}
export function Range({
  field,
  label,
  unit,
  value,
  onChange,
  disabled,
}: {
  field: keyof typeof ranges;
  label: string;
  unit: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const [min, max, step] = ranges[field];
  return (
    <div className="pref-range" id={`pref-${field}`}>
      <RangeControl
        {...{ min, max, step, label, unit, value, disabled, onChange }}
      />
      <output>
        {value}
        {unit}
      </output>
    </div>
  );
}

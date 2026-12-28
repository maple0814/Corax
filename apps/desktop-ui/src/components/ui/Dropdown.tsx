import { Select } from "@base-ui/react/select";
import type { ReactNode } from "react";
import { Icon } from "../Icon.js";
import "./dropdown.css";

type Option<T> = {
  value: T;
  label: string;
  disabled?: boolean;
  icon?: ReactNode;
};
type Props<T> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  id?: string;
  name?: string;
  descriptionId?: string;
  disabled?: boolean;
  icon?: ReactNode;
  className?: string;
};
export function Dropdown<T extends string | number>({
  label,
  value,
  options,
  onChange,
  id,
  name,
  descriptionId,
  disabled,
  icon,
  className = "",
}: Props<T>) {
  const current = options.find((item) => item.value === value);
  return (
    <Select.Root<T>
      name={name}
      value={value}
      items={options}
      disabled={disabled || !options.length}
      onValueChange={(next) => {
        if (
          next !== null &&
          options.some((item) => item.value === next && !item.disabled)
        )
          onChange(next);
      }}
    >
      <Select.Trigger
        id={id}
        data-option-count={options.length}
        data-selected-index={current ? options.indexOf(current) : -1}
        className={(icon ? "ui-icon-select " : "ui-select ") + className}
        aria-label={label}
        aria-describedby={descriptionId}
        value={value}
        title={icon ? label + " · " + current?.label : current?.label}
      >
        {icon ?? (
          <>
            <Select.Value>
              {() =>
                current ? (
                  <span className="ui-option-content">
                    {current.icon}
                    <span>{current.label}</span>
                  </span>
                ) : (
                  label
                )
              }
            </Select.Value>
            <Icon name="chevron" size={14} />
          </>
        )}
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          alignItemWithTrigger={false}
          sideOffset={4}
          align="start"
          className="ui-positioner"
        >
          <Select.Popup className="ui-popup">
            <Select.List className="ui-options" aria-label={label}>
              {options.map((item) => (
                <Select.Item
                  key={item.value}
                  className="ui-option"
                  value={item.value}
                  data-value={item.value}
                  label={item.label}
                  disabled={item.disabled}
                >
                  <Select.ItemText>
                    <span className="ui-option-content">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                  </Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

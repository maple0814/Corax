import { Slider } from "@base-ui/react/slider";
import "./controls.css";
type Props = {
  min: number;
  max: number;
  step: number;
  value: number;
  label: string;
  unit: string;
  disabled?: boolean;
  onChange: (next: number) => void;
};
export function RangeControl({ label, unit, onChange, ...props }: Props) {
  return (
    <Slider.Root
      {...props}
      className="ui-range"
      onValueChange={(next) => onChange(next)}
    >
      <Slider.Control className="ui-range-control">
        <Slider.Track className="ui-track">
          <Slider.Indicator className="ui-fill" />
          <Slider.Thumb
            className="ui-thumb"
            aria-label={label}
            getAriaValueText={(n) => n + unit}
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}

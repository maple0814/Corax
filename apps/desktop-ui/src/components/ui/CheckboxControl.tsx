import { Checkbox } from "@base-ui/react/checkbox";
import { Icon } from "../Icon.js";
import "./controls.css";
export function CheckboxControl(props: Checkbox.Root.Props) {
  return (
    <Checkbox.Root {...props} className="ui-check">
      <Checkbox.Indicator>
        <Icon name="check" size={13} />
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}

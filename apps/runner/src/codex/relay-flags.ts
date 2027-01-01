import { managedMcpName } from "@corax/protocol";
export function relayFlags(relay: {
  base: string;
  model: string;
  provider: string;
  permissions?: boolean;
  disabledMcp?: string[];
}) {
  const overrides: Record<string, string | number | boolean> = {
    model: relay.model,
    model_provider: relay.provider,
    "model_providers.corax.name": "Corax",
    "model_providers.corax.base_url": relay.base + "/v1",
    "model_providers.corax.env_key": "CORAX_RELAY_TOKEN",
    "model_providers.corax.wire_api": "responses",
    "model_providers.corax.request_max_retries": 0,
    "model_providers.corax.stream_max_retries": 0,
    "model_providers.corax.supports_websockets": false,
    "features.multi_agent": false,
    "features.shell_tool": relay.permissions === true,
    "features.skip_host_skill_discovery": true,
    "features.hooks": false,
    "features.apps": false,
    "features.plugins": false,
    "features.web_search_request": false,
    web_search: "disabled",
    "analytics.enabled": false,
    check_for_update_on_startup: false,
    "shell_environment_policy.inherit": "none",
  };
  for (const name of relay.disabledMcp ?? []) {
    if (!managedMcpName(name)) throw Error("provider_invalid");
    overrides["mcp_servers." + name + ".enabled"] = false;
  }
  return Object.entries(overrides).flatMap(([key, value]) => [
    "-c",
    key.replace(
      "model_providers.corax.",
      "model_providers." + relay.provider + ".",
    ) +
      "=" +
      JSON.stringify(value),
  ]);
}

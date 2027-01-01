import { useCallback, useRef, useState } from "react";
import type {
  AgentPolicy,
  AgentProfile,
  CoraxCommandResultEnvelope,
  ModelOption,
} from "@corax/protocol";
import { currentCodexProfile } from "../features/workbench/native-capabilities.js";
import type { CoraxRunnerClient } from "../runner/client.js";
import {
  isComposerContextCurrent,
  type ComposerContextIdentity,
} from "./composer-context-guard.js";

type Query =
  "workspace.status" | "agent.profile" | "models.list" | "policy.get";

export function useComposerContext(runner: CoraxRunnerClient) {
  const refreshGeneration = useRef(0);
  const requestNative = useRef<(() => void) | undefined>(undefined);
  const loadNativeModels = useCallback(() => {
    requestNative.current?.();
  }, []);
  const [gitBranch, setGitBranch] = useState<string>();
  const [policy, setPolicy] = useState<AgentPolicy>();
  const [claudeProfile, setClaudeProfile] = useState<AgentProfile>();
  const [geminiProfile, setGeminiProfile] = useState<AgentProfile>();
  const [receivedProfile, setProfile] = useState<AgentProfile>();
  const [models, setModels] = useState<ModelOption[]>([]);
  const [apiEnabled, setApiEnabled] = useState(false);
  const resetContext = useCallback(() => {
    requestNative.current = undefined;
    setGitBranch(undefined);
    setPolicy(undefined);
    setProfile(undefined);
    setClaudeProfile(undefined);
    setGeminiProfile(undefined);
    setModels([]);
    setApiEnabled(false);
  }, []);
  const refreshComposerContext = useCallback(() => {
    resetContext();
    const expected: ComposerContextIdentity = {
      generation: ++refreshGeneration.current,
      instanceId: runner.instanceId,
      workspace: runner.workspace,
    };
    const connected = runner.connectionGuard();
    const current = () =>
      isComposerContextCurrent(
        expected,
        {
          generation: refreshGeneration.current,
          instanceId: runner.instanceId,
          workspace: runner.workspace,
        },
        connected(),
      );
    async function read(
      type: Query,
      accept: (result: CoraxCommandResultEnvelope) => void,
    ) {
      let result;
      try {
        result = await runner.command({ type });
      } catch {
        // Each field starts unavailable. A timeout only affects this query.
        return;
      }
      if (current() && result.ok) accept(result);
    }
    if (!runner.unassociated)
      void read("workspace.status", (result) => setGitBranch(result.gitBranch));
    requestNative.current = () => {
      if (!current()) return;
      requestNative.current = undefined;
      void read("models.list", (result) => {
        if (!result.models) return;
        setApiEnabled(!!result.apiEnabled);
        setModels(result.models);
      });
      void read("agent.profile", (result) => {
        setClaudeProfile(result.claudeProfile);
        setGeminiProfile(result.geminiProfile);
        setProfile(currentCodexProfile(result.profile, runner.codexVersion));
      });
    };
    void read("policy.get", (result) =>
      setPolicy((saved) => saved ?? result.policy),
    );
  }, [runner, resetContext]);
  return {
    gitBranch,
    policy,
    setPolicy,
    claudeProfile,
    geminiProfile,
    receivedProfile,
    models,
    apiEnabled,
    resetContext,
    refreshComposerContext,
    loadNativeModels,
  };
}

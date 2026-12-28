export type ComposerContextIdentity = {
  generation: number;
  instanceId?: string;
  workspace?: string;
};

/**
 * A composer query may finish after a reconnect or a newer refresh. Only the
 * query that still belongs to the current Runner generation and workspace may
 * update the model, policy, profile, or branch shown beside the composer.
 */
export function isComposerContextCurrent(
  expected: ComposerContextIdentity,
  current: ComposerContextIdentity,
  connected: boolean,
): boolean {
  return (
    connected &&
    expected.generation === current.generation &&
    expected.instanceId === current.instanceId &&
    expected.workspace === current.workspace
  );
}

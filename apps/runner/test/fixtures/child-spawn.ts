export function childSpawnSource(parentThreadId: string, depth = 1) {
  return {
    subAgent: { thread_spawn: { parent_thread_id: parentThreadId, depth } },
  };
}

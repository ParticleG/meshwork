import { canonicalHash } from "@meshwork/core";
import type { Sha256Digest } from "@meshwork/package-format";
import {
  LOCK_DIGEST_DOMAIN,
  LOCK_VERSION,
  type ExactLock,
  type ExactLockDependency,
  type ExactLockNode,
  type ResolvedExactLock,
  type RulesApprovalEntry
} from "./types";

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function freezeApproval(approval: RulesApprovalEntry): RulesApprovalEntry {
  return Object.freeze({
    ...approval,
    schemas: Object.freeze({ ...approval.schemas })
  });
}

function freezeDependency(
  dependency: ExactLockDependency
): ExactLockDependency {
  return Object.freeze({ ...dependency });
}

function freezeNode(node: ExactLockNode): ExactLockNode {
  const dependencies = [...node.dependencies]
    .sort(
      (left, right) =>
        compareText(left.role, right.role) || compareText(left.id, right.id)
    )
    .map(freezeDependency);
  return Object.freeze({ ...node, dependencies: Object.freeze(dependencies) });
}

export function computeLockDigest(lock: ExactLock): Sha256Digest {
  return `sha256:${canonicalHash({ domain: LOCK_DIGEST_DOMAIN, lock })}`;
}

export function createExactLock(
  lock: Omit<ExactLock, "lockVersion">
): ResolvedExactLock {
  const nodes = [...lock.nodes]
    .sort(
      (left, right) =>
        compareText(left.id, right.id) ||
        compareText(left.version, right.version) ||
        compareText(left.packageDigest, right.packageDigest) ||
        compareText(left.archiveDigest, right.archiveDigest)
    )
    .map(freezeNode);
  const frozenLock: ExactLock = Object.freeze({
    lockVersion: LOCK_VERSION,
    rootPackageDigest: lock.rootPackageDigest,
    platformApiVersion: lock.platformApiVersion,
    coreSemanticsVersion: lock.coreSemanticsVersion,
    nodes: Object.freeze(nodes),
    rulesApproval: freezeApproval(lock.rulesApproval)
  });
  return Object.freeze({
    lock: frozenLock,
    lockDigest: computeLockDigest(frozenLock)
  });
}

import type { NativeChatBlock } from '../native-chat-types'

type BlockLeaf = {
  leaf: true
  blocks: readonly NativeChatBlock[]
  length: number
  height: 1
  leaves: 1
}

type BlockBranch = {
  leaf: false
  left: NativeChatBlockTree
  right: NativeChatBlockTree
  length: number
  height: number
  leaves: number
}

/** Persistent AVL tree over immutable block chunks: append and leaf replacement copy only a path. */
export type NativeChatBlockTree = BlockLeaf | BlockBranch

export function blockLeaf(blocks: readonly NativeChatBlock[]): BlockLeaf {
  return { leaf: true, blocks, length: blocks.length, height: 1, leaves: 1 }
}

function branch(left: NativeChatBlockTree, right: NativeChatBlockTree): BlockBranch {
  return {
    leaf: false,
    left,
    right,
    length: left.length + right.length,
    height: Math.max(left.height, right.height) + 1,
    leaves: left.leaves + right.leaves
  }
}

function rebalance(left: NativeChatBlockTree, right: NativeChatBlockTree): NativeChatBlockTree {
  const balance = left.height - right.height
  if (balance > 1 && !left.leaf) {
    const leftRight = left.right
    if (leftRight.height <= left.left.height) {
      return branch(left.left, branch(leftRight, right))
    }
    if (!leftRight.leaf) {
      return branch(branch(left.left, leftRight.left), branch(leftRight.right, right))
    }
  }
  if (balance < -1 && !right.leaf) {
    const rightLeft = right.left
    if (rightLeft.height <= right.right.height) {
      return branch(branch(left, rightLeft), right.right)
    }
    if (!rightLeft.leaf) {
      return branch(branch(left, rightLeft.left), branch(rightLeft.right, right.right))
    }
  }
  return branch(left, right)
}

/** Append one immutable chunk at the end of the tree, reusing every untouched node. */
export function appendBlockChunk(
  tree: NativeChatBlockTree | null,
  blocks: readonly NativeChatBlock[]
): NativeChatBlockTree {
  const leaf = blockLeaf(blocks)
  if (!tree) {
    return leaf
  }
  if (tree.leaf) {
    return branch(tree, leaf)
  }
  return rebalance(tree.left, appendBlockChunk(tree.right, blocks))
}

/** Replace the chunk at `index`; callers keep leaf count stable so tree shape stays balanced. */
export function replaceBlockChunk(
  tree: NativeChatBlockTree,
  index: number,
  blocks: readonly NativeChatBlock[]
): NativeChatBlockTree {
  if (tree.leaf) {
    return blockLeaf(blocks)
  }
  const leftLeaves = tree.left.leaves
  return index < leftLeaves
    ? branch(replaceBlockChunk(tree.left, index, blocks), tree.right)
    : branch(tree.left, replaceBlockChunk(tree.right, index - leftLeaves, blocks))
}

/** Total block length of the chunks before `leafIndex`. */
export function blockOffsetBeforeChunk(tree: NativeChatBlockTree, leafIndex: number): number {
  let offset = 0
  let node = tree
  let index = leafIndex
  while (!node.leaf) {
    if (index < node.left.leaves) {
      node = node.left
    } else {
      offset += node.left.length
      index -= node.left.leaves
      node = node.right
    }
  }
  return offset
}

/** Flatten chunks once into one array; older tree versions keep their own chunks. */
export function flattenBlockChunks(tree: NativeChatBlockTree): NativeChatBlock[] {
  const output: NativeChatBlock[] = []
  const visit = (node: NativeChatBlockTree): void => {
    if (node.leaf) {
      for (const block of node.blocks) {
        output.push(block)
      }
      return
    }
    visit(node.left)
    visit(node.right)
  }
  visit(tree)
  return output
}

/** Last block index in tree order; used to validate an append offset without walking blocks. */
export function blockChunkLength(tree: NativeChatBlockTree | null): number {
  return tree?.length ?? 0
}

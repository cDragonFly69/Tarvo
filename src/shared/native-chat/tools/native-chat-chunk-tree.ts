type ChunkLeaf<T> = {
  leaf: true
  items: readonly T[]
  length: number
  height: 1
  leaves: 1
}

type ChunkBranch<T> = {
  leaf: false
  left: NativeChatChunkTree<T>
  right: NativeChatChunkTree<T>
  length: number
  height: number
  leaves: number
}

/** Persistent AVL tree over immutable chunks: append and leaf replacement copy only a path. */
export type NativeChatChunkTree<T> = ChunkLeaf<T> | ChunkBranch<T>

function chunkLeaf<T>(items: readonly T[]): ChunkLeaf<T> {
  return { leaf: true, items, length: items.length, height: 1, leaves: 1 }
}

function branch<T>(left: NativeChatChunkTree<T>, right: NativeChatChunkTree<T>): ChunkBranch<T> {
  return {
    leaf: false,
    left,
    right,
    length: left.length + right.length,
    height: Math.max(left.height, right.height) + 1,
    leaves: left.leaves + right.leaves
  }
}

function rebalance<T>(
  left: NativeChatChunkTree<T>,
  right: NativeChatChunkTree<T>
): NativeChatChunkTree<T> {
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
export function appendChunk<T>(
  tree: NativeChatChunkTree<T> | null,
  items: readonly T[]
): NativeChatChunkTree<T> {
  if (!tree) {
    return chunkLeaf(items)
  }
  if (tree.leaf) {
    return branch(tree, chunkLeaf(items))
  }
  return rebalance(tree.left, appendChunk(tree.right, items))
}

/** Replace the chunk at `index`; callers keep leaf count stable so tree shape stays balanced. */
export function replaceChunk<T>(
  tree: NativeChatChunkTree<T>,
  index: number,
  items: readonly T[]
): NativeChatChunkTree<T> {
  if (tree.leaf) {
    return chunkLeaf(items)
  }
  const leftLeaves = tree.left.leaves
  return index < leftLeaves
    ? branch(replaceChunk(tree.left, index, items), tree.right)
    : branch(tree.left, replaceChunk(tree.right, index - leftLeaves, items))
}

/** Total length of the chunks before `leafIndex`. */
export function offsetBeforeChunk<T>(tree: NativeChatChunkTree<T>, leafIndex: number): number {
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
export function flattenChunks<T>(tree: NativeChatChunkTree<T>): T[] {
  const output: T[] = []
  const visit = (node: NativeChatChunkTree<T>): void => {
    if (node.leaf) {
      for (const item of node.items) {
        output.push(item)
      }
      return
    }
    visit(node.left)
    visit(node.right)
  }
  visit(tree)
  return output
}

import type { NativeChatBlock } from '../native-chat-types'

type PendingNode = {
  callId: string | undefined
  prev: PendingNode | undefined
  next: PendingNode | undefined
  samePrev: PendingNode | undefined
  sameNext: PendingNode | undefined
}

type CallIdQueue = { first: PendingNode; last: PendingNode }

type PairingPatch =
  | { kind: 'head'; previous: PendingNode | undefined }
  | { kind: 'tail'; previous: PendingNode | undefined }
  | { kind: 'nodeNext'; node: PendingNode; previous: PendingNode | undefined }
  | { kind: 'nodePrev'; node: PendingNode; previous: PendingNode | undefined }
  | { kind: 'sameNext'; node: PendingNode; previous: PendingNode | undefined }
  | { kind: 'samePrev'; node: PendingNode; previous: PendingNode | undefined }
  | { kind: 'queueFirst'; queue: CallIdQueue; previous: PendingNode }
  | { kind: 'queueLast'; queue: CallIdQueue; previous: PendingNode }
  | { kind: 'map'; callId: string; previous: CallIdQueue | undefined }
  | { kind: 'unpaired'; index: number }

/** Incremental equivalent of `unpairedToolResultIndices`, with a rollback journal for revised tails. */
export class IncrementalToolCallPairing {
  private head: PendingNode | undefined
  private tail: PendingNode | undefined
  private readonly byId = new Map<string, CallIdQueue>()
  private readonly journal: PairingPatch[] = []
  readonly unpaired = new Set<number>()

  mark(): number {
    return this.journal.length
  }

  rollback(mark: number): void {
    while (this.journal.length > mark) {
      this.undo(this.journal.pop()!)
    }
  }

  pushBlock(block: NativeChatBlock, index: number): void {
    if (block.type === 'tool-call') {
      this.addCall(block.callId)
    } else if (block.type === 'tool-result' && !this.takeResult(block.callId)) {
      this.unpaired.add(index)
      this.journal.push({ kind: 'unpaired', index })
    }
  }

  pushBlocks(blocks: readonly NativeChatBlock[], offset: number): void {
    for (let index = 0; index < blocks.length; index += 1) {
      this.pushBlock(blocks[index]!, offset + index)
    }
  }

  private patch(patch: PairingPatch): void {
    this.journal.push(patch)
  }

  private addCall(callId: string | undefined): void {
    const previousTail = this.tail
    const node: PendingNode = {
      callId,
      prev: previousTail,
      next: undefined,
      samePrev: undefined,
      sameNext: undefined
    }
    if (previousTail) {
      this.patch({ kind: 'nodeNext', node: previousTail, previous: previousTail.next })
      previousTail.next = node
    } else {
      this.patch({ kind: 'head', previous: this.head })
      this.head = node
    }
    this.patch({ kind: 'tail', previous: this.tail })
    this.tail = node
    if (callId === undefined) {
      return
    }
    const queue = this.byId.get(callId)
    if (!queue) {
      this.patch({ kind: 'map', callId, previous: undefined })
      this.byId.set(callId, { first: node, last: node })
      return
    }
    this.patch({ kind: 'sameNext', node: queue.last, previous: queue.last.sameNext })
    queue.last.sameNext = node
    node.samePrev = queue.last
    this.patch({ kind: 'queueLast', queue, previous: queue.last })
    queue.last = node
  }

  private takeResult(callId: string | undefined): boolean {
    if (!this.head) {
      return false
    }
    if (callId === undefined) {
      this.remove(this.head)
      return true
    }
    const queue = this.byId.get(callId)
    if (!queue) {
      return false
    }
    this.remove(queue.first)
    return true
  }

  private remove(node: PendingNode): void {
    if (node.prev) {
      this.patch({ kind: 'nodeNext', node: node.prev, previous: node.prev.next })
      node.prev.next = node.next
    } else {
      this.patch({ kind: 'head', previous: this.head })
      this.head = node.next
    }
    if (node.next) {
      this.patch({ kind: 'nodePrev', node: node.next, previous: node.next.prev })
      node.next.prev = node.prev
    } else {
      this.patch({ kind: 'tail', previous: this.tail })
      this.tail = node.prev
    }
    if (node.callId === undefined) {
      return
    }
    const queue = this.byId.get(node.callId)
    if (!queue) {
      return
    }
    if (node.samePrev) {
      this.patch({
        kind: 'sameNext',
        node: node.samePrev,
        previous: node.samePrev.sameNext
      })
      node.samePrev.sameNext = node.sameNext
    } else if (node.sameNext) {
      this.patch({ kind: 'queueFirst', queue, previous: queue.first })
      queue.first = node.sameNext
    }
    if (node.sameNext) {
      this.patch({
        kind: 'samePrev',
        node: node.sameNext,
        previous: node.sameNext.samePrev
      })
      node.sameNext.samePrev = node.samePrev
    } else if (node.samePrev) {
      this.patch({ kind: 'queueLast', queue, previous: queue.last })
      queue.last = node.samePrev
    }
    if (!node.samePrev && !node.sameNext) {
      this.patch({ kind: 'map', callId: node.callId, previous: queue })
      this.byId.delete(node.callId)
    }
  }

  private undo(patch: PairingPatch): void {
    switch (patch.kind) {
      case 'head':
        this.head = patch.previous
        break
      case 'tail':
        this.tail = patch.previous
        break
      case 'nodeNext':
        patch.node.next = patch.previous
        break
      case 'nodePrev':
        patch.node.prev = patch.previous
        break
      case 'sameNext':
        patch.node.sameNext = patch.previous
        break
      case 'samePrev':
        patch.node.samePrev = patch.previous
        break
      case 'queueFirst':
        patch.queue.first = patch.previous
        break
      case 'queueLast':
        patch.queue.last = patch.previous
        break
      case 'map':
        if (patch.previous) {
          this.byId.set(patch.callId, patch.previous)
        } else {
          this.byId.delete(patch.callId)
        }
        break
      case 'unpaired':
        this.unpaired.delete(patch.index)
        break
    }
  }
}

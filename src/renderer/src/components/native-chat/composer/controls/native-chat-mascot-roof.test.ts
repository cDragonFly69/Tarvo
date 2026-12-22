// @vitest-environment happy-dom

import { afterEach, expect, it, vi } from 'vitest'
import { watchNativeChatMascotRoof } from './native-chat-mascot-roof'

afterEach(() => {
  vi.unstubAllGlobals()
})

function roof(reducedMotion = false) {
  const stage = document.createElement('div')
  const queue = document.createElement('div')
  const land = vi.fn()
  let height = 131
  let resize: () => void
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(sync: () => void) {
        resize = sync
      }
      observe() {}
      disconnect() {}
    }
  )
  queue.getBoundingClientRect = () => new DOMRect(0, 0, 600, height)
  const stop = watchNativeChatMascotRoof(stage, queue, reducedMotion, land)
  return {
    stage,
    land,
    stop,
    publish(next: number) {
      height = next
      resize()
      return stage.style.getPropertyValue('--queue-roof-height')
    }
  }
}

it('tracks the measured tray from the three-row cap through dequeue, fold and empty', () => {
  const { stage, land, publish, stop } = roof()
  expect(publish(131)).toBe('131px')
  expect(stage.getAnimations()).toHaveLength(0)
  expect(publish(97)).toBe('97px')
  const first = stage.getAnimations()[0]!
  expect(first.effect).toBeInstanceOf(KeyframeEffect)
  if (first.effect instanceof KeyframeEffect) {
    expect(first.effect.getKeyframes()[0]?.transform).toBe('translateY(-34px)')
  }
  first.finish()
  expect(land).toHaveBeenCalledTimes(1)
  expect(publish(29)).toBe('29px')
  stage.getAnimations().at(-1)!.finish()
  expect(publish(0)).toBe('0px')
  stage.getAnimations().at(-1)!.finish()
  expect(land).toHaveBeenCalledTimes(3)
  stop()
})

it('retargets a second dequeue from the current position and cancels on growth or teardown', () => {
  const { stage, land, publish, stop } = roof()
  publish(97)
  const first = stage.getAnimations()[0]!
  const rect = vi.spyOn(stage, 'getBoundingClientRect')
  rect
    .mockReturnValueOnce(new DOMRect(0, 0, 600, 410))
    .mockReturnValueOnce(new DOMRect(0, 0, 600, 460))
  publish(63)
  expect(first.playState).toBe('idle')
  const second = stage.getAnimations().at(-1)!
  expect(second.effect).toBeInstanceOf(KeyframeEffect)
  if (second.effect instanceof KeyframeEffect) {
    expect(second.effect.getKeyframes()[0]?.transform).toBe('translateY(-50px)')
  }
  publish(97)
  expect(second.playState).toBe('idle')
  publish(0)
  const last = stage.getAnimations().at(-1)!
  stop()
  expect(last.playState).toBe('idle')
  expect(land).not.toHaveBeenCalled()
})

it('snaps directly to the roof with reduced motion', () => {
  const { stage, land, publish, stop } = roof(true)
  expect(publish(29)).toBe('29px')
  expect(publish(0)).toBe('0px')
  expect(stage.getAnimations()).toHaveLength(0)
  expect(land).not.toHaveBeenCalled()
  stop()
})

it('lifts the mascot above the needs-you banner in the dock and drops when dismissed', async () => {
  const dock = document.createElement('div')
  dock.setAttribute('data-native-chat-dock', '')
  const queue = document.createElement('div')
  const cardWrapper = document.createElement('div')
  const stage = document.createElement('div')
  cardWrapper.appendChild(stage)
  dock.appendChild(queue)
  dock.appendChild(cardWrapper)

  const needsYou = document.createElement('div')
  needsYou.setAttribute('data-bot-composer-needs-you', '')

  const land = vi.fn()
  let resize: () => void = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(sync: () => void) {
        resize = sync
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )

  queue.getBoundingClientRect = () => new DOMRect(0, 500, 600, 0)
  cardWrapper.getBoundingClientRect = () => new DOMRect(0, 508, 600, 120)
  needsYou.getBoundingClientRect = () => new DOMRect(0, 446, 600, 44)

  const stop = watchNativeChatMascotRoof(stage, queue, false, land)
  expect(stage.style.getPropertyValue('--queue-roof-height')).toBe('')

  dock.insertBefore(needsYou, queue)
  await Promise.resolve()
  resize()
  expect(stage.style.getPropertyValue('--queue-roof-height')).toBe('62px')

  needsYou.remove()
  await Promise.resolve()
  expect(stage.style.getPropertyValue('--queue-roof-height')).toBe('0px')
  stage.getAnimations().at(-1)!.finish()
  expect(land).toHaveBeenCalledTimes(1)
  stop()
})

// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EffortSlider } from './effort-slider'

const levels = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Max' }
]

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      new Proxy(
        {},
        {
          get: (_target, prop) =>
            prop === 'canvas'
              ? null
              : prop === 'getImageData'
                ? () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) })
                : () => {}
        }
      ) as never
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('EffortSlider drag preview', () => {
  it('updates the displayed level name live while dragging and commits on pointer up', () => {
    const onValueChange = vi.fn()
    const { container } = render(
      <EffortSlider levels={levels} value="medium" label="Thinking" onValueChange={onValueChange} />
    )

    const track = container.querySelector<HTMLElement>('[data-slot="slider-track"]')!
    const thumb = container.querySelector<HTMLElement>('[data-slot="slider-thumb"]')!
    const levelName = () =>
      container.querySelector<HTMLElement>('[data-effort-level-name]')?.textContent

    track.getBoundingClientRect = () =>
      ({
        left: 0,
        right: 300,
        width: 300,
        top: 0,
        bottom: 24,
        height: 24,
        x: 0,
        y: 0,
        toJSON: () => ({})
      }) as DOMRect
    track.setPointerCapture = vi.fn()
    track.hasPointerCapture = vi.fn(() => true)
    track.releasePointerCapture = vi.fn()

    expect(levelName()).toBe('Medium')
    expect(thumb.getAttribute('aria-valuetext')).toBe('Medium')

    fireEvent.pointerDown(track, { pointerId: 1, isPrimary: true, button: 0, clientX: 100 })
    expect(levelName()).toBe('Medium')
    expect(onValueChange).not.toHaveBeenCalled()

    fireEvent.pointerMove(track, { pointerId: 1, clientX: 200 })
    expect(levelName()).toContain('High')
    expect(thumb.getAttribute('aria-valuetext')).toBe('High')
    expect(onValueChange).not.toHaveBeenCalled()

    fireEvent.pointerMove(track, { pointerId: 1, clientX: 295 })
    expect(levelName()).toContain('Max')
    expect(thumb.getAttribute('aria-valuetext')).toBe('Max')
    expect(onValueChange).not.toHaveBeenCalled()

    fireEvent.pointerUp(track, { pointerId: 1, clientX: 295 })
    expect(onValueChange).toHaveBeenCalledTimes(1)
    expect(onValueChange).toHaveBeenCalledWith('max')
  })
})

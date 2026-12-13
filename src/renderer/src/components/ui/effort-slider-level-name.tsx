import { useState, type CSSProperties } from 'react'
import { cn } from '@/lib/class-names'
import type { EffortTier } from './effort-tier'
import styles from './effort-slider.module.css'

type EffortSliderStyle = CSSProperties & Partial<Record<`--effort-${string}`, string | number>>

export function EffortSliderLevelName({
  index,
  text,
  tier,
  ultracode
}: {
  index: number
  text: string
  tier: EffortTier
  ultracode: boolean
}) {
  const [word, setWord] = useState<{
    index: number
    text: string
    ultra: boolean
    previous: string | null
    previousUltra: boolean
    direction: number
  }>({ index, text, ultra: ultracode, previous: null, previousUltra: false, direction: 1 })
  if (word.index !== index || word.text !== text || word.ultra !== ultracode) {
    setWord({
      index,
      text,
      ultra: ultracode,
      previous: word.index !== index ? word.text : null,
      previousUltra: word.index !== index && word.ultra,
      direction: index > word.index ? 1 : -1
    })
  }
  const rollStyle: EffortSliderStyle = { '--effort-roll-direction': word.direction }
  return (
    <span data-effort-level-name className={styles.levelName} style={rollStyle} aria-hidden="true">
      {word.previous !== null && (
        <span
          key={`${word.index}:previous`}
          data-ultra-exit={word.previousUltra || undefined}
          className={cn(styles.word, styles.wordPrevious)}
          onAnimationEnd={() =>
            setWord((current) => (current === word ? { ...current, previous: null } : current))
          }
        >
          {word.previous}
        </span>
      )}
      <span
        key={word.index}
        className={styles.word}
        data-effort-tier={tier}
        data-roll={(word.previous !== null && !ultracode) || undefined}
        data-ultra-enter={(word.previous !== null && ultracode) || undefined}
        data-ultracode={ultracode || undefined}
      >
        {word.text}
      </span>
    </span>
  )
}

import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { ModelPricingEditor } from './ModelPricingEditor'

export function ModelPricingDialogTrigger(): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const title = t('components.stats.modelPricing.title', 'Custom model pricing')

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="t3-usage-icon-button"
        onClick={() => setOpen(true)}
        aria-label={title}
        title={title}
      >
        <SlidersHorizontal className="size-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md p-4" surface="opaque-panel">
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <DialogDescription className="sr-only">
            {t(
              'components.stats.modelPricing.subtitle',
              'Override USD per 1M tokens for specific models. Takes effect immediately for session estimates.'
            )}
          </DialogDescription>
          <ModelPricingEditor />
        </DialogContent>
      </Dialog>
    </>
  )
}

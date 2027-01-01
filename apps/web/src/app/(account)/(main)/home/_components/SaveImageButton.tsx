'use client'

import { ImageDown } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { log } from '@/lib/logger'

/**
 * Saves a picture of a day or a year, and says next to the button what became of it.
 *
 * {@link DayDetailDialog} and {@link YearInReviewModal} show it. Give it the day or the year as `key`,
 * so that the news about one picture never stands on another one.
 * @param filename - Name of the file in the downloads.
 * @param createImage - Makes the picture; null while there is nothing to show yet.
 * @param detailLabel - Offers a choice that is off at first, because people send these pictures to others.
 * @example <SaveImageButton key="2026-12-31" filename="corelive-2026-12-31.png" createImage={exportDay} />
 */
export function SaveImageButton({
  filename,
  createImage,
  detailLabel,
}: {
  filename: string
  createImage: ((withDetails: boolean) => Promise<string>) | null
  detailLabel?: string
}) {
  const detailId = useId()
  const newsRef = useRef<HTMLParagraphElement>(null)
  const [withDetails, setWithDetails] = useState(false)
  const [step, setStep] = useState<'idle' | 'saving' | 'saved' | 'failed'>(
    'idle',
  )

  const save = async (): Promise<void> => {
    if (!createImage || step === 'saving') return
    setStep('saving')
    try {
      const anchor = document.createElement('a')
      anchor.href = await createImage(withDetails)
      anchor.download = filename
      anchor.click()
      setStep('saved')
    } catch (error) {
      log.warn('Failed to export an image', error)
      setStep('failed')
    }
    // At the end of a long day the news would stand below the edge of the dialog.
    requestAnimationFrame(() =>
      newsRef.current?.scrollIntoView({ block: 'nearest' }),
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {/* The choice comes first, because the press already makes the picture. */}
      {detailLabel ? (
        <div className="pointer-coarse:min-h-11 flex items-center gap-2">
          <Checkbox
            id={detailId}
            checked={withDetails}
            // The picture that is being made still has the old choice.
            disabled={step === 'saving' || !createImage}
            onCheckedChange={(checked) => {
              setWithDetails(checked === true)
              // The news below belongs to the picture without this change.
              setStep('idle')
            }}
          />
          <Label htmlFor={detailId} className="font-normal">
            {detailLabel}
          </Label>
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        onClick={() => void save()}
        disabled={step === 'saving' || !createImage}
      >
        <ImageDown aria-hidden="true" />
        Save as image
      </Button>
      {/* Always present, so a screen reader hears the text when it arrives. */}
      <p
        ref={newsRef}
        role="status"
        className="type-small scroll-mb-6 text-muted-foreground"
      >
        {step === 'saved' ? 'Saved to your downloads.' : null}
        {step === 'failed'
          ? 'The image could not be made. Press the button again.'
          : null}
      </p>
    </div>
  )
}

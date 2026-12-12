/**
 * Form controls shared by the single-track and album download dialogs, so both
 * expose identical quality / library / artwork / option semantics.
 */
import { Image as ImageIcon } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { QUALITY_OPTIONS } from '@/lib/metadata'
import type { DownloadQuality, LibraryScope } from '@/types'

export function QualitySelect({
  value,
  onChange,
}: {
  value: DownloadQuality
  onChange: (quality: DownloadQuality) => void
}) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs font-medium">Quality (kbps)</Label>
      <Select value={value} onValueChange={(v) => onChange(v as DownloadQuality)}>
        <SelectTrigger className="h-10 w-full" aria-label="Audio quality">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {QUALITY_OPTIONS.map((quality) => (
            <SelectItem key={quality} value={quality}>
              {quality} kbps
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function LibraryScopeSelect({
  value,
  onChange,
  personalFolder,
  label = 'Destination Navidrome Library',
  compact = false,
}: {
  value: LibraryScope
  onChange: (scope: LibraryScope) => void
  /** The signed-in user's personal folder slug (shown as `/<folder>`). */
  personalFolder: string
  label?: string
  /** Shorter option labels for narrow two-column layouts. */
  compact?: boolean
}) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs font-medium">{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as LibraryScope)}>
        <SelectTrigger className="h-10 w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="personal">
            {compact ? 'Personal' : 'Personal library'} (/{personalFolder})
          </SelectItem>
          <SelectItem value="shared">
            {compact ? 'Shared' : 'Shared family library'} (/shared)
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

/** Artwork URL input with a live thumbnail (img-src is CSP-restricted to known CDNs). */
export function ArtworkUrlField({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string
  value: string
  onChange: (url: string) => void
  placeholder?: string
}) {
  const preview = value.trim()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs">
        Cover Artwork URL
      </Label>
      <div className="flex items-center gap-2">
        {preview ? (
          <img
            src={preview}
            alt="Cover preview"
            className="h-9 w-9 shrink-0 rounded border object-cover"
          />
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border bg-secondary">
            <ImageIcon className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
        <Input
          id={id}
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="h-9 flex-1"
        />
      </div>
    </div>
  )
}

/** Labelled tag text field used in the "Navidrome Tags" sections. */
export function TagField({
  id,
  label,
  value,
  onChange,
  ...inputProps
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
} & Omit<React.ComponentProps<'input'>, 'id' | 'value' | 'onChange'>) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9"
        {...inputProps}
      />
    </div>
  )
}

export function CheckboxOption({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: React.ReactNode
}) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="h-4 w-4 rounded accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  )
}

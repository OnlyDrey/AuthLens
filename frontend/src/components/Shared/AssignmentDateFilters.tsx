import { Popover } from './Popover'
import { FilterChip } from './FilterChip'
import { FormField } from './Controls'
import { Select } from './Select'
import { useId, useState, useRef, useEffect, useCallback } from 'react'
import { CalendarDays } from 'lucide-react'
import { ClearFilterButton } from './ClearFilterButton'
import { NorwegianDateInput, parseNorwegianDate } from './NorwegianDateInput'
import { formatDate } from '@/lib/dateFormat'

export type ValidToPreset = '' | 'expired' | 'expiring_7' | 'expiring_30' | 'expiring_90' | 'custom'

export const VALID_TO_OPTIONS: readonly { value: ValidToPreset; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'expired', label: 'Expired' },
  { value: 'expiring_7', label: 'Expiring within 7 days' },
  { value: 'expiring_30', label: 'Expiring within 30 days' },
  { value: 'expiring_90', label: 'Expiring within 90 days' },
  { value: 'custom', label: 'Custom date range' },
]

export const VALID_TO_PRESET_LABELS: Record<Exclude<ValidToPreset, '' | 'custom'>, string> = {
  expired: 'Expired',
  expiring_7: 'Expiring within 7 days',
  expiring_30: 'Expiring within 30 days',
  expiring_90: 'Expiring within 90 days',
}

export interface AssignmentDates {
  valid_from_min: string
  valid_from_max: string
  valid_to_min: string
  valid_to_max: string
  include_missing_end: boolean
  valid_to_preset?: ValidToPreset
}

export const emptyDates: AssignmentDates = {
  valid_from_min: '',
  valid_from_max: '',
  valid_to_min: '',
  valid_to_max: '',
  include_missing_end: true,
  valid_to_preset: '',
}

const fields = [
  'valid_from_min',
  'valid_from_max',
  'valid_to_min',
  'valid_to_max',
] as const

const labels = {
  valid_from_min: 'Start date from',
  valid_from_max: 'Start date to',
  valid_to_min: 'End date from',
  valid_to_max: 'End date to',
}

export const dateParams = (dates: AssignmentDates): Record<string, string> => {
  const preset = dates.valid_to_preset ?? ''
  const usePresetBounds = preset === 'expired' || preset === 'expiring_7' || preset === 'expiring_30' || preset === 'expiring_90'
  return {
    ...Object.fromEntries(
      fields
        .filter((key) => dates[key] && (!usePresetBounds || (key !== 'valid_to_min' && key !== 'valid_to_max')))
        .map((key) => [key, dates[key]]),
    ),
    ...(usePresetBounds ? { valid_to_preset: preset } : {}),
    ...(!dates.include_missing_end ? { include_missing_end: 'false' } : {}),
  }
}

export const datesActive = (dates: AssignmentDates) =>
  fields.some((key) => !!dates[key])
  || !dates.include_missing_end
  || (!!dates.valid_to_preset && dates.valid_to_preset !== 'custom')

export const effectiveValidToPreset = (dates: AssignmentDates): ValidToPreset => {
  if (dates.valid_to_preset) return dates.valid_to_preset
  if (dates.valid_to_min || dates.valid_to_max) return 'custom'
  return ''
}

function sameDates(a: AssignmentDates, b: AssignmentDates) {
  return (
    a.valid_from_min === b.valid_from_min &&
    a.valid_from_max === b.valid_from_max &&
    a.valid_to_min === b.valid_to_min &&
    a.valid_to_max === b.valid_to_max &&
    a.include_missing_end === b.include_missing_end &&
    (a.valid_to_preset ?? '') === (b.valid_to_preset ?? '')
  )
}

function validateDraft(
  draft: Record<(typeof fields)[number], string>,
  includeMissing: boolean,
  preset: ValidToPreset,
): { next?: AssignmentDates; error?: string } {
  const next: AssignmentDates = { ...emptyDates, include_missing_end: includeMissing, valid_to_preset: preset }
  for (const key of fields) {
    const raw = draft[key].trim()
    if (!raw) {
      next[key] = ''
      continue
    }
    const parsed = parseNorwegianDate(raw)
    if (parsed === null) {
      return { error: `${labels[key]}: use a valid DD.MM.YYYY date.` }
    }
    next[key] = parsed
  }
  if (
    (next.valid_from_min && next.valid_from_max && next.valid_from_min > next.valid_from_max) ||
    (next.valid_to_min && next.valid_to_max && next.valid_to_min > next.valid_to_max)
  ) {
    return { error: 'Earliest assignment dates must not follow their latest dates.' }
  }
  return { next }
}

/**
 * RC-BUG-12 & RC-BUG-13: Shared Valid-to expiration and interval date filter.
 * Applies discrete preset selections and checkbox changes immediately, and automatically applies
 * valid custom date ranges (debounced while typing; never submits incomplete or invalid dates).
 * Works both inside a Popover (User Details, Release Access) and inline (User Directory sidebar).
 */
export function AssignmentDateFilters({
  value,
  onChange,
  inline = false,
  showChips = !inline,
}: {
  value: AssignmentDates
  onChange: (value: AssignmentDates) => void
  /** Render controls directly inside a filter sidebar instead of inside a Popover. */
  inline?: boolean
  /** Render removable active-filter chips directly below the control (defaults to true in Popover mode). */
  showChips?: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState<Record<(typeof fields)[number], string>>(() => ({
    valid_from_min: formatDate(value.valid_from_min, ''),
    valid_from_max: formatDate(value.valid_from_max, ''),
    valid_to_min: formatDate(value.valid_to_min, ''),
    valid_to_max: formatDate(value.valid_to_max, ''),
  }))
  const [preset, setPreset] = useState<ValidToPreset>(() => effectiveValidToPreset(value))
  const [error, setError] = useState('')
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const valueRef = useRef(value)
  valueRef.current = value

  // Keep local text inputs synchronized when external actions (Clear all, Saved Filters, chip removal) update `value`.
  useEffect(() => {
    setDraft((previous) => {
      const synced = {
        valid_from_min: formatDate(value.valid_from_min, ''),
        valid_from_max: formatDate(value.valid_from_max, ''),
        valid_to_min: formatDate(value.valid_to_min, ''),
        valid_to_max: formatDate(value.valid_to_max, ''),
      }
      // Preserve in-progress invalid text only while user is actively typing a different string for the same committed value
      return sameDates(value, valueRef.current)
        && previous.valid_from_min === synced.valid_from_min
        && previous.valid_from_max === synced.valid_from_max
        && previous.valid_to_min === synced.valid_to_min
        && previous.valid_to_max === synced.valid_to_max
        ? previous
        : synced
    })
    setPreset(effectiveValidToPreset(value))
    setError('')
  }, [value])

  useEffect(() => () => { if (debounceTimer.current) clearTimeout(debounceTimer.current) }, [])

  const commitDraft = useCallback(
    (nextDraft: Record<(typeof fields)[number], string>, nextMissing: boolean, nextPreset: ValidToPreset, immediate = false) => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current)
        debounceTimer.current = null
      }
      const run = () => {
        const result = validateDraft(nextDraft, nextMissing, nextPreset)
        if (result.error) {
          setError(result.error)
          return
        }
        setError('')
        if (result.next && !sameDates(result.next, valueRef.current)) {
          onChange(result.next)
        }
      }
      if (immediate) run()
      else debounceTimer.current = setTimeout(run, 250)
    },
    [onChange],
  )

  const handlePresetChange = (nextPreset: ValidToPreset) => {
    setPreset(nextPreset)
    setError('')
    const clearingCustomEnd = nextPreset !== 'custom'
    const nextDraft = clearingCustomEnd ? { ...draft, valid_to_min: '', valid_to_max: '' } : draft
    if (clearingCustomEnd) setDraft(nextDraft)
    commitDraft(nextDraft, value.include_missing_end, nextPreset, true)
  }

  const handleFieldChange = (key: (typeof fields)[number], text: string) => {
    const nextPreset: ValidToPreset =
      (key === 'valid_to_min' || key === 'valid_to_max') && text.trim() && preset !== 'custom'
        ? 'custom'
        : preset
    if (nextPreset !== preset) setPreset(nextPreset)
    const nextDraft = { ...draft, [key]: text }
    setDraft(nextDraft)
    const trimmed = text.trim()
    // Apply immediately when cleared or when a complete DD.MM.YYYY date is picked/entered; debounce partial input so users are not interrupted mid-keystroke.
    const completeOrEmpty = trimmed === '' || /^\d{2}\.\d{2}\.\d{4}$/.test(trimmed)
    commitDraft(nextDraft, value.include_missing_end, nextPreset, completeOrEmpty)
  }

  const handleMissingChange = (checked: boolean) => {
    commitDraft(draft, checked, preset, true)
  }

  const handleClear = () => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
      debounceTimer.current = null
    }
    setDraft({ valid_from_min: '', valid_from_max: '', valid_to_min: '', valid_to_max: '' })
    setPreset('')
    setError('')
    if (!sameDates(emptyDates, valueRef.current)) onChange({ ...emptyDates })
  }

  const activePreset = value.valid_to_preset && value.valid_to_preset !== 'custom' ? value.valid_to_preset : ''
  const count =
    fields.filter((key) => !!value[key]).length +
    Number(!value.include_missing_end) +
    Number(!!activePreset)

  const controls = (
    <div id={id} className="assignment-date-panel space-y-3" role="group" aria-label="Assignment date controls">
      <FormField label="Valid to">
        <Select
          aria-label="Valid to"
          value={preset}
          onChange={(event) => handlePresetChange(event.target.value as ValidToPreset)}
        >
          {VALID_TO_OPTIONS.map((option) => (
            <option key={option.value || 'all'} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </FormField>

      {preset === 'custom' && (
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-[var(--text)]">Custom Valid to range</legend>
          <div className="date-input-grid">
            {(['valid_to_min', 'valid_to_max'] as const).map((key) => (
              <NorwegianDateInput
                key={key}
                label={labels[key]}
                value={draft[key]}
                onChange={(text) => handleFieldChange(key, text)}
              />
            ))}
          </div>
        </fieldset>
      )}

      <details className="assignment-date-advanced" open={Boolean(draft.valid_from_min || draft.valid_from_max)}>
        <summary>Advanced interval filtering</summary>
        <div className="assignment-date-groups">
          {(
            [
              [
                'Valid from — Assignment start date',
                'When did the assignment begin?',
                fields.slice(0, 2),
              ],
              ...(preset !== 'custom'
                ? ([
                    [
                      'Valid to — Assignment end date',
                      'When does the assignment expire?',
                      fields.slice(2),
                    ],
                  ] as const)
                : []),
            ] as const
          ).map(([title, description, keys]) => (
            <fieldset key={title}>
              <legend>{title}</legend>
              <p className="text-xs text-[var(--muted)]">{description}</p>
              <div className="date-input-grid">
                {keys.map((key) => (
                  <NorwegianDateInput
                    key={key}
                    label={labels[key]}
                    value={draft[key]}
                    onChange={(text) => handleFieldChange(key, text)}
                  />
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </details>

      {!activePreset && (
        <label className="filter-toggle">
          <input
            type="checkbox"
            checked={value.include_missing_end}
            onChange={(event) => handleMissingChange(event.target.checked)}
          />
          Include assignments without end date
        </label>
      )}

      <p className="text-xs text-[var(--muted)]">
        {activePreset
          ? 'Validity end dates are inclusive (expiring today counts as upcoming, not expired). Missing end dates and SAP open-ended 31.12.9999 dates are excluded from expiration windows.'
          : 'Only assignment records are filtered. Missing ends stay unknown and are included when checked, even with end-date bounds. 31.12.9999 is a real SAP maximum date and obeys those bounds.'}
      </p>

      {error && (
        <p role="alert" className="text-[var(--error)]">
          {error}
        </p>
      )}

      {(datesActive(value) || preset === 'custom' || Object.values(draft).some(Boolean)) && (
        <div className="flex flex-wrap gap-2">
          <ClearFilterButton onClick={handleClear}>Clear date filters</ClearFilterButton>
        </div>
      )}
    </div>
  )

  return (
    <div className="assignment-date-filters" role="group" aria-label="Assignment date filters">
      {inline ? (
        controls
      ) : (
        <Popover
          preferredWidth={680}
          label="Assignment date controls"
          trigger={
            <>
              <CalendarDays size={16} aria-hidden="true" />
              Assignment date filters{count ? ` (${count} active)` : ''}
            </>
          }
        >
          {(dismiss) => (
            <div
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation()
                  dismiss()
                }
              }}
            >
              {controls}
            </div>
          )}
        </Popover>
      )}

      {showChips && datesActive(value) && (
        <div className="transaction-chips mt-2" aria-label="Active assignment date filters">
          {activePreset && (
            <FilterChip
              removeLabel={`Remove Valid to filter (${VALID_TO_PRESET_LABELS[activePreset]})`}
              onRemove={() => onChange({ ...value, valid_to_preset: '' })}
            >
              Valid to: {VALID_TO_PRESET_LABELS[activePreset]}
            </FilterChip>
          )}
          {fields
            .filter((key) => value[key] && (!activePreset || (key !== 'valid_to_min' && key !== 'valid_to_max')))
            .map((key) => (
              <FilterChip
                key={key}
                removeLabel={`Remove ${labels[key]} filter`}
                onRemove={() => {
                  const next = { ...value, [key]: '' }
                  if (!next.valid_to_min && !next.valid_to_max && next.valid_to_preset === 'custom') next.valid_to_preset = ''
                  onChange(next)
                }}
              >
                {labels[key]}: {formatDate(value[key])}
              </FilterChip>
            ))}
          {!value.include_missing_end && !activePreset && (
            <FilterChip
              removeLabel="Remove missing end date filter"
              onRemove={() => onChange({ ...value, include_missing_end: true })}
            >
              Missing end dates excluded
            </FilterChip>
          )}
        </div>
      )}
    </div>
  )
}
